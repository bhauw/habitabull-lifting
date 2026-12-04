"use client";

import { useEffect, useRef, useState } from "react";
import Stepper from "./Stepper";
import { Card, GoalBar, Pill } from "./ui";
import { lookupBarcode, validBarcode } from "@/lib/barcode";
import { parseTyped } from "@/lib/typed";
import {
  dayTotals,
  entryTotals,
  itemTotals,
  loggedSince,
  macrosAgree,
  proteinTarget,
  scaleItems,
  sumTotals,
  usuals,
  type FuelEntry,
  type FuelItem,
  type FuelSource,
} from "@/lib/fuel";

/**
 * Fuel on Profile: what you ate, measured against what lifting needs.
 *
 * Sits beside body weight and follows its rules. Off until turned on, and only
 * Profile can turn it on. The log stays on the phone and is never shown to the
 * crew; the one thing that leaves is what you ask it to read (a photo, or text
 * you typed), and every screen that sends something says so where you tap. Protein is the figure, because it
 * is the one that serves the training; calories are a quiet line underneath
 * and nothing here ever says "over". An empty day says nothing at all.
 *
 * Logging is a mode, not a place, like a workout: it covers the screen and
 * asks one thing at a time. Photo is the one action. Barcode and typing are
 * outlines beside it.
 */

type Step = "pick" | "photo" | "scan" | "review";

/*
  What turning Fuel on means, in the words on the switch. Exported so the
  tests can hold the copy to the truth: an earlier draft said the food log
  "never leaves your phone", which was not true of a meal photo, and the
  person deciding whether to turn this on is owed the accurate version.
*/
export const FUEL_PITCH =
  "Snap what you eat and see whether you got enough protein to recover. Nothing here counts against you, and there is no calorie target.";
export const FUEL_PRIVACY =
  "Your food log stays on this phone and is never shown to your crew. To read a meal, its photo, or a description you type that the phone can't work out itself, is sent to an AI model (OpenAI's GPT-4o, through NYU's ITP/IMA proxy). HabitaBull doesn't store it; the proxy and OpenAI handle it under their own policies. A barcode lookup sends only the number, to Open Food Facts.";
/** Said beside the button, at the moment something is about to be sent. */
export const SENDS_PHOTO = "Sends this photo and note to GPT-4o to read. The photo isn't saved.";
export const SENDS_TEXT =
  "Amounts like \"2 eggs, 150 g rice\" are worked out on your phone. Anything else is sent to GPT-4o to read.";

interface Draft {
  name: string;
  source: FuelSource;
  items: FuelItem[];
  question: string | null;
  /** Worked out on the phone from typed amounts; nothing was sent. */
  local?: boolean;
}

const r0 = (n: number) => Math.round(n);
const nowHM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * A random id for this install, sent with each read so the server can give
 * every phone its own allowance. Deliberately not the crew device id: that one
 * proves crew membership, and has no business travelling to another endpoint.
 */
function fuelClient(): string {
  const KEY = "habitabull.fuel.client";
  try {
    const have = window.localStorage.getItem(KEY);
    if (have && /^[0-9a-f]{32}$/.test(have)) return have;
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(KEY, id);
    return id;
  } catch {
    return "";
  }
}

type Read = { estimate: Omit<Draft, "source"> } | { why: "miss" | "busy" | "later" | "off" };

/**
 * Ask /api/fuel to read a meal. A refusal is told apart from a miss, because
 * "couldn't read that photo" is the wrong thing to say to somebody who was
 * stopped by a limit: they would retake a perfectly good photo.
 */
