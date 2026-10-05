"use client";

import { useEffect, useRef, useState } from "react";
import Bull, { BULL } from "./Bull";
import CrewToday from "./CrewToday";
import PlaylistRow from "./PlaylistRow";
import { Card, GoalBar, Pill } from "./ui";
import { byId, nameOf } from "@/lib/exercises";
import { goalProgress, personalRecord, streakWeeks } from "@/lib/engine";
import type { Constraints } from "@/lib/constraints";
import { adjustedLine, readConstraints } from "@/lib/adjust";
import { greetingMood, line } from "@/lib/voice";
import { anchorLabel, anchorOf, nextTrainingDay, observedAnchor, primaryAnchor } from "@/lib/schedule";
import type { CrewDay } from "@/lib/cloud";
import type { Goal, Profile, Routine, Session } from "@/lib/types";
import { startedAgo, unfinishedSessions } from "@/lib/session-memory";
import { previewExercise } from "@/lib/plan";
import { count } from "@/lib/plural";
import { weekStrip } from "@/lib/calendar";
import { attended } from "@/lib/attendance";


/**
 * The opening screen. It is a logging screen, not a dashboard — the single
 * largest control on it starts a workout, because the research found people
 * want to log before they will set anything up.
 *
 * The mascot earns his place here rather than decorating it: beside her reason
 * on a training day, on the first run when there is no plan yet, and on a rest
 * day, where "not today, and that is fine" is the sentence this whole product
 * is arguing for. He is still absent from the ordinary mid-week home screen
 * with a plan already on it, because there he would be decoration.
 */
