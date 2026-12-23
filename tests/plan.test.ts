import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { betterStart, buildPlan, clockAt, fuelUse, insertIndex, MILE, RESERVE, roadsBetween, weatherPoints } from "@/lib/plan";
import { itemTitle, toGpx, toIcs, googleMapsUrl } from "@/lib/export";
import { toLocal } from "@/lib/time";
import type { Route } from "@/lib/types";
import { resetHttp } from "@/server/http";
import { findRoutes } from "@/server/routing";
import { DENVER, makeTrip, SF, SLC } from "./helpers";
import { install } from "./fake-services.mjs";

const real = globalThis.fetch;
const none = { tolls: false, highways: false, ferries: false };
let route: Route;
beforeAll(async () => {
  install();
  resetHttp();
  route = (await findRoutes([SF, DENVER], none)).routes[0]!;
});
beforeEach(() => resetHttp());
afterAll(() => void (globalThis.fetch = real));

describe("route", () => {
  it("lines up distance, time and stops", () => {
    expect(route.coords.length).toBe(route.dist.length);
    expect(route.time.length).toBe(route.dist.length);
    expect(route.dist[route.marks[1]!]).toBe(route.dist.at(-1));
    for (let i = 1; i < route.dist.length; i++) expect(route.dist[i]!).toBeGreaterThanOrEqual(route.dist[i - 1]!);
  });
  it("names the states, time zones and towns in driving order", () => {
    expect(route.regions.map((r) => r.code)).toEqual(["CA", "NV", "UT", "WY", "CO"]);
    expect(route.zones.map((z) => z.tz)).toEqual(["America/Los_Angeles", "America/Denver"]);
    const names = route.towns.map((t) => t.name);
    for (const [a, b] of [["Sacramento", "Reno"], ["Reno", "Elko"], ["Elko", "Laramie"]] as const) expect(names.indexOf(a)).toBeLessThan(names.indexOf(b));
  });
  it("describes roads without the connectors", () => {
    expect(roadsBetween(route, 0, route.dist.at(-1)!).map((r) => r.ref)).toEqual(["I 80", "I 25"]);
  });
});

