import { describe, expect, it } from "vitest";
import { checkinDates } from "./attendance";
import { refreshOpenDay } from "./engine";
import { sessionFor, sessionsOn, upsertSession, withSessionIds } from "./storage";
import type { Routine, Session } from "./types";

/*
  More than one workout on a date. Each session has its own id; the date is
  only where it sits on the calendar.
*/
const D = "2026-10-04";
const set = (done: boolean) => ({ weight: 95, reps: 8, done });
const morning: Session = {
  id: `s-${D}`,
  date: D,
  label: "Leg day",
  completedAt: `${D}T09:00:00.000Z`,
  exercises: [{ exerciseId: "back-squat", sets: [set(true)] }],
};
const evening: Session = {
  id: `s-${D}-pm`,
  date: D,
  label: "Push day",
  exercises: [{ exerciseId: "bench-press", sets: [set(false)] }],
};

describe("giving old sessions an id", () => {
  it("names each from its date, the same every load", () => {
    const old = [{ ...morning, id: undefined }, { ...morning, id: undefined, date: "2026-10-01" }];
    const out = withSessionIds(old);
    expect(out.map((s) => s.id)).toEqual(["s-2026-10-04", "s-2026-10-01"]);
    expect(withSessionIds(old)).toEqual(out);
  });

  it("keeps ids that exist, and gives a clashing old pair two different ones", () => {
    const out = withSessionIds([morning, { ...morning, id: undefined }]);
    expect(out[0].id).toBe(morning.id);
    expect(out[1].id).not.toBe(morning.id);
  });
});

describe("which session a date means", () => {
  it("is the one still open, then the last of the day", () => {
    expect(sessionFor([morning, evening], D)?.id).toBe(evening.id);
    const done = { ...evening, completedAt: `${D}T19:00:00.000Z` };
    expect(sessionFor([morning, done], D)?.id).toBe(done.id);
    expect(sessionsOn([morning, evening], D)).toHaveLength(2);
  });
});

describe("a plan change on a day with a finished workout", () => {
  const before: Routine = { day: 0, label: "Push day", template: "push", exercises: [{ exerciseId: "bench-press", sets: 3, reps: 8, weight: 65 }] };
  const after: Routine = { ...before, exercises: [{ exerciseId: "overhead-press", sets: 3, reps: 8, weight: 45 }] };

  it("rebuilds the open workout and leaves the finished one alone", () => {
    const out = refreshOpenDay([morning, evening], before, after, "new", D);
    expect(out[0]).toEqual(morning);
    expect(out[1].id).toBe(evening.id);
    expect(out[1].exercises.map((e) => e.exerciseId)).toEqual(["overhead-press"]);
  });

  it("does nothing when every workout that day is finished", () => {
    expect(refreshOpenDay([morning], before, after, "new", D)).toEqual([morning]);
  });
});

describe("two workouts, one day", () => {
  it("is one check-in for the crew", () => {
    const done = { ...evening, completedAt: `${D}T19:00:00.000Z` };
    expect(checkinDates([morning, done], "2026-10-05")).toEqual([D]);
  });

  it("never lets the second overwrite the first", () => {
    const out = upsertSession(upsertSession([morning], evening), { ...evening, note: "Short one" });
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(morning);
    expect(out[1].note).toBe("Short one");
  });
});
