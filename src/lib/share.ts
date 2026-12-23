import { trip, type Trip } from "./types";

const VERSION = 1;

/** Packs a trip into a URL-safe string. The whole plan lives in the link, so nothing is stored on a server. */
export function encodeTrip(t: Trip): string {
  const short = {
    v: VERSION,
    ...t,
    stops: t.stops.map((s) => ({ ...s, lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5) })),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(short));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** Returns null for anything that is not a trip this version understands. */
export function decodeTrip(s: string): Trip | null {
  try {
    const bin = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (raw?.v !== VERSION) return null;
    const r = trip.safeParse(raw);
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}
