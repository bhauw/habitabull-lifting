import { NextResponse } from "next/server";
import { saneEstimate } from "@/lib/fuel";

/**
 * A meal photo (or a typed description) in, food names and grams out.
 *
 * Same shape as /api/generate: the model does the one thing it is good at,
 * which here is "that is a chicken breast and about a cup of rice", and
 * lib/fuel.ts decides everything else. Any food in the reference table gets the
 * table's numbers, not the model's. If a nutrition label is in the photo, the
 * model reads it and returns per-100 g values from the label itself.
 *
 * Every failure returns { estimate: null } with a 200, and the screen falls
 * back to typing. The app must work with this endpoint completely dead.
 *
 * Provider: the NYU ITP/IMA Replicate proxy, as in /api/generate. MODEL must be
 * a vision model the proxy serves; swapping it changes MODEL and the body
 * below and nothing else. To verify before shipping: that the proxy passes an
 * image_input through for the chosen model.
 */

const PROXY = "https://itp-ima-replicate-proxy.web.app/api/create_n_get";
const MODEL = "openai/gpt-4o";
const TIMEOUT_MS = 20000;
const MAX_IMAGE_CHARS = 1_400_000; // ~1 MB of JPEG as a data URL

const PROMPT = (note: string) => `You estimate one meal for a food log. Return ONLY JSON, no prose, no fence:
{"name": "short meal name", "items": [{"name": "plain food name", "grams": number, "per100": {"kcal": n, "protein": n, "carbs": n, "fat": n}}], "question": string|null}

Rules:
- One item per distinct food, sauce, spread, oil or drink. Split combinations: "toast with butter" is two items, toast and butter. Name foods plainly ("white rice", "fried chicken drumstick").
- grams = what was eaten. Judge size from the plate (~26 cm), cutlery, hands and packaging.
- Photo models underestimate big portions. Do not shrink a generous plate.
- If a nutrition label is visible, use its numbers per 100 g exactly.
- per100 from standard references, cooked values for cooked food.
- If one unknown would change the total by more than 25%, ask one short question. Otherwise null.
- The eater's note overrides the photo: """${note.slice(0, 400)}"""`;

function readOutput(data: unknown): string {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return data.join("");
  if (data && typeof data === "object" && "output" in (data as Record<string, unknown>))
    return readOutput((data as Record<string, unknown>).output);
  return "";
}

function extractJson(text: string): unknown {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a === -1 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  let body: { image?: unknown; note?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ estimate: null });
  }
  const note = typeof body.note === "string" ? body.note : "";
  const image =
    typeof body.image === "string" && body.image.startsWith("data:image/") && body.image.length <= MAX_IMAGE_CHARS
      ? body.image
      : null;
  if (!image && !note.trim()) return NextResponse.json({ estimate: null });

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(PROXY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctl.signal,
      body: JSON.stringify({
        model: MODEL,
        input: { prompt: PROMPT(note), ...(image ? { image_input: [image] } : {}), max_completion_tokens: 900 },
      }),
    });
    if (!res.ok) return NextResponse.json({ estimate: null });
    const estimate = saneEstimate(extractJson(readOutput(await res.json())));
    return NextResponse.json({ estimate });
  } catch {
    return NextResponse.json({ estimate: null });
  } finally {
    clearTimeout(timer);
  }
}
