import { matchFood } from "./foods";

/**
 * Fuel: what you ate, in service of what you lifted.
 *
 * This is the part of HabitaBull most at risk of turning it into the thing its
 * audience already quit. BodyWeight.tsx says it outright: a scale reading in the
 * middle of a workout is how a training app starts feeling like a diet app. So
 * Fuel follows the same rules the rest of the app does:
 *
 * - It is off until someone turns it on, and it stays on the phone.
 * - The number it cares about is protein, the one that serves the lifting.
 *   Calories are shown, never targeted, unless the person sets a number
 *   themselves. There is no "over", no red and no deficit.
 * - A day with nothing logged is an absence, not a failure, exactly like a
 *   missed workout.
 *
 * And the same rail the plan parser uses: a model may propose what is on the
 * plate and how much, but the numbers come from a reference table or a
 * product's own label wherever we have one. Everything a model returns is
 * validated here before it reaches the store.
 */

export type FuelSource = "photo" | "barcode" | "label" | "typed" | "again";

/** Nutrition per 100 g. The one unit everything is converted into. */
export interface Per100 {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FuelItem {
  name: string;
  /** Grams eaten. The only thing the person ever adjusts. */
  grams: number;
  per100: Per100;
  /** Where per100 came from, so a review screen can say how much to trust it. */
  basis: "table" | "label" | "model";
}

export interface FuelEntry {
  id: string;
  /** Local ISO date, same rule as sessions: an 11pm meal belongs to today. */
  date: string;
  /** Local HH:MM. */
  at: string;
  name: string;
  source: FuelSource;
  items: FuelItem[];
}

export interface Totals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

const ZERO: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

const finite = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null;

export function itemTotals(it: FuelItem): Totals {
  const f = it.grams / 100;
  return {
    kcal: it.per100.kcal * f,
    protein: it.per100.protein * f,
    carbs: it.per100.carbs * f,
    fat: it.per100.fat * f,
  };
}

export function sumTotals(list: Totals[]): Totals {
  return list.reduce(
    (a, t) => ({ kcal: a.kcal + t.kcal, protein: a.protein + t.protein, carbs: a.carbs + t.carbs, fat: a.fat + t.fat }),
    ZERO
  );
}

export function entryTotals(e: FuelEntry): Totals {
  return sumTotals(e.items.map(itemTotals));
}

export function dayTotals(entries: FuelEntry[], date: string): Totals {
  return sumTotals(entries.filter((e) => e.date === date).map(entryTotals));
}

/**
 * Protein for someone who lifts: 1.6 g per kg of body weight, the point past
 * which more stops adding muscle in the meta-analyses. Taken from the latest
 * weigh-in when there is one, because the app already knows it and asking
 * again would be the second place in the product that wanted the number.
 * Without one there is no honest target, so there is none.
 */
export function proteinTarget(latestLb: number | undefined): number | null {
  if (!latestLb || latestLb < 70 || latestLb > 600) return null;
  return Math.round((latestLb / 2.2046) * 1.6);
}

/**
 * protein*4 + carbs*4 + fat*9 should land near kcal. Labels round and fibre
 * muddies it, so 15% is the tolerance. Anything further out is a misread and
 * is flagged on the review screen rather than silently saved.
 */
export function macrosAgree(p: Per100): boolean {
  if (p.kcal <= 0) return false;
  const atwater = p.protein * 4 + p.carbs * 4 + p.fat * 9;
  return Math.abs(atwater - p.kcal) / p.kcal <= 0.15;
}

/** Scale grams by a portion chip (half, all, double) and keep them whole. */
export function scaleItems(items: FuelItem[], by: number): FuelItem[] {
  return items.map((it) => ({ ...it, grams: Math.max(0, Math.round(it.grams * by)) }));
}

export function sanePer100(raw: unknown): Per100 | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const kcal = finite(o.kcal, 0, 900);
  const protein = finite(o.protein, 0, 100);
  const carbs = finite(o.carbs, 0, 100);
  const fat = finite(o.fat, 0, 100);
  if (kcal === null || protein === null || carbs === null || fat === null) return null;
  // More than 100 g of macros in 100 g of food is not a food.
  if (protein + carbs + fat > 101) return null;
  return { kcal, protein, carbs, fat };
}

