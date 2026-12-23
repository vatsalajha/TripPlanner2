import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { endpoint } from "@/server/api";
import { findArticles } from "@/lib/articles";
import { codeFromSymbol, conditions, readHour } from "@/server/conditions";
import { PNG } from "pngjs";
import { elevation, pixel } from "@/server/elevation";
import { getJson, resetHttp } from "@/server/http";
import { fromPhoton, searchPlaces } from "@/server/places";
import { stateAt } from "@/server/regions";
import { findRoutes, fromValhalla, orderStops, toStretches, valhallaName } from "@/server/routing";
import { findStops, overpassQuery, toPlaces } from "@/server/stops";
import { nearestTown, searchTowns } from "@/server/towns";
import { statePrices, toVehicle, vehicleMenu } from "@/server/vehicles";
import { DENVER, SF, SLC } from "./helpers";
import { install } from "./fake-services.mjs";

const real = globalThis.fetch;
beforeEach(() => {
  resetHttp();
  install();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  globalThis.fetch = real;
  vi.restoreAllMocks();
});
const down = (host: string) => install((url: string) => (url.includes(host) ? new Response("no", { status: 503 }) : undefined));
const none = { tolls: false, highways: false, ferries: false };

describe("http", () => {
  it("asks once for many callers and remembers the answer", async () => {
    let n = 0;
    install((url: string) => (url.includes("x.test") ? (n++, Response.json({ n })) : undefined));
    const get = () => getJson<{ n: number }>("https://x.test/", { service: "X", ttl: 60 });
    expect(await Promise.all([get(), get(), get()])).toEqual([{ n: 1 }, { n: 1 }, { n: 1 }]);
    await get();
    expect(n).toBe(1);
  });
  it("stops asking a host that keeps failing", async () => {
    let n = 0;
    install((url: string) => (url.includes("flaky.test") ? (n++, new Response("", { status: 503 })) : undefined));
    for (let i = 0; i < 5; i++) await expect(getJson(`https://flaky.test/${i}`, { service: "X", ttl: 1, retries: 0 })).rejects.toThrow();
    expect(n).toBe(2);
  });
  it("retries server errors but not refusals", async () => {
    const seen: string[] = [];
    install((url: string) => (url.includes(".test") ? (seen.push(url), new Response("", { status: url.includes("bad") ? 400 : 500 })) : undefined));
    await expect(getJson("https://bad.test/", { service: "X", ttl: 1 })).rejects.toThrow("400");
    await expect(getJson("https://err.test/", { service: "X", ttl: 1 })).rejects.toThrow("500");
    expect(seen).toEqual(["https://bad.test/", "https://err.test/", "https://err.test/"]);
  });
});

describe("endpoint", () => {
  const h = endpoint({ name: "t", perMinute: 3, schema: z.object({ a: z.coerce.number() }) }, async ({ a }) => ({ a }));
  const call = (q: string, ip: string) => h(new Request(`http://localhost/?${q}`, { headers: { "x-forwarded-for": ip } }));
  it("checks input and limits each visitor on their own", async () => {
    expect((await call("a=x", "1")).status).toBe(400);
    expect(await (await call("a=2", "1")).json()).toEqual({ a: 2 });
    await call("a=2", "1");
    expect((await call("a=2", "1")).status).toBe(429);
    expect((await call("a=2", "2")).status).toBe(200);
  });
});

describe("places", () => {
  it("falls back to the bundled towns when search is down", async () => {
    down("photon");
    const r = await searchPlaces("winnem");
    expect(r.limited).toBe(true);
    expect(r.places[0]).toMatchObject({ name: "Winnemucca", detail: "NV, United States" });
  });
  it("drops duplicates and builds a readable detail line", () => {
    const f = { geometry: { coordinates: [-1, 2] as [number, number] }, properties: { name: "Cafe", street: "Main St", housenumber: "5", city: "Elko", state: "Nevada", country: "United States" } };
    expect(fromPhoton({ features: [f, f] })).toEqual([expect.objectContaining({ name: "Cafe", detail: "5 Main St, Elko, Nevada, United States", lat: 2, lon: -1 })]);
  });
  it("narrows towns by state and finds the nearest", () => {
    expect(searchTowns("Portland, ME")[0]).toMatchObject({ admin: "ME" });
    expect(nearestTown({ lat: 35.2, lon: -114.05 })?.name).toBe("Kingman");
    expect(stateAt({ lat: 35.2, lon: -114.05 })?.code).toBe("AZ");
    expect(stateAt({ lat: 51.5, lon: -0.1 })).toBeNull();
  });
});

