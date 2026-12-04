import { describe, expect, it } from "vitest";
import { validBarcode, parseProduct } from "./barcode";
import { matchFood } from "./foods";
import {
  dayTotals,
  entryTotals,
  macrosAgree,
  proteinTarget,
  saneEstimate,
  saneFuel,
  scaleItems,
  usuals,
  type FuelEntry,
} from "./fuel";

const rice = { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 };
const entry = (over: Partial<FuelEntry> = {}): FuelEntry => ({
  id: "e1",
  date: "2026-11-24",
  at: "13:00",
  name: "Rice bowl",
  source: "photo",
  items: [{ name: "white rice", grams: 250, per100: rice, basis: "table" }],
  ...over,
});

describe("totals", () => {
  it("scales per-100 g values by grams eaten", () => {
    const t = entryTotals(entry());
    expect(t.kcal).toBeCloseTo(325);
    expect(t.carbs).toBeCloseTo(70);
  });

  it("only counts the day asked for", () => {
    const list = [entry(), entry({ id: "e2", date: "2026-11-23" })];
    expect(dayTotals(list, "2026-11-24").kcal).toBeCloseTo(325);
  });

  it("a day with nothing logged is zero, not an error", () => {
    expect(dayTotals([], "2026-11-24")).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });

  it("portion chips rescale grams and keep them whole", () => {
    expect(scaleItems(entry().items, 0.5)[0].grams).toBe(125);
    expect(scaleItems(entry().items, 0.33)[0].grams).toBe(83);
  });
});

describe("proteinTarget", () => {
  it("is 1.6 g per kg from the latest weigh-in", () => {
    expect(proteinTarget(176)).toBe(128);
  });
  it("has no target without a believable weight", () => {
    expect(proteinTarget(undefined)).toBeNull();
    expect(proteinTarget(20)).toBeNull();
  });
});

describe("macrosAgree", () => {
  it("accepts a label that adds up", () => expect(macrosAgree(rice)).toBe(true));
  it("flags a misread", () => expect(macrosAgree({ kcal: 500, protein: 2, carbs: 10, fat: 1 })).toBe(false));
});

describe("matchFood", () => {
  it("prefers the longest alias", () => {
    expect(matchFood("Brown rice")?.id).toBe("brown-rice");
    expect(matchFood("fried rice")?.id).toBe("fried-rice");
    expect(matchFood("Church's fried chicken drumstick")?.id).toBe("fried-chicken");
    expect(matchFood("chicken thigh")?.id).toBe("chicken-thigh");
  });
  it("refuses a name that mentions two foods", () => {
    expect(matchFood("toast with butter")).toBeNull();
    expect(matchFood("chicken rice bowl")).toBeNull();
    expect(matchFood("protein shake")?.id).toBe("protein-shake");
  });

  it("matches whole words only", () => {
    expect(matchFood("popcorn")).toBeNull();
    expect(matchFood("boiled potatoes")?.id).toBe("potato");
  });
});

describe("saneEstimate", () => {
  it("lets the table override the model's numbers for foods it knows", () => {
    const out = saneEstimate({
      name: "Lunch",
      items: [{ name: "white rice", grams: 200, per100: { kcal: 999, protein: 0, carbs: 0, fat: 0 } }],
    });
    expect(out?.items[0].per100).toEqual(rice);
    expect(out?.items[0].basis).toBe("table");
  });

  it("keeps the model's numbers only for unknown foods, and only if sane", () => {
    const ok = saneEstimate({ items: [{ name: "jollof", grams: 300, per100: { kcal: 160, protein: 3, carbs: 30, fat: 3 } }] });
    expect(ok?.items[0].basis).toBe("model");
    const bad = saneEstimate({ items: [{ name: "jollof", grams: 300, per100: { kcal: 160, protein: 90, carbs: 90, fat: 3 } }] });
    expect(bad).toBeNull();
  });

  it("drops junk and caps the list", () => {
    expect(saneEstimate("nope")).toBeNull();
    expect(saneEstimate({ items: [{ name: "", grams: 10 }, { name: "rice", grams: -5 }] })).toBeNull();
    const many = saneEstimate({ items: Array.from({ length: 30 }, () => ({ name: "rice", grams: 10 })) });
    expect(many?.items).toHaveLength(12);
  });

  it("passes one clarifying question through", () => {
    expect(saneEstimate({ items: [{ name: "rice", grams: 100 }], question: "Fried or steamed?" })?.question).toBe("Fried or steamed?");
  });
});

describe("saneFuel", () => {
  it("round-trips a good entry and drops malformed ones", () => {
    const good = entry();
    const out = saneFuel([good, { id: 1 }, { ...good, id: "e3", date: "yesterday" }, null]);
    expect(out).toEqual([good]);
  });
  it("is empty for anything that is not a list", () => expect(saneFuel({})).toEqual([]));
});

describe("usuals", () => {
  it("is the latest of each distinct meal, newest first", () => {
    const list = [
      entry({ id: "a", date: "2026-11-20", name: "Oats" }),
      entry({ id: "b", date: "2026-11-22", name: "oats" }),
      entry({ id: "c", date: "2026-11-21", name: "Rice bowl" }),
    ];
    expect(usuals(list).map((e) => e.id)).toEqual(["b", "c"]);
  });
});

describe("barcodes", () => {
  it("checks the check digit", () => {
    expect(validBarcode("3017620422003")).toBe(true); // Nutella EAN-13
    expect(validBarcode("3017620422004")).toBe(false);
    expect(validBarcode("036000291452")).toBe(true); // UPC-A
    expect(validBarcode("12ab")).toBe(false);
  });

  it("turns an Open Food Facts response into a label item", () => {
    const p = parseProduct({
      status: 1,
      product: {
        product_name: "Nutella",
        brands: "Ferrero, Nutella",
        serving_quantity: 15,
        nutriments: { "energy-kcal_100g": 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 },
      },
    });
    expect(p?.name).toBe("Ferrero Nutella");
    expect(p?.servingGrams).toBe(15);
    expect(p?.item.basis).toBe("label");
    expect(p?.item.grams).toBe(15);
  });

  it("is null when the product is missing or has no nutrition", () => {
    expect(parseProduct({ status: 0 })).toBeNull();
    expect(parseProduct({ status: 1, product: { product_name: "x", nutriments: {} } })).toBeNull();
  });
});
