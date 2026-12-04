import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/generate's guard. Unlike /api/fuel it never refuses: a request that
 * should not reach the model gets the same local answer a dead proxy would
 * give, so the app has no new failure to handle. These check both halves:
 * the proxy is not called, and the answer still comes back.
 */

let proxyCalls = 0;
let POST: (req: Request) => Promise<Response>;

beforeEach(async () => {
  proxyCalls = 0;
  delete process.env.GENERATE_AI_OFF;
  vi.stubGlobal("fetch", async () => {
    proxyCalls++;
    return new Response(JSON.stringify({ output: JSON.stringify({ equipment: ["dumbbell"], avoid: [] }) }), { status: 200 });
  });
  vi.resetModules();
  ({ POST } = await import("../../app/api/generate/route"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GENERATE_AI_OFF;
});

const ask = (headers: Record<string, string> = { origin: "https://app.test", "x-forwarded-for": "198.51.100.9" }) =>
  POST(
    new Request("https://app.test/api/generate", {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "only dumbbells, sore shoulder" }),
    })
  );

describe("/api/generate falls back instead of refusing", () => {
  it("uses the model for its own pages", async () => {
    const res = await ask();
    expect((await res.json()).source).toBe("ai");
    expect(proxyCalls).toBe(1);
  });

  it("answers another site's request locally, without the model", async () => {
    const res = await ask({ origin: "https://free-gpt.example" });
    expect(res.status).toBe(200);
    expect((await res.json()).source).toBe("local");
    expect(proxyCalls).toBe(0);
  });

  it("answers locally when switched off", async () => {
    process.env.GENERATE_AI_OFF = "1";
    expect((await (await ask()).json()).source).toBe("local");
    expect(proxyCalls).toBe(0);
  });

  it("stops calling the model past 60 a minute from one address, and keeps answering", async () => {
    const sources: string[] = [];
    for (let i = 0; i < 65; i++) sources.push((await (await ask()).json()).source);
    expect(proxyCalls).toBe(60);
    expect(sources.slice(60)).toEqual(["local", "local", "local", "local", "local"]);
  });
});