async function readMeal(body: { image?: string | null; note: string }): Promise<Read> {
  try {
    const res = await fetch("/api/fuel", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Fuel-Client": fuelClient() },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 429) return { why: Number(data?.retryAfter) > 120 ? "later" : "busy" };
    // Only the route's own kill switch says "off"; any other 503 is a failure.
    if (res.status === 503 && data?.off === true) return { why: "off" };
    return data?.estimate ? { estimate: data.estimate } : { why: "miss" };
  } catch {
    return { why: "miss" };
  }
}

/** What to say when a read didn't come back, by reason. `miss` is the caller's own line. */
const REFUSED: Record<"busy" | "later" | "off", string> = {
  busy: "That's a lot in a row. Give it a minute and try again.",
  later: "Reading meals has hit its limit for now. Barcodes and your usuals still work.",
  off: "Reading meals is switched off right now. Barcodes and your usuals still work.",
};

/** A reviewed draft becomes an entry at the moment it is logged. */
function makeEntry(d: Draft, date: string): FuelEntry {
  return { id: `f${Date.now()}`, date, at: nowHM(), name: d.name, source: d.source, items: d.items };
}

/**
 * Downscale on the phone so a 12 MP photo becomes ~200 KB before it leaves.
 * A very busy photo can still come out big, and the server refuses anything
 * over ~1 MB, so it steps down until it fits rather than failing on Read it.
 */
const MAX_SEND = 1_350_000;
async function toDataUrl(file: File): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(file);
    for (const [max, q] of [[1280, 0.82], [1024, 0.72], [800, 0.65]] as const) {
      const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * s);
      c.height = Math.round(bmp.height * s);
      c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", q);
      if (url.startsWith("data:image/jpeg") && url.length <= MAX_SEND) return url;
    }
    return null;
  } catch {
    return null;
  }
}

export default function Fuel({
  on,
  entries,
  today,
  latestLb,
  onTurnOn,
  onSave,
  onRemove,
}: {
  on: boolean;
  entries: FuelEntry[];
  today: string;
  latestLb?: number;
  onTurnOn: () => void;
  onSave: (e: FuelEntry) => void;
  onRemove: (id: string) => void;
}) {
  const [mode, setMode] = useState<Step | null>(null);
  const todays = entries.filter((e) => e.date === today);
  const t = dayTotals(entries, today);
  const target = proteinTarget(latestLb);

  return (
    <section className="mt-8">
      <div className="flex items-center justify-between gap-4">
        <p className="label text-dim">Fuel</p>
        {on && (
          <button type="button" onClick={() => setMode("pick")} className="head tap text-body text-cyan transition-opacity hover:opacity-70">
            Log food
          </button>
        )}
      </div>

      <Card className="mt-3 p-[18px]">
        {!on ? (
          <>
            <p className="text-body text-dim">{FUEL_PITCH}</p>
            <p className="mt-3 text-caption text-dim">{FUEL_PRIVACY}</p>
            <div className="mt-4">
              <Pill size="sm" variant="ghost" onClick={onTurnOn}>
                Turn on Fuel
              </Pill>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="tabular statement text-figure text-fg">{r0(t.protein)}</span>
              <span className="text-body text-dim">g protein today</span>
            </div>
            {target && (
              <div className="mt-3">
                <GoalBar
                  percent={(t.protein / target) * 100}
                  caption={`Enough to recover is about ${target} g`}
                  trailing={t.protein >= target ? "Fed" : `${r0(target - t.protein)} g to go`}
                />
              </div>
            )}
            <p className="mt-3 text-caption text-dim tabular">
              {r0(t.kcal).toLocaleString()} kcal · {r0(t.carbs)} g carbs · {r0(t.fat)} g fat
            </p>
            {todays.length > 0 && (
              <ul className="mt-4 border-t border-line">
                {todays.map((e) => (
                  <EntryRow key={e.id} entry={e} onRemove={() => onRemove(e.id)} />
                ))}
              </ul>
            )}
            {!target && (
              <p className="mt-3 text-caption text-dim">Add a weigh-in and Fuel will work out a protein number for you.</p>
            )}
          </>
        )}
      </Card>

      {mode && (
        <LogFood
          start={mode}
          entries={entries}
          onClose={() => setMode(null)}
          onSave={(d) => {
            onSave(makeEntry(d, today));
            setMode(null);
          }}
        />
      )}
    </section>
  );
}