describe("plan", () => {
  it("keeps every day inside the driving limit and every refill inside the range", () => {
    for (const dayHours of [4, 6, 8, 11]) for (const range of [120, 250, 400, 600]) for (const breakHours of [1.5, 2.5, 4]) {
      const trip = makeTrip({ dayHours, breakHours, vehicle: { ...makeTrip().vehicle, range } });
      const p = buildPlan(trip, route);
      expect(p.items.at(-1)!.kind).toBe("end");
      expect(p.days.reduce((s, d) => s + d.driving, 0)).toBeCloseTo(p.driving, 0);
      for (const d of p.days) expect(d.driving).toBeLessThanOrEqual(dayHours * 3600 * 1.12 + 15 * 60 + 1);
      let last = 0;
      for (const i of p.items) {
        expect((i.at - last) / MILE).toBeLessThanOrEqual(range * (1 - RESERVE) + 0.1);
        if (i.refuel) last = i.at;
      }
      for (let i = 1; i < p.items.length; i++) {
        expect(p.items[i]!.at).toBeGreaterThanOrEqual(p.items[i - 1]!.at);
        expect(p.items[i]!.arrive).toBeGreaterThanOrEqual(p.items[i - 1]!.leave);
      }
    }
  });
  it("sleeps in real towns and leaves at the chosen hour, local time", () => {
    const p = buildPlan(makeTrip(), route);
    const nights = p.items.filter((i) => i.kind === "night");
    expect(nights.length).toBe(p.nights);
    expect(nights.length).toBeGreaterThan(0);
    for (const n of nights) {
      expect(n.near?.pop).toBeGreaterThan(1000);
      expect(toLocal(n.leave, n.tz).slice(11)).toBe("08:00");
    }
  });
  it("drives on when the destination is close to the day's limit", async () => {
    const short = (await findRoutes([SF, SLC], none)).routes[0]!;
    const hours = short.time.at(-1)! / 3600;
    const nights = (dayHours: number) => buildPlan(makeTrip({ stops: [SF, SLC], dayHours }), short).nights;
    expect([nights(hours / 1.08), nights(hours / 1.2)]).toEqual([0, 1]);
  });
  it("honours stays, nights and refills at the traveller's own stops", async () => {
    const via = (await findRoutes([SF, SLC, DENVER], none)).routes[0]!;
    const p = buildPlan(makeTrip({ stops: [SF, { ...SLC, nights: 2 }, DENVER], dayHours: 12 }), via);
    const slc = p.items.find((i) => i.stop?.id === "slc")!;
    expect((slc.leave - slc.arrive) / 3600000).toBeGreaterThan(30);
    expect(p.nights).toBe(2);
    const f = buildPlan(makeTrip({ stops: [SF, { ...SLC, kind: "fuel", stay: 10 }, DENVER], dayHours: 12 }), via);
    expect(f.items.find((i) => i.stop?.id === "slc")!.refuel).toBe(true);
  });
  it("turns distances into times that agree with the itinerary", () => {
    const p = buildPlan(makeTrip(), route);
    for (const i of p.items.slice(1, -1)) expect(Math.abs(clockAt(p, route, i.at - 1) - i.arrive)).toBeLessThan(120000);
    const w = weatherPoints(p, route);
    expect(w.length).toBeLessThanOrEqual(48);
    expect(w.map((x) => x.time)).toEqual([...w.map((x) => x.time)].sort((a, b) => a - b));
  });
  it("asks for the weather on arrival and again on leaving after a night", () => {
    const p = buildPlan(makeTrip(), route);
    const night = p.items.find((i) => i.kind === "night")!;
    const times = weatherPoints(p, route).filter((x) => x.at === night.at).map((x) => x.time);
    expect(times).toEqual([night.arrive, night.leave]);
  });
  it("suggests a start that really does cut night driving", () => {
    const trip = makeTrip({ depart: "2027-12-12T13:00" });
    const p = buildPlan(trip, route);
    const b = betterStart(trip, route, p)!;
    expect(b.dark).toBeLessThan(p.dark);
    expect(buildPlan({ ...trip, depart: b.depart }, route).dark).toBe(b.dark);
  });
  it("puts new stops in driving order", () => {
    expect(insertIndex(route, 2, 1000)).toBe(1);
  });
});

describe("fuel", () => {
  it("costs highway miles at the highway rating, by state when prices differ", () => {
    const v = makeTrip().vehicle;
    const miles = route.dist.at(-1)! / MILE;
    const flat = fuelUse(route, v, () => 3);
    expect(flat.units).toBeCloseTo(miles / 32, 1);
    expect(flat.cost).toBeCloseTo((miles / 32) * 3, 0);
    expect(flat.co2Kg).toBeCloseTo((miles / 32) * 8.887, 0);
    expect(fuelUse(route, v, (r) => (r === "CA" ? 5 : 3)).cost!).toBeGreaterThan(flat.cost!);
    expect(fuelUse(route, v, (r) => (r === "WY" ? null : 3)).cost).toBeNull();
  });
});

describe("exports", () => {
  it("writes GPX and iCalendar that escape names", () => {
    const trip = makeTrip({ stops: [{ ...SF, name: 'Joe & "Ann" <x>' }, { ...DENVER, name: "Denver; Colorado, USA" }] });
    const p = buildPlan(trip, route);
    const gpx = toGpx(trip, route, p);
    expect(gpx).not.toContain("<x>");
    expect(gpx.match(/<trkpt/g)!.length).toBe(route.coords.length);
    const ics = toIcs(trip, p);
    expect(ics.match(/BEGIN:VEVENT/g)!.length).toBe(p.days.length);
    expect(ics).toContain("Denver\\; Colorado\\, USA");
    for (const l of ics.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(googleMapsUrl(trip)).toContain("travelmode=driving");
    expect(itemTitle(p.items[0]!)).toBe('Joe & "Ann" <x>');
  });
});
