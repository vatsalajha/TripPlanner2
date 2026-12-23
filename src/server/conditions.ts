import type { Alert, ConditionsResponse, LatLon, Weather } from "@/lib/types";
import { distance } from "@/lib/geo";
import { getJson, UpstreamError } from "./http";
import { stateAt } from "./regions";

const METEO = (process.env.OPEN_METEO_URL ?? "https://api.open-meteo.com").replace(/\/$/, "");
const KEY = process.env.OPEN_METEO_KEY;
const DAY = 86400000;
/** Open-Meteo forecasts 16 days, today included. */
export const FORECAST_DAYS = 15;
/** Places to ask the backup forecast about, at most. */
const MET_SPOTS = 60;
const VARS = ["temperature_2m", "precipitation_probability", "precipitation", "snowfall", "weather_code", "wind_gusts_10m", "visibility"] as const;

type Hourly = { hourly: { time: number[] } & Record<(typeof VARS)[number], (number | null)[]> };
type Point = LatLon & { time: number };

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function readHour(h: Hourly["hourly"], time: number): Weather | null {
  const i = Math.round((time / 1000 - h.time[0]!) / 3600);
  const temp = h.temperature_2m[i];
  const code = h.weather_code[i];
  if (temp === undefined || temp === null || code === undefined || code === null) return null;
  return {
    tempC: temp, code, rainChance: h.precipitation_probability[i] ?? null, rainMm: h.precipitation[i] ?? 0,
    snowCm: h.snowfall[i] ?? 0, gustKmh: h.wind_gusts_10m[i] ?? 0, visibilityM: h.visibility[i] ?? null,
  };
}

async function forecast(points: Point[], now: number): Promise<(Weather | null)[]> {
  const first = Math.min(...points.map((p) => p.time));
  const last = Math.max(...points.map((p) => p.time));
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(2)).join(","), longitude: points.map((p) => p.lon.toFixed(2)).join(","), hourly: VARS.join(","),
    start_date: isoDay(Math.max(first, now - DAY)), end_date: isoDay(Math.min(last + DAY, now + FORECAST_DAYS * DAY)), timeformat: "unixtime", timezone: "GMT",
  });
  if (KEY) q.set("apikey", KEY);
  const r = await getJson<Hourly | Hourly[]>(`${METEO}/v1/forecast?${q}`, { service: "The weather service", ttl: 1800 });
  const list = Array.isArray(r) ? r : [r];
  return points.map((p, i) => (list[i] ? readHour(list[i].hourly, p.time) : null));
}

type Met = {
  properties: { timeseries: { time: string; data: {
    instant: { details: { air_temperature?: number; wind_speed?: number; wind_speed_of_gust?: number } };
    next_1_hours?: { summary: { symbol_code: string }; details: { precipitation_amount?: number; probability_of_precipitation?: number } };
    next_6_hours?: { summary: { symbol_code: string }; details: { precipitation_amount?: number; probability_of_precipitation?: number } };
  } }[] };
};

/** MET Norway names its weather; the app speaks WMO codes. */
export function codeFromSymbol(symbol: string): number {
  const s = symbol.replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return 95;
  const heavy = s.startsWith("heavy") ? 2 : s.startsWith("light") ? 0 : 1;
  if (s.includes("sleet")) return 66;
  if (s.includes("snow")) return [71, 73, 75][heavy]!;
  if (s.includes("rain")) return s.includes("showers") ? [80, 81, 82][heavy]! : [61, 63, 65][heavy]!;
  return ({ clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45 } as Record<string, number>)[s] ?? 3;
}

export function readMet(m: Met, time: number): Weather | null {
  const list = m.properties.timeseries;
  // Steps are hourly for two days, then six-hourly. Anything further from a step than that is past the end.
  const row = list.findLast((x) => Date.parse(x.time) <= time + 1800000);
  if (!row || time - Date.parse(row.time) > 6 * 3600000) return null;
  const { instant, next_1_hours: h1, next_6_hours: h6 } = row.data;
  const next = h1 ?? h6;
  const temp = instant.details.air_temperature;
  if (!next || temp === undefined) return null;
  const code = codeFromSymbol(next.summary.symbol_code);
  const mm = (next.details.precipitation_amount ?? 0) / (h1 ? 1 : 6);
  const snow = code >= 71 && code <= 75;
  return {
    tempC: temp, code, rainChance: next.details.probability_of_precipitation === undefined ? null : Math.round(next.details.probability_of_precipitation),
    // A millimetre of water makes about a centimetre of snow.
    rainMm: snow ? 0 : mm, snowCm: snow ? mm : 0,
    gustKmh: (instant.details.wind_speed_of_gust ?? instant.details.wind_speed ?? 0) * 3.6, visibilityM: null,
  };
}

