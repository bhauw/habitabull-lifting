import { describe, expect, it } from "vitest";
import { parsePart, parseTyped } from "./typed";

const grams = (t: string) => parsePart(t)?.grams ?? null;

describe("one part", () => {
  it("reads a stated weight in any common unit", () => {
    expect(grams("150 g chicken breast")).toBe(150);
    expect(grams("150g chicken breast")).toBe(150);
    expect(grams("chicken breast 200g")).toBe(200);
    expect(grams("6 oz steak")).toBe(170);
    expect(grams("300 ml milk")).toBe(300);
  });

  it("turns a household measure into grams for foods it knows the size of", () => {
    expect(grams("2 eggs")).toBe(100);
    expect(grams("a cup of rice")).toBe(158);
    expect(grams("1/2 cup oats")).toBe(117);
    expect(grams("2 slices of toast")).toBe(60);
    expect(grams("a tbsp of butter")).toBe(14);
    expect(grams("1 scoop protein powder")).toBe(30);
    expect(grams("half an avocado")).toBe(75);
    expect(grams("a can of tuna")).toBe(113);
  });

  it("uses the table's numbers, never its own", () => {
    expect(parsePart("2 eggs")).toMatchObject({ basis: "table", per100: { protein: 13 } });
  });

  it("refuses what it cannot weigh rather than guessing", () => {
    expect(parsePart("rice")).toBeNull(); // no amount
    expect(parsePart("some rice")).toBeNull();
    expect(parsePart("3 wings")).toBeNull(); // no standard size here
    expect(parsePart("a cup of steak")).toBeNull(); // nobody measures steak in cups
    expect(parsePart("2 dragonfruit")).toBeNull(); // not in the table
    expect(parsePart("9000 g rice")).toBeNull(); // not a meal
  });
});

describe("a whole typed meal", () => {
  it("works out a simple meal entirely on the phone", () => {
    const m = parseTyped("2 eggs, 2 slices of toast and a tbsp of butter");
    expect(m?.items.map((i) => i.grams)).toEqual([100, 60, 14]);
    expect(m?.name).toBe("Eggs, toast, butter");
  });

  it("splits on with, plus and new lines the way the model is told to", () => {
    expect(parseTyped("150g chicken breast with 1 cup rice\n1 cup broccoli")?.items).toHaveLength(3);
    expect(parseTyped("1 scoop whey + 300 ml milk")?.items).toHaveLength(2);
  });

  it("sends the whole thing to the model if any part is unclear", () => {
    expect(parseTyped("2 eggs and some bacon")).toBeNull();
    expect(parseTyped("mac and cheese")).toBeNull();
    expect(parseTyped("Church's chicken, ate half the fries")).toBeNull();
    expect(parseTyped("")).toBeNull();
  });
});
