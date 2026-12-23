import type { Trip } from "./types";
import { MILE } from "./plan";

const n = (v: number, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

export const metres = (m: number, units: Trip["units"]) => {
  const v = units === "mi" ? m / MILE : m / 1000;
  return `${n(v, v >= 0.05 && v < 10 ? 1 : 0)} ${units}`;
};
export const duration = (s: number) => {
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
};
export const money = (v: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: v < 20 ? 2 : 0 }).format(v);
export const temp = (c: number, units: Trip["units"]) => `${Math.round(units === "mi" ? (c * 9) / 5 + 32 : c)}°`;
export const wind = (kmh: number, units: Trip["units"]) => (units === "mi" ? `${Math.round(kmh / 1.609344)} mph` : `${Math.round(kmh)} km/h`);
export const height = (m: number, units: Trip["units"]) => (units === "mi" ? `${n(m * 3.28084)} ft` : `${n(m)} m`);
export const GALLON_L = 3.785411784;
/** Fuel volume or energy in the traveller's units. */
export const fuelAmount = (u: number, electric: boolean, units: Trip["units"]) =>
  electric ? `${n(u)} kWh` : units === "mi" ? `${n(u, 1)} gal` : `${n(u * GALLON_L, 1)} L`;
