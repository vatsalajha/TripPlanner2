import type { LatLon } from "./types";

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distance(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Index of the last value in an ascending list that is <= x. */
export function indexAt(list: number[], x: number): number {
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid]! <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Reads ys at x, where xs ascends and both lists line up. */
export function interpolate(xs: number[], ys: number[], x: number): number {
  const i = indexAt(xs, x);
  const x0 = xs[i]!;
  const x1 = xs[i + 1];
  if (x <= x0 || x1 === undefined || x1 === x0) return ys[i]!;
  return ys[i]! + ((ys[i + 1]! - ys[i]!) * (x - x0)) / (x1 - x0);
}

type Line = { coords: [number, number][]; dist: number[] };

export function pointAt(line: Line, metres: number): LatLon {
  const m = Math.max(0, Math.min(metres, line.dist.at(-1)!));
  const i = indexAt(line.dist, m);
  const a = line.coords[i]!;
  const b = line.coords[i + 1];
  const span = b ? line.dist[i + 1]! - line.dist[i]! : 0;
  if (!b || span === 0) return { lon: a[0], lat: a[1] };
  const f = (m - line.dist[i]!) / span;
  return { lon: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f };
}

/** Where along the line a point sits, and how far off it is. Both in metres. */
export function project(line: Line, p: LatLon, from = 0, to = Infinity): { at: number; off: number } {
  const k = Math.cos(rad(p.lat));
  const m = rad(1) * R;
  let best = { at: 0, off: Infinity };
  const start = from > 0 ? indexAt(line.dist, from) : 0;
  for (let i = start; i < line.coords.length - 1 && line.dist[i]! <= to; i++) {
    const [ax, ay] = line.coords[i]!;
    const [bx, by] = line.coords[i + 1]!;
    const dx = (bx - ax) * k * m;
    const dy = (by - ay) * m;
    const px = (p.lon - ax) * k * m;
    const py = (p.lat - ay) * m;
    const len = dx * dx + dy * dy;
    const f = len === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len));
    const off = Math.hypot(px - dx * f, py - dy * f);
    if (off < best.off) best = { at: line.dist[i]! + (line.dist[i + 1]! - line.dist[i]!) * f, off };
  }
  return best;
}

/** Evenly spaced points between two distances, ends included. */
export function sampleLine(line: Line, from: number, to: number, count: number): LatLon[] {
  if (count < 2 || to <= from) return [pointAt(line, from)];
  return Array.from({ length: count }, (_, i) => pointAt(line, from + ((to - from) * i) / (count - 1)));
}

/** Douglas-Peucker in degrees scaled by latitude. Returns the indexes to keep; `keep` is never dropped. */
export function simplify(coords: [number, number][], toleranceM: number, keep: Iterable<number> = []): number[] {
  const n = coords.length;
  if (n <= 2) return coords.map((_, i) => i);
  const m = rad(1) * R;
  const tol = toleranceM * toleranceM;
  const flag = new Uint8Array(n);
  const fixed = [...new Set([0, ...keep, n - 1])].sort((a, b) => a - b);
  for (const i of fixed) flag[i] = 1;
  const stack: [number, number][] = [];
  for (let i = 1; i < fixed.length; i++) stack.push([fixed[i - 1]!, fixed[i]!]);
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const [ax, ay] = coords[a]!;
    const k = Math.cos(rad(ay));
    const dx = (coords[b]![0] - ax) * k * m;
    const dy = (coords[b]![1] - ay) * m;
    const len = dx * dx + dy * dy;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (coords[i]![0] - ax) * k * m;
      const py = (coords[i]![1] - ay) * m;
      const f = len === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len));
      const d = (px - dx * f) ** 2 + (py - dy * f) ** 2;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol) {
      flag[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (flag[i]) out.push(i);
  return out;
}

/** Decodes a Google-style encoded polyline to [lon, lat] pairs. */
export function decodePolyline(s: string, precision = 6): [number, number][] {
  const f = 10 ** precision;
  const out: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let shift = 0;
    let v = 0;
    let b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      v |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32);
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    out.push([lon / f, lat / f]);
  }
  return out;
}
