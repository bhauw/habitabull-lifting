import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { allLines, line, midsetLine } from "./voice";

describe("midsetLine", () => {
  /*
    The bug: "One more set." and "Halfway. Stay with it." sat in the random
    `midset` pool, so both were said with four lifts still to go. A voice that
    states a number has to be right about it.
  */
  it("counts only when the count is true", () => {
    expect(midsetLine(1, 0)).toBe("One lift left.");
    expect(midsetLine(2, 0)).toBe("Two lifts to go.");
  });

  /*
    "Next one." is in the pool and is fine: it points at the next lift without
    claiming how many there are. What may never appear is a quantity — a digit,
    or a number word doing the work of one.
  */
  const COUNTS = /\d|one more|two (?:to go|left)|halfway|last (?:lift|set)/i;

  it("never counts once the number is too big to be encouraging", () => {
    for (const left of [3, 4, 7]) {
      for (let seed = 0; seed < 6; seed++) {
        expect(midsetLine(left, seed)).not.toMatch(COUNTS);
      }
    }
  });

  it("has no numeric claim anywhere in the pool it falls back to", () => {
    for (let seed = 0; seed < 12; seed++) {
      expect(line("midset", seed)).not.toMatch(COUNTS);
    }
  });
});

/*
  The bull never talks about food (Lucy, Dec 3). "That's the work. Go eat
  something." was in the `done` pool when Fuel arrived, which is how a mascot
  starts commenting on what you eat. Food belongs to Fuel, which is opt-in and
  never speaks in his voice.

  Two nets: every pooled line, and the source of every screen he stands on,
  so a line typed straight into JSX beside him is caught too.
*/
describe("the bull and food", () => {
  const FOOD =
    /\b(eat|eats|eating|eaten|ate|food|foods|meal|meals|protein|hungry|hunger|snack|snacks|fuel|fed|feed|dinner|lunch|breakfast|calorie|calories|kcal|carbs?|diet|nutrition|macros?)\b/i;

  it("has no food in any line he can say", () => {
    const lines = [...allLines(), midsetLine(1, 0), midsetLine(2, 0)];
    expect(lines.length).toBeGreaterThan(10);
    for (const l of lines) expect(l, l).not.toMatch(FOOD);
  });

  it("has no food on any screen he appears on", () => {
    // Meal times are fine here (Today says when you train, "at lunch"), and so
    // is the crew's feed.
    const SCREEN_FOOD = new RegExp(FOOD.source.replace("dinner|lunch|breakfast|", "").replace("feed|", ""), "i");
    const dir = join(process.cwd(), "components");
    const screens = readdirSync(dir).filter((f) => f.endsWith(".tsx") && f !== "Bull.tsx");
    let checked = 0;
    for (const f of screens) {
      const src = readFileSync(join(dir, f), "utf8");
      if (!/from "\.\/Bull"/.test(src)) continue;
      checked++;
      // Comments explain decisions and may name food; only what renders counts.
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      expect(code, f).not.toMatch(SCREEN_FOOD);
    }
    expect(checked).toBeGreaterThan(5);
  });
});