describe("routing", () => {
  it("says so when it cannot avoid what was asked", async () => {
    down("valhalla");
    const r = await findRoutes([SF, DENVER], { ...none, tolls: true });
    expect(r.notice).toMatch(/does not avoid/);
    expect(r.routes[0]!.source).toBe("OSRM");
  });
  it("explains an impossible route", async () => {
    install((url: string) => (url.includes("osrm") ? Response.json({ code: "NoRoute" }, { status: 400 }) : undefined));
    await expect(findRoutes([SF, DENVER], none)).rejects.toThrow(/no way to drive/);
  });
  it("reads tolls and ferries from Valhalla and keeps legs joined", async () => {
    // Two one-segment legs along the equator, encoded at six decimals.
    const r = fromValhalla({ legs: [
      { shape: "??_c`|@?", maneuvers: [{ length: 100, time: 3600, begin_shape_index: 0, end_shape_index: 1, street_names: ["I 90"], toll: true, type: 1 }] },
      { shape: "_c`|@?_c`|@?", maneuvers: [{ length: 50, time: 1800, begin_shape_index: 0, end_shape_index: 1, type: 28 }] },
    ] });
    expect(r).toMatchObject({ dist: [0, 100000, 150000], time: [0, 3600, 5400], marks: [0, 1, 2], tollMeters: 100000, ferry: true });
    expect(r.coords).toHaveLength(3);
  });
  it("prefers a road's number over its name", () => {
    expect([["I 80 East", "Eisenhower Highway"], ["Main Street"], ["Skyline Drive", "CA 35"], undefined].map((n) => valhallaName(n))).toEqual(["I 80", "Main Street", "CA 35", ""]);
  });
  it("folds ramps into the road before them", () => {
    expect(toStretches([{ ref: "Main St", metres: 500 }, { ref: "I 5", metres: 90000 }, { ref: "", metres: 400 }, { ref: "I 5", metres: 9100 }], 100000).map((s) => s.ref)).toEqual(["Main St", "I 5"]);
  });
  it("orders stops by drive time", async () => {
    const reno = { lat: 39.53, lon: -119.81 };
    expect(await orderStops([SF, SLC, reno, DENVER])).toEqual([0, 2, 1, 3]);
  });
});

describe("stops", () => {
  it("never passes on an unsafe link", async () => {
    const r = await findStops("food", [SF], 3000, false);
    expect(r.places.map((p) => p.website)).toEqual(["https://example.com/", undefined, undefined]);
    expect(r.places[0]).toMatchObject({ type: "American restaurant", hours: "Mo-Su 07:00-21:00" });
  });
  it("adds articles to sights that have one", async () => {
    const { places } = await findStops("sights", [SF, DENVER], 8000, true);
    const found = await findArticles(places);
    expect(places.map((p) => found.has(p.id))).toEqual([true, true, false]);
  });
  it("tries the next database when one is down", async () => {
    install((url: string) => (url.includes("overpass-api.de") ? new Response("", { status: 504 }) : url.includes("private.coffee") ? Response.json({ elements: [{ type: "node", id: 1, lat: 1, lon: 1, tags: { amenity: "fuel" } }] }) : undefined));
    expect((await findStops("fuel", [SF], 1000, false)).places).toHaveLength(1);
  });
  it("falls back to the plain search, inside the same distance, and says so", async () => {
    const f = (osm_id: number, lat: number) => ({ geometry: { coordinates: [SF.lon, lat] }, properties: { osm_type: "W", osm_id, osm_key: "tourism", osm_value: "motel", name: `Motel ${osm_id}` } });
    install((url: string) => (url.includes("overpass") ? new Response("", { status: 504 }) : url.includes("/reverse") ? Response.json({ features: [f(1, SF.lat + 0.01), f(2, SF.lat + 0.2)] }) : undefined));
    const r = await findStops("lodging", [SF], 5000, false);
    expect(r.limited).toBe(true);
    expect(r.places.map((p) => [p.id, p.name, p.type])).toEqual([["w1", "Motel 1", "Motel"]]);
  });
  it("skips closed places and merges doubles", () => {
    const e = (id: number, tags = {}) => ({ type: "node", id, lat: 1, lon: 1, tags: { amenity: "restaurant", name: "A", ...tags } });
    expect(toPlaces("food", [e(1), e(2), e(3, { name: "B", disused: "yes" })])).toHaveLength(1);
    expect(overpassQuery("fuel", [SF, DENVER], 2000, false)).toContain("around:2000,37.7749,-122.4194,39.7392,-104.9847");
  });
});

