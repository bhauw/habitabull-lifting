import { matchFood } from "./foods";
import type { FuelItem } from "./fuel";

/**
 * Typed meals worked out on the phone, when they can be.
 *
 * "2 eggs, 2 slices of toast, a tbsp of butter" needs no model: every food is
 * in the reference table and every amount is stated. Worked out here, it
 * never leaves the phone, it works with /api/fuel switched off or rate
 * limited, and it costs the proxy nothing.
 *
 * All or nothing, on purpose. If any part is a food the table does not know,
 * or an amount it cannot turn into grams ("some rice", "mac and cheese"), the
 * whole text goes to the model as before, because half a meal worked out
 * locally and half guessed is harder to check than one honest estimate.
 *
 * Portion weights are USDA household measures, rounded, cooked where the food
 * is eaten cooked. Only the portions people actually type are here.
 */

type Unit = "each" | "cup" | "tbsp" | "tsp" | "slice" | "scoop" | "can" | "glass" | "handful";

const PORTIONS: Record<string, Partial<Record<Unit, number>>> = {
  egg: { each: 50 },
  banana: { each: 118 },
  apple: { each: 182 },
  bagel: { each: 100 },
  bread: { slice: 30, each: 30 },
  tortilla: { each: 45 },
  biscuit: { each: 60 },
  "chicken-breast": { each: 170 },
  "chicken-thigh": { each: 85 },
  burger: { each: 220 },
  pizza: { slice: 107, each: 107 },
  sushi: { each: 30 },
  dumplings: { each: 25 },
  potato: { each: 170, cup: 210 },
  "sweet-potato": { each: 130 },
  avocado: { each: 150 },
  whey: { scoop: 30 },
  "protein-shake": { each: 330, glass: 330 },
  cola: { can: 355, glass: 250 },
  milk: { cup: 244, glass: 250 },
  "greek-yogurt": { cup: 245, each: 170 },
  "white-rice": { cup: 158 },
  "brown-rice": { cup: 195 },
  "fried-rice": { cup: 137 },
  pasta: { cup: 140 },
  ramen: { cup: 225 },
  oats: { cup: 234 },
  "black-beans": { cup: 172 },
  broccoli: { cup: 91 },
  salad: { cup: 40, handful: 30 },
  "mixed-veg": { cup: 150 },
  berries: { cup: 148, handful: 50 },
  "orange-juice": { cup: 248, glass: 250 },
  "peanut-butter": { tbsp: 16, tsp: 5 },
  "olive-oil": { tbsp: 14, tsp: 4.5 },
  mayo: { tbsp: 14, tsp: 5 },
  "sour-cream": { tbsp: 12 },
  nuts: { handful: 28, cup: 140 },
  cheese: { slice: 21 },
  tuna: { can: 113 },
};

/** Units that are already a weight, in grams per unit. Millilitres count as grams. */
const MASS: Record<string, number> = { g: 1, gram: 1, grams: 1, gr: 1, kg: 1000, ml: 1, oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 453.6, lbs: 453.6, pound: 453.6, pounds: 453.6 };

const UNIT: Record<string, Unit> = {
  cup: "cup", cups: "cup",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  slice: "slice", slices: "slice",
  scoop: "scoop", scoops: "scoop",
  can: "can", cans: "can",
  glass: "glass", glasses: "glass",
  handful: "handful", handfuls: "handful",
  piece: "each", pieces: "each",
};

const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  half: 0.5, "½": 0.5, "¼": 0.25, "¾": 0.75,
};

function quantity(tok: string): number | null {
  if (tok in WORDS) return WORDS[tok];
  if (/^\d+(\.\d+)?$/.test(tok)) return Number(tok);
  const frac = /^(\d+)\/(\d+)$/.exec(tok);
  if (frac && Number(frac[2]) > 0) return Number(frac[1]) / Number(frac[2]);
  return null;
}

/** One part of the text ("150g chicken breast") as an item, or null if it cannot be worked out here. */
export function parsePart(part: string): FuelItem | null {
  // "150g" and "2x" come apart into number and unit; "half a" is one quantity.
  const words = part
    .toLowerCase()
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/\bhalf an?\b/g, "half")
    .replace(/[^a-z0-9./½¼¾% ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return null;

  // "chicken breast 200g": a weight written after the food reads the same.
  const n = words.length;
  if (n >= 3 && quantity(words[0]) === null && quantity(words[n - 2]) !== null && words[n - 1] in MASS) {
    words.unshift(words.pop() as string);
    words.unshift(words.pop() as string);
  }

  let i = 0;
  const qty = quantity(words[0]);
  if (qty !== null) i++;
  if (words[i] === "x") i++;
  let grams: number | null = null;
  let unit: Unit | null = null;
  const u = words[i];
  if (u && u in MASS) {
    if (qty === null) return null;
    grams = qty * MASS[u];
    i++;
  } else if (u && u in UNIT) {
    unit = UNIT[u];
    i++;
  }
  if (words[i] === "of") i++;

  const rest = words.slice(i).join(" ");
  if (!rest) return null;
  const food = matchFood(rest);
  if (!food) return null;

  if (grams === null) {
    if (qty === null) return null; // "rice" alone says nothing about how much
    const per = PORTIONS[food.id]?.[unit ?? "each"];
    if (!per) return null;
    grams = qty * per;
  }
  if (!(grams > 0) || grams > 3000) return null;
  return { name: rest.slice(0, 60), grams: Math.round(grams), per100: food.per100, basis: "table" };
}

/**
 * The whole text as a meal, or null if any part needs the model.
 * Parts are split on commas, "and", "with", "+" and new lines, the same way
 * the model is told to split combinations.
 */
export function parseTyped(text: string): { name: string; items: FuelItem[] } | null {
  const parts = text
    .split(/,|;|\n|\+|&|\band\b|\bwith\b|\bplus\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 12) return null;
  const items: FuelItem[] = [];
  for (const p of parts) {
    const item = parsePart(p);
    if (!item) return null;
    items.push(item);
  }
  const named = items.map((it) => it.name);
  const name = named.join(", ");
  return { name: (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 60), items };
}