/**
 * "Did you eat?" on the after-workout screen.
 *
 * Only ever drawn when Fuel is already on. This is not a way in: Profile is
 * the one place Fuel can be turned on, so somebody who never asked for food
 * logging never sees food on the screen where they just finished a workout.
 *
 * One tap is the point. Your usuals sit here as chips and a tap logs one
 * immediately, with Undo beside it, because the review screen is a step too
 * many for the protein shake you have after every session. Anything else
 * opens the same logging mode Profile uses. "Not yet" closes the card for
 * this screen and nothing remembers that you said it.
 *
 * It is plain interface copy, never the bull. He does not talk about food.
 */
export function FuelPrompt({
  entries,
  date,
  since,
  onSave,
  onRemove,
}: {
  entries: FuelEntry[];
  date: string;
  /** When the session ended ("HH:MM"), so the card counts only what came after. */
  since: string | null;
  onSave: (e: FuelEntry) => void;
  onRemove: (id: string) => void;
}) {
  const [logging, setLogging] = useState(false);
  const [closed, setClosed] = useState(false);
  // Entries logged from this card, newest last, so Undo takes back the right one.
  const [mine, setMine] = useState<string[]>([]);
  if (closed) return null;

  const after = loggedSince(entries, date, since);
  const protein = sumTotals(after.map(entryTotals)).protein;
  const quick = after.length === 0 ? usuals(entries, 3) : [];
  const last = [...mine].reverse().find((id) => after.some((e) => e.id === id));
  const lastName = last ? after.find((e) => e.id === last)?.name : undefined;

  function save(d: Draft) {
    const e = makeEntry(d, date);
    onSave(e);
    setMine((m) => [...m, e.id]);
    setLogging(false);
  }

  return (
    <section aria-label="Fuel" className="mt-2.5 rounded-2xl bg-card p-[18px]">
      <p className="label text-dim">Fuel</p>
      <div aria-live="polite">
        {after.length > 0 ? (
          <div className="mt-2 flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              {lastName && <p className="truncate text-emphasis text-fg">Logged {lastName}.</p>}
              <p className={lastName ? "text-caption text-dim" : "text-emphasis text-fg"}>
                <span className="tabular">{r0(protein)}</span> g protein since you finished.
              </p>
            </div>
            {last && (
              <button
                type="button"
                onClick={() => {
                  onRemove(last);
                  setMine((m) => m.filter((id) => id !== last));
                }}
                className="head tap shrink-0 text-caption text-dim transition-colors hover:text-fg"
              >
                Undo
              </button>
            )}
          </div>
        ) : (
          <p className="mt-2 text-emphasis text-fg">Did you eat?</p>
        )}
      </div>

      {quick.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {quick.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => save({ name: e.name, source: "again", items: e.items, question: null })}
              className="head h-10 max-w-full truncate rounded-full border border-line-strong px-4 text-caption text-cyan transition-colors duration-quick hover:bg-raise/60"
            >
              {e.name}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <Pill size="sm" variant="ghost" className="shrink-0" onClick={() => setLogging(true)}>
          {after.length > 0 ? "Log more" : quick.length > 0 ? "Something else" : "Yes, log it"}
        </Pill>
        {after.length === 0 && (
          <button
            type="button"
            onClick={() => setClosed(true)}
            className="head tap shrink-0 px-2 text-caption text-dim transition-colors hover:text-fg"
          >
            Not yet
          </button>
        )}
      </div>

      {logging && <LogFood start="pick" entries={entries} onClose={() => setLogging(false)} onSave={save} />}
    </section>
  );
}

function EntryRow({ entry, onRemove }: { entry: FuelEntry; onRemove: () => void }) {
  const t = entryTotals(entry);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <li className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="head truncate text-body text-fg">{entry.name}</p>
        <p className="tabular text-caption text-dim">
          {entry.at} · {r0(t.protein)} g protein · {r0(t.kcal)} kcal
        </p>
      </div>
      <button
        type="button"
        onClick={() => (armed ? onRemove() : setArmed(true))}
        className="head tap shrink-0 text-caption text-dim transition-colors hover:text-fg"
      >
        {armed ? "Remove?" : "Remove"}
      </button>
    </li>
  );
}

