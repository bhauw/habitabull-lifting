"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pill } from "./ui";
import { streakWeeks } from "@/lib/engine";
import {
  isoDate,
  longestComebackGap,
  monthMatrix,
  sessionsInMonth,
  yearCounts,
} from "@/lib/calendar";
import { addPhoto, listPhotos, type PhotoMeta } from "@/lib/photos";
import { usePhotoUrl } from "@/lib/use-photo-url";
import { buildIcs, googleUrl } from "@/lib/ics";
import type { Profile, Routine, Session } from "@/lib/types";
import { count } from "@/lib/plural";

const DAY_HEADS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** One thumbnail. The hook owns its object URL and revokes it on unmount. */
function Thumb({
  photo,
  onOpen,
}: {
  photo: PhotoMeta;
  onOpen: (id: string) => void;
}) {
  const url = usePhotoUrl(photo.id);

  const label = new Date(photo.date + "T00:00:00").toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });

  return (
    <button
      type="button"
      onClick={() => onOpen(photo.id)}
      className="relative aspect-[3/4] w-[104px] shrink-0 overflow-hidden rounded-xl bg-raise"
      aria-label={`Open the photo from ${label}`}
    >
      {url ? (
        // Blobs from IndexedDB, so next/image would only get in the way.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : null}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ground/90 to-transparent px-2 pb-1.5 pt-5 text-left text-caption text-fg">
        {label}
      </span>
    </button>
  );
}

/**
 * The calendar the 2023 flow had and the first redesign pass dropped: month
 * view, streak, and progress photos in one place (deck p27, p36).
 *
 * The photos are the point. Cathy wants them, the flow had them, and the Miro
 * sticky asked for "compare pictures after each month". The comparison used to
 * live here as a second mode of the strip, one photo per month at 104px. It
 * now has a page of its own (ProgressPhotos), where the pair is big enough to
 * actually compare, so this card is the preview and the way in: the newest
 * photos, See all, and adding today's.
 */
export default function Calendar({
  profile,
  sessions,
  routines,
  onOpenDay,
  onOpenPhotos,
}: {
  profile: Profile;
  sessions: Session[];
  /** The weekly plan, so the calendar can dot the days you are due in the gym. */
  routines: Routine[];
  onOpenDay: (date: string) => void;
  /** The progress photos page, opened on one photo when a thumbnail was tapped. */
  onOpenPhotos: (id?: string) => void;
}) {
  const today = new Date();
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [view, setView] = useState<"month" | "year">("month");
  const [photos, setPhotos] = useState<PhotoMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Tapping a scheduled dot names the day type here rather than opening an
  // empty detail screen for a day that has not happened yet.
  const [peek, setPeek] = useState<{ iso: string; label: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Which day type is planned for each weekday, so a day you are due in the gym
  // can be dotted and named on tap.
  const schedule = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of routines) m.set(r.day, r.label);
    return m;
  }, [routines]);

  useEffect(() => {
    listPhotos().then(setPhotos);
  }, []);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const photoDates = useMemo(() => photos.map((p) => p.date), [photos]);
  const rows = useMemo(
    () => monthMatrix(year, month, sessions, photoDates, today),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [year, month, sessions, photoDates]
  );
  const weeks = streakWeeks(sessions);
  const longest = longestComebackGap(sessions);
  const thisMonth = sessionsInMonth(sessions, year, month);
  const counts = useMemo(() => yearCounts(sessions, year), [sessions, year]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setFailed(false);
    const meta = await addPhoto(isoDate(today), file);
    if (meta) setPhotos(await listPhotos());
    else setFailed(true);
    setBusy(false);
  }

  /*
    Which way through time the last move went, so the month can arrive from
    that side. Months run oldest-left, so stepping back brings the new month in
    from the left and stepping forward from the right — the grid moves the way
    the arrow you pressed points. Null for a jump rather than a step (picking a
    month out of the year view), where there is no direction to honour.
  */
  const [heading, setHeading] = useState<-1 | 1 | null>(null);
  const shift = (n: number) => {
    setHeading(n < 0 ? -1 : 1);
    setCursor(new Date(year, month + n, 1));
  };
  const arriving = heading === -1 ? "from-earlier" : heading === 1 ? "from-later" : "";

  /*
    Training days are the only thing a reminder actually needs. This used to
    also demand an explicit clock time, which hid the button from everyone who
    answered "whenever I can" — the people most likely to need a nudge. buildIcs
    has always handled a missing time by taking the hour from their chosen slot,
    or 18:00, so the gate was stricter than the thing it was gating.
  */
  const reminderReady = profile.trainingDays.length > 0;

  function saveReminder() {
    const ics = buildIcs(profile);
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "habitabull-training.ics";
    // Firefox ignores a click on an anchor that is not in the document, and a
    // silent no-op is the worst possible outcome for a button whose entire job
    // is to hand over a file.
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Revoking in the same tick can cancel the download on Safari.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <main className="mx-auto flex w-full max-w-[430px] flex-1 flex-col px-6 pb-10 pt-12">
      <div className="flex items-start justify-between gap-4">
        <p className="label text-cyan">Calendar</p>
      </div>

      <div className="mt-2 flex items-baseline justify-between gap-3">
        {/* 34px, not the usual 44: "September 2026" plus the toggle has to
            hold one line at 390px, and a wrapped month name reads as a bug. */}
        {/* Keyed and animated with the grid below it, so the name and the days
            it names arrive as one move rather than the title cutting while the
            grid slides. */}
        <h1
          key={view === "month" ? `${year}-${month}` : year}
          className={`statement min-w-0 text-display text-fg ${view === "month" ? arriving : ""}`}
        >
          {view === "month" ? MONTHS[month] : year}{" "}
          {view === "month" && <span className="text-dim">{year}</span>}
        </h1>
        <div className="flex shrink-0 rounded-full bg-card p-1" role="tablist">
          {(["month", "year"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`head h-11 rounded-full px-4 text-body capitalize transition-colors duration-quick ${
                view === v ? "bg-raise text-fg" : "text-dim hover:text-fg"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {view === "month" ? (
        <>
          <div className="mt-4 rounded-2xl bg-card p-[18px]">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => shift(-1)}
                aria-label="Previous month"
                className="head grid h-11 w-11 place-items-center rounded-full text-emphasis text-cyan transition-colors hover:bg-raise"
              >
                ←
              </button>
              <p className="text-body text-dim">
                {thisMonth} {thisMonth === 1 ? "session" : "sessions"}
              </p>
              <button
                type="button"
                onClick={() => shift(1)}
                aria-label="Next month"
                className="head grid h-11 w-11 place-items-center rounded-full text-emphasis text-cyan transition-colors hover:bg-raise"
              >
                →
              </button>
            </div>

            <div key={`${year}-${month}`} className={`mt-3 grid grid-cols-7 gap-y-1 ${arriving}`}>
              {DAY_HEADS.map((d, i) => (
                <div key={i} className="pb-1 text-center text-caption text-dim">
                  {d}
                </div>
              ))}
              {rows.flat().map((c, i) => {
                // A day you are due in the gym: its weekday is on the plan and
                // you have not already trained it. Named on tap, dotted here.
                const sched =
                  c.iso && !c.trained && (c.future || c.today)
                    ? schedule.get(new Date(c.iso + "T00:00:00").getDay())
                    : undefined;
                // A leading blank in the month grid is spacing, not a control.
                return c.iso === null ? (
                  <div key={`pad-${i}`} aria-hidden className="min-h-12" />
                ) : (
                <button
                  key={c.iso}
                  type="button"
                  onClick={() =>
                    sched ? setPeek({ iso: c.iso!, label: sched }) : (setPeek(null), onOpenDay(c.iso!))
                  }
                  aria-label={`${c.day} ${MONTHS[month]}${
                    c.trained ? ", trained" : sched ? `, ${sched} planned` : ""
                  }`}
                  className="flex min-h-12 flex-col items-center justify-center py-0.5"
                >
                  <span
                    className={`grid h-9 w-9 place-items-center rounded-full text-body ${
                      /*
                        A day still to come used to be `dim` at half opacity,
                        which measures 2.6:1 on this card and is a plain 1.4.3
                        failure on a date somebody has to read and can tap.

                        There is no fix by dimming. `dim` is 6.17:1 here, and
                        the darkest text that still clears 4.5:1 on every
                        surface the token lands on is #9099a6 against dim's
                        #9aa3ae: a step you cannot see. This palette has no
                        room below `dim`, so de-emphasis here cannot be a
                        colour.

                        It does not need to be. Today already carries the cyan
                        ring, and a ring in a month grid is exactly the thing
                        that separates behind from ahead. Both untrained
                        states now read the same quiet `dim`, which is also
                        what this product argues for: a day she missed and a
                        day that has not arrived are both an absence, and
                        neither is a mark against her.
                      */
                      c.trained
                        ? "bg-done text-ground"
                        : c.comeback
                          ? "bg-cyan text-ground"
                          : c.today
                            ? "text-fg ring-2 ring-cyan"
                            : "text-dim"
                    }`}
                  >
                    {c.day ?? ""}
                  </span>
                  <span
                    aria-hidden
                    className={`mt-0.5 h-1 w-1 rounded-full ${
                      sched ? "bg-action" : c.hasPhoto ? "bg-cyan" : "bg-transparent"
                    }`}
                  />
                </button>
                );
              })}
            </div>

            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-caption text-dim">
              <li className="flex items-center gap-2">
                <span aria-hidden className="h-3 w-3 rounded-full bg-done" /> Trained
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden className="h-3 w-3 rounded-full bg-cyan" /> Came back
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-cyan" /> Photo
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-action" /> Gym day
              </li>
            </ul>

            {peek && (
              <p className="mt-3 text-body">
                <span className="text-dim">
                  {new Date(peek.iso + "T00:00:00").toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "short",
                    day: "numeric",
                  })}{" "}
                  ·{" "}
                </span>
                <span className="text-action">{peek.label}</span>
              </p>
            )}
          </div>

          {/*
            The Figma card reads "6 day streak · You're on fire". Weeks, not
            days, per the sobriety-app model — and no hype line, which PRODUCT.md
            rules out by name. The line underneath it was already right.
          */}
          <div className="mt-2.5 rounded-2xl bg-card p-[18px]">
            <p className="statement text-display text-fg">
              {weeks} {weeks === 1 ? "week" : "weeks"} running
            </p>
            <p className="mt-1.5 text-body text-dim">
              {longest > 0
                ? `Longest gap you have come back from: ${count(longest, "day")}. A streak is a nice-to-have, not the score.`
                : "A streak is a nice-to-have, not the score."}
            </p>
          </div>
        </>
      ) : (
        <div className="mt-4 rounded-2xl bg-card p-[18px]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCursor(new Date(year - 1, month, 1))}
              aria-label="Previous year"
              className="head grid h-11 w-11 place-items-center rounded-full text-emphasis text-cyan transition-colors hover:bg-raise"
            >
              ←
            </button>
            <p className="text-body text-dim">
              {count(counts.reduce((a, b) => a + b, 0), "session")} in {year}
            </p>
            <button
              type="button"
              onClick={() => setCursor(new Date(year + 1, month, 1))}
              aria-label="Next year"
              className="head grid h-11 w-11 place-items-center rounded-full text-emphasis text-cyan transition-colors hover:bg-raise"
            >
              →
            </button>
          </div>
          <ul className="mt-3 grid grid-cols-3 gap-2">
            {counts.map((n, m) => (
              <li key={m}>
                <button
                  type="button"
                  onClick={() => {
                    setHeading(null);
                    setCursor(new Date(year, m, 1));
                    setView("month");
                  }}
                  className={`w-full rounded-xl p-3 text-left transition-colors duration-quick ${
                    n > 0 ? "bg-raise hover:bg-line" : "bg-ground hover:bg-raise/60"
                  }`}
                >
                  <span className="block text-caption text-dim">{MONTHS[m].slice(0, 3)}</span>
                  <span
                    // A month with nothing in it shows a quiet zero, not an
                    // unreadable one: /50 measured 2.6:1. `dim` on this
                    // button's ground is 6.95:1 and still recedes from the
                    // `fg` of a month she trained in.
                    className={`tabular statement block text-title ${n > 0 ? "text-fg" : "text-dim"}`}
                  >
                    {n}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="mt-2.5 rounded-2xl bg-card p-[18px]">
        <div className="flex items-baseline justify-between gap-3">
          <p className="label text-dim">Progress photos</p>
          {/* Always a way in, so the page's own empty state is reachable too. */}
          <button
            type="button"
            onClick={() => onOpenPhotos()}
            className="head tap shrink-0 text-body text-cyan transition-opacity hover:opacity-70"
          >
            {photos.length > 0 ? "See all" : "Open"}
          </button>
        </div>

        {/*
          A thumbnail opens the page on that photo rather than a lightbox over
          the calendar. One tap still shows the photo she pressed; closing it
          leaves her among the rest of them, which is where a photo is worth
          looking at, and Back brings her here.
        */}
        {photos.length > 0 ? (
          <div className="-mx-[18px] mt-3 flex gap-2 overflow-x-auto px-[18px] pb-1">
            {photos.map((p) => (
              <Thumb key={p.id} photo={p} onOpen={onOpenPhotos} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-body text-dim">
            Nothing yet. One photo a month is enough to see the thing that daily
            mirrors hide.
          </p>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onPick}
          aria-hidden
          tabIndex={-1}
        />
        <div className="mt-3">
          <Pill variant="ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? "Saving…" : "Add today's photo"}
          </Pill>
        </div>
        {failed && (
          <p className="mt-2 text-body text-dim">
            Could not save that one. Private browsing blocks photo storage.
          </p>
        )}
      </section>

      {/*
        Habit principle 5, "repeat consistently". A web app cannot honestly
        schedule a local notification — Notification Triggers never shipped and
        Web Push needs a server — so the reminder goes where reminders actually
        fire. A calendar event works offline, on every platform, and outlives
        the app being deleted.
      */}
      <section className="mt-2.5 rounded-2xl bg-card p-[18px]">
        <p className="label text-dim">Reminders</p>
        {reminderReady ? (
          <>
            <p className="mt-2 text-emphasis leading-snug text-fg">
              Put your training days in the calendar you already look at, with a
              nudge fifteen minutes before.
            </p>
            <p className="mt-1.5 text-body leading-snug text-dim">
              {profile.trainingMinute === undefined && (profile.anchors?.length ?? 0) === 0
                ? "You said whenever you can, so it lands at six and you can drag it."
                : "It repeats weekly, and you can move it whenever you like."}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {/*
                Google first because it is what most people actually open, and
                a link beats a downloaded file on a phone. The file stays for
                Apple Calendar, Outlook, and anyone who wants it to keep working
                after this app is gone.
              */}
              {/*
                Two doors to the same event, weighted the same. Which one is
                right depends on the phone in your hand, not on what the app
                would prefer — and this screen is for looking at, so it does
                not get a loud action.
              */}
              <Pill variant="ghost" href={googleUrl(profile) ?? undefined}>
                Add to Google Calendar
              </Pill>
              <Pill variant="ghost" onClick={saveReminder}>
                Download for Apple or Outlook
              </Pill>
            </div>
          </>
        ) : (
          <p className="mt-2 text-body text-dim">
            Pick your training days in setup and this becomes a calendar reminder.
          </p>
        )}
      </section>
    </main>
  );
}
