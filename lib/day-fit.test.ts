import { describe, expect, it } from "vitest";
import { mixedName, offType, offTypeBeyond, sameWorkoutDays, shareLineup } from "./day-fit";
import { rememberLineup } from "./engine";
import { syncWorkouts } from "./workouts";
import type { PlannedExercise, Routine, SavedWorkout, Session } from "./types";

const lift = (exerciseId: string): PlannedExercise => ({ exerciseId, sets: 3, reps: 8, weight: 0 });
const day = (d: number, label: string, template: Routine["template"], ids: string[], workoutId?: string): Routine => ({
  day: d,
  label,
  template,
  exercises: ids.map(lift),
  ...(workoutId ? { workoutId } : {}),
});

describe("what a day type covers", () => {
  it("flags an ab lift on a leg day, and nothing else on it", () => {
    expect(offType("legs", ["back-squat", "leg-press", "ab-crunch-machine"].map(lift))).toEqual(["ab-crunch-machine"]);
  });

  it("counts a calf raise as leg work, even though no leg-day slot asks for one", () => {
    expect(offType("legs", ["back-squat", "calf-raise"].map(lift))).toEqual([]);
  });

  it("lets full body hold anything", () => {
    expect(offType("full-body", ["bench-press", "ab-crunch-machine", "treadmill"].map(lift))).toEqual([]);
    expect(offType(undefined, ["ab-crunch-machine"].map(lift))).toEqual([]);
  });

  it("treats face pulls as pull work and a squat as not", () => {
    expect(offType("pull", ["barbell-row", "face-pull", "db-curl"].map(lift))).toEqual([]);
    expect(offType("pull", ["barbell-row", "back-squat"].map(lift))).toEqual(["back-squat"]);
  });

  it("keeps cardio days for cardio", () => {
    expect(offType("cardio", ["treadmill", "back-squat"].map(lift))).toEqual(["back-squat"]);
  });

  it("leaves out a lift the library cannot resolve rather than guessing", () => {
    expect(offType("legs", ["custom-unknown-123"].map(lift))).toEqual([]);
  });
});

describe("a first name for a day that grew past its type", () => {
  it("says the day type, then what was added", () => {
    expect(mixedName("legs", ["ab-crunch-machine"])).toBe("Legs and abs");
    expect(mixedName("push", ["ab-crunch-machine", "back-squat"])).toBe("Push, abs and legs");
  });

  it("names each added group once", () => {
    expect(mixedName("legs", ["ab-crunch-machine", "plank"])).toBe("Legs and abs");
  });
});

describe("which days are the same workout", () => {
  const week = [
    day(1, "Leg day", "legs", ["back-squat"]),
    day(3, "Full body A", "full-body", ["bench-press"]),
    day(4, "Leg day", "legs", ["back-squat"]),
    day(5, "Full body B", "full-body", ["barbell-row"]),
    day(6, "Legs and abs", "legs", ["back-squat", "ab-crunch-machine"], "own-legs-and-abs"),
  ];

  it("joins the two leg days and leaves the custom one apart", () => {
    expect(sameWorkoutDays(week, 0)).toEqual([0, 2]);
    expect(sameWorkoutDays(week, 4)).toEqual([4]);
  });

  it("keeps Full body A and B as two workouts", () => {
    expect(sameWorkoutDays(week, 1)).toEqual([1]);
    expect(sameWorkoutDays(week, 3)).toEqual([3]);
  });

  it("joins days linked to the same saved workout, whatever they are called", () => {
    const linked = [
      day(1, "Legs and abs", "legs", ["back-squat"], "own-x"),
      day(4, "Legs and abs", "legs", ["back-squat"], "own-x"),
      day(6, "Leg day", "legs", ["back-squat"]),
    ];
    expect(sameWorkoutDays(linked, 1)).toEqual([0, 1]);
  });
});