function LogFood({
  start,
  entries,
  onClose,
  onSave,
}: {
  start: Step;
  entries: FuelEntry[];
  onClose: () => void;
  onSave: (d: Draft) => void;
}) {
  const [step, setStep] = useState<Step>(start);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [portion, setPortion] = useState(1);

  function review(d: Draft) {
    setDraft(d);
    setPortion(1);
    setStep("review");
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Log food" className="veil fixed inset-0 z-40 overflow-y-auto bg-ground">
      <div className="mx-auto flex min-h-full w-full max-w-[430px] flex-col px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]" style={{ animation: "rise var(--duration-standard) var(--ease-out-quart) both" }}>
        <div className="flex items-center justify-between">
          <button type="button" onClick={step === "pick" || step === start ? onClose : () => setStep("pick")} className="head tap text-body text-cyan">
            {step === "pick" || step === start ? "Close" : "Back"}
          </button>
        </div>

        {step === "pick" && <Pick entries={entries} onPick={setStep} onAgain={(e) => review({ name: e.name, source: "again", items: e.items, question: null })} onTyped={review} />}
        {step === "photo" && <Photo onDone={review} />}
        {step === "scan" && <Scan onDone={review} onLabel={() => setStep("photo")} />}
        {step === "review" && draft && (
          <Review draft={draft} portion={portion} setPortion={setPortion} setDraft={setDraft} onSave={() => onSave({ ...draft, items: scaleItems(draft.items, portion) })} />
        )}
      </div>
    </div>
  );
}

function Pick({
  entries,
  onPick,
  onAgain,
  onTyped,
}: {
  entries: FuelEntry[];
  onPick: (s: Step) => void;
  onAgain: (e: FuelEntry) => void;
  onTyped: (d: Draft) => void;
}) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [miss, setMiss] = useState<string | null>(null);
  const recent = usuals(entries);

  async function readText() {
    setMiss(null);
    // Simple amounts never leave the phone. See lib/typed.ts.
    const here = parseTyped(text);
    if (here) {
      onTyped({ ...here, source: "typed", question: null, local: true });
      return;
    }
    setBusy(true);
    const r = await readMeal({ note: text.slice(0, 500) });
    setBusy(false);
    if ("estimate" in r) onTyped({ ...r.estimate, source: "typed" });
    else setMiss(r.why === "miss" ? "Couldn't work that out. Try naming each food with an amount." : REFUSED[r.why]);
  }

  return (
    <>
      <h1 className="statement mt-6 text-display text-fg">What did you eat?</h1>
      <p className="aside mt-2 text-emphasis text-cyan-soft">A photo is quickest. Say anything the photo can&apos;t show.</p>

      <div className="mt-8 flex flex-col gap-2.5">
        <Pill onClick={() => onPick("photo")}>Take a photo</Pill>
        <div className="flex gap-2.5">
          <Pill variant="ghost" className="flex-1" onClick={() => onPick("scan")}>
            Barcode
          </Pill>
          <Pill variant="ghost" className="flex-1" onClick={() => setTyping(true)}>
            Type it
          </Pill>
        </div>
      </div>

      {typing && (
        <Card className="mt-4 p-[18px]">
          <label htmlFor="fuel-text" className="label text-dim">
            What and how much
          </label>
          <textarea
            id="fuel-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="2 eggs, 2 slices of toast, a protein shake"
            maxLength={500}
            className="mt-2 min-h-24 w-full rounded-xl border border-line-strong bg-raise p-3 text-emphasis text-fg placeholder:text-dim"
          />
          <div className="mt-3">
            <Pill size="sm" variant="ghost" disabled={!text.trim() || busy} onClick={readText}>
              {busy ? "Reading…" : "Work it out"}
            </Pill>
          </div>
          <p className="mt-2 text-caption text-dim">{SENDS_TEXT}</p>
          {miss && <p className="mt-3 text-caption text-fault">{miss}</p>}
        </Card>
      )}

      {recent.length > 0 && (
        <>
          <p className="label mt-8 text-dim">Your usuals</p>
          <ul className="mt-3 flex flex-col gap-2">
            {recent.map((e) => {
              const t = entryTotals(e);
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => onAgain(e)} className="w-full rounded-2xl border border-line-strong bg-card px-4 py-3 text-left transition-colors duration-quick hover:bg-raise">
                    <span className="head block truncate text-body text-fg">{e.name}</span>
                    <span className="tabular text-caption text-dim">
                      {r0(t.protein)} g protein · {r0(t.kcal)} kcal
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

function Photo({ onDone }: { onDone: (d: Draft) => void }) {
  const [image, setImage] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [miss, setMiss] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.click();
  }, []);

  async function read() {
    setBusy(true);
    setMiss(null);
    const r = await readMeal({ image, note: note.slice(0, 500) });
    setBusy(false);
    if ("estimate" in r) onDone({ ...r.estimate, source: "photo" });
    else setMiss(r.why === "miss" ? "Couldn't read that photo. Add a few words about what it is and try again." : REFUSED[r.why]);
  }

  return (
    <>
      <h1 className="statement mt-6 text-display text-fg">{image ? "Anything it can't see?" : "Point it at your plate."}</h1>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const url = await toDataUrl(f);
          setImage(url);
          setMiss(url ? null : "Couldn't open that photo. Try taking it again.");
        }}
      />
      {image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="Your meal" className="mt-5 max-h-72 w-full rounded-2xl object-cover" />
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Where it's from, sizes, what you left. e.g. Church's, ate half the fries"
            maxLength={500}
            className="mt-4 min-h-20 w-full rounded-xl border border-line-strong bg-raise p-3 text-emphasis text-fg placeholder:text-dim"
          />
          {miss && <p className="mt-3 text-caption text-fault">{miss}</p>}
          <div className="mt-auto pt-6">
            <Pill disabled={busy} onClick={read}>
              {busy ? "Reading your plate…" : "Read it"}
            </Pill>
            <p className="mt-2 text-center text-caption text-dim">{SENDS_PHOTO}</p>
          </div>
        </>
      ) : (
        <div className="mt-auto pt-6">
          {miss && <p className="mb-3 text-caption text-fault">{miss}</p>}
          <Pill onClick={() => input.current?.click()}>Open the camera</Pill>
        </div>
      )}
    </>
  );
}

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

