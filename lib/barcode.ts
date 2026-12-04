import { sanePer100, type FuelItem } from "./fuel";

/**
 * Packaged food by barcode, through Open Food Facts: free, no key, no account,
 * and the product's own label is the most accurate number this feature will
 * ever have. Nothing about the person is sent, only the digits.
 *
 * Scanning itself is the hard part, and it is a platform problem, not ours.
 * Chrome on Android ships BarcodeDetector. Safari on iOS does not (it has sat
 * behind a broken flag since iOS 18), and every iOS browser is Safari
 * underneath. So the scanner uses BarcodeDetector where it exists and falls
 * back to typing the digits or photographing the nutrition label, which the
 * photo route reads exactly. A WASM decoder would close the gap but would be
 * this app's fourth runtime dependency, which is a decision for the owner.
 */

/** EAN-13, UPC-A (12) or EAN-8, with a valid check digit. */
export function validBarcode(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false;
  const d = code.split("").map(Number);
  const check = d.pop()!;
  // Weights alternate 3,1 from the digit nearest the check digit.
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export interface Product {
  name: string;
  /** Grams in one serving, when the label says. */
  servingGrams: number | null;
  item: FuelItem;
}

/** Open Food Facts' response in, a loggable product out, or null. */
export function parseProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.status !== 1 || !o.product || typeof o.product !== "object") return null;
  const p = o.product as Record<string, unknown>;
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const per100 = sanePer100({
    kcal: n["energy-kcal_100g"],
    protein: n["proteins_100g"],
    carbs: n["carbohydrates_100g"],
    fat: n["fat_100g"],
  });
  if (!per100) return null;
  const brand = typeof p.brands === "string" ? p.brands.split(",")[0].trim() : "";
  const base = typeof p.product_name === "string" && p.product_name.trim() ? p.product_name.trim() : "Packaged food";
  const name = (brand && !base.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${base}` : base).slice(0, 60);
  const sq = typeof p.serving_quantity === "number" ? p.serving_quantity : Number(p.serving_quantity);
  const servingGrams = Number.isFinite(sq) && sq > 0 && sq < 2000 ? Math.round(sq) : null;
  return { name, servingGrams, item: { name, grams: servingGrams ?? 100, per100, basis: "label" } };
}

const FIELDS = "product_name,brands,serving_quantity,nutriments";

export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<Product | null> {
  if (!validBarcode(code)) return null;
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${FIELDS}`, { signal });
    if (!res.ok) return null;
    return parseProduct(await res.json());
  } catch {
    return null;
  }
}
