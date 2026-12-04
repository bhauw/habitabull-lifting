import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allOf, clientIp, limiter, sameOrigin } from "./ratelimit";

/**
 * /api/fuel's front door (Lucy, Dec 3: "anyone could use it as free gpt-4o").
 *
 * The proxy is a stub that records calls, so every refusal can be checked for
 * the thing that matters: the model was never asked. The route is imported
 * fresh for each test, because its limits live in module memory the way they
 * do on a real instance, and one test's traffic must not spend the next one's.
 */

const ORIGIN = "https://habitabull.test";
const JPEG = "data:image/jpeg;base64," + "A".repeat(400);
const DEVICE = "0123456789abcdef0123456789abcdef";

let proxyCalls = 0;
const ESTIMATE = {
  name: "Chicken and rice",
  items: [
    { name: "chicken breast", grams: 150, per100: { kcal: 165, protein: 31, carbs: 0, fat: 3.6 } },
    { name: "white rice", grams: 200, per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 } },
  ],
  question: null,
};

let POST: (req: Request) => Promise<Response>;

beforeEach(async () => {
  proxyCalls = 0;
  delete process.env.FUEL_AI_OFF;
  vi.stubGlobal("fetch", async () => {
    proxyCalls++;
    return new Response(JSON.stringify({ output: JSON.stringify(ESTIMATE) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.resetModules();
  ({ POST } = await import("../../app/api/fuel/route"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.FUEL_AI_OFF;
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request(`${ORIGIN}/api/fuel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: ORIGIN,
        "x-forwarded-for": "203.0.113.7",
        "x-fuel-client": DEVICE,
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );
}

describe("a normal read", () => {
  it("passes a photo and a note through and returns the sane estimate", async () => {
    const res = await post({ image: JPEG, note: "ate all of it" });
    expect(res.status).toBe(200);
    const { estimate } = await res.json();
    expect(estimate.items).toHaveLength(2);
    expect(proxyCalls).toBe(1);
  });

  it("reads typed text with no photo", async () => {
    const res = await post({ note: "150 g chicken breast and a cup of rice" });
    expect((await res.json()).estimate).not.toBeNull();
  });
});

describe("refused before the model is asked", () => {
  it("another site's page", async () => {
    const res = await post({ note: "2 eggs" }, { origin: "https://free-gpt.example" });
    expect(res.status).toBe(403);
    expect(proxyCalls).toBe(0);
  });

  it("a script that sends no Origin at all", async () => {
    const res = await POST(
      new Request(`${ORIGIN}/api/fuel`, { method: "POST", body: JSON.stringify({ note: "2 eggs" }) })
    );
    expect(res.status).toBe(403);
    expect(proxyCalls).toBe(0);
  });

  it("a body bigger than any phone photo", async () => {
    const res = await post({ image: "data:image/jpeg;base64," + "A".repeat(1_500_000) });
    expect(res.status).toBe(413);
    expect(proxyCalls).toBe(0);
  });

  it("an essay in the note, which is how a prompt gets smuggled in", async () => {
    const res = await post({ note: "x".repeat(501) });
    expect(res.status).toBe(400);
    expect(proxyCalls).toBe(0);
  });

  it("anything that is not a JPEG, PNG or WebP data URL", async () => {
    for (const image of ["data:text/html;base64,PGgxPg==", "https://example.com/a.jpg", "data:image/svg+xml;base64,AAAA", 42]) {
      expect((await post({ image })).status).toBe(400);
    }
    expect(proxyCalls).toBe(0);
  });

  it("an empty request", async () => {
    expect((await post({})).status).toBe(400);
    expect((await post("not json")).status).toBe(400);
    expect(proxyCalls).toBe(0);
  });

  it("everything, when the kill switch is on", async () => {
    process.env.FUEL_AI_OFF = "1";
    const res = await post({ note: "2 eggs" });
    expect(res.status).toBe(503);
    expect((await res.json()).off).toBe(true);
    expect(proxyCalls).toBe(0);
  });
});

describe("limits", () => {
  it("lets a phone read 8 meals in a minute and refuses the 9th with Retry-After", async () => {
    for (let i = 0; i < 8; i++) expect((await post({ note: "2 eggs" })).status).toBe(200);
    const res = await post({ note: "2 eggs" });
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(proxyCalls).toBe(8);
  });

  it("gives another phone on the same network its own allowance", async () => {
    for (let i = 0; i < 8; i++) await post({ note: "2 eggs" });
    const other = "fedcba9876543210fedcba9876543210";
    expect((await post({ note: "2 eggs" }, { "x-fuel-client": other })).status).toBe(200);
  });

  it("still holds one address to its own ceiling when the device id keeps changing", async () => {
    let ok = 0;
    for (let i = 0; i < 25; i++) {
      const id = i.toString(16).padStart(32, "0");
      if ((await post({ note: "2 eggs" }, { "x-fuel-client": id })).status === 200) ok++;
    }
    expect(ok).toBe(20);
  });

  it("does not count refused requests against anyone", async () => {
    for (let i = 0; i < 5; i++) await post({ note: "x".repeat(600) });
    for (let i = 0; i < 8; i++) expect((await post({ note: "2 eggs" })).status).toBe(200);
  });
});

describe("the limiter itself", () => {
  it("frees room as the oldest request ages out", () => {
    const lim = limiter([{ max: 2, ms: 1000 }]);
    expect(lim.check("a", 0).ok).toBe(true);
    expect(lim.check("a", 100).ok).toBe(true);
    const no = lim.check("a", 500);
    expect(no).toEqual({ ok: false, retryAfter: 1 });
    expect(lim.check("a", 1001).ok).toBe(true);
  });

  it("bounds its own memory against made-up keys", () => {
    const lim = limiter([{ max: 1, ms: 60_000 }], 100);
    for (let i = 0; i < 1000; i++) lim.check(`k${i}`, 0);
    expect(lim.size()).toBe(100);
  });

  it("takes back what it allowed when a later check refuses", () => {
    const a = limiter([{ max: 5, ms: 1000 }]);
    const b = limiter([{ max: 0, ms: 1000 }]);
    for (let i = 0; i < 3; i++) expect(allOf([{ lim: a, key: "x" }, { lim: b, key: "y" }], i).ok).toBe(false);
    for (let i = 0; i < 5; i++) expect(a.check("x", 10 + i).ok).toBe(true);
  });

  it("reads the client address the way Vercel forwards it", () => {
    const r = new Request("https://a.test", { headers: { "x-forwarded-for": "198.51.100.2, 10.0.0.1" } });
    expect(clientIp(r)).toBe("198.51.100.2");
    expect(clientIp(new Request("https://a.test"))).toBeNull();
  });

  it("matches origin to the host it was served from", () => {
    const req = (origin: string) => new Request("https://habitabull.vercel.app/api/fuel", { headers: { origin } });
    expect(sameOrigin(req("https://habitabull.vercel.app"))).toBe(true);
    expect(sameOrigin(req("https://habitabull.vercel.app.evil.test"))).toBe(false);
    expect(sameOrigin(req("null"))).toBe(false);
  });
});
