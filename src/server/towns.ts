import { readFileSync } from "node:fs";
import { join } from "node:path";
import { distance, indexAt, project, simplify } from "@/lib/geo";
import type { LatLon, Town } from "@/lib/types";

type Row = { name: string; admin: string; country: string; pop: number; lat: number; lon: number };
let index: { rows: Row[]; grid: Map<string, Row[]> } | undefined;
const CELL = 0.25;
const cell = (lat: number, lon: number) => `${Math.floor(lat / CELL)},${Math.floor(lon / CELL)}`;

/** Towns from GeoNames, bundled with the app, biggest first. */
function load() {
  if (index) return index;
  const rows = readFileSync(join(process.cwd(), "data/towns.tsv"), "utf8").trimEnd().split("\n").map((l): Row => {
    const [name, admin, country, pop, lat, lon] = l.split("\t") as [string, string, string, string, string, string];
    return { name, admin, country, pop: +pop, lat: +lat, lon: +lon };
  });
  const grid = new Map<string, Row[]>();
  for (const r of rows) {
    const k = cell(r.lat, r.lon);
    const list = grid.get(k);
    if (list) list.push(r);
    else grid.set(k, [r]);
  }
  return (index = { rows, grid });
}

/** Towns within `within` metres of a line, in driving order. */
export function townsAlong(line: { coords: [number, number][]; dist: number[] }, within = 6000, max = 400): Town[] {
  const { grid } = load();
  const keep = simplify(line.coords, 400);
  const coarse = { coords: keep.map((i) => line.coords[i]!), dist: keep.map((i) => line.dist[i]!) };
  const total = coarse.dist.at(-1)!;
  const near = new Set<Row>();
  for (let d = 0; ; d += 8000) {
    const m = Math.min(d, total);
    const i = indexAt(coarse.dist, m);
    const a = coarse.coords[i]!;
    const b = coarse.coords[i + 1] ?? a;
    const f = b === a ? 0 : (m - coarse.dist[i]!) / (coarse.dist[i + 1]! - coarse.dist[i]! || 1);
    const lon = a[0] + (b[0] - a[0]) * f;
    const lat = a[1] + (b[1] - a[1]) * f;
    const wide = Math.ceil(0.12 / Math.max(0.2, Math.cos((lat * Math.PI) / 180)) / CELL);
    for (let y = -1; y <= 1; y++) for (let x = -wide; x <= wide; x++) for (const r of grid.get(cell(lat + y * CELL, lon + x * CELL)) ?? []) near.add(r);
    if (m >= total) break;
  }
  const out: Town[] = [];
  for (const r of near) {
    const p = project(coarse, r);
    if (p.off <= within) out.push({ ...r, at: Math.round(p.at), off: Math.round(p.off) });
  }
  return out.sort((a, b) => b.pop - a.pop).slice(0, max).sort((a, b) => a.at - b.at);
}

export function nearestTown(p: LatLon): Row | null {
  const { grid } = load();
  let best: Row | null = null;
  let d = Infinity;
  for (let ring = 0; ring <= 3 && !best; ring++)
    for (let y = -ring - 1; y <= ring + 1; y++)
      for (let x = -ring - 1; x <= ring + 1; x++)
        for (const r of grid.get(cell(p.lat + y * CELL, p.lon + x * CELL)) ?? []) {
          const m = distance(p, r);
          if (m < d) {
            d = m;
            best = r;
          }
        }
  return best;
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Town names starting with the text, biggest first. "Austin, TX" narrows by state or country. */
export function searchTowns(q: string, limit = 6): Row[] {
  const [name = "", area = ""] = plain(q).split(",").map((s) => s.trim());
  if (name.length < 2) return [];
  const out: Row[] = [];
  for (const r of load().rows) {
    if (!plain(r.name).startsWith(name)) continue;
    if (area && !plain(r.admin).startsWith(area) && !plain(r.country).startsWith(area)) continue;
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}
