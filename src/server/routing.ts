import { bestOrder } from "@/lib/order";
import { decodePolyline, simplify } from "@/lib/geo";
import type { LatLon, RoadStretch, Route, RouteResponse, Trip } from "@/lib/types";
import { UserError } from "./api";
import { getJson, UpstreamError } from "./http";
import { regionsAlong, zonesAlong } from "./regions";
import { townsAlong } from "./towns";

const OSRM = (process.env.OSRM_URL ?? "https://router.project-osrm.org").replace(/\/$/, "");
const VALHALLA = (process.env.VALHALLA_URL ?? "https://valhalla1.openstreetmap.de").replace(/\/$/, "");
const DAY = 86400;
const MAX_VERTICES = 4500;

type Raw = {
  coords: [number, number][];
  dist: number[];
  time: number[];
  marks: number[];
  steps: { ref: string; metres: number }[];
  tollMeters: number | null;
  ferry: boolean;
  source: Route["source"];
};

/** Collapses turn-by-turn steps into stretches a person would describe: "I 40 for 214 miles". */
export function toStretches(steps: Raw["steps"], total: number): RoadStretch[] {
  const sum = steps.reduce((s, x) => s + x.metres, 0) || 1;
  const out: RoadStretch[] = [];
  let at = 0;
  for (const s of steps) {
    const m = (s.metres / sum) * total;
    const last = out.at(-1);
    if (s.ref && last?.ref === s.ref) last.to = at + m;
    // Ramps and short connectors belong to the road before them.
    else if (last && (!s.ref || m < 1600)) last.to = at + m;
    else out.push({ ref: s.ref, from: last ? last.to : 0, to: at + m });
    at += m;
  }
  const merged: RoadStretch[] = [];
  for (const s of out) {
    const last = merged.at(-1);
    if (last && (last.ref === s.ref || !s.ref)) last.to = s.to;
    else if (last && !last.ref) {
      last.ref = s.ref;
      last.to = s.to;
    } else merged.push(s);
  }
  return merged.filter((s) => s.ref);
}

function finish(raw: Raw, id: string): Route {
  let tolerance = 12;
  let keep = simplify(raw.coords, tolerance, raw.marks);
  while (keep.length > MAX_VERTICES) keep = simplify(raw.coords, (tolerance *= 1.7), raw.marks);
  const line = {
    coords: keep.map((i) => raw.coords[i]!.map((v) => +v.toFixed(5)) as [number, number]),
    dist: keep.map((i) => Math.round(raw.dist[i]!)),
  };
  const at = new Map(keep.map((v, i) => [v, i]));
  return {
    id, ...line,
    time: keep.map((i) => Math.round(raw.time[i]!)),
    marks: raw.marks.map((m) => at.get(m)!),
    roads: toStretches(raw.steps, line.dist.at(-1)!).map((r) => ({ ref: r.ref, from: Math.round(r.from), to: Math.round(r.to) })),
    regions: regionsAlong(line), zones: zonesAlong(line), towns: townsAlong(line),
    tollMeters: raw.tollMeters, ferry: raw.ferry, source: raw.source,
  };
}

const roadName = (ref?: string, name?: string) => (ref?.split(";")[0]?.trim() || name || "").trim();

/** Valhalla mixes names and signed numbers, "I 80 East" among them. Numbers win, without the direction. */
export function valhallaName(names: string[] = []): string {
  const plain = names.map((n) => n.replace(/ (North|South|East|West)(bound)?$/, ""));
  return plain.find((n) => /^[A-Z]{1,3}[ -]?\d+\w?$/.test(n)) ?? names[0] ?? "";
}

type OsrmRoute = {
  distance: number;
  duration: number;
  geometry: string;
  legs: { annotation: { distance: number[]; duration: number[] }; steps: { distance: number; mode: string; ref?: string; name?: string }[] }[];
};

export function fromOsrm(r: OsrmRoute): Raw {
  const coords = decodePolyline(r.geometry, 6);
  const dist = [0];
  const time = [0];
  const marks = [0];
  for (const leg of r.legs) {
    leg.annotation.distance.forEach((d, i) => {
      dist.push(dist.at(-1)! + d);
      time.push(time.at(-1)! + leg.annotation.duration[i]!);
    });
    marks.push(dist.length - 1);
  }
  if (dist.length !== coords.length) throw new UpstreamError("The routing service", "sent a route that does not line up");
  // Segment times leave out waiting at turns. Scale so the total matches the router's own.
  const f = time.at(-1)! > 0 ? r.duration / time.at(-1)! : 1;
  return {
    coords, dist, time: time.map((t) => t * f), marks,
    steps: r.legs.flatMap((l) => l.steps.map((s) => ({ ref: roadName(s.ref, s.name), metres: s.distance }))),
    tollMeters: null, ferry: r.legs.some((l) => l.steps.some((s) => s.mode === "ferry")), source: "OSRM",
  };
}

type ValhallaTrip = {
  legs: {
    shape: string;
    maneuvers: { length: number; time: number; begin_shape_index: number; end_shape_index: number; street_names?: string[]; toll?: boolean; travel_type?: string; type: number }[];
  }[];
};

