import { LRUCache } from "lru-cache";

/** Thrown when an upstream service fails. `service` is safe to show to people. */
export class UpstreamError extends Error {
  constructor(readonly service: string, message: string, readonly status?: number) {
    super(`${service}: ${message}`);
  }
}

const contact = process.env.APP_CONTACT?.trim();
export const USER_AGENT = `MakeMyDriveFun/2.0${contact ? ` (${contact})` : ""}`;

type Options = {
  service: string;
  /** Seconds the result may be reused. */
  ttl: number;
  timeout?: number;
  method?: "GET" | "POST";
  body?: string;
  headers?: Record<string, string>;
  retries?: number;
};

const cache = new LRUCache<string, { value: object }>({ max: 1500, maxSize: 120_000_000, sizeCalculation: (v) => JSON.stringify(v.value).length + 1 });
/** Hosts that told us to slow down, and when to try them again. Fallbacks take over at once until then. */
const resting = new Map<string, number>();
const REST = 300_000;
/** Failures in a row per host. After two, the host rests for a minute so people are not left waiting on it. */
const strikes = new Map<string, number>();
const inflight = new Map<string, Promise<unknown>>();

/** Requests allowed at once, and the gap between them in ms, per host. These are shared, donated servers. */
const POLITE: Record<string, { parallel: number; gap: number }> = {
  "nominatim.openstreetmap.org": { parallel: 1, gap: 1100 },
  "router.project-osrm.org": { parallel: 2, gap: 250 },
  "valhalla1.openstreetmap.de": { parallel: 1, gap: 1000 },
  "overpass-api.de": { parallel: 2, gap: 300 },
  "api.met.no": { parallel: 6, gap: 60 },
};
const lanes = new Map<string, { active: number; last: number; waiting: (() => void)[] }>();

async function enter(host: string): Promise<() => void> {
  const rule = POLITE[host] ?? { parallel: 6, gap: 0 };
  let lane = lanes.get(host);
  if (!lane) lanes.set(host, (lane = { active: 0, last: 0, waiting: [] }));
  const l = lane;
  if (l.active >= rule.parallel) await new Promise<void>((r) => l.waiting.push(r));
  else l.active++;
  const wait = l.last + rule.gap - Date.now();
  l.last = Math.max(Date.now(), l.last + rule.gap);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return () => {
    const next = l.waiting.shift();
    if (next) next();
    else l.active--;
  };
}

/** Fetches JSON once per key, however many callers ask, and remembers it. */
export async function getJson<T>(url: string, o: Options): Promise<T> {
  const key = `${o.method ?? "GET"} ${url} ${o.body ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const job = load<T>(url, o)
    .then((value) => {
      if (value && typeof value === "object") cache.set(key, { value }, { ttl: o.ttl * 1000 });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

/** Fetches a file as bytes, under the same manners but without keeping it. */
export async function getBytes(url: string, service: string): Promise<Uint8Array> {
  const leave = await enter(new URL(url).host);
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10000), cache: "no-store" });
    if (!res.ok) throw new UpstreamError(service, `answered ${res.status}`, res.status);
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    throw e instanceof UpstreamError ? e : new UpstreamError(service, "could not be reached");
  } finally {
    leave();
  }
}

async function load<T>(url: string, o: Options): Promise<T> {
  const host = new URL(url).host;
  if ((resting.get(host) ?? 0) > Date.now()) throw new UpstreamError(o.service, "is resting after errors", 429);
  const tries = 1 + (o.retries ?? 1);
  let last: UpstreamError | undefined;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    const leave = await enter(host);
    try {
      const res = await fetch(url, {
        method: o.method ?? "GET",
        body: o.body,
        headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...o.headers },
        signal: AbortSignal.timeout(o.timeout ?? 12000),
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as T;
        strikes.delete(host);
        return data;
      }
      last = new UpstreamError(o.service, `answered ${res.status}`, res.status);
      if (res.status === 429) {
        const wait = Number(res.headers.get("retry-after")) * 1000;
        resting.set(host, Date.now() + (wait > 0 ? Math.min(wait, 3_600_000) : REST));
      }
      // Asking again right away will not change a refusal.
      if (res.status < 500) throw last;
    } catch (e) {
      if (e === last) throw e;
      last = new UpstreamError(o.service, e instanceof Error && e.name === "TimeoutError" ? "took too long" : "could not be reached");
    } finally {
      leave();
    }
  }
  const n = (strikes.get(host) ?? 0) + 1;
  strikes.set(host, n);
  if (n >= 2) resting.set(host, Date.now() + 60_000);
  throw last!;
}

/** For tests. */
export function resetHttp() {
  cache.clear();
  resting.clear();
  strikes.clear();
  inflight.clear();
  lanes.clear();
}
