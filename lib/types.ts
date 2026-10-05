import type { Anchor } from "./schedule";
import type { TemplateId } from "./templates";

export type Level = "new" | "returning" | "experienced";
export type RestPref = "short" | "standard" | "long";
export type Equipment = "barbell" | "dumbbell" | "machine" | "bodyweight" | "kettlebell";
export type Muscle = "quads" | "hamstrings" | "glutes" | "calves" | "chest" | "back" | "shoulders" | "arms" | "core";

export interface Exercise {
  id: string;
  name: string;
  equipment: Equipment;
  primary: Muscle;
  /** smallest sensible weight jump, in lb */
  increment: number;
  /** compound lifts progress slower but carry the session */
  compound: boolean;
  /**
   * Lifts that are trained heavy and low by convention. A novice deadlifting
   * for ten is the clearest sign nobody looked at the programme.
   */
  heavy?: boolean;
  /**
   * Reps are seconds. True for planks and holds, false for a weighted crunch —
   * which is why this is a property of the lift and not of the muscle. Core
   * used to mean "30 seconds" everywhere, and that was fine only while the
   * single core lift was a plank.
   */
  hold?: boolean;
  /** Time-based cardio: one set, logged in minutes, no weight. */
  cardio?: boolean;
  /** A cardio machine whose incline you can set. Logs an incline %% too. */
  incline?: boolean;
  cue: string;
  /** How to do it, in order. Shown on the exercise screen. */
  steps: string[];
  /** What goes wrong most often. Named plainly, never scolding. */
  mistakes: string[];
}

export interface TargetSet {
  weight: number;
  reps: number;
}

export interface PlannedExercise {
  exerciseId: string;
  sets: number;
  reps: number;
  weight: number;
}

export interface Routine {
  /** 0 = Sunday, matching Date.getDay() */
  day: number;
  label: string;
  /** Which named day this is. Absent on plans made before day types existed. */
  template?: TemplateId;
  exercises: PlannedExercise[];
  /**
   * The saved workout this day is, if it is one.
   *
   * Set when she puts a saved workout on a day and when she saves a day as a
   * workout, and it is what makes the two stay the same thing afterwards:
   * adding a lift to Tuesday updates the workout Tuesday is, instead of
   * leaving her with a "Leg day" in her list that is missing the lift she
   * added to her leg day. Cleared when the day becomes a different type,
   * because at that point it is not that workout any more.
   */
  workoutId?: string;
}

/**
 * A workout of her own, saved by name so it can be put on another day.
 *
 * `dayLibrary` beside it does a different job and both are needed: that one is
 * automatic and keyed by day *type*, so pressing "Leg day" brings back the leg
 * day she shaped. It holds exactly one of each type, has no name, and she
 * cannot see it. This one she named, on purpose, and there can be four of them
 * — the whole point is choosing which of her own workouts Thursday gets.
 *
 * Weights are stored but barely matter: `buildSession` progresses every load
 * from her logged history, so what a saved workout really carries is the
 * choice of lifts, in order, with their sets and reps.
 */
export interface SavedWorkout {
  id: string;
  /** What she called it. Free text — it becomes the day's label on screen. */
  name: string;
  exercises: PlannedExercise[];
  /** The day type it was shaped from, if it had one. Carried so a day it lands
      on still knows what kind of day it is. */
  template?: TemplateId;
  /** ISO timestamp. Newest first in the list, so a workout she just made is
      the one at the top. */
  createdAt: string;
}

export interface LoggedSet {
  weight: number;
  reps: number;
  done: boolean;
}

export interface LoggedExercise {
  exerciseId: string;
  sets: LoggedSet[];
}

/** Saved clock deadline, so backgrounding or reopening does not restart time. */
export interface SessionTimer {
  seconds: number;
  endsAt: number;
  exerciseId: string;
  weight: number;
  reps: number;
  mode?: "rest" | "work";
  label?: string;
}

export interface SessionCheckpoint {
  exerciseIndex: number;
  timer: SessionTimer | null;
}

