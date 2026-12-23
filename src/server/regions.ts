import tzlookup from "@photostructure/tz-lookup";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "us-atlas/states-10m.json";
import { pointAt } from "@/lib/geo";
import type { LatLon, RegionStretch, ZoneStretch } from "@/lib/types";

const CODES: Record<string, string> = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL", "13": "GA", "15": "HI",
  "16": "ID", "17": "IL", "18": "IN", "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD", "25": "MA", "26": "MI", "27": "MN",
  "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH", "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND", "39": "OH",
  "40": "OK", "41": "OR", "42": "PA", "44": "RI", "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA",
  "54": "WV", "55": "WI", "56": "WY", "72": "PR",
};

type Ring = [number, number][];
type State = { code: string; name: string; polys: { box: [number, number, number, number]; rings: Ring[] }[] };

const topo = atlas as unknown as Topology<{ states: GeometryCollection<{ name: string }> }>;
const states: State[] = feature(topo, topo.objects.states).features.flatMap((f) => {
  const code = CODES[String(f.id)];
  const g = f.geometry;
  if (!code || (g.type !== "Polygon" && g.type !== "MultiPolygon")) return [];
  const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as Ring[][];
  return [{
    code, name: f.properties.name,
    polys: polys.map((rings) => {
      const xs = rings[0]!.map((p) => p[0]);
      const ys = rings[0]!.map((p) => p[1]);
      return { box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number], rings };
    }),
  }];
});

function inside(rings: Ring[], x: number, y: number): boolean {
  let hit = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  return hit;
}

/** The US state a point is in, if any. */
export function stateAt({ lat, lon }: LatLon): { code: string; name: string } | null {
  for (const s of states)
    for (const p of s.polys)
      if (lon >= p.box[0] && lat >= p.box[1] && lon <= p.box[2] && lat <= p.box[3] && inside(p.rings, lon, lat)) return s;
  return null;
}

type Line = { coords: [number, number][]; dist: number[] };

export function regionsAlong(line: Line): RegionStretch[] {
  const total = line.dist.at(-1)!;
  const step = Math.max(1000, total / 3000);
  const out: RegionStretch[] = [];
  let last: { code: string; name: string } | null = null;
  for (let d = 0; ; d += step) {
    const m = Math.min(d, total);
    // A bridge or border river can fall just outside every polygon. Stay in the last state for those.
    const s: { code: string; name: string } | null = stateAt(pointAt(line, m));
    const open = out.at(-1);
    if (s && s.code !== last?.code) {
      if (open && last) open.to = m;
      out.push({ code: s.code, name: s.name, from: out.length ? m : 0, to: m });
      last = s;
    } else if (s && open) open.to = m;
    if (m >= total) break;
  }
  return out;
}

export function zonesAlong(line: Line): ZoneStretch[] {
  const total = line.dist.at(-1)!;
  const step = Math.max(5000, total / 1000);
  const out: ZoneStretch[] = [];
  for (let d = 0; ; d += step) {
    const m = Math.min(d, total);
    const p = pointAt(line, m);
    const tz = tzlookup(p.lat, p.lon);
    const open = out.at(-1);
    if (open?.tz === tz) open.to = m;
    else {
      if (open) open.to = m;
      out.push({ tz, from: open ? m : 0, to: m });
    }
    if (m >= total) break;
  }
  out.at(-1)!.to = total + 1;
  return out;
}

export const zoneFor = (p: LatLon) => tzlookup(p.lat, p.lon);
