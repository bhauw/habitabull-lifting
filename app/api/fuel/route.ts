import { NextResponse } from "next/server";
import { saneEstimate } from "@/lib/fuel";
import { allOf, clientIp, limiter, sameOrigin } from "@/lib/server/ratelimit";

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
 *
 * Abuse (Lucy, Dec 3: "anyone could use it as free gpt-4o"). In order, before
 * the proxy is ever called:
 *   1. FUEL_AI_OFF=1 in the environment turns the model off. Typing still
 *      falls back, barcodes and usuals never needed it. The kill switch.
 *   2. Same origin only: another site cannot spend this route from its pages.
 *   3. A size cap read from the body itself, not from a header that can lie.
 *   4. Strict input: a real JPEG/PNG/WebP data URL, a note under 500 chars.
 *   5. Limits per device, per IP, and for the whole instance per hour
 *      (lib/server/ratelimit.ts says what in-memory limits can and can't do).
 * And after: saneEstimate lets out only food names, grams and one short
 * question, so even an allowed call is useless as a general chatbot.
 */

const PROXY = "https://itp-ima-replicate-proxy.web.app/api/create_n_get";
const MODEL = "openai/gpt-4o";
const TIMEOUT_MS = 20000;
const MAX_IMAGE_CHARS = 1_400_000; // ~1 MB of JPEG as a data URL
const MAX_BODY_CHARS = MAX_IMAGE_CHARS + 4_000;
const MAX_NOTE_CHARS = 500;
const IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const CLIENT = /^[0-9a-f]{32}$/;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/*
  Sized to a person, not a script. Somebody logging every meal and retrying a
  bad photo is maybe a dozen calls a day; the per-device ceiling is several
  times that. The IP ceiling is looser because a campus network puts a lot of
  phones behind one address. The global cap is the bill's upper bound.
*/
const perDevice = limiter([{ max: 8, ms: MIN }, { max: 60, ms: DAY }]);
const perIp = limiter([{ max: 20, ms: MIN }, { max: 200, ms: DAY }]);
const everyone = limiter([{ max: 300, ms: HOUR }]);

/** Every failure the screen sees is { estimate: null }; the status says why. */
const none = (status = 200, extra: Record<string, unknown> = {}, headers?: HeadersInit) =>
  NextResponse.json({ estimate: null, ...extra }, { status, headers });

const PROMPT = (note: string) => `You estimate one meal for a food log. Return ONLY JSON, no prose, no fence:
{"name": "short meal name", "items": [{"name": "plain food name", "grams": number, "per100": {"kcal": n, "protein": n, "carbs": n, "fat": n}}], "question": string|null}

Rules:
- One item per distinct food, sauce, spread, oil or drink. Split combinations: "toast with butter" is two items, toast and butter. Name foods plainly ("white rice", "fried chicken drumstick").
- grams = what was eaten. Judge size from the plate (~26 cm), cutlery, hands and packaging.
- Photo models underestimate big portions. Do not shrink a generous plate.
- If a nutrition label is visible, use its numbers per 100 g exactly.
- per100 from standard references, cooked values for cooked food.
- If one unknown would change the total by more than 25%, ask one short question. Otherwise null.
- The eater's note overrides the photo: """${note.slice(0, 400).replace(/"{3,}/g, '"')}"""`;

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
  if (process.env.FUEL_AI_OFF === "1") return none(503, { off: true });
  if (!sameOrigin(req)) return none(403);

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_CHARS) return none(413);
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return none(400);
  }
  if (raw.length > MAX_BODY_CHARS) return none(413);

  let body: { image?: unknown; note?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return none(400);
  }
  if (!body || typeof body !== "object") return none(400);
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > MAX_NOTE_CHARS) return none(400);
  if (body.image !== undefined && body.image !== null && (typeof body.image !== "string" || !IMAGE.test(body.image) || body.image.length > MAX_IMAGE_CHARS))
    return none(400);
  const image = typeof body.image === "string" ? body.image : null;
  if (!image && !note) return none(400);

  const device = req.headers.get("x-fuel-client");
  const verdict = allOf(
    [
      { lim: everyone, key: "all" },
      { lim: perIp, key: clientIp(req) },
      { lim: perDevice, key: device && CLIENT.test(device) ? device : null },
    ],
    Date.now()
  );
  if (!verdict.ok) return none(429, { retryAfter: verdict.retryAfter }, { "Retry-After": String(verdict.retryAfter) });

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
