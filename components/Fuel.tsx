"use client";

import { useEffect, useRef, useState } from "react";
import Stepper from "./Stepper";
import { Card, GoalBar, Pill } from "./ui";
import { lookupBarcode, validBarcode } from "@/lib/barcode";
import {
  dayTotals,
  entryTotals,
  itemTotals,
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
 * Fuel on Progress: what you ate, measured against what lifting needs.
 *
 * Sits beside body weight and follows its rules. Off until turned on. Private
 * to the phone and never shown to the crew. Protein is the figure, because it
 * is the one that serves the training; calories are a quiet line underneath
 * and nothing here ever says "over". An empty day says nothing at all.
 *
 * Logging is a mode, not a place, like a workout: it covers the screen and
 * asks one thing at a time. Photo is the one action. Barcode and typing are
 * outlines beside it.
 */

type Step = "pick" | "photo" | "scan" | "review";

interface Draft {
  name: string;
  source: FuelSource;
  items: FuelItem[];
  question: string | null;
}

const r0 = (n: number) => Math.round(n);
const nowHM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Downscale on the phone so a 12 MP photo becomes ~200 KB before it leaves. */
async function toDataUrl(file: File, max = 1280): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82);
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
            <p className="text-body text-dim">
              Snap what you eat and see whether you got enough protein to recover. Nothing here counts against you,
              there is no calorie target unless you want one, and it never leaves your phone.
            </p>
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
            onSave({ id: `f${Date.now()}`, date: today, at: nowHM(), name: d.name, source: d.source, items: d.items });
            setMode(null);
          }}
        />
      )}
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
  const [miss, setMiss] = useState(false);
  const recent = usuals(entries);

  async function readText() {
    setBusy(true);
    setMiss(false);
    const res = await fetch("/api/fuel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: text }) })
      .then((r) => r.json())
      .catch(() => null);
    setBusy(false);
    if (res?.estimate) onTyped({ ...res.estimate, source: "typed" });
    else setMiss(true);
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
            placeholder="2 eggs, toast with butter, a protein shake"
            className="mt-2 min-h-24 w-full rounded-xl border border-line-strong bg-raise p-3 text-emphasis text-fg placeholder:text-dim"
          />
          <div className="mt-3">
            <Pill size="sm" variant="ghost" disabled={!text.trim() || busy} onClick={readText}>
              {busy ? "Reading…" : "Work it out"}
            </Pill>
          </div>
          {miss && <p className="mt-3 text-caption text-fault">Couldn&apos;t work that out. Try naming each food with an amount.</p>}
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
  const [miss, setMiss] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.click();
  }, []);

  async function read() {
    setBusy(true);
    setMiss(false);
    const res = await fetch("/api/fuel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, note }) })
      .then((r) => r.json())
      .catch(() => null);
    setBusy(false);
    if (res?.estimate) onDone({ ...res.estimate, source: "photo" });
    else setMiss(true);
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
          if (f) setImage(await toDataUrl(f));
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
            className="mt-4 min-h-20 w-full rounded-xl border border-line-strong bg-raise p-3 text-emphasis text-fg placeholder:text-dim"
          />
          {miss && <p className="mt-3 text-caption text-fault">Couldn&apos;t read that photo. Add a few words about what it is and try again.</p>}
          <div className="mt-auto pt-6">
            <Pill disabled={busy} onClick={read}>
              {busy ? "Reading your plate…" : "Read it"}
            </Pill>
          </div>
        </>
      ) : (
        <div className="mt-auto pt-6">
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
      <p className="label mt-6 text-cyan">{draft.source === "barcode" ? "From the label" : draft.source === "again" ? "Your usual" : "Best guess"}</p>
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
