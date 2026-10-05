import { setCustomExercises } from "./exercises";
import { saneCustomExercises, saneDayLibrary, saneWeighIns } from "./sane";
import { saneWorkouts } from "./workouts";
import type { AppState, Session, WeighIn } from "./types";

const KEY = "habitabull.v1";

/**
 * A one-time wipe of every device's local slate. Disarmed, and it stays that
 * way unless somebody deliberately arms it.
 *
 * Everything this app knows lives in localStorage on one device, so there is no
 * server switch to clear a tester's data from here. Putting a date in
 * RESET_EPOCH makes every device clear all of its habitabull.* keys the next
 * time it loads — the app state, the crew identity, and the cached crew code
 * and check-ins together — so a friend who poked at a pre-launch build starts
 * from a genuinely fresh install.
 *
 * **A date left in here is a loaded gun pointed at the dormant.** It does not
 * fire on the day it names; it fires the next time each device opens the app,
 * however long that takes. So it never touches anyone who was around during
 * the test wave, and it destroys the history of exactly the person who was
 * not: the one who installed it, went quiet for three weeks and came back.
 * That user is the entire reason this app asks to be installed at all — see
 * the note in app/manifest.ts — and the reason the product exists. A wipe
 * aimed at testers hits only the people it was never meant for.
 *
 * To run a real test wave: set a date, ship it, and take it back out once the
 * testers have opened it. Do not leave one here between waves.
 */
const RESET_KEY = "habitabull.reset";
const RESET_EPOCH: string | null = null;

function resetOncePerEpoch(): void {
  if (RESET_EPOCH === null) return;
  try {
    if (window.localStorage.getItem(RESET_KEY) === RESET_EPOCH) return;
    const keys = Object.keys(window.localStorage).filter((k) => k.startsWith("habitabull."));
    for (const k of keys) window.localStorage.removeItem(k);
    window.localStorage.setItem(RESET_KEY, RESET_EPOCH);
  } catch {
    // Storage blocked (private mode). Nothing persisted, nothing to reset.
  }
}

export const EMPTY: AppState = { profile: null, routines: [], sessions: [], goal: null };

/** Local date as YYYY-MM-DD. Never UTC — a 11pm workout belongs to today. */
export function todayISO(d = new Date()): string {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

/*
  The first load after session ids arrived adds one to every stored session.
  That changes nothing but the new field, and the original is kept beside it
  once, untouched, so the old shape can always be got back. If storage is too
  full to hold the copy, the ids still go on; the field is additive.
*/
const BEFORE_IDS = `${KEY}.before-session-ids`;
function withIds(raw: string, sessions: Session[]): Session[] {
  if (sessions.some((s) => !s.id)) {
    try {
      if (!window.localStorage.getItem(BEFORE_IDS)) window.localStorage.setItem(BEFORE_IDS, raw);
    } catch {
      // Full storage. The migration below loses nothing without the copy.
    }
  }
  return withSessionIds(sessions);
}

export function load(): AppState {
  if (typeof window === "undefined") return EMPTY;
  resetOncePerEpoch();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    // Into the registry before anything reads byId, so a custom lift is
    // indistinguishable from a built-in one from the first render.
    const customExercises = saneCustomExercises(parsed.customExercises);
    setCustomExercises(customExercises);
    return {
      customExercises,
      profile: parsed.profile ?? null,
      routines: parsed.routines ?? [],
      sessions: withIds(raw, parsed.sessions ?? []),
      goal: parsed.goal ?? null,
      goalDismissed: parsed.goalDismissed,
      challenge: parsed.challenge,
      weighIns: saneWeighIns(parsed.weighIns),
      dayLibrary: saneDayLibrary(parsed.dayLibrary),
      workouts: saneWorkouts(parsed.workouts),
    };
  } catch {
    return EMPTY;
  }
}

/**
 * Write the whole state, and say whether it landed.
 *
 * This used to swallow the failure. The reasoning was sound as far as it went
 * — the in-memory session still works, and losing history is bad where
 * blocking a workout log is worse — but it stopped one step short. A device
 * that cannot write is a device where every edit disappears on the next
 * launch, and saying nothing about it means the app looks like it is working
 * right up until all of the evidence is gone.
 *
 * It happens for real and not only when a disk is full: Safari in private
 * browsing throws on the first `setItem`, and iOS evicts a web app's storage
 * after seven idle days unless it has been installed to the home screen. Both
 * are ordinary situations for somebody handed a link to a deployed app.
 *
 * So the write still never throws and never blocks a log. It just reports, and
 * the caller is the one that decides whether the person should be told.
 */
type SaveWatcher = (ok: boolean) => void;
const watchers = new Set<SaveWatcher>();

/**
 * Watch whether writes are landing. Returns the unsubscribe.
 *
 * A broadcast rather than a return value threaded through the app, because the
 * screen that has to say "this is not being kept" is not the screen that made
 * the write, and there is no single place in the view machine that renders on
 * every path. One subscriber at the root beats a prop through forty branches.
 */
export function watchSaves(fn: SaveWatcher): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}

export function save(state: AppState): boolean {
  if (typeof window === "undefined") return true;
  setCustomExercises(state.customExercises ?? []);
  let ok = true;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    ok = false;
  }
  for (const w of watchers) w(ok);
  return ok;
}

/** A new session's identity: its date, then enough to tell two on one day apart. */
export function newSessionId(date: string, now = Date.now()): string {
  return `s-${date}-${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Give every session an id. Sessions saved before ids existed get one from
 * their date: there was one per date then, so it is unique, and it is the same
 * id every time that session loads. A clash (two legacy records on one date,
 * from an old backup) gets a suffix rather than merging them.
 */
export function withSessionIds(sessions: Session[]): Session[] {
  const used = new Set(sessions.map((s) => s.id).filter(Boolean));
  return sessions.map((s) => {
    if (s.id) return s;
    let id = `s-${s.date}`;
    for (let n = 2; used.has(id); n += 1) id = `s-${s.date}-${n}`;
    used.add(id);
    return { ...s, id };
  });
}

/**
 * Save a session, by its identity.
 *
 * This used to replace whatever session had the same date, which is how a
 * second workout on one day overwrote the first. A session that arrives
 * without an id is a fresh build of the day's open workout (a rebuild, a first
 * write), so it takes the place of that day's open session if there is one,
 * and is otherwise a new record. A finished workout is never replaced by one.
 */
export function upsertSession(sessions: Session[], session: Session): Session[] {
  let next = session;
  if (!next.id) {
    const open = sessions.find((s) => s.date === session.date && !s.completedAt);
    next = { ...session, id: open?.id ?? newSessionId(session.date) };
  }
  const i = sessions.findIndex((s) => s.id === next.id);
  if (i === -1) return [...sessions, next];
  const out = [...sessions];
  out[i] = next;
  return out;
}

/** Every session on a date, in the order they were started. */
export function sessionsOn(sessions: Session[], date: string): Session[] {
  return sessions.filter((s) => s.date === date);
}

/** Replace the entry for a date, or insert it in date order. */
export function upsertWeighIn(list: WeighIn[], entry: WeighIn): WeighIn[] {
  const rest = list.filter((w) => w.date !== entry.date);
  return [...rest, entry].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The session a date means when only one can be meant: the one still open,
 * since that is the one to carry on with, else the last one that day.
 */
export function sessionFor(sessions: Session[], date: string): Session | undefined {
  const on = sessionsOn(sessions, date);
  return on.find((s) => !s.completedAt) ?? on[on.length - 1];
}
