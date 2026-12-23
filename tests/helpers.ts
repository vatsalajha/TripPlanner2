import type { Trip } from "@/lib/types";

export const SF = { id: "sf", name: "San Francisco", lat: 37.7749, lon: -122.4194, stay: 0, nights: 0 };
export const DENVER = { id: "den", name: "Denver", lat: 39.7392, lon: -104.9847, stay: 0, nights: 0 };
export const SLC = { id: "slc", name: "Salt Lake City", lat: 40.7608, lon: -111.891, stay: 0, nights: 0 };

export const makeTrip = (over: Partial<Trip> = {}): Trip => ({
  stops: [{ ...SF }, { ...DENVER }], depart: "2027-06-12T08:00",
  vehicle: { name: "Test car", fuel: "regular", city: 24, highway: 32, range: 400 },
  avoid: { tolls: false, highways: false, ferries: false }, dayHours: 8, breakHours: 2.5, dayStart: "08:00", people: 2,
  fuelPrice: null, lodging: null, food: null, tolls: null, units: "mi", currency: "USD", ...over,
});
