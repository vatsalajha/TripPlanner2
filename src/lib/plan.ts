import { indexAt, interpolate, pointAt } from "./geo";
import { fromLocal, isDark, nextMorning, sun, toLocal } from "./time";
import type { LatLon, Route, Town, Trip, TripStop, Vehicle } from "./types";

export const MILE = 1609.344;
const HOUR = 3600;
/** Plan to refill with a fifth of the tank or battery left. */
export const RESERVE = 0.2;
const FUEL_MIN = 10;
const CHARGE_MIN = 30;
const BREAK_MIN = 15;
const MEAL_MIN = 45;
/** Finish the trip rather than stop for a night when this close, as a share of the day's limit. */
const PUSH_ON = 0.12;
/** Skip a break when something else stops the car within this many seconds. */
const MERGE = 40 * 60;

export type ItemKind = "start" | "stop" | "break" | "lunch" | "dinner" | "fuel" | "night" | "end";

export type PlanItem = LatLon & {
  id: string;
  kind: ItemKind;
  /** Metres from the start of the route. */
  at: number;
  arrive: number;
  leave: number;
  tz: string;
  near?: Town;
  /** The traveller's own stop, when the item is one. */
  stop?: TripStop;
  stopIndex?: number;
  /** The tank or battery is refilled here. */
  refuel?: boolean;
  /** Miles of range left on arrival, before any refill. */
  rangeLeft: number;
};

export type PlanDay = {
  index: number;
  items: PlanItem[];
  from: number;
  to: number;
  driving: number;
  sunset: number | null;
};

export type Plan = {
  days: PlanDay[];
  items: PlanItem[];
  distance: number;
  driving: number;
  start: number;
  arrive: number;
  nights: number;
  /** Seconds of driving between sunset and sunrise. */
  dark: number;
  /** Stretches driven without a stop, for turning a distance into a time. */
  runs: { from: number; to: number; leave: number }[];
};

export const zoneAt = (route: Route, at: number) =>
  (route.zones.find((z) => at >= z.from && at < z.to) ?? route.zones.at(-1))?.tz ?? "UTC";
export const regionAt = (route: Route, at: number) => route.regions.find((r) => at >= r.from && at <= r.to);

/** The instant the car passes a distance. */
export function clockAt(plan: Plan, route: Route, at: number): number {
  const run = plan.runs.findLast((r) => at >= r.from) ?? plan.runs[0]!;
  return run.leave + (interpolate(route.dist, route.time, at) - interpolate(route.dist, route.time, run.from)) * 1000;
}