export interface Session {
  /**
   * The session's own identity. A day can hold more than one workout, so the
   * date is not enough to tell them apart. Sessions saved before this existed
   * are given `s-<date>` when they load, which cannot collide because there
   * was only ever one per date.
   */
  id?: string;
  checkpoint?: SessionCheckpoint;
  /** ISO date, local, YYYY-MM-DD */
  date: string;
  label: string;
  exercises: LoggedExercise[];
  /** Set when logging opens, so the summary can state a real duration. */
  startedAt?: string;
  completedAt?: string;
  /**
   * Her own words about the session. The deck asked for it twice (p29, p30) and
   * Ryder keeps a journal "because he can write anything he wants" — so it is a
   * free field, never a mood picker or a set of tags.
   */
  note?: string;
  /**
   * This day was rebuilt to work around a constraint ("something hurts"). It is
   * a one-off for today, so finishing it must not write the reduced lineup back
   * over the saved plan the way a deliberately edited day does.
   */
  adapted?: boolean;
  /**
   * A workout with no plan behind it, built one lift at a time as it happened:
   * pick a lift, log its sets, pick the next. The whole session is the picker
   * and the set row, which is why it needs a flag rather than being inferred
   * from an empty exercise list — an empty list also means "every lift on
   * today's plan got ruled out", and those two want opposite screens.
   *
   * Exempt from carrying its lineup back onto a routine for the same reason
   * `adapted` is: improvising once on a Thursday is not a decision about what
   * Thursday is.
   */
  freestyle?: boolean;
}

/**
 * A dated body-weight entry.
 *
 * Deliberately not part of `Session`: weighing yourself is not training, and
 * tying the two together would mean a weigh-in on a rest day had nowhere to
 * live — which is most weigh-ins. `lb` matches the unit the rest of the app
 * logs in; there is no unit switch anywhere yet and adding one here alone
 * would be the only place in the product that asked.
 */
export interface WeighIn {
  /** ISO date, local, YYYY-MM-DD. One entry per day, last write wins. */
  date: string;
  lb: number;
}