export default function Today({
  profile,
  routine,
  sessions,
  today,
  onStart,
  onResume,
  onQuick,
  onPickWorkout,
  onConstraints,
  onExercise,
  onProfile,
  onSetUpWeek,
  onEditRoutine,
  goal,
  onGoal,
  onOpenDay,
  crewPreview,
  adjusted,
}: {
  profile: Profile;
  routine: Routine | null;
  sessions: Session[];
  today: string;
  onStart: () => void;
  onResume?: (date: string) => void;
  /**
   * Start a workout with no plan behind it, logged one lift at a time. Optional
   * so the frame gallery and the tests can render this screen without it.
   */
  onQuick?: () => void;
  /**
   * Choose what to train instead of the plan, or on a day without one. On a
   * rest day it is "Train anyway". On a day with a plan it is the Change
   * beside the date line, which opens the same list with the plan first in
   * it. Optional for the same reason `onQuick` is.
   */
  onPickWorkout?: () => void;
  onConstraints: (c: Constraints) => void;
  onExercise: (id: string) => void;
  onProfile: (p: Profile) => void;
  onSetUpWeek: () => void;
  /**
   * Open the routine editor. With a weekday, it opens on that day — which is
   * what the link beside today's lifts means, and what it did not do: it
   * landed on the first day of the week, so answering "change today" started
   * with finding today.
   */
  onEditRoutine: (day?: number) => void;
  goal: Goal | null;
  onGoal: () => void;
  onOpenDay: (date: string) => void;
  /** Passed straight through to the crew line, for /frames. */
  crewPreview?: CrewDay;
  /**
   * What a rebuild asked for from the list understood. The list hands it to
   * the page, the page comes back here, and this is where she reads it.
   */
  adjusted?: string;
}) {
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [understood, setUnderstood] = useState("");
  const [open, setOpen] = useState(false);
  const [editingWhy, setEditingWhy] = useState(false);
  const [whyDraft, setWhyDraft] = useState(profile.motivation ?? "");

  /*
    Days she went (`attended`), finished or not. Today's own session joins once
    it is finished: until then it is still open, this screen is still offering
    to carry on with it, and a comeback stays a comeback while she is in it.
    The week strip is the exception on purpose, and lights today from the
    first logged set, because it is the week as it stands.
  */
  const done = sessions.filter((s) => attended(s) && (s.date < today || s.completedAt));
  const last = done.map((s) => s.date).sort().at(-1);
  const mood = greetingMood(last, today);
  /*
    A day can hold more than one workout now. What this screen says about
    today follows the one in progress when there is one, and otherwise counts
    every workout she finished today.
  */
  const openToday = sessions.find((s) => s.date === today && !s.completedAt);
  const doneToday = sessions.filter((s) => s.date === today && s.completedAt);
  const alreadyLogged = !openToday && doneToday.length > 0;
  /*
    `alreadyLogged` is finished today, which is narrower than went today. Only
    Finish writes `completedAt`. End keeps every set and leaves the session
    open, so a workout she stopped partway is not this: it is `started`, and
    the main button reads "Continue workout" for it.

    A finished day can still have sets on the card, because rebuilding it with
    "Something's different today" keeps it finished and adds the new lifts.
    That is `partway`, and it must not say "Logged" and "That is the whole job"
    over lifts nobody has touched. The way back in is to carry on, not to add.
  */
  const setsLeftToday = alreadyLogged
    ? (doneToday[doneToday.length - 1]?.exercises ?? []).reduce(
        (n, e) => n + e.sets.filter((x) => !x.done).length,
        0
      )
    : 0;
  const partway = alreadyLogged && setsLeftToday > 0;
  const weeks = streakWeeks(sessions);

  /*
    A quick workout is an alternative to today's plan, not a second copy of it.
    There is one session record per date, so once today has one — finished, or
    part way through — starting a fresh improvised session would be starting
    over the top of it. What the screen offers then is the session that already
    exists: "Continue workout", or "Add to today's session".
  */
  // A workout still open today. A finished one does not count: another can follow it.
  const started = Boolean(openToday);

  // The week as it actually stands. Shared with the rest-day arrival, which
  // draws the same seven days to make the opposite point.
  const week = weekStrip(sessions, profile.trainingDays, today);

  /*
    The read can be slow. If she has left Today by the time it answers (she
    started a workout meanwhile), applying the constraints would rebuild the
    plan under whatever she is now doing.
  */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function submitNote() {
    const text = note.trim();
    if (!text) return;
    setAsking(true);
    // The finally keeps the button from sticking on "asking" if a handler throws.
    try {
      const { constraints, offline } = await readConstraints(text);
      if (!alive.current) return;
      setUnderstood(adjustedLine(constraints, offline));
      onConstraints(constraints);
    } finally {
      setAsking(false);
      setNote("");
      setOpen(false);
    }
  }

  /**
   * The quote rises on the days it was written for and rests on the days it was
   * not: a training day she has not started yet, and any comeback. Not on every
   * launch — a line shown every time stops being read inside a week, and the
   * mid-set opens are exactly the ones that must stay fast. Rare is what keeps
   * it legible.
   */
  const raised = Boolean(profile.motivation) && (mood === "return" || (Boolean(routine) && !alreadyLogged));

  /**
   * Their own words, quoted back. This is the sobriety-app mechanism from the
   * deck (p9) and the reason the question is asked at all — an answer collected
   * once and never shown again is a form field, not a motivation feature.
   *
   * It moves. On an ordinary day it sits below the fold of the primary action,
   * quiet. After a gap it comes up above everything, because that is the day it
   * was written for. The model never touches the text either way.
   */
  const motivationCard = (
    <section className="rounded-2xl bg-card p-[18px]">
      {raised && (
        <div className="mb-3 flex justify-center">
          <Bull size={BULL.inline} />
        </div>
      )}
      <div className="flex items-baseline justify-between gap-3">
        <p className="label text-dim">You workout because</p>
        {profile.motivation && !editingWhy && (
          <button
            type="button"
            onClick={() => {
              setWhyDraft(profile.motivation ?? "");
              setEditingWhy(true);
            }}
            aria-label="Change why you work out"
            className="head tap shrink-0 text-body text-cyan transition-opacity hover:opacity-70"
          >
            Change
          </button>
        )}
      </div>
      {editingWhy ? (
        <div className="mt-2.5">
          <textarea
            value={whyDraft}
            onChange={(e) => setWhyDraft(e.target.value)}
            rows={3}
            maxLength={160}
            autoFocus
            aria-label="Why you work out"
            className="w-full resize-none rounded-xl bg-raise p-3.5 text-emphasis leading-snug text-fg focus:outline-none focus:ring-2 focus:ring-cyan"
          />
          <div className="mt-2.5 flex gap-2">
            <Pill
              size="sm"
              className="h-12 flex-1"
              onClick={() => {
                onProfile({ ...profile, motivation: whyDraft.trim() || undefined });
                setEditingWhy(false);
              }}
            >
              Save
            </Pill>
            <button
              type="button"
              onClick={() => setEditingWhy(false)}
              className="head h-12 shrink-0 px-4 text-body text-dim transition-colors hover:text-fg"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : profile.motivation ? (
        <blockquote className="statement mt-2 text-title leading-tight text-fg">
          &ldquo;{profile.motivation}&rdquo;
        </blockquote>
      ) : (
        /*
          Skipped at onboarding, and until now that left this screen with
          nothing personal on it at all — no reason and, before a first
          workout, no goal either. The way back was only ever the Change
          button on a card that did not render.

          It teaches what the card becomes rather than apologising for being
          empty, and it stays an invitation: the deck's whole point (p9,
          I Am Sober) is that the reason has to be hers, and a required field
          is the fastest way to get an answer nobody meant.
        */
        <>
          <p className="mt-2 text-emphasis leading-snug text-dim">
            One line, in your words. It comes back on the days you would rather not.
          </p>
          <button
            type="button"
            onClick={() => {
              setWhyDraft("");
              setEditingWhy(true);
            }}
            className="head tap mt-2.5 text-body text-cyan transition-opacity hover:opacity-70"
          >
            Write your reason
          </button>
        </>
      )}
      {mood === "return" && profile.motivation && !editingWhy && (
        <p className="mt-2.5 text-body text-dim">Still true. The gap does not undo it.</p>
      )}
    </section>
  );

  // What today came to, once it is finished.
  const todayLifts = doneToday.flatMap((s) => s.exercises);
  const loggedSets = todayLifts.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
  const loggedVolume =
    todayLifts.reduce(
      (n, e) => n + e.sets.filter((x) => x.done).reduce((v, x) => v + x.weight * x.reps, 0),
      0
    ) ?? 0;

  /**
   * Only when there is a real pattern and it disagrees with what she chose.
   * Silence is the right output most of the time.
   */
  /**
   * A generated plan is a proposal, not a fact.
   *
   * Onboarding builds a full-body week so nobody has to configure anything,
   * and that part is right — but showing it under "Today's lifts" as though it
   * were chosen presented "Hip Thrust 20 lb" to someone who had never asked
   * for a hip thrust. Interview finding six is that people reject generic
   * routines, and a list you did not pick is exactly that.
   *
   * So the plan is not shown until it is hers. The proposal is one tap away
   * and full body is already selected there, so agreeing costs a tap and
   * changing it costs the same tap.
   */
  /*
    Deliberately not gated on there being a routine for today. `placeDays`
    spreads three sessions across the week, so somebody who signs up on a
    Thursday was landing on "Rest day / Train anyway" as the very first thing
    the app ever said to them — told to rest before they had done anything.
    Whether today happens to be a scheduled day is a fact about a schedule
    nobody has agreed to yet.

    And "Build your workout" goes to the day picker, not the day-type editor.
    It used to open the editor with Monday, Thursday and Saturday already
    chosen by placeDays and no way to change them — the app had made the
    schedule and was calling it building. Choosing when you can train comes
    before choosing what each day is.
  */
  const unchosen = !profile.planChosen && sessions.length === 0;

  const seen = observedAnchor(sessions);
  const stated = profile.anchors;
  const drift = seen && stated && stated.length > 0 && !stated.includes(seen.anchor) ? seen : null;

  /**
   * Habit principle 4 (deck p12) does not say "have a goal" — it says the goal
   * is "displayed when the app is opened". It was living on Progress, one tap
   * away, which is one tap too many for something whose whole job is to be seen
   * without being looked for.
   */
  const goalCard = goal ? (
    <section className="rounded-2xl bg-card p-[18px]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="label text-dim">Your goal</p>
        <button
          type="button"
          onClick={onGoal}
          aria-label="Change your goal"
          className="head tap shrink-0 text-body text-cyan transition-opacity hover:opacity-70"
        >
          Change
        </button>
      </div>
      <p className="statement mt-2 text-title leading-tight text-fg">
        {nameOf(goal.exerciseId)} {goal.targetWeight} lb by{" "}
        {new Date(goal.targetDate + "T00:00:00").toLocaleDateString(undefined, {
          month: "long",
          day: "numeric",
        })}
      </p>
      <div className="mt-4">
        <GoalBar
          percent={goalProgress(sessions, goal)}
          caption={
            personalRecord(sessions, goal.exerciseId) > 0
              ? `${personalRecord(sessions, goal.exerciseId)} lb now`
              : "Nothing logged on this lift yet"
          }
          trailing={`${Math.round(goalProgress(sessions, goal))}% achieved`}
        />
      </div>
    </section>
  ) : null;

  // Shared with the arrival beat, so both name the same day the same way.
  const nextDayLabel = nextTrainingDay(profile.trainingDays, today) ?? "soon";

  // Only when there is a session to describe — on a rest day the headline
  // already says it, and repeating it under itself reads like a bug.
  const kit = [...new Set(profile.equipment)];
  // The hour they committed to, stated back. Habit principle 2 only does its
  // work if the intention is visible on the day, not filed away at signup.
  const when = anchorLabel(profile.anchors);

  // "5 lifts" under a screen that says nothing is planned yet is the app
  // arguing with itself. Before the week is hers, the header states the
  // occasion and leaves the counting until there is something to count.
  const subtitle = unchosen
    ? null
    : routine
    ? [
        `${routine.exercises.length} ${routine.exercises.length === 1 ? "lift" : "lifts"}`,
        kit.length === 1 ? (kit[0] === "bodyweight" ? "just you" : `${kit[0]}s only`) : null,
        when && !alreadyLogged ? (profile.anchors?.length ? when : "whenever you can") : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  /*
    The day's own tempo, carried on from the arrival beat that hands off to
    this screen so the two read as one gesture rather than two features. A day
    with work ahead of it comes up briskly; a day without it settles, slower
    and from above. Direction and pace, no colour: see `.rise, .settle` in
    globals.css for why those are the two knobs.
  */
  /*
    A day with a name and nothing on it. Day types arrive blank now and are
    filled when she asks, so this is a real state rather than a corrupt one:
    Tuesday is Leg day, and which lifts is still an open question. Starting it
    would open a session with nothing in it, so the action is to go and answer
    that instead.
  */
  const toBuild = Boolean(routine && routine.exercises.length === 0);
  /*
    A planned day nobody has started. Start is the one button, and the way to
    anything else (another workout, or this one adjusted) is the Change beside
    the date, which opens the list with the plan first. It used to be two
    doors under Start with nearly the same name and different jobs. A day
    still to be built has no Start, so Change is its only way to the list, but
    its header stays the date: there is no plan yet to be "planned for today".
  */
  const changeable = Boolean(onPickWorkout && routine && !started && !alreadyLogged && !unchosen);
  const resting = !unchosen && !routine;
  const enter = resting ? "settle" : "rise";

  // Sequential by construction. Half of these blocks are conditional, and a
  // hand-typed step number leaves a hole in the sequence the moment one of
  // them is absent, which is a hitch you can see.
  let n = 0;
  const stage = () => ({ "--step": n++ }) as React.CSSProperties;

  return (
    <main
      style={{ "--stagger": resting ? "70ms" : "40ms" } as React.CSSProperties}
      className="mx-auto flex w-full max-w-[430px] flex-1 flex-col px-6 pb-10 pt-12"
    >
      <header className={`${enter} stage`} style={stage()}>
        <div className="flex items-start justify-between gap-4">
          <p className="label text-cyan">
            {changeable && !toBuild
              ? "Planned for today"
              : new Date(today + "T00:00:00")
                  .toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
                  .toUpperCase()}
            {weeks > 0 && ` · Week ${weeks}`}
          </p>
          {changeable && (
            <button
              type="button"
              onClick={onPickWorkout}
              aria-label="Change today's workout"
              className="head tap -mt-0.5 shrink-0 text-body text-cyan transition-opacity hover:opacity-70"
            >
              Change
            </button>
          )}
        </div>
        <h1 className="statement mt-2 text-figure text-fg">
          {unchosen
            ? "Your first workout"
            : routine
              ? routine.label
              : alreadyLogged
                ? "Logged"
                : "Rest day"}
        </h1>
        {subtitle && <p className="mt-1.5 text-emphasis text-dim">{subtitle}</p>}
      </header>

      {onResume && unfinishedSessions(sessions, today).map(session => (
        <section key={session.date} className="mt-4 rounded-2xl border border-line-strong p-[18px]">
          <p className="label text-dim">Unfinished · {session.date}</p>
          <p className="head mt-1 text-head text-fg">{session.label}</p>
          <p className="mt-1 text-body text-dim">Your logged sets are saved.</p>
          <button type="button" onClick={() => onResume(session.date)}
            className="head mt-2 min-h-11 text-body text-cyan">
            Resume workout from {startedAgo(session)}
          </button>
        </section>
      ))}

      {/*
        What she actually does, versus what she said she would. Stated
        intentions and real behaviour drift, and the honest move is to believe
        the behaviour — the timestamps were already there and nobody had to be
        asked twice. Offered, never applied silently: it is still her plan.
      */}
      {drift && (
        <button
          type="button"
          onClick={() =>
            onProfile({
              ...profile,
              // Added to what she said, not swapped for it — she may well train
              // in both, and the app has only seen one of them.
              anchors: [...(profile.anchors ?? []), drift.anchor],
              trainingMinute: anchorOf(drift.anchor).minute,
            })
          }
          style={stage()}
          className={`${enter} stage mt-6 w-full rounded-2xl border border-line-strong p-[18px] text-left transition-colors hover:bg-raise/50`}
        >
          <span className="label block text-cyan">Noticed</span>
          <span className="head mt-1.5 block text-head text-fg">
            You train in the {anchorOf(drift.anchor).label.toLowerCase()}, not {anchorLabel(profile.anchors) ?? "when you planned"}.
          </span>
          <span className="mt-0.5 block text-body text-dim">
            {drift.count} of your last {drift.total}. Make it the plan?
          </span>
        </button>
      )}

      {/*
        The schedule is offered after the first session, not at signup. Asking a
        beginner which days they will train before they have trained once asks
        for a commitment they have no basis to make.
      */}
      {done.length > 0 && profile.anchors === undefined && (
        <button
          type="button"
          onClick={onSetUpWeek}
          style={stage()}
          className={`${enter} stage mt-6 w-full rounded-2xl border border-line-strong p-[18px] text-left transition-colors hover:bg-raise/50`}
        >
          <span className="label block text-cyan">Now the useful bit</span>
          <span className="head mt-1.5 block text-head text-fg">Set up your week</span>
          <span className="mt-0.5 block text-body text-dim">
            You have done one. Pick the days you can actually keep.
          </span>
        </button>
      )}

      {/* After a gap, their reason goes above the action, not below it. */}
      {raised && motivationCard && (
        <div className={`${enter} stage mt-6`} style={stage()}>
          {motivationCard}
        </div>
      )}

      <div className={`${enter} stage mt-6 flex flex-col gap-2.5`} style={stage()}>
        {/*
          Once today is logged there is no orange action, and that is the point.
          The rule is one primary action per screen, not that a screen must
          always have one — inventing "Log another set" for someone who has
          already finished asks them to keep going when the app's whole argument
          is that turning up was the job. What is left is a quiet way back in.
        */}
        {alreadyLogged ? (
          <>
            <div className="rounded-2xl bg-card p-[18px]">
              <p className="label text-dim">Today</p>
              <p className="statement mt-1.5 text-title text-fg">
                {loggedSets} {loggedSets === 1 ? "set" : "sets"} done
                {loggedVolume > 0 && `, ${loggedVolume.toLocaleString()} lb moved`}
              </p>
              <p className="mt-1.5 text-body text-dim">
                {partway
                  ? `${count(setsLeftToday, "set")} still on the card, whenever you want them.`
                  : `That is the whole job. See you ${nextDayLabel}.`}
              </p>
            </div>
            <Pill variant={partway ? "primary" : "ghost"} onClick={onStart}>
              {partway ? "Continue workout" : "Add to today's session"}
            </Pill>
            {/*
              A second workout as its own record: a run after the morning's
              lifting, or an evening session, without it being folded into the
              first. Adding to today's session is still the button above.
            */}
            {onPickWorkout && !partway && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={onPickWorkout}
                  className="head tap text-body text-cyan transition-opacity hover:opacity-70"
                >
                  Start a different workout
                </button>
              </div>
            )}
          </>
        ) : (
          <Pill
            onClick={
              unchosen
                ? onSetUpWeek
                : toBuild && routine
                  ? () => onEditRoutine(routine.day)
                  : routine
                    ? onStart
                    : (onPickWorkout ?? onStart)
            }
          >
            {unchosen
              ? "Build your workout"
              : toBuild
                ? "Build today's workout"
                : routine
                  ? (started ? "Continue workout" : "Start workout")
                  : "Train anyway"}
          </Pill>
        )}
        {/* Under the action, because that is the thing it happens alongside. */}
        {!unchosen && <PlaylistRow profile={profile} onProfile={onProfile} />}
        {/*
          The day the plan has no useful opinion: a drop-in somewhere with
          different kit, a morning she already knows what she is doing, or a
          first session before anybody has agreed to a week — which is the
          finding this whole screen is built on, that people want to log a
          workout before they will set anything up.

          Quiet, and below the plan, because on most days the plan is the better
          answer and this is the door out of it rather than a rival to it.
        */}
        {onQuick && !started && (!onPickWorkout || unchosen) && (
          <Pill variant="ghost" onClick={onQuick}>
            Quick workout
          </Pill>
        )}
        {/*
          Explained only here, on the one screen where the words have nothing
          around them to make sense of: no plan yet, and no session ever.
        */}
        {onQuick && !started && unchosen && (
          <p className="text-body text-dim">
            No plan needed. Pick a lift, log it, pick the next one.
          </p>
        )}
        {open ? (
          <Card className="rise p-[18px]">
            <label htmlFor="note" className="label block text-dim">
              What&apos;s different today?
            </label>
            <textarea
              id="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              autoFocus
              /*
                Her own sentence, near enough. "Only dumbbells today, and my
                shoulder is tweaked" read as two clipped fragments; this reads
                as somebody explaining their day, which is what the field
                wants and what the parser handles best. It also names the
                commonest case out loud: the gym is not where you thought it
                would be today.
              */
              placeholder="I'm working from home, no machines, only dumbbells"
              className="mt-2.5 w-full resize-none rounded-xl bg-raise p-3.5 text-emphasis text-fg placeholder:text-dim focus:outline-none focus:ring-2 focus:ring-cyan"
            />
            <div className="mt-2.5 flex gap-2">
              <Pill
                size="sm"
                onClick={submitNote}
                disabled={asking || !note.trim()}
                className="h-12 flex-1"
              >
                {asking ? "Rebuilding…" : "Rebuild today"}
              </Pill>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="head h-12 shrink-0 px-4 text-body text-dim transition-colors hover:text-fg"
              >
                Cancel
              </button>
            </div>
          </Card>
        ) : (
          /*
            Nothing to swap before there is a plan to swap out of.

            A text link rather than a second ghost pill. Two identical pills
            stacked said these were two versions of the same decision, and they
            are not: a quick workout is another way to train today, and this is
            a correction to the way already on the screen. It belongs a step
            below, in the same quiet register as the music line it sits under.

            It used to say "Swap today's plan", which described neither half of
            what it does. Nothing is swapped: there is no other plan to put
            here, and the saved one is deliberately left alone. What it takes
            is a sentence about the day in front of her, a rack that is taken
            or a shoulder that hurts, and rebuilds this one session around it.
            So the button asks the question the sheet then asks in full, and
            somebody with nothing different about today has no reason to open
            it.
          */
          !unchosen && !changeable && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="tap mx-auto text-caption text-cyan transition-opacity hover:opacity-80"
            >
              Something&apos;s different today
            </button>
          )
        )}
        {(understood || adjusted) && <p className="text-body text-dim">{understood || adjusted}</p>}
      </div>

      <section className={`${enter} stage mt-8`} style={stage()}>
        <p className="label text-dim">This week</p>
        <ul className="mt-3 flex justify-between gap-1.5">
          {week.map((d) => (
            <li key={d.iso} className="flex flex-1 flex-col items-center gap-2">
              <span
                aria-hidden
                className={`grid h-10 w-10 place-items-center rounded-full border-2 transition-colors duration-standard ${
                  d.trained
                    ? "border-done bg-done"
                    : d.isToday
                      ? "border-cyan"
                      : d.planned && d.upcoming
                        ? "border-action"
                        : d.planned
                          ? "border-line"
                          : "border-raise"
                }`}
              />
              <span className={`text-caption ${d.isToday ? "text-fg" : "text-dim"}`}>
                {d.initial}
              </span>
            </li>
          ))}
        </ul>
        <p className="sr-only">
          {count(week.filter((d) => d.trained).length, "session")} logged this week.
        </p>
      </section>

      <div className={`${enter} stage`} style={stage()}>
        <CrewToday date={today} onOpen={() => onOpenDay(today)} preview={crewPreview} />
      </div>

      {!raised && motivationCard && (
        <div className={`${enter} stage mt-8`} style={stage()}>
          {motivationCard}
        </div>
      )}

      {goalCard && (
        <div className={`${enter} stage mt-2.5`} style={stage()}>
          {goalCard}
        </div>
      )}

      {unchosen ? (
        <section className={`${enter} stage mt-8`} style={stage()}>
          <p className="label text-dim">Today&apos;s lifts</p>
          <button
            type="button"
            onClick={onSetUpWeek}
            className="mt-3 block w-full rounded-2xl border border-line-strong p-[18px] text-center transition-colors hover:bg-raise/50"
          >
            <span className="mb-3 flex justify-center">
              <Bull size={BULL.companion} />
            </span>
            <span className="head block text-head text-fg">Nothing here yet</span>
            <span className="mt-1 block text-body leading-snug text-dim">
              Say which days you can train, then what each one is — leg day, push day,
              cardio, or full body, which is where most people should start. Or describe
              the week you want and the app will build it.
            </span>
            <span className="head mt-2.5 block text-body text-cyan">Build your workout →</span>
          </button>
        </section>
      ) : routine ? (
        <section className={`${enter} stage mt-8`} style={stage()}>
          {!profile.planChosen && (
            <button
              type="button"
              onClick={() => onEditRoutine()}
              className="mb-3 block w-full rounded-2xl border border-line-strong p-[18px] text-left transition-colors hover:bg-raise/50"
            >
              <span className="label block text-cyan">Before you start</span>
              <span className="head mt-1.5 block text-head text-fg">Name your days</span>
              <span className="mt-0.5 block text-body text-dim">
                Leg day, push day, cardio — or leave it full body, which is what the app picked.
              </span>
            </button>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <p className="label text-dim">Today&apos;s lifts</p>
            <button
              type="button"
              onClick={() => onEditRoutine(new Date(`${today}T00:00:00`).getDay())}
              className="head tap shrink-0 text-body text-cyan transition-opacity hover:opacity-70"
            >
              Edit
            </button>
          </div>
          {/*
            The lifts arriving in the order she will do them — the training
            day's counterpart to the week of dots a rest day draws. `--lead`
            puts them after the section they sit in has landed, so a row is
            never moving inside a parent that is still moving.
          */}
          <ul
            className="mt-3 flex flex-col gap-2"
            style={{ "--lead": "380ms", "--stagger": "45ms" } as React.CSSProperties}
          >
            {routine.exercises.length === 0 && (
              <li className="rounded-2xl bg-card p-[18px]">
                <p className="head text-emphasis text-fg">No lifts on this one yet.</p>
                <p className="mt-1 text-body leading-snug text-dim">
                  Pick them yourself, or have the app fill it in for you.
                </p>
              </li>
            )}
            {routine.exercises.map((e, i) => {
              const draftExercise = sessions.find(s => s.date === today && !s.completedAt)?.exercises[i];
              const t = previewExercise(e, sessions, profile.level, draftExercise);
              const { sets, reps } = t;
              const meta = byId(e.exerciseId);
              return (
                <li key={e.exerciseId} className={`${enter} stage`} style={{ "--step": i } as React.CSSProperties}>
                  <button
                    type="button"
                    onClick={() => onExercise(e.exerciseId)}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl bg-card px-[18px] py-4 text-left transition-colors duration-quick hover:bg-raise"
                  >
                    <span className="min-w-0">
                      <span className="head block truncate text-emphasis text-fg">
                        {nameOf(e.exerciseId)}
                      </span>
                      {t.weight > 0 && (
                        <span className="tabular statement block text-title text-fg">
                          {t.weight}{meta?.incline ? "% incline" : " lb"}
                        </span>
                      )}
                    </span>
                    <span className="tabular statement shrink-0 text-head text-cyan">
                      {meta?.cardio ? `${reps} min` : `${sets} × ${reps}${meta?.hold ? " sec" : ""}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        // He turns up where there is something to react to, and "not today,
        // and that is fine" is the sentence this whole product is arguing for.
        <div className={`${enter} stage`} style={stage()}>
          <Card className="mt-8 flex flex-col items-center p-[18px] text-center">
            <Bull size={BULL.companion} />
            <h2 className="head mt-3 text-emphasis text-fg">Nothing here.</h2>
            <p className="mt-1 text-body text-dim">
              {onPickWorkout
                ? "Rest is part of progress. If you want to train anyway, you pick the workout."
                : "Rest is part of progress. If you want to train anyway, pull up your next session."}
            </p>
          </Card>
        </div>
      )}

      <p className={`${enter} stage mt-auto pt-8 text-body text-dim`} style={stage()}>
        {/*
          `done` congratulates. Said to somebody who stopped after two sets it
          is the app celebrating something they know they did not do, which is
          the exact thing `stopped` exists for and was written about.
        */}
        {partway
          ? line("stopped", done.length)
          : alreadyLogged
            ? line("done", done.length)
          : routine
            ? line(mood, done.length)
            : line("rest", done.length)}
      </p>
    </main>
  );
}
