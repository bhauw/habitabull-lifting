/**
 * Sliding-window rate limits, held in memory.
 *
 * Why this exists: /api/fuel calls gpt-4o through the NYU proxy with no key of
 * its own, so without a limit the route is a free gpt-4o for anybody who finds
 * it (Lucy, Dec 3). The answer it returns is already narrow (saneEstimate only
 * lets food names, grams and one short question out), but every call still
 * costs the proxy a vision request.
 *
 * What it is and is not. The counts live in this server instance's memory. On
 * Vercel an instance serves many requests in a row, so this stops a script
 * hammering the route, but two instances count separately and a cold start
 * forgets. That is the right weight for a free class proxy; a hard guarantee
 * would be a Vercel Firewall rate-limit rule on /api/fuel, which needs no code.
 *
 * Pure apart from the clock, which is passed in, so the tests can walk time
 * forward without waiting for it.
 */

export interface Window {
  /** Requests allowed per `ms`. */
  max: number;
  ms: number;
}

export type Verdict = { ok: true } | { ok: false; retryAfter: number };

/**
 * A limiter for one kind of key (a device, an IP, "everyone"). Each key keeps
 * the timestamps of its recent requests; a request is allowed only if every
 * window still has room, and only an allowed request is recorded, so somebody
 * being refused does not dig themselves deeper by retrying.
 *
 * `maxKeys` bounds memory: a flood of made-up keys evicts the oldest instead of
 * growing the map forever, which would turn the limiter into the attack.
 */
export function limiter(windows: Window[], maxKeys = 5000) {
  const hits = new Map<string, number[]>();
  const longest = Math.max(...windows.map((w) => w.ms));

  return {
    check(key: string, now: number): Verdict {
      const kept = (hits.get(key) ?? []).filter((t) => now - t < longest);
      let retryAfter = 0;
      for (const w of windows) {
        const inWindow = kept.filter((t) => now - t < w.ms);
        if (inWindow.length >= w.max) {
          // Room comes back when the oldest request in this window ages out.
          // A window that allows nothing never has room, so wait it out whole.
          const wait = w.max <= 0 ? w.ms : w.ms - (now - inWindow[inWindow.length - w.max]);
          retryAfter = Math.max(retryAfter, Math.ceil(wait / 1000));
        }
      }
      if (retryAfter > 0) {
        hits.set(key, kept);
        return { ok: false, retryAfter };
      }
      kept.push(now);
      hits.delete(key); // re-insert so Map order is least-recently-used first
      hits.set(key, kept);
      if (hits.size > maxKeys) hits.delete(hits.keys().next().value as string);
      return { ok: true };
    },
    /** Take back a request `check` just allowed at `now`. */
    undo(key: string, now: number) {
      const list = hits.get(key);
      const i = list ? list.lastIndexOf(now) : -1;
      if (list && i !== -1) list.splice(i, 1);
    },
    /** For tests. */
    size: () => hits.size,
  };
}

/**
 * Several limiters that must all agree. Checked in order and none records a
 * request unless all of them allow it, so a refusal by the global cap does
 * not also spend the caller's own allowance.
 */
export function allOf(checks: { lim: ReturnType<typeof limiter>; key: string | null }[], now: number): Verdict {
  const passed: { lim: ReturnType<typeof limiter>; key: string }[] = [];
  for (const c of checks) {
    if (c.key === null) continue;
    const v = c.lim.check(c.key, now);
    if (!v.ok) {
      for (const p of passed) p.lim.undo(p.key, now);
      return v;
    }
    passed.push({ lim: c.lim, key: c.key });
  }
  return { ok: true };
}

/**
 * The first address in X-Forwarded-For, else X-Real-IP. On Vercel both are
 * set by the platform from the real connection, so a client cannot choose
 * its own. Hosted somewhere that passes them through untouched, they could
 * be forged, and the per-IP limit would only be as good as the global one.
 */
export function clientIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  const first = fwd?.split(",")[0]?.trim();
  if (first) return first.slice(0, 64);
  const real = req.headers.get("x-real-ip")?.trim();
  return real ? real.slice(0, 64) : null;
}

/**
 * Same-origin only. Browsers send Origin on every POST, including the
 * Capacitor shell, which loads the deployed site and so is same-origin with
 * it. A page on another site calling this route from its visitors' browsers is
 * refused, and a bare script has to forge a header to get past, which is a
 * speed bump and not a wall: the limits behind it are the wall.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let from: string;
  try {
    from = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = new Set<string>([new URL(req.url).host]);
  const fwd = req.headers.get("x-forwarded-host");
  if (fwd) hosts.add(fwd.split(",")[0].trim());
  const host = req.headers.get("host");
  if (host) hosts.add(host);
  return hosts.has(from);
}