export interface Profile {
  name: string;
  level: Level;
  /** day numbers, 0-6 */
  trainingDays: number[];
  equipment: Equipment[];
  /**
   * Why they train, in their own words. From the sobriety-app research (deck
   * p9): I Am Sober asks why someone wants to get sober, because self-determined
   * reasons hold people where imposed ones do not. It is quoted back on the days
   * they do not feel like it, and the app never rewrites it — improving on how
   * someone said their own reason is the fastest way to make it stop being
   * theirs.
   */
  motivation?: string;
  /**
   * Lifts she has starred. From the 2023 Miro board, which asked to "give
   * suggested exercises based on user's favorite exercises" and never got
   * built. A favourite is a preference, not a rule: it wins a coin toss when
   * two lifts train the same muscle, and never overrides the balance of a day.
   */
  favourites?: string[];
  /** Set once she has looked at the week and chosen. Until then the app is
      running on its own defaults and says so. */
  planChosen?: boolean;
  /** Whether the week is published for the crew to copy. Default on. */
  shareWeek?: boolean;
  /**
   * How the share switch on the after-workout screen was left last time, so
   * somebody who shares every session is not re-ticking the same box three
   * times a week. Default off, and unlike `shareWeek` this is a remembered
   * position rather than a permission: the switch is still on screen beside
   * the photo it governs, and nothing uploads without her passing it.
   */
  sharePhotos?: boolean;
  /**
   * When in the day she can train, as routine anchors rather than clock times.
   * Routine-anchored cues form habits faster than time-based ones and survive a
   * week that moves.
   *
   * A list, not one value, and an empty list is a real answer. Plenty of people
   * genuinely train whenever the day allows, and the research is clear that
   * rigid plans break when circumstances change — forcing a single slot on
   * someone whose week moves produces a plan they fail rather than a habit they
   * keep. `undefined` means not asked yet; `[]` means it varies.
   */
  anchors?: Anchor[];
  /**
   * Minutes from midnight. Only set when someone genuinely has a fixed slot and
   * chose one; otherwise the anchor supplies an hour for the calendar reminder.
   */
  trainingMinute?: number;
  /**
   * A Spotify playlist the user already has, launched when a workout starts.
   *
   * Stored as the bare playlist id rather than whichever of the four URL shapes
   * Spotify handed us, so the value is the same whether it was pasted from the
   * app, the web player, a share sheet or a `spotify:` URI.
   *
   * Optional and it stays optional: the app is fully usable with no music, no
   * account and no network, and starting a workout must never wait on any of
   * the three.
   */
  playlistId?: string;
  /** What to call it on screen. Free text — we cannot read their library. */
  playlistName?: string;
  /**
   * How long to rest between sets, in seconds. One number, every lift.
   *
   * It used to be a pace — short/standard/long — that multiplied a per-lift
   * base, so "Short: about a minute" meant 40s on a plank, 60s on a curl and
   * 80s on a squat. The reasoning was sound and the screen did not carry it:
   * the setting reads as choosing a duration, so a tester who chose one minute
   * and got 1:20 was right to call it a bug. The app has an opinion about the
   * default and no opinion at all once she has set it.
   */
  restSec?: number;
  /**
   * How she sets a weight on a barbell lift: the steppers, or by loading the
   * bar. Only ever offered where plates are a real thing — a dumbbell or a
   * machine has no bar to load, so those keep the steppers whatever this says.
   */
  weightInput?: "steppers" | "plates";
  /**
   * Whether barbell lifts offer the plate loader at all. Undefined until she
   * has answered, which the first barbell lift asks once. Read it through
   * `offersPlates`, which also counts somebody who already used the switch.
   */
  loadTheBar?: boolean;
  /** What her bar weighs. 45 unless she says otherwise. */
  barLb?: number;
  /**
   * Lifts filed under another kit that she does with a bar anyway: a Romanian
   * deadlift or a glute bridge with a barbell across the hips. Ids, each chosen
   * on its own lift, because the same lift with dumbbells is common too.
   */
  barLifts?: string[];
  /**
   * The old pace setting. Kept, never written, and read only when `restSec` is
   * absent: every device that installed before this stores one of these and
   * localStorage is the only copy there is. Deleting it would silently reset
   * those people to the default.
   */
  restPref?: RestPref;
  createdAt: string;
}

/**
 * One concrete, dated target — "Deadlift 200 lbs by May 1st", from the deck.
 * Optional and never asked for during setup: the research was clear that people
 * want to log a workout before they'll commit to a goal.
 */
export interface Goal {
  exerciseId: string;
  targetWeight: number;
  /** ISO date, YYYY-MM-DD */
  targetDate: string;
}

/**
 * A month's target, regenerated when the month turns. Replaces the 2023
 * leaderboard: something to be behind or ahead of that is not another person.
 */
export interface Challenge {
  /** YYYY-MM the target belongs to. */
  month: string;
  target: number;
}

export interface AppState {
  profile: Profile | null;
  routines: Routine[];
  sessions: Session[];
  goal: Goal | null;
  /** Set once the user has declined to set a goal, so we stop asking. */
  goalDismissed?: boolean;
  challenge?: Challenge;
  /** Dated body-weight entries, oldest first. */
  weighIns?: WeighIn[];
  /** Lifts somebody added that the library does not have. */
  customExercises?: Exercise[];
  /**
   * The user's own version of each named day type, keyed by template id. Once
   * they shape a "Leg day", pressing Leg day again brings back theirs, not the
   * generated default. Full-body is deliberately excluded: it alternates.
   */
  dayLibrary?: Record<string, PlannedExercise[]>;
  /**
   * Workouts she saved and named herself, newest first. Separate from the week:
   * removing a day does not remove the workout that was on it, and saving one
   * is not an edit to the plan.
   */
  workouts?: SavedWorkout[];
}
