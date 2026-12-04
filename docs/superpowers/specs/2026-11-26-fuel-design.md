# Fuel: logging food without becoming a diet app

Status: proposal, built on `feat/fuel`. Nothing in it is on by default.

## The problem with adding food at all

BodyWeight.tsx already names the risk: a scale reading mid-workout is how a
training app starts feeling like a diet app, and that is the thing this
audience already quit. A calorie counter is the purest version of that app.
So the question was never "can we log food" but "what is the version of food
logging that serves showing up to lift".

The answer this proposal makes: **protein, for recovery.** It is the one
nutrition number that is about the training rather than the body, it only
ever goes up during a day, and "enough" is a finish line, not a ceiling.

## Rules it keeps

| Rule elsewhere in the app | How Fuel keeps it |
| --- | --- |
| Off until asked for (crew) | `fuelOn` is unset for everyone. Profile shows one ghost button to turn it on, and Profile is the only place that can. |
| The log stays on the phone | Entries live in `habitabull.v1` beside weigh-ins, go into the backup file, never to the crew. What leaves is what you ask to have read: a meal photo or typed text goes to gpt-4o through the NYU proxy, and a barcode's digits go to Open Food Facts. The opt-in says so, and so does each button that sends. |
| A miss is an absence | An empty day shows nothing. No streaks, no red, no "over". Calories are a quiet caption, never a target. |
| No number you can fail daily (no goal weight) | The only target is protein, from the latest weigh-in at 1.6 g/kg. No weigh-in, no target. |
| The model proposes, the rules decide (`/api/generate`) | The model names foods and guesses grams. `lib/foods.ts` supplies the numbers for every food it knows; a label or barcode supplies them for packaged food. The model's own numbers survive only for foods we have never heard of, and are marked. |
| Works with the endpoint dead | Every failure returns `{ estimate: null }`. Barcodes and "your usuals" work without the model; photos and typed text need it. `FUEL_AI_OFF=1` turns the model off on purpose. |
| The bull is on your side | He never talks about food. `voice.test.ts` fails if any line he can say, or any screen he stands on, mentions it. |
| Nobody gets a free gpt-4o | `/api/fuel` is same-origin only, size- and shape-checked, and rate limited per device, per IP and per instance (`lib/server/ratelimit.ts`). Its output is only ever food names, grams and one short question. |
| One action fill per screen | "Take a photo" / "Read it" / "Look it up" / "Log it". Everything else is a ghost. |

## Where it lives

On **Profile, under Body weight**, because like body weight it is about you,
not a session. Logging is a mode that covers the screen, like a workout, and
asks one thing at a time:

1. **What did you eat?** Photo (the action), Barcode, Type it, and your usuals.
2. **Photo:** opens the camera, then one optional line ("ate half the fries").
3. **Barcode:** live scanner where the browser has `BarcodeDetector` (Chrome on
   Android); typed digits everywhere else, with "Photograph the label" as the
   way out. Safari on iOS has no barcode API, so most iPhones will type or
   photograph. A WASM decoder (ZXing) would close that gap at the cost of a
   fourth runtime dependency. Your call.
4. **Review:** protein as the figure, a portion row (Half, Most, All of it,
   1½×, 2×), and one Stepper per food in grams. The model's one clarifying
   question, if it asked one, sits above the steppers.

## Accuracy, and why grams

Published evaluations of vision models on food photos show they consistently
underestimate, and the error grows with portion size. Pointing them at scale
references (the plate, cutlery, a hand) helps. So the route prompt names the
references, tells the model not to shrink big plates, and asks for grams. Grams
are the one thing a person can check at a glance and correct with a Stepper,
and once a food's per-100 g values are fixed, grams are the only error left.

`matchFood` refuses names that mention two foods ("toast with butter") instead
of pricing the whole plate as butter, and the prompt asks the model to split
combinations into separate items.

## Files

| File | What |
| --- | --- |
| `lib/fuel.ts` | Types, totals, protein target, validation of model output and stored entries, usuals. Pure. |
| `lib/foods.ts` | ~50 common foods per 100 g (USDA FoodData Central), whole-word alias matching. |
| `lib/barcode.ts` | Check-digit validation and Open Food Facts lookup (free, keyless, sends only the digits). |
| `lib/fuel.test.ts` | 21 tests. |
| `app/api/fuel/route.ts` | Photo or text in, `saneEstimate` out. Same proxy as `/api/generate`, a vision model. |
| `components/Fuel.tsx` | The Profile card and the logging mode. |
| `lib/types.ts`, `lib/storage.ts`, `lib/backup.ts`, `components/Profile.tsx`, `app/page.tsx`, `app/frames/page.tsx` | Wiring, a few lines each. |

## Decided (Lucy, Dec 3)

- Both. Profile stays the home and the only switch; when Fuel is on, the
  after-workout screen asks "Did you eat?" with your usuals as one-tap chips
  (Undo beside them) and "Something else" for the full logging mode.
- The bull never speaks about food. His old `done` line "Go eat something."
  went too.
- The opt-in now says photos and typed notes are sent to be read.
- `/api/fuel` is rate limited (see the table above).

## Open questions

- Does the proxy keep serving `openai/gpt-4o` with `image_input`? Text was
  verified live on 2026-11-26. Photos need one real test on a phone.
