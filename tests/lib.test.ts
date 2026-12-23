import { describe, expect, it } from "vitest";
import { decodePolyline, distance, interpolate, pointAt, project, simplify } from "@/lib/geo";
import { bestOrder } from "@/lib/order";
import { decodeTrip, encodeTrip } from "@/lib/share";
import { clock, fromLocal, isDark, sun, toLocal } from "@/lib/time";
import { hazard } from "@/lib/weather";
import { makeTrip } from "./helpers";

describe("geo", () => {
  it("measures San Francisco to Denver as about 1,530 km", () => {
    expect(distance({ lat: 37.7749, lon: -122.4194 }, { lat: 39.7392, lon: -104.9903 }) / 1000).toBeCloseTo(1528, -1);
  });
  it("decodes the example from Google's polyline docs", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  });
  it("finds a point on a line and projects it back", () => {
    const line = { coords: [[-105, 40], [-104, 40], [-104, 41]] as [number, number][], dist: [0, 85000, 196000] };
    const p = pointAt(line, 42500);
    expect(p.lon).toBeCloseTo(-104.5);
    expect(project(line, { lat: 40.01, lon: -104.5 })).toMatchObject({ at: expect.closeTo(42500, -2), off: expect.closeTo(1112, -1) });
  });
  it("simplifies straight runs but keeps corners and pinned vertices", () => {
    const c: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]];
    expect(simplify(c, 50)).toEqual([0, 3, 4]);
    expect(simplify(c, 50, [1])).toEqual([0, 1, 3, 4]);
  });
  it("interpolates across repeated values without dividing by zero", () => {
    expect(interpolate([0, 5, 5, 10], [0, 1, 2, 3], 5)).toBe(2);
    expect(interpolate([0, 5, 5, 10], [0, 1, 2, 3], 99)).toBe(3);
  });
});

describe("time", () => {
  it("round-trips wall clocks through zones", () => {
    for (const tz of ["America/Los_Angeles", "America/Phoenix", "Asia/Kolkata", "Europe/London"]) expect(toLocal(fromLocal("2027-07-04T08:30", tz), tz)).toBe("2027-07-04T08:30");
  });
  it("respects a clock change on the day", () => {
    const before = fromLocal("2027-03-14T01:30", "America/Denver");
    const after = fromLocal("2027-03-14T03:30", "America/Denver");
    expect((after - before) / 3600000).toBe(1);
  });
  it("matches published sun times for New York on the 2024 solstice", () => {
    const tz = "America/New_York";
    const s = sun(fromLocal("2024-06-20T12:00", tz), 40.7128, -74.006)!;
    expect(Math.abs(s.rise - fromLocal("2024-06-20T05:25", tz))).toBeLessThan(3 * 60000);
    expect(Math.abs(s.set - fromLocal("2024-06-20T20:31", tz))).toBeLessThan(3 * 60000);
    expect(clock(s.set, tz)).toMatch(/PM$/);
  });
  it("knows night from day, polar regions included", () => {
    const la = (t: string) => isDark(fromLocal(t, "America/Los_Angeles"), 34, -118);
    expect([la("2027-01-10T23:30"), la("2027-01-10T04:00"), la("2027-01-10T12:00")]).toEqual([true, true, false]);
    expect(isDark(Date.parse("2027-12-21T12:00Z"), 80, 20)).toBe(true);
    expect(isDark(Date.parse("2027-06-21T00:00Z"), 80, 20)).toBe(false);
  });
});

describe("order", () => {
  const cost = (xs: number[]) => xs.map((a) => xs.map((b) => Math.abs(a - b)));
  it("sorts stops on a line and keeps the ends", () => {
    expect(bestOrder(cost([0, 7, 2, 5, 10]))).toEqual([0, 2, 3, 1, 4]);
    expect(bestOrder(cost([0, 10]))).toEqual([0, 1]);
  });
  it("handles more stops than the exact method takes", () => {
    const xs = [0, ...[9, 3, 12, 1, 7, 5, 11, 2, 8, 4, 10, 6], 13];
    expect(bestOrder(cost(xs)).map((i) => xs[i])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });
});

describe("share links", () => {
  it("round-trips a trip, accents included", () => {
    const t = makeTrip();
    t.stops[0]!.name = "Café Zoë, Montréal 東京";
    expect(decodeTrip(encodeTrip(t))).toEqual(t);
    expect(encodeTrip(t)).toMatch(/^[\w-]+$/);
  });
  it("rejects junk and out-of-range values", () => {
    expect(decodeTrip("not a trip")).toBeNull();
    expect(decodeTrip(btoa('{"v":1}'))).toBeNull();
    expect(decodeTrip(encodeTrip({ ...makeTrip(), dayHours: 99 }))).toBeNull();
  });
});

it("ranks weather hazards by danger", () => {
  const w = { tempC: 0, rainChance: 90, rainMm: 5, snowCm: 0, gustKmh: 80, visibilityM: 500, code: 66 };
  expect(hazard(w)).toBe("ice");
  expect(hazard({ ...w, code: 61 })).toBe("rain");
  expect(hazard({ ...w, code: 0, rainMm: 0, gustKmh: 10, visibilityM: 20000 })).toBeNull();
});