/**
 * The model's estimate in, items we are willing to show out.
 *
 * The model names each food and guesses grams. If the food is in our
 * reference table, the table's numbers win over the model's, every time: the
 * model is good at "that is about 200 g of white rice" and unreliable at what
 * 200 g of white rice contains. Only foods the table has never heard of keep
 * the model's numbers, and those are marked so the review screen can say so.
 */
export function saneEstimate(raw: unknown): { name: string; items: FuelItem[]; question: string | null } | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const list = Array.isArray(o.items) ? o.items : [];
  const items: FuelItem[] = [];
  for (const r of list.slice(0, 12)) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const name = typeof x.name === "string" ? x.name.trim().slice(0, 60) : "";
    const grams = finite(x.grams, 1, 2000);
    if (!name || grams === null) continue;
    const known = matchFood(name);
    if (known) {
      items.push({ name, grams: Math.round(grams), per100: known.per100, basis: "table" });
      continue;
    }
    const per100 = sanePer100(x.per100);
    if (per100) items.push({ name, grams: Math.round(grams), per100, basis: "model" });
  }
  if (items.length === 0) return null;
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 60) : items[0].name;
  const question = typeof o.question === "string" && o.question.trim() ? o.question.trim().slice(0, 140) : null;
  return { name, items, question };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const SOURCES: FuelSource[] = ["photo", "barcode", "label", "typed", "again"];

/** For storage.load and parseBackup: drop anything malformed, keep the rest. */
export function saneFuel(list: unknown): FuelEntry[] {
  if (!Array.isArray(list)) return [];
  const out: FuelEntry[] = [];
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const e = r as Record<string, unknown>;
    if (typeof e.id !== "string" || typeof e.date !== "string" || !DATE.test(e.date)) continue;
    const items = (Array.isArray(e.items) ? e.items : []).flatMap((i): FuelItem[] => {
      if (!i || typeof i !== "object") return [];
      const x = i as Record<string, unknown>;
      const per100 = sanePer100(x.per100);
      const grams = finite(x.grams, 0, 5000);
      if (typeof x.name !== "string" || !per100 || grams === null) return [];
      const basis = x.basis === "table" || x.basis === "label" ? x.basis : "model";
      return [{ name: x.name.slice(0, 60), grams, per100, basis }];
    });
    if (items.length === 0) continue;
    out.push({
      id: e.id,
      date: e.date,
      at: typeof e.at === "string" && TIME.test(e.at) ? e.at : "12:00",
      name: typeof e.name === "string" ? e.name.slice(0, 60) : items[0].name,
      source: SOURCES.includes(e.source as FuelSource) ? (e.source as FuelSource) : "typed",
      items,
    });
  }
  return out;
}

/**
 * Meals worth one tap to log again: the most recent version of each distinct
 * name. People eat the same eight things, and re-photographing your usual
 * breakfast is friction the app can remove.
 */
export function usuals(entries: FuelEntry[], max = 6): FuelEntry[] {
  const seen = new Set<string>();
  const out: FuelEntry[] = [];
  for (const e of [...entries].sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at))) {
    const k = e.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
    if (out.length >= max) break;
  }
  return out;
}

/** "HH:MM" in local time from an ISO timestamp, or null if there isn't one. */
export function localHM(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * What was logged on `date` at or after `from` ("HH:MM"), oldest first.
 *
 * For the after-workout prompt: "did you eat?" is a question about after the
 * session, and the answer is whatever went in the log since it ended. With no
 * time to go on it is nothing rather than the whole day, because a breakfast
 * logged at eight is not an answer to a question asked at six.
 */
export function loggedSince(entries: FuelEntry[], date: string, from: string | null): FuelEntry[] {
  if (!from) return [];
  return entries.filter((e) => e.date === date && e.at >= from).sort((a, b) => a.at.localeCompare(b.at));
}
