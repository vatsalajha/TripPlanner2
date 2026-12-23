import { z } from "zod";

export type LatLon = { lat: number; lon: number };

export const latLon = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });

export const STOP_KINDS = ["food", "fuel", "charging", "lodging", "sights", "rest", "camping"] as const;
export type StopKind = (typeof STOP_KINDS)[number];

/** A place the traveller has put on the trip. */
export const tripStop = latLon.extend({
  id: z.string().max(80),
  name: z.string().min(1).max(200),
  detail: z.string().max(300).optional(),
  kind: z.enum(STOP_KINDS).optional(),
  /** Minutes spent here before driving on. */
  stay: z.number().min(0).max(1440).default(0),
  /** Nights spent here. Any value above zero ends the driving day. */
  nights: z.number().int().min(0).max(30).default(0),
});
export type TripStop = z.infer<typeof tripStop>;

export const FUEL_TYPES = ["regular", "midgrade", "premium", "diesel", "e85", "electric"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const vehicle = z.object({
  name: z.string().max(160),
  fuel: z.enum(FUEL_TYPES),
  /** Miles per gallon, or miles per kWh when electric. */
  city: z.number().positive().max(300),
  highway: z.number().positive().max(300),
  /** Usable miles on a full tank or battery. */
  range: z.number().min(30).max(1500),
  /** Tailpipe grams of CO2 per mile, when the EPA publishes it. */
  co2: z.number().min(0).max(3000).optional(),
  /** True once the driver has replaced the starting guess for range. */
  rangeSet: z.boolean().optional(),
});
export type Vehicle = z.infer<typeof vehicle>;

export const CURRENCIES = ["USD", "CAD", "MXN", "EUR", "GBP", "AUD", "INR"] as const;

export const trip = z.object({
  stops: z.array(tripStop).max(25),
  /** Wall-clock time at the first stop, "YYYY-MM-DDTHH:mm". */
  depart: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  vehicle,
  avoid: z.object({ tolls: z.boolean(), highways: z.boolean(), ferries: z.boolean() }),
  /** Longest day at the wheel, in hours. */
  dayHours: z.number().min(2).max(16),
  /** Hours between breaks. */
  breakHours: z.number().min(1).max(6),
  /** When driving starts on every day after the first, "HH:mm". */
  dayStart: z.string().regex(/^\d{2}:\d{2}$/),
  people: z.number().int().min(1).max(20),
  /** Prices the traveller typed in, per gallon or per kWh, and per night or person. Blank means unknown. */
  fuelPrice: z.number().positive().max(100000).nullable(),
  lodging: z.number().min(0).max(1000000).nullable(),
  food: z.number().min(0).max(1000000).nullable(),
  tolls: z.number().min(0).max(1000000).nullable(),
  units: z.enum(["mi", "km"]),
  currency: z.enum(CURRENCIES),
});
export type Trip = z.infer<typeof trip>;

export type Town = LatLon & { name: string; admin: string; country: string; pop: number; at: number; off: number };

/** A stretch of the route on one road. Distances are metres from the start. */
export type RoadStretch = { ref: string; from: number; to: number };
export type RegionStretch = { code: string; name: string; from: number; to: number };
export type ZoneStretch = { tz: string; from: number; to: number };

export type Route = {
  id: string;
  /** [lon, lat] vertices with metres and seconds from the start at each one. */
  coords: [number, number][];
  dist: number[];
  time: number[];
  /** Vertex index of each trip stop, first and last included. */
  marks: number[];
  roads: RoadStretch[];
  regions: RegionStretch[];
  zones: ZoneStretch[];
  towns: Town[];
  /** Metres on toll roads, or null when the router does not report it. */
  tollMeters: number | null;
  ferry: boolean;
  source: "OSRM" | "Valhalla";
};

export type RouteResponse = { routes: Route[]; notice?: string };

export type FoundPlace = LatLon & {
  id: string;
  name: string;
  kind: StopKind;
  /** What it is, in a few words: "Mexican restaurant", "Viewpoint". */
  type: string;
  brand?: string;
  hours?: string;
  phone?: string;
  website?: string;
  address?: string;
  /** Extra facts from OpenStreetMap, such as "Diesel" or "8 fast chargers". */
  facts: string[];
  /** English Wikipedia title and Wikidata id, for looking up an article. */
  wiki?: string;
  qid?: string;
  about?: { text: string; url: string; image?: string; views?: number };
};

export type Weather = {
  tempC: number;
  rainChance: number | null;
  rainMm: number;
  snowCm: number;
  gustKmh: number;
  visibilityM: number | null;
  code: number;
};

export type Alert = { id: string; event: string; headline: string; severity: string; area: string; starts: number; ends: number; url: string };

export type ConditionsResponse = {
  weather: (Weather | null)[];
  alerts: { alert: Alert; points: number[] }[];
  /** Why weather is missing, when it is. */
  status: "ok" | "too-far" | "past" | "unavailable";
  source?: "Open-Meteo" | "MET Norway";
  alertsStatus: "ok" | "not-us" | "too-far" | "unavailable";
};

export type FuelPrices = {
  national: Partial<Record<FuelType, number>>;
  /** State or region prices, present only with an EIA key. */
  states?: Record<string, Partial<Record<FuelType, number>>>;
  asOf?: string;
  source: string;
};