export function fromValhalla(t: ValhallaTrip): Raw {
  const coords: [number, number][] = [];
  const dist: number[] = [];
  const time: number[] = [];
  const marks = [0];
  const steps: Raw["steps"] = [];
  let toll = 0;
  let ferry = false;
  let d = 0;
  let s = 0;
  for (const leg of t.legs) {
    const shape = decodePolyline(leg.shape, 6);
    const base = coords.length ? coords.length - 1 : 0;
    if (!coords.length) {
      coords.push(shape[0]!);
      dist.push(0);
      time.push(0);
    }
    for (const m of leg.maneuvers) {
      const metres = m.length * 1000;
      steps.push({ ref: valhallaName(m.street_names), metres });
      if (m.toll) toll += metres;
      if (m.type === 28) ferry = true;
      const n = m.end_shape_index - m.begin_shape_index;
      // Valhalla times whole maneuvers. Share the time out by the length of each piece.
      const pieces = Array.from({ length: n }, (_, i) => {
        const a = shape[m.begin_shape_index + i]!;
        const b = shape[m.begin_shape_index + i + 1]!;
        return Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]);
      });
      const sum = pieces.reduce((x, y) => x + y, 0) || 1;
      pieces.forEach((p, i) => {
        d += (metres * p) / sum;
        s += (m.time * p) / sum;
        coords[base + m.begin_shape_index + i + 1] = shape[m.begin_shape_index + i + 1]!;
        dist[base + m.begin_shape_index + i + 1] = d;
        time[base + m.begin_shape_index + i + 1] = s;
      });
    }
    marks.push(coords.length - 1);
  }
  return { coords, dist, time, marks, steps, tollMeters: toll, ferry, source: "Valhalla" };
}

const path = (stops: LatLon[]) => stops.map((s) => `${s.lon.toFixed(5)},${s.lat.toFixed(5)}`).join(";");

async function osrm(stops: LatLon[]): Promise<Raw[]> {
  const alt = stops.length === 2 ? "3" : "false";
  const url = `${OSRM}/route/v1/driving/${path(stops)}?overview=full&geometries=polyline6&steps=true&annotations=duration,distance&alternatives=${alt}`;
  try {
    const r = await getJson<{ code: string; routes: OsrmRoute[] }>(url, { service: "The routing service", ttl: DAY, timeout: 25000 });
    return r.routes.map(fromOsrm);
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 400) throw new UserError("There is no way to drive between those places. Check that each one can be reached by road.");
    throw e;
  }
}

async function valhalla(stops: LatLon[], avoid: Trip["avoid"]): Promise<Raw[]> {
  const body = {
    locations: stops.map((s) => ({ lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), type: "break" })),
    costing: "auto",
    costing_options: { auto: { use_tolls: avoid.tolls ? 0 : 0.5, use_highways: avoid.highways ? 0 : 0.5, use_ferry: avoid.ferries ? 0 : 0.5 } },
    units: "kilometers",
  };
  const url = `${VALHALLA}/route?json=${encodeURIComponent(JSON.stringify(body))}`;
  try {
    const r = await getJson<{ trip: ValhallaTrip }>(url, { service: "The routing service", ttl: DAY, timeout: 25000 });
    return [fromValhalla(r.trip)];
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 400) throw new UserError("No route avoids all of that. Turn off one of the things to avoid, or move a stop closer.");
    throw e;
  }
}

/** Routes in order of preference. Asking to avoid something needs Valhalla; everything else uses OSRM. */
export async function findRoutes(stops: LatLon[], avoid: Trip["avoid"]): Promise<RouteResponse> {
  const picky = avoid.tolls || avoid.highways || avoid.ferries;
  let raw: Raw[];
  let notice: string | undefined;
  if (picky) {
    try {
      raw = await valhalla(stops, avoid);
      if (avoid.tolls && raw[0]!.tollMeters) notice = "This route still has a toll on it. The router found no reasonable way around.";
      else if (avoid.ferries && raw[0]!.ferry) notice = "This route still takes a ferry. The router found no way around.";
    } catch (e) {
      if (e instanceof UserError) throw e;
      raw = await osrm(stops);
      notice = "The router that can avoid tolls, highways and ferries is not answering. This route does not avoid them.";
    }
  } else {
    try {
      raw = await osrm(stops);
    } catch (e) {
      if (e instanceof UserError) throw e;
      raw = await valhalla(stops, avoid);
    }
  }
  if (raw[0]!.dist.at(-1)! < 200) throw new UserError("Those places are next to each other. Pick a destination further away.");
  return { routes: raw.map((r, i) => finish(r, `r${i}`)), notice };
}

/** Drive-time order for the stops, first and last kept in place. */
export async function orderStops(stops: LatLon[]): Promise<number[]> {
  const r = await getJson<{ durations: (number | null)[][] }>(`${OSRM}/table/v1/driving/${path(stops)}?annotations=duration`, { service: "The routing service", ttl: DAY });
  if (r.durations.some((row) => row.some((v) => v === null))) throw new UserError("Some of these stops cannot be reached from each other by road.");
  return bestOrder(r.durations as number[][]);
}
