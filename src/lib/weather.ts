import type { Weather } from "./types";

/** WMO weather codes, in words. */
export function describe(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code <= 55) return "Drizzle";
  if (code === 56 || code === 57) return "Freezing drizzle";
  if (code === 61) return "Light rain";
  if (code === 63) return "Rain";
  if (code === 65) return "Heavy rain";
  if (code === 66 || code === 67) return "Freezing rain";
  if (code === 71) return "Light snow";
  if (code === 73) return "Snow";
  if (code === 75) return "Heavy snow";
  if (code === 77) return "Snow grains";
  if (code <= 82) return "Rain showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorms";
}

export type Hazard = "ice" | "snow" | "storm" | "rain" | "fog" | "wind" | "heat";

/** The one thing about this weather a driver should plan around, if any. */
export function hazard(w: Weather): Hazard | null {
  if ([56, 57, 66, 67].includes(w.code)) return "ice";
  if (w.snowCm >= 0.5 || [73, 75, 86].includes(w.code)) return "snow";
  if (w.code >= 95) return "storm";
  if (w.rainMm >= 4 || w.code === 65 || w.code === 82) return "rain";
  if (w.code === 45 || w.code === 48 || (w.visibilityM !== null && w.visibilityM < 1000)) return "fog";
  if (w.gustKmh >= 65) return "wind";
  if (w.tempC >= 38) return "heat";
  return null;
}

export const HAZARD_TEXT: Record<Hazard, string> = {
  ice: "Freezing rain, icy road likely",
  snow: "Snow on the road",
  storm: "Thunderstorms",
  rain: "Heavy rain",
  fog: "Fog, poor visibility",
  wind: "Strong gusts",
  heat: "Extreme heat",
};