describe("conditions", () => {
  const now = Date.parse("2027-01-10T12:00Z");
  const at = (h: number) => [{ ...SF, time: now + h * 3600000 }, { ...DENVER, time: now + (h + 20) * 3600000 }];
  it("reads the hour the car arrives", async () => {
    const r = await conditions(at(5), now);
    expect(r).toMatchObject({ status: "ok", alertsStatus: "ok" });
    expect(r.weather.every(Boolean)).toBe(true);
  });
  it("is plain about trips past the forecast and services that fail", async () => {
    expect((await conditions(at(24 * 40), now)).status).toBe("too-far");
    install((url: string) => (/open-meteo|met\.no/.test(url) ? new Response("", { status: 503 }) : undefined));
    const r = await conditions(at(5), now);
    expect([r.status, r.alertsStatus]).toEqual(["unavailable", "ok"]);
  });
  it("switches to the backup forecast when the first is over its limit, and leaves it alone for a while", async () => {
    let asked = 0;
    const row = (h: number, symbol_code: string) => ({ time: new Date(now + h * 3600000).toISOString(), data: { instant: { details: { air_temperature: -3, wind_speed: 10 } }, next_6_hours: { summary: { symbol_code }, details: { precipitation_amount: 12 } } } });
    install((url: string) => {
      if (url.includes("open-meteo")) return asked++, new Response("", { status: 429 });
      if (url.includes("met.no")) return Response.json({ properties: { timeseries: [row(0, "heavysnow"), row(6, "clearsky_day")] } });
    });
    const r = await conditions(at(5), now);
    expect(r).toMatchObject({ status: "ok", source: "MET Norway" });
    expect(r.weather[0]).toMatchObject({ code: 75, snowCm: 2, gustKmh: 36 });
    expect(r.weather[1]).toBeNull();
    await conditions(at(6), now);
    expect(asked).toBe(1);
  });
  it("reads the backup forecast for each place, and never borrows one from far away", async () => {
    install((url: string) => {
      if (url.includes("open-meteo")) return new Response("", { status: 429 });
      const lat = /met\.no.*lat=([\d.]+)/.exec(url)?.[1];
      if (lat === "38.00") return new Response("", { status: 404 });
      if (lat) return Response.json({ properties: { timeseries: [{ time: new Date(now).toISOString(), data: { instant: { details: { air_temperature: +lat } }, next_1_hours: { summary: { symbol_code: "fair_day" }, details: {} } } }] } });
    });
    const r = await conditions(Array.from({ length: 30 }, (_, i) => ({ lat: 37 + i / 10, lon: -113, time: now })), now);
    expect(r.weather.map((w) => w?.tempC ?? null)).toEqual(Array.from({ length: 30 }, (_, i) => (i === 10 ? null : +(37 + i / 10).toFixed(2))));
  });
  it("translates MET Norway symbols", () => {
    expect(["clearsky_day", "lightrainshowers_night", "heavysleet", "rainandthunder", "fog"].map(codeFromSymbol)).toEqual([0, 80, 66, 95, 45]);
  });
  it("keeps only alerts in force when the car is there", async () => {
    const alert = (id: string, h0: number, h1: number) => ({ properties: { id, event: "Winter Storm Warning", headline: null, severity: "Severe", areaDesc: "Here", onset: new Date(now + h0 * 3600000).toISOString(), effective: "", ends: new Date(now + h1 * 3600000).toISOString(), expires: "" } });
    install((url: string) => (url.includes("weather.gov") ? Response.json({ features: [alert("now", 0, 10), alert("later", 60, 70)] }) : undefined));
    expect((await conditions(at(5), now)).alerts.map((a) => [a.alert.id, a.points])).toEqual([["now", [0]]]);
  });
  it("returns nothing for hours outside the forecast", () => {
    const h = { time: [0], temperature_2m: [1], precipitation_probability: [null], precipitation: [0], snowfall: [0], weather_code: [0], wind_gusts_10m: [0], visibility: [null] };
    expect(readHour(h, 0)).toMatchObject({ tempC: 1, rainChance: null });
    expect(readHour(h, 7200000)).toBeNull();
  });
});

describe("vehicles", () => {
  it("copes with a menu of one", async () => {
    expect(await vehicleMenu({ year: "2024", make: "Toyota" })).toEqual([{ text: "RAV4 Hybrid AWD", value: "RAV4 Hybrid AWD" }]);
  });
  it("reads gas and electric ratings", () => {
    const base = { year: "2024", make: "A", model: "B", city08: "30", highway08: "40" };
    expect(toVehicle({ ...base, fuelType1: "Premium Gasoline" })).toMatchObject({ fuel: "premium", city: 30, range: 560 });
    expect(toVehicle({ ...base, fuelType1: "Electricity", city08: "134.82", highway08: "101.1", range: "310" })).toMatchObject({ fuel: "electric", city: 4, highway: 3, range: 310 });
    expect(toVehicle({ ...base, fuelType1: "Hydrogen" })).toBeNull();
  });
  it("uses a state's own price first, then its region's", () => {
    const row = (duoarea: string, value: string, period = "2027-01-04") => ({ duoarea, value, period, product: "EPMR" });
    const r = statePrices([row("SCA", "4.60"), row("R50", "4.10"), row("SCA", "9.99", "2026-12-28")]);
    expect([r.states.CA!.regular, r.states.NV!.regular, r.asOf]).toEqual([4.6, 4.1, "2027-01-04"]);
  });
});

describe("elevation", () => {
  it("finds the right tile and pixel", () => {
    expect(pixel({ lat: 0, lon: 0 }, 1)).toEqual({ x: 1, y: 1, px: 0, py: 0 });
    expect(pixel({ lat: 39.74, lon: -104.99 }, 8)).toMatchObject({ x: 53, y: 97 });
  });
  it("reads heights from the tile colours", async () => {
    const png = new PNG({ width: 256, height: 256 });
    for (let i = 0; i < 65536; i++) png.data.set([134, 72, 0, 255], i * 4);
    install((url: string) => (url.includes("terrarium") ? new Response(new Uint8Array(PNG.sync.write(png))) : undefined));
    expect(await elevation([SF, DENVER])).toEqual([1608, 1608]);
  });
});
