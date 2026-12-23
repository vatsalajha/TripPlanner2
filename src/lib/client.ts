import useSWR, { type SWRConfiguration } from "swr";
import { decodeTrip } from "./share";
import { toLocal } from "./time";
import { trip as tripSchema, type Trip, type TripStop } from "./types";

export class ApiError extends Error {}

export async function api<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, body === undefined ? { signal } : { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" }, signal });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw e;
    throw new ApiError(navigator.onLine ? "The server could not be reached. Try again." : "You are offline. Saved trips still open.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(data?.error ?? "Something went wrong. Try again.");
  return data as T;
}

const OPTIONS: SWRConfiguration = { revalidateOnFocus: false, revalidateOnReconnect: true, revalidateIfStale: false, shouldRetryOnError: false, keepPreviousData: false };

/** Loads once per distinct request. Pass null to wait. */
export function useApi<T>(url: string | null, body?: unknown, options?: SWRConfiguration) {
  return useSWR<T, ApiError>(url ? [url, body === undefined ? "" : JSON.stringify(body)] : null, ([u, b]: [string, string]) => api<T>(u, b ? JSON.parse(b) : undefined), { ...OPTIONS, ...options });
}

export type Slots = (TripStop | null)[];
/** A trip while it is being filled in: stops may still be empty. */
export type Draft = Omit<Trip, "stops"> & { slots: Slots };

export const toTrip = (d: Draft): Trip | null => {
  const { slots, ...rest } = d;
  const r = tripSchema.safeParse({ ...rest, stops: slots });
  return r.success && r.data.stops.length >= 2 ? r.data : null;
};
export const toDraft = ({ stops, ...rest }: Trip): Draft => ({ ...rest, slots: stops });

export function blankDraft(depart: string): Draft {
  return {
    slots: [null, null], depart,
    vehicle: { name: "Average US gas car", fuel: "regular", city: 24, highway: 31, range: 400 },
    avoid: { tolls: false, highways: false, ferries: false }, dayHours: 8, breakHours: 2.5, dayStart: "08:00", people: 2,
    fuelPrice: null, lodging: null, food: null, tolls: null, units: "mi", currency: "USD",
  };
}

export function tomorrowMorning(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${toLocal(Date.now() + 86400000, tz).slice(0, 10)}T08:00`;
}

export type SavedTrip = { id: string; title: string; trip: Trip; savedAt: number };
const DRAFT = "mmdf.draft";
const SAVED = "mmdf.saved";

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
/** False when the browser refuses, as private windows and full disks do. */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const storeDraft = (d: Draft) => write(DRAFT, d);
export const listSaved = (): SavedTrip[] => (read<SavedTrip[]>(SAVED) ?? []).filter((s) => tripSchema.safeParse(s?.trip).success);
export const storeSaved = (s: SavedTrip[]) => write(SAVED, s);

/** A shared link wins, then whatever was open last time, then an empty form. */
export function openingState(): { draft: Draft; planned: boolean; badLink: boolean } {
  const code = new URLSearchParams(location.search).get("t");
  const shared = code ? decodeTrip(code) : null;
  if (shared && shared.stops.length >= 2) return { draft: toDraft(shared), planned: true, badLink: false };
  const fresh = blankDraft(tomorrowMorning());
  const last = read<Draft>(DRAFT);
  const checked = last && Array.isArray(last.slots) && tripSchema.safeParse({ ...last, stops: last.slots.filter(Boolean) }).success ? last : null;
  // Keep the car and preferences from last time, but never open on a date that has passed.
  const draft = checked ? { ...checked, depart: checked.depart < fresh.depart ? fresh.depart : checked.depart } : fresh;
  return { draft, planned: false, badLink: Boolean(code) };
}

export function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