function Scan({ onDone, onLabel }: { onDone: (d: Draft) => void; onLabel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "looking" | "notfound">("idle");

  async function find(c: string) {
    if (!validBarcode(c)) return;
    setState("looking");
    const p = await lookupBarcode(c);
    if (p) onDone({ name: p.name, source: "barcode", items: [p.item], question: null });
    else setState("notfound");
  }

  useEffect(() => {
    const BD = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    if (!BD) return;
    let stream: MediaStream | null = null;
    let stop = false;
    const detector = new BD({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current || stop) return;
        video.current.srcObject = stream;
        await video.current.play();
        setLive(true);
        while (!stop) {
          const hits = await detector.detect(video.current).catch(() => []);
          const hit = hits.find((h) => validBarcode(h.rawValue));
          if (hit) {
            stop = true;
            setCode(hit.rawValue);
            find(hit.rawValue);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setLive(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <h1 className="statement mt-6 text-display text-fg">{live ? "Line up the barcode." : "Type the barcode."}</h1>
      {/* Most iPhones land here: Safari has no barcode scanner yet. */}
      <video ref={video} muted playsInline className={`mt-5 aspect-[4/3] w-full rounded-2xl bg-deep object-cover ${live ? "" : "hidden"}`} />
      {!live && <p className="aside mt-2 text-emphasis text-cyan-soft">The numbers under the bars. Or photograph the nutrition label instead.</p>}
      <input
        inputMode="numeric"
        autoComplete="off"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 13))}
        placeholder="0 64100 10810 5"
        aria-label="Barcode number"
        className="tabular mt-5 h-14 w-full rounded-xl border border-line-strong bg-raise px-4 text-emphasis text-fg placeholder:text-dim"
      />
      {code.length >= 8 && !validBarcode(code) && <p className="mt-2 text-caption text-dim">That number doesn&apos;t check out yet. Keep going or fix a digit.</p>}
      {state === "notfound" && (
        <p className="mt-3 text-caption text-fault">That product isn&apos;t in the food database. Photograph its nutrition label and it&apos;ll read that instead.</p>
      )}
      <div className="mt-auto flex flex-col gap-2.5 pt-6">
        <Pill disabled={!validBarcode(code) || state === "looking"} onClick={() => find(code)}>
          {state === "looking" ? "Looking it up…" : "Look it up"}
        </Pill>
        <Pill variant="ghost" onClick={onLabel}>
          Photograph the label
        </Pill>
      </div>
    </>
  );
}

const PORTIONS: [number, string][] = [
  [0.5, "Half"],
  [0.75, "Most"],
  [1, "All of it"],
  [1.5, "1½×"],
  [2, "2×"],
];

function Review({
  draft,
  portion,
  setPortion,
  setDraft,
  onSave,
}: {
  draft: Draft;
  portion: number;
  setPortion: (n: number) => void;
  setDraft: (d: Draft) => void;
  onSave: () => void;
}) {
  const t = sumTotals(scaleItems(draft.items, portion).map(itemTotals));
  const fromModel = draft.items.some((i) => i.basis === "model");
  const suspicious = draft.items.some((i) => !macrosAgree(i.per100));

  return (
    <>
      <p className="label mt-6 text-cyan">{draft.source === "barcode" ? "From the label" : draft.source === "again" ? "Your usual" : draft.local ? "From your amounts" : "Best guess"}</p>
      <h1 className="statement mt-2 text-display text-fg">{draft.name}</h1>

      <div className="mt-5 flex items-end justify-between gap-4 rounded-2xl bg-card p-[18px]">
        <div>
          <span className="tabular statement block text-hero text-fg">{r0(t.protein)}</span>
          <span className="text-body text-dim">g protein</span>
        </div>
        <p className="tabular pb-1 text-right text-caption text-dim">
          {r0(t.kcal)} kcal
          <br />
          {r0(t.carbs)} g carbs · {r0(t.fat)} g fat
        </p>
      </div>

      {draft.question && (
        <Card tone="raise" className="mt-4 p-4">
          <p className="aside text-emphasis text-fg">{draft.question}</p>
          <p className="mt-1 text-caption text-dim">Adjust the amounts below if the answer changes them.</p>
        </Card>
      )}

      <p className="label mt-6 text-dim">How much did you eat?</p>
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
        {PORTIONS.map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={portion === v}
            onClick={() => setPortion(v)}
            className={`head h-10 shrink-0 rounded-full border px-4 text-caption transition-colors duration-quick ${portion === v ? "border-cyan bg-cyan text-ground" : "border-line-strong text-cyan"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <p className="label mt-6 text-dim">Each thing on the plate</p>
      <ul className="mt-3 flex flex-col gap-3">
        {draft.items.map((it, i) => (
          <li key={i} className="rounded-2xl bg-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="head truncate text-body text-fg">{it.name}</span>
              <span className="tabular shrink-0 text-caption text-dim">{r0(itemTotals(it).protein)} g protein</span>
            </div>
            <div className="mt-3">
              <Stepper
                label="Grams eaten"
                value={it.grams}
                step={it.grams >= 150 ? 25 : 10}
                min={0}
                max={2000}
                suffix="g"
                onChange={(g) => setDraft({ ...draft, items: draft.items.map((x, j) => (j === i ? { ...x, grams: g } : x)) })}
              />
            </div>
          </li>
        ))}
      </ul>

      {(fromModel || suspicious) && (
        <p className="mt-4 text-caption text-dim">
          {suspicious ? "One of these doesn't add up, so check the amounts. " : ""}
          {fromModel ? "Some of these are the model's numbers, not ours. Close enough to steer by." : ""}
        </p>
      )}

      <div className="mt-auto pt-6">
        <Pill onClick={onSave} disabled={t.kcal <= 0}>
          Log it
        </Pill>
      </div>
    </>
  );
}
