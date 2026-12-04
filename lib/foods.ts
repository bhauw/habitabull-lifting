import type { Per100 } from "./fuel";

/**
 * The reference table: what 100 g of a common food contains.
 *
 * Values are USDA FoodData Central (cooked where a food is eaten cooked),
 * rounded. It is deliberately short and deliberately the foods a student who
 * lifts actually eats, because its job is not to be a database. Its job is to
 * be the source of truth for the foods a photo model will name most often,
 * so the model only ever supplies grams for them.
 *
 * Aliases are matched as whole words, longest first, so "brown rice" never
 * resolves to "rice" and "chicken thigh" never to "chicken breast".
 *
 * A name that mentions two different foods ("toast with butter", "chicken
 * rice bowl") matches nothing. Picking one of them would price the whole
 * plate as butter; the model's own numbers are closer than that.
 */
interface Food {
  id: string;
  aliases: string[];
  per100: Per100;
}

const FOODS: Food[] = [
  { id: "chicken-breast", aliases: ["chicken breast", "grilled chicken", "chicken"], per100: { kcal: 165, protein: 31, carbs: 0, fat: 3.6 } },
  { id: "chicken-thigh", aliases: ["chicken thigh", "thigh"], per100: { kcal: 209, protein: 26, carbs: 0, fat: 10.9 } },
  { id: "fried-chicken", aliases: ["fried chicken", "drumstick", "chicken drumstick", "chicken wing", "wings"], per100: { kcal: 260, protein: 20, carbs: 8, fat: 16 } },
  { id: "ground-beef", aliases: ["ground beef", "beef patty", "burger patty", "mince"], per100: { kcal: 254, protein: 26, carbs: 0, fat: 17 } },
  { id: "steak", aliases: ["steak", "sirloin", "beef"], per100: { kcal: 217, protein: 26, carbs: 0, fat: 12 } },
  { id: "pork", aliases: ["pork", "pork chop", "pork loin"], per100: { kcal: 231, protein: 26, carbs: 0, fat: 14 } },
  { id: "salmon", aliases: ["salmon"], per100: { kcal: 206, protein: 22, carbs: 0, fat: 12 } },
  { id: "tuna", aliases: ["tuna", "canned tuna"], per100: { kcal: 116, protein: 26, carbs: 0, fat: 0.8 } },
  { id: "shrimp", aliases: ["shrimp", "prawns", "prawn"], per100: { kcal: 99, protein: 24, carbs: 0.2, fat: 0.3 } },
  { id: "tofu", aliases: ["tofu"], per100: { kcal: 144, protein: 17, carbs: 3, fat: 9 } },
  { id: "egg", aliases: ["egg", "eggs", "fried egg", "boiled egg", "scrambled eggs"], per100: { kcal: 155, protein: 13, carbs: 1.1, fat: 11 } },
  { id: "greek-yogurt", aliases: ["greek yogurt", "greek yoghurt"], per100: { kcal: 97, protein: 9, carbs: 3.9, fat: 5 } },
  { id: "milk", aliases: ["milk", "2% milk"], per100: { kcal: 50, protein: 3.3, carbs: 4.8, fat: 2 } },
  { id: "cheese", aliases: ["cheese", "cheddar"], per100: { kcal: 403, protein: 25, carbs: 1.3, fat: 33 } },
  { id: "whey", aliases: ["whey", "protein powder", "scoop of protein"], per100: { kcal: 400, protein: 80, carbs: 8, fat: 6 } },
  { id: "protein-shake", aliases: ["protein shake", "shake"], per100: { kcal: 40, protein: 8, carbs: 1, fat: 0.5 } }, // one scoop in ~300 ml water; milk is its own item
  { id: "white-rice", aliases: ["white rice", "rice", "steamed rice", "jasmine rice"], per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 } },
  { id: "brown-rice", aliases: ["brown rice"], per100: { kcal: 123, protein: 2.7, carbs: 26, fat: 1 } },
  { id: "fried-rice", aliases: ["fried rice"], per100: { kcal: 174, protein: 4.5, carbs: 27, fat: 5.5 } },
  { id: "pasta", aliases: ["pasta", "spaghetti", "penne", "noodles"], per100: { kcal: 158, protein: 5.8, carbs: 31, fat: 0.9 } },
  { id: "ramen", aliases: ["ramen", "instant noodles"], per100: { kcal: 188, protein: 4.5, carbs: 27, fat: 7 } },
  { id: "bread", aliases: ["bread", "toast", "sandwich bread"], per100: { kcal: 265, protein: 9, carbs: 49, fat: 3.2 } },
  { id: "bagel", aliases: ["bagel"], per100: { kcal: 257, protein: 10, carbs: 50, fat: 1.6 } },
  { id: "tortilla", aliases: ["tortilla", "wrap"], per100: { kcal: 312, protein: 8, carbs: 52, fat: 8 } },
  { id: "biscuit", aliases: ["biscuit"], per100: { kcal: 353, protein: 6.5, carbs: 45, fat: 16 } },
  { id: "oats", aliases: ["oatmeal", "oats", "porridge"], per100: { kcal: 71, protein: 2.5, carbs: 12, fat: 1.5 } },
  { id: "potato", aliases: ["potato", "potatoes", "baked potato", "mashed potatoes"], per100: { kcal: 93, protein: 2.5, carbs: 21, fat: 0.1 } },
  { id: "fries", aliases: ["fries", "french fries", "chips"], per100: { kcal: 312, protein: 3.4, carbs: 41, fat: 15 } },
  { id: "sweet-potato", aliases: ["sweet potato"], per100: { kcal: 90, protein: 2, carbs: 21, fat: 0.2 } },
  { id: "black-beans", aliases: ["black beans", "beans", "kidney beans"], per100: { kcal: 132, protein: 8.9, carbs: 24, fat: 0.5 } },
  { id: "broccoli", aliases: ["broccoli"], per100: { kcal: 35, protein: 2.4, carbs: 7, fat: 0.4 } },
  { id: "salad", aliases: ["salad", "lettuce", "greens", "spinach"], per100: { kcal: 17, protein: 1.3, carbs: 3.3, fat: 0.2 } },
  { id: "mixed-veg", aliases: ["vegetables", "veggies", "stir fry vegetables"], per100: { kcal: 65, protein: 2.9, carbs: 13, fat: 0.3 } },
  { id: "banana", aliases: ["banana"], per100: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3 } },
  { id: "apple", aliases: ["apple"], per100: { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2 } },
  { id: "berries", aliases: ["berries", "strawberries", "blueberries"], per100: { kcal: 45, protein: 0.8, carbs: 11, fat: 0.4 } },
  { id: "avocado", aliases: ["avocado", "guacamole", "guac"], per100: { kcal: 160, protein: 2, carbs: 8.5, fat: 15 } },
  { id: "peanut-butter", aliases: ["peanut butter"], per100: { kcal: 588, protein: 25, carbs: 20, fat: 50 } },
  { id: "nuts", aliases: ["nuts", "almonds", "cashews"], per100: { kcal: 579, protein: 21, carbs: 22, fat: 50 } },
  { id: "olive-oil", aliases: ["olive oil", "oil", "butter"], per100: { kcal: 884, protein: 0, carbs: 0, fat: 100 } },
  { id: "gravy", aliases: ["gravy"], per100: { kcal: 50, protein: 1, carbs: 7, fat: 2 } },
  { id: "mayo", aliases: ["mayo", "mayonnaise", "aioli"], per100: { kcal: 680, protein: 1, carbs: 0.6, fat: 75 } },
  { id: "sour-cream", aliases: ["sour cream"], per100: { kcal: 198, protein: 2.4, carbs: 4.6, fat: 19 } },
  { id: "pizza", aliases: ["pizza", "pizza slice"], per100: { kcal: 266, protein: 11, carbs: 33, fat: 10 } },
  { id: "burger", aliases: ["burger", "hamburger", "cheeseburger"], per100: { kcal: 254, protein: 13, carbs: 24, fat: 12 } },
  { id: "sushi", aliases: ["sushi", "sushi roll", "maki"], per100: { kcal: 150, protein: 6, carbs: 28, fat: 1.5 } },
  { id: "dumplings", aliases: ["dumplings", "gyoza", "potstickers"], per100: { kcal: 220, protein: 9, carbs: 25, fat: 9 } },
  { id: "cola", aliases: ["coke", "cola", "soda", "pop"], per100: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 } },
  { id: "orange-juice", aliases: ["orange juice", "juice"], per100: { kcal: 45, protein: 0.7, carbs: 10, fat: 0.2 } },
  { id: "chocolate", aliases: ["chocolate"], per100: { kcal: 546, protein: 4.9, carbs: 61, fat: 31 } },
  { id: "potato-chips", aliases: ["potato chips", "crisps", "hickory sticks"], per100: { kcal: 536, protein: 7, carbs: 53, fat: 34 } },
];

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").replace(/\s+/g, " ").trim()} `;

const INDEX = FOODS.flatMap((f) => f.aliases.map((a) => ({ alias: norm(a), food: f }))).sort(
  (a, b) => b.alias.length - a.alias.length
);

/** The table entry a free-text food name refers to, or null if we do not know it. */
export function matchFood(name: string): Food | null {
  let n = norm(name);
  const found = new Set<Food>();
  for (const { alias, food } of INDEX) {
    if (!n.includes(alias)) continue;
    found.add(food);
    // Use the words up, so "fried rice" is not also counted as "rice".
    n = n.replace(alias, " ".repeat(alias.length - 1) + " ");
  }
  return found.size === 1 ? [...found][0] : null;
}

export const FOOD_COUNT = FOODS.length;