/** The town that makes the most sense to stop in, between two distances. Bigger is better, detours are worse. */
function pickTown(route: Route, from: number, to: number, ideal: number, wantBig: boolean): Town | undefined {
  let best: Town | undefined;
  let bestScore = -Infinity;
  const span = Math.max(1, to - from);
  for (const t of route.towns) {
    if (t.at < from || t.at > to) continue;
    const size = Math.min(Math.log10(Math.max(t.pop, 500)), wantBig ? 5.3 : 4.3);
    const score = size * (wantBig ? 1 : 0.6) - Math.abs(t.at - ideal) / span - t.off / 5000;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

export function buildPlan(trip: Trip, route: Route): Plan {
  const total = route.dist.at(-1)!;
  const T = (d: number) => interpolate(route.dist, route.time, d);
  const D = (t: number) => interpolate(route.time, route.dist, t);
  const usable = trip.vehicle.range * (1 - RESERVE) * MILE;
  const ev = trip.vehicle.fuel === "electric";

  const start = fromLocal(trip.depart, zoneAt(route, 0));
  const items: PlanItem[] = [];
  const runs: Plan["runs"] = [];
  const days: PlanDay[] = [];

  let pos = 0;
  let now = start;
  let dayFrom = 0;
  let dayTime = 0;
  let restTime = 0;
  let fuelFrom = 0;
  let day: PlanItem[] = [];

  const add = (kind: ItemKind, at: number, minutes: number, extra: Partial<PlanItem> = {}): PlanItem => {
    const p = extra.near && !extra.stop ? extra.near : (extra.stop ?? pointAt(route, at));
    const item: PlanItem = {
      id: `${kind}-${Math.round(at)}-${items.length}`, kind, at, arrive: now, leave: now + minutes * 60000,
      tz: zoneAt(route, at), rangeLeft: Math.max(0, trip.vehicle.range - (at - fuelFrom) / MILE), ...extra, lat: p.lat, lon: p.lon,
    };
    items.push(item);
    day.push(item);
    now = item.leave;
    return item;
  };
  const drive = (to: number) => {
    runs.push({ from: pos, to, leave: now });
    const s = T(to) - T(pos);
    now += s * 1000;
    dayTime += s;
    restTime += s;
    pos = to;
  };
  const closeDay = () => {
    const mid = pointAt(route, pos);
    days.push({
      index: days.length, items: day, from: dayFrom, to: pos, driving: dayTime,
      sunset: sun(day.at(-1)!.arrive, mid.lat, mid.lon)?.set ?? null,
    });
  };
  const sleep = (item: PlanItem, nights: number) => {
    closeDay();
    // Arriving after midnight still counts as the night before.
    const late = +toLocal(item.arrive, item.tz).slice(11, 13) < 5;
    now = Math.max(item.arrive, nextMorning(item.arrive, item.tz, trip.dayStart, late ? nights - 1 : nights));
    item.leave = now;
    dayFrom = pos;
    dayTime = 0;
    restTime = 0;
    day = [item];
  };

  add("start", 0, 0, { stop: trip.stops[0], stopIndex: 0 });
  let next = 1;

  for (let guard = 0; guard < 2000; guard++) {
    const goalAt = route.dist[route.marks[next]!]!;
    const limit = trip.dayHours * HOUR;
    const left = limit - dayTime;
    const toGoal = T(goalAt) - T(pos);
    const goal = trip.stops[next]!;
    const isEnd = next === trip.stops.length - 1;
    const goalSleeps = isEnd || goal.nights > 0;

    const nightAt = toGoal > left + (goalSleeps ? limit * PUSH_ON : 0) ? D(T(pos) + left) : Infinity;
    const fuelAt = fuelFrom + usable;
    const breakAt = D(T(pos) + Math.max(0, trip.breakHours * HOUR - restTime));
    const soonest = Math.min(goalAt, nightAt);

    if (fuelAt < soonest) {
      const low = Math.max(pos + 1, fuelFrom + usable * 0.72);
      // Pull the refill forward to the break when the two fall close together.
      const ideal = breakAt > low && breakAt < fuelAt ? breakAt : fuelAt - usable * 0.08;
      const near = pickTown(route, low, fuelAt, ideal, false);
      const at = near?.at ?? Math.max(low, Math.min(ideal, fuelAt));
      if (T(at) - T(pos) <= T(breakAt) - T(pos) + MERGE) {
        drive(at);
        const meal = mealAt(now, zoneAt(route, at));
        const rests = restTime > trip.breakHours * HOUR * 0.5;
        const min = Math.max(ev ? CHARGE_MIN : FUEL_MIN, rests ? (meal ? MEAL_MIN : BREAK_MIN) : 0);
        add(rests && meal ? meal : "fuel", at, min, { near, refuel: true });
        fuelFrom = at;
        if (rests || ev) restTime = 0;
        continue;
      }
    }

    if (breakAt < soonest && T(soonest) - T(breakAt) > MERGE) {
      const lo = Math.max(pos + 1, D(T(breakAt) - 25 * 60));
      const hi = Math.min(soonest, D(T(breakAt) + 15 * 60));
      const near = pickTown(route, lo, hi, breakAt, false);
      drive(near?.at ?? breakAt);
      const meal = mealAt(now, zoneAt(route, pos));
      add(meal ?? "break", pos, meal ? MEAL_MIN : BREAK_MIN, { near });
      restTime = 0;
      continue;
    }

    if (nightAt < goalAt) {
      const lo = Math.max(pos + 1, D(T(nightAt) - 60 * 60));
      const hi = Math.min(goalAt, D(T(nightAt) + 15 * 60));
      const near = left > 0 ? pickTown(route, lo, hi, nightAt, true) : undefined;
      drive(near?.at ?? nightAt);
      sleep(add("night", pos, 0, { near }), 1);
      continue;
    }

    drive(goalAt);
    if (isEnd) {
      add("end", goalAt, 0, { stop: goal, stopIndex: next });
      break;
    }
    const refuel = goal.kind === "fuel" || goal.kind === "charging";
    const item = add("stop", goalAt, goal.nights ? 0 : goal.stay, { stop: goal, stopIndex: next, refuel });
    if (refuel) fuelFrom = goalAt;
    if (goal.nights) sleep(item, goal.nights);
    else if (goal.stay >= 10) restTime = 0;
    next++;
  }
  closeDay();

  let dark = 0;
  for (const r of runs) {
    const a = T(r.from);
    const b = T(r.to);
    const step = 300;
    for (let t = a; t < b; t += step) {
      const p = pointAt(route, D(t));
      if (isDark(r.leave + (t - a) * 1000, p.lat, p.lon)) dark += Math.min(step, b - t);
    }
  }

  const nights = items.reduce((n, i) => n + (i.kind === "night" ? 1 : (i.kind === "stop" ? (i.stop?.nights ?? 0) : 0)), 0);
  return { days, items, distance: total, driving: route.time.at(-1)!, start, arrive: now, nights, dark, runs };
}

function mealAt(epoch: number, tz: string): "lunch" | "dinner" | null {
  const local = toLocal(epoch, tz);
  const m = +local.slice(11, 13) * 60 + +local.slice(14, 16);
  if (m >= 11 * 60 && m <= 14 * 60) return "lunch";
  if (m >= 17 * 60 && m <= 20 * 60) return "dinner";
  return null;
}

/** Distances worth a forecast: every item, plus a point roughly each hour on the road. */
export function weatherPoints(plan: Plan, route: Route, cap = 48): (LatLon & { at: number; time: number })[] {
  const out: (LatLon & { at: number; time: number })[] = [];
  const add = (at: number, time: number) => out.push({ ...pointAt(route, at), at, time });
  for (const i of plan.items) {
    add(i.at, i.arrive);
    // A long stay has two weathers: the one you arrive in and the one you leave in.
    if (i.leave - i.arrive >= HOUR * 1000) add(i.at, i.leave);
  }
  const step = Math.max(HOUR, plan.driving / Math.max(8, cap - out.length));
  for (const r of plan.runs) {
    const a = interpolate(route.dist, route.time, r.from);
    const b = interpolate(route.dist, route.time, r.to);
    const n = Math.floor((b - a) / step);
    for (let i = 1; i <= n; i++) if (b - (a + i * step) > step / 2) add(interpolate(route.time, route.dist, a + i * step), r.leave + i * step * 1000);
  }
  return out.sort((x, y) => x.time - y.time);
}

export type FuelUse = { units: number; cost: number | null; co2Kg: number | null; byRegion: { code: string; units: number; price: number }[] };

// Tailpipe grams of CO2 per gallon burned, US EPA.
const CO2_PER_GALLON: Partial<Record<Vehicle["fuel"], number>> = { regular: 8887, midgrade: 8887, premium: 8887, diesel: 10180 };

/** Gallons or kWh for the drive. Stretches at 50 mph or faster use the highway rating, the rest the city one. */
export function fuelUse(route: Route, v: Vehicle, priceFor: (region: string | undefined) => number | null): FuelUse {
  const by = new Map<string, number>();
  for (let i = 1; i < route.dist.length; i++) {
    const m = route.dist[i]! - route.dist[i - 1]!;
    const s = route.time[i]! - route.time[i - 1]!;
    if (m <= 0) continue;
    const rate = s > 0 && m / s < 22.35 ? v.city : v.highway;
    const code = regionAt(route, (route.dist[i]! + route.dist[i - 1]!) / 2)?.code ?? "";
    by.set(code, (by.get(code) ?? 0) + m / MILE / rate);
  }
  let units = 0;
  let cost: number | null = 0;
  const byRegion: FuelUse["byRegion"] = [];
  for (const [code, u] of by) {
    units += u;
    const price = priceFor(code || undefined);
    if (price === null) cost = null;
    else {
      if (cost !== null) cost += u * price;
      byRegion.push({ code, units: u, price });
    }
  }
  const miles = route.dist.at(-1)! / MILE;
  const perGallon = CO2_PER_GALLON[v.fuel];
  const co2Kg = v.fuel === "electric" ? null : perGallon ? (units * perGallon) / 1000 : v.co2 ? (miles * v.co2) / 1000 : null;
  return { units, cost, co2Kg, byRegion };
}

/** An earlier or later start the same day that cuts night driving by at least 20 minutes, if there is one. */
export function betterStart(trip: Trip, route: Route, plan: Plan): { depart: string; dark: number } | null {
  if (plan.dark < 20 * 60) return null;
  const [day, time] = trip.depart.split("T") as [string, string];
  const mins = +time.slice(0, 2) * 60 + +time.slice(3);
  let best: { depart: string; dark: number; shift: number } | null = null;
  for (let shift = -240; shift <= 240; shift += 30) {
    const m = mins + shift;
    if (shift === 0 || m < 5 * 60 || m > 14 * 60) continue;
    const depart = `${day}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const dark = buildPlan({ ...trip, depart }, route).dark;
    if (dark > plan.dark - 20 * 60) continue;
    if (!best || dark < best.dark - 60 || (Math.abs(dark - best.dark) <= 60 && Math.abs(shift) < Math.abs(best.shift))) best = { depart, dark, shift };
  }
  return best && { depart: best.depart, dark: best.dark };
}

/** Puts a new stop where it falls along the route, leaving the first and last stops alone. */
export function insertIndex(route: Route, stopCount: number, at: number): number {
  for (let i = 1; i < stopCount; i++) if (route.dist[route.marks[i]!]! > at) return i;
  return stopCount - 1;
}

/** The roads driven between two distances, short connectors dropped. */
export function roadsBetween(route: Route, from: number, to: number, max = 3): { ref: string; metres: number }[] {
  const out: { ref: string; metres: number }[] = [];
  for (const r of route.roads) {
    const m = Math.min(r.to, to) - Math.max(r.from, from);
    if (m <= 0) continue;
    const same = out.find((o) => o.ref === r.ref);
    if (same) same.metres += m;
    else out.push({ ref: r.ref, metres: m });
  }
  const big = out.filter((o) => o.metres > Math.max(3 * MILE, (to - from) * 0.12)).sort((a, b) => b.metres - a.metres).slice(0, max);
  return out.filter((o) => big.includes(o));
}

/** Index range of vertices between two distances. */
export const slice = (route: Route, from: number, to: number) =>
  [indexAt(route.dist, from), Math.min(route.coords.length - 1, indexAt(route.dist, to) + 1)] as const;