describe("asking only when a day changes shape", () => {
  it("asks about the first ab lift on a leg day", () => {
    expect(offTypeBeyond("legs", ["back-squat", "plank"].map(lift), ["back-squat"])).toEqual(["plank"]);
  });

  it("does not ask again about a second ab lift once abs are there", () => {
    expect(offTypeBeyond("legs", ["back-squat", "plank", "ab-crunch-machine"].map(lift), ["back-squat", "plank"])).toEqual([]);
  });

  it("asks when a group the day did not have arrives, even on a mixed day", () => {
    expect(offTypeBeyond("legs", ["back-squat", "plank", "bench-press"].map(lift), ["back-squat", "plank"])).toEqual(["bench-press"]);
  });

  it("asks on every day type, not only legs", () => {
    expect(offTypeBeyond("push", ["bench-press", "back-squat"].map(lift), ["bench-press"])).toEqual(["back-squat"]);
    expect(offTypeBeyond("pull", ["barbell-row", "bench-press"].map(lift), ["barbell-row"])).toEqual(["bench-press"]);
    expect(offTypeBeyond("upper", ["bench-press", "back-squat"].map(lift), ["bench-press"])).toEqual(["back-squat"]);
    expect(offTypeBeyond("lower", ["back-squat", "bench-press"].map(lift), ["back-squat"])).toEqual(["bench-press"]);
    expect(offTypeBeyond("cardio", ["treadmill", "back-squat"].map(lift), ["treadmill"])).toEqual(["back-squat"]);
    expect(offTypeBeyond("full-body", ["bench-press", "plank"].map(lift), ["bench-press"])).toEqual([]);
  });
});

describe("finishing a session reaches the other days of that workout", () => {
  // 2026-10-08 is a Thursday.
  const saved: SavedWorkout = {
    id: "test-saved-legs",
    name: "Leg day",
    template: "legs",
    exercises: [lift("back-squat")],
    createdAt: "2026-10-01T00:00:00.000Z",
  };
  const week: Routine[] = [
    { day: 1, label: "Leg day", template: "legs", exercises: [lift("back-squat")], workoutId: "test-saved-legs" },
    { day: 4, label: "Leg day", template: "legs", exercises: [lift("back-squat")], workoutId: "test-saved-legs" },
  ];
  const thursday: Session = {
    date: "2026-10-08",
    label: "Leg day",
    exercises: [
      { exerciseId: "back-squat", sets: [{ weight: 95, reps: 6, done: true }] },
      { exerciseId: "leg-press", sets: [{ weight: 140, reps: 10, done: true }] },
    ],
  } as Session;

  const finish = (routines: Routine[], session: Session, workouts: SavedWorkout[]) => {
    const day = new Date(`${session.date}T00:00:00`).getDay();
    const remembered = rememberLineup(routines, session);
    const at = remembered.findIndex((r) => r.day === day && r.label === session.label);
    const shared = shareLineup(remembered, at);
    return { routines: shared, workouts: syncWorkouts(workouts, shared, day) };
  };

  it("adds the lift to Monday and to the saved workout, not only Thursday", () => {
    const out = finish(week, thursday, [saved]);
    expect(out.routines[0].exercises.map((e) => e.exerciseId)).toEqual(["back-squat", "leg-press"]);
    expect(out.routines[1].exercises.map((e) => e.exerciseId)).toEqual(["back-squat", "leg-press"]);
    expect(out.workouts[0].exercises.map((e) => e.exerciseId)).toEqual(["back-squat", "leg-press"]);
  });

  it("works with the week stored in either order", () => {
    const out = finish([...week].reverse(), thursday, [saved]);
    for (const r of out.routines) expect(r.exercises.map((e) => e.exerciseId)).toEqual(["back-squat", "leg-press"]);
    expect(out.workouts[0].exercises.map((e) => e.exerciseId)).toEqual(["back-squat", "leg-press"]);
  });

  it("carries the lineup but leaves Monday's own numbers alone", () => {
    const monday = { ...week[0], exercises: [{ exerciseId: "back-squat", sets: 4, reps: 5, weight: 135 }] };
    const out = finish([monday, week[1]], thursday, [saved]);
    expect(out.routines[0].exercises[0]).toEqual({ exerciseId: "back-squat", sets: 4, reps: 5, weight: 135 });
  });

  it("joins plain same-named days the same way, and leaves a different workout alone", () => {
    const plain: Routine[] = [
      { day: 1, label: "Leg day", template: "legs", exercises: [lift("back-squat")] },
      { day: 4, label: "Leg day", template: "legs", exercises: [lift("back-squat")] },
      { day: 6, label: "Full body A", template: "full-body", exercises: [lift("bench-press")] },
    ];
    const out = finish(plain, thursday, []);
    expect(out.routines[0].exercises.map((e) => e.exerciseId)).toEqual(["back-squat", "leg-press"]);
    expect(out.routines[2].exercises.map((e) => e.exerciseId)).toEqual(["bench-press"]);
  });

  it("carries nothing from a one-off or a quick workout", () => {
    for (const odd of [{ adapted: true }, { freestyle: true }]) {
      const out = finish(week, { ...thursday, ...odd } as Session, [saved]);
      expect(out.routines[0].exercises.map((e) => e.exerciseId)).toEqual(["back-squat"]);
    }
  });
});