/** The backup forecast: nine days, one request per place. */
async function metForecast(points: Point[]): Promise<(Weather | null)[]> {
  const spots = [...new Map(points.map((p) => [`${p.lat.toFixed(2)},${p.lon.toFixed(2)}`, p])).values()];
  const step = Math.max(1, Math.ceil(spots.length / MET_SPOTS));
  const asked = spots.filter((_, i) => i % step === 0);
  const got = await Promise.allSettled(asked.map((p) =>
    getJson<Met>(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${p.lat.toFixed(2)}&lon=${p.lon.toFixed(2)}`, { service: "The weather service", ttl: 3600 })));
  const good = got.flatMap((g, i) => (g.status === "fulfilled" ? [{ spot: asked[i]!, data: g.value }] : []));
  if (!good.length) throw new UpstreamError("The weather service", "no answer");
  return points.map((p) => {
    const near = good.reduce((a, b) => (distance(b.spot, p) < distance(a.spot, p) ? b : a));
    // In mountains even the next valley can be 20 degrees off. No reading beats someone else's.
    return distance(near.spot, p) > 8000 ? null : readMet(near.data, p.time);
  });
}

type NwsAlerts = {
  features: { properties: { id: string; event: string; headline: string | null; severity: string; areaDesc: string; onset: string | null; effective: string; ends: string | null; expires: string } }[];
};

/** Alerts for swimmers and boats, not drivers. */
const OFF_ROAD = /beach|rip current|surf|marine|small craft|gale|seas|lakeshore|low water/i;

/** Official US alerts in force where and when the car will be. */
async function alertsFor(points: Point[], now: number): Promise<ConditionsResponse["alerts"]> {
  const soon = points.map((p, i) => ({ p, i })).filter(({ p }) => p.time < now + 4 * DAY && stateAt(p));
  const step = Math.max(1, Math.ceil(soon.length / 30));
  const picks = soon.filter((_, i) => i % step === 0);
  const found = new Map<string, { alert: Alert; points: number[] }>();
  const results = await Promise.allSettled(picks.map(({ p }) =>
    getJson<NwsAlerts>(`https://api.weather.gov/alerts/active?point=${p.lat.toFixed(2)},${p.lon.toFixed(2)}`, { service: "The National Weather Service", ttl: 600, headers: { Accept: "application/geo+json" } })));
  if (picks.length && results.every((r) => r.status === "rejected")) throw new UpstreamError("The National Weather Service", "no answer");
  results.forEach((r, k) => {
    if (r.status !== "fulfilled") return;
    const { p, i } = picks[k]!;
    for (const { properties: a } of r.value.features) {
      if (OFF_ROAD.test(a.event)) continue;
      const starts = Date.parse(a.onset ?? a.effective);
      const ends = Date.parse(a.ends ?? a.expires);
      if (p.time < starts - 3600000 || p.time > ends + 3600000) continue;
      const hit = found.get(a.id);
      if (hit) hit.points.push(i);
      else found.set(a.id, { points: [i], alert: { id: a.id, event: a.event, headline: a.headline ?? a.event, severity: a.severity, area: a.areaDesc, starts, ends, url: `https://forecast.weather.gov/MapClick.php?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}` } });
    }
  });
  const rank = ["Extreme", "Severe", "Moderate", "Minor", "Unknown"];
  return [...found.values()].sort((a, b) => rank.indexOf(a.alert.severity) - rank.indexOf(b.alert.severity));
}

export async function conditions(points: Point[], now = Date.now()): Promise<ConditionsResponse> {
  const first = Math.min(...points.map((p) => p.time));
  const us = points.some((p) => stateAt(p));
  if (Math.max(...points.map((p) => p.time)) < now - DAY) return { weather: points.map(() => null), alerts: [], status: "past", alertsStatus: "too-far" };
  if (first > now + FORECAST_DAYS * DAY) return { weather: points.map(() => null), alerts: [], status: "too-far", alertsStatus: us ? "too-far" : "not-us" };
  let source: ConditionsResponse["source"] = "Open-Meteo";
  const withBackup = async () => {
    try {
      return await forecast(points, now);
    } catch {
      source = "MET Norway";
      return metForecast(points);
    }
  };
  const [w, a] = await Promise.allSettled([withBackup(), us && first < now + 4 * DAY ? alertsFor(points, now) : Promise.resolve([])]);
  return {
    weather: w.status === "fulfilled" ? w.value : points.map(() => null),
    status: w.status === "fulfilled" ? "ok" : "unavailable", source,
    alerts: a.status === "fulfilled" ? a.value : [],
    alertsStatus: !us ? "not-us" : first >= now + 4 * DAY ? "too-far" : a.status === "fulfilled" ? "ok" : "unavailable",
  };
}
