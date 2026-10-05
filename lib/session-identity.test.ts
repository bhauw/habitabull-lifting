import { describe, expect, it } from "vitest";
import { buildSession, mergeRebuild } from "./engine";
import { upsertSession } from "./storage";
import type { Routine, Session } from "./types";

/**
 * Sessions by identity, and what a rewrite of one must keep.
 *
 * `upsertSession` keys by id. A day can hold more than one workout, and every
 * path that rewrites a session (a plan swap, a rebuild) is writing over that
 * one record, so any field it forgets is gone.
 */

const TODAY = "2026-09-26";
const routine: Routine = {
  day: 6, label: "Full body A", template: "full-body",
  exercises: [{ exerciseId: "bench-press", sets: 3, reps: 8, weight: 45 }],
};
const set = (w: number, r: number, done: boolean) => ({ weight: w, reps: r, done });
const finished: Session = {
  id: `s-${TODAY}`,
  date: TODAY,
  label: "Full body A",
  startedAt: `${TODAY}T17:00:00.000Z`,
  completedAt: `${TODAY}T18:00:00.000Z`,
  note: "Felt strong.",
  exercises: [{ exerciseId: "bench-press", sets: [set(95, 8, true), set(95, 8, true), set(95, 8, true)] }],
};

/** What `applyConstraints` does when "Something's different today" is tapped. */
const swapPlan = (sessions: Session[]) =>
  upsertSession(
    sessions.filter((x) => x.date !== TODAY || x.completedAt),
    {
      ...mergeRebuild(
        sessions.find((s) => s.date === TODAY),
        buildSession(routine, sessions, "new", TODAY)
      ),
      adapted: true,
    }
  );

describe("swapping the plan on a day already finished", () => {
  /*
    The reported bug, and the reason it read as "my sessions did not save":
    nothing was removed from storage, but the day stopped counting as trained.
  */
  it("leaves the day counted as trained", () => {
    const out = swapPlan([finished]);
    expect(out[0].completedAt).toBe(finished.completedAt);
  });

  it("keeps when it started, so the summary can still state a duration", () => {
    expect(swapPlan([finished])[0].startedAt).toBe(finished.startedAt);
  });

  it("keeps what she wrote about it", () => {
    expect(swapPlan([finished])[0].note).toBe("Felt strong.");
  });

  it("keeps every set that was logged", () => {
    const out = swapPlan([finished]);
    expect(out[0].exercises.flatMap((e) => e.sets.filter((s) => s.done))).toHaveLength(3);
  });

  it("still leaves exactly one record for the day", () => {
    expect(swapPlan([finished])).toHaveLength(1);
  });

  it("does not resurrect a day that was never finished", () => {
    const draft = { ...finished, completedAt: undefined, startedAt: undefined };
    expect(swapPlan([draft])[0].completedAt).toBeUndefined();
  });
});

describe("training twice on the same date", () => {
  /*
    A second workout is its own record now, beside the first. It used to be
    folded into the first or refused; either way, the thing that must never
    happen is the first one's sets going missing.
  */
  it("keeps both workouts, the first one untouched", () => {
    const second: Session = {
      id: `s-${TODAY}-evening`,
      date: TODAY,
      label: "Quick workout",
      freestyle: true,
      exercises: [{ exerciseId: "back-squat", sets: [set(135, 5, true)] }],
    };
    const out = upsertSession([finished], second);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(finished);
    expect(out[1].exercises[0].exerciseId).toBe("back-squat");
  });

  it("rewrites a workout in place by its id", () => {
    const edited = { ...finished, note: "Felt even better." };
    const out = upsertSession([finished], edited);
    expect(out).toHaveLength(1);
    expect(out[0].note).toBe("Felt even better.");
  });

  it("files a fresh build over the day's open workout, never over a finished one", () => {
    const open: Session = { id: `s-${TODAY}-pm`, date: TODAY, label: "Leg day", exercises: [] };
    const rebuilt = buildSession(routine, [finished, open], "new", TODAY);
    const out = upsertSession([finished, open], rebuilt);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(finished);
    expect(out[1].id).toBe(open.id);
    expect(upsertSession([finished], rebuilt)).toHaveLength(2);
  });
});
