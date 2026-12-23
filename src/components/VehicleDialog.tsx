"use client";
import { useState } from "react";
import { api, ApiError, useApi } from "@/lib/client";
import { FUEL_TYPES, type FuelType, type Trip, type Vehicle } from "@/lib/types";
import { Dialog } from "./Dialog";
import { GALLON_L } from "@/lib/format";

type Menu = { items: { text: string; value: string }[] };
export const FUEL_LABEL: Record<FuelType, string> = { regular: "Regular", midgrade: "Midgrade", premium: "Premium", diesel: "Diesel", e85: "E85", electric: "Electric" };
const KM = 1.609344;

/** Miles per gallon or kWh, shown the way the traveller's country writes it. */
const economy = (v: number, electric: boolean, units: Trip["units"]) => (units === "mi" ? v : electric ? 100 / (v * KM) : (100 * GALLON_L) / (v * KM));
const fromEconomy = economy; // Both conversions are their own inverse.
const unitOf = (electric: boolean, units: Trip["units"]) => (units === "mi" ? (electric ? "mi/kWh" : "mpg") : electric ? "kWh/100 km" : "L/100 km");

export function describeVehicle(v: Vehicle, units: Trip["units"]) {
  const e = v.fuel === "electric";
  const f = (x: number) => economy(x, e, units).toLocaleString("en-US", { maximumFractionDigits: e || units === "km" ? 1 : 0 });
  return `${f(v.city)} city, ${f(v.highway)} highway ${unitOf(e, units)}`;
}

function Select({ label, url, value, onChange }: { label: string; url: string | null; value: string; onChange: (v: string) => void }) {
  const { data, error, isLoading } = useApi<Menu>(url);
  return (
    <div className="field">
      <label htmlFor={`car-${label}`}>{label}</label>
      <select id={`car-${label}`} className="input" value={value} disabled={!data} onChange={(e) => onChange(e.target.value)}>
        <option value="">{isLoading ? "Loading" : error ? "Not available" : "Choose"}</option>
        {data?.items.map((i) => <option key={i.value} value={i.value}>{i.text}</option>)}
      </select>
      {error && <p className="t-detail" role="alert">{error.message} You can still enter the numbers below.</p>}
    </div>
  );
}

export function VehicleDialog({ vehicle, units, onSave, onClose }: { vehicle: Vehicle; units: Trip["units"]; onSave: (v: Vehicle) => void; onClose: () => void }) {
  const [q, setQ] = useState({ year: "", make: "", model: "", id: "" });
  const [v, setV] = useState(vehicle);
  const [note, setNote] = useState("");
  const electric = v.fuel === "electric";
  const url = (o: Record<string, string>) => `/api/vehicles?${new URLSearchParams(o)}`;

  const load = async (id: string) => {
    setQ({ ...q, id });
    if (!id) return;
    setNote("");
    try {
      const r = await api<{ vehicle: Vehicle }>(url({ id }));
      setV(r.vehicle);
      setNote(r.vehicle.rangeSet ? "EPA ratings and range loaded." : "EPA ratings loaded. The EPA does not list tank sizes, so range assumes 14 gallons. Change it if you know yours.");
    } catch (e) {
      setNote(e instanceof ApiError ? e.message : "Could not load that car.");
    }
  };
  const number = (key: "city" | "highway" | "range", label: string, unit: string, show: (x: number) => number, back: (x: number) => number) => (
    <div className="field">
      <label htmlFor={`car-${key}`}>{label}</label>
      <div className="unit">
        <input id={`car-${key}`} className="input num" type="number" inputMode="decimal" min="0" step="any" key={`${v.name}-${v.fuel}`} defaultValue={+show(v[key]).toFixed(1)}
          onChange={(e) => { const x = +e.target.value; if (x > 0) setV({ ...v, [key]: back(x), ...(key === "range" ? { rangeSet: true } : { co2: undefined }) }); }} />
        <span>{unit}</span>
      </div>
    </div>
  );
  const dist = (x: number) => (units === "mi" ? x : x * KM);

  return (
    <Dialog title="Your car" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ ...v, range: Math.min(1500, Math.max(30, v.range)), city: Math.min(300, v.city), highway: Math.min(300, v.highway) }); }}>
        <div className="two">
          <Select label="Year" url="/api/vehicles" value={q.year} onChange={(year) => setQ({ year, make: "", model: "", id: "" })} />
          <Select label="Make" url={q.year ? url({ year: q.year }) : null} value={q.make} onChange={(make) => setQ({ ...q, make, model: "", id: "" })} />
        </div>
        <Select label="Model" url={q.make ? url({ year: q.year, make: q.make }) : null} value={q.model} onChange={(model) => setQ({ ...q, model, id: "" })} />
        <Select label="Engine" url={q.model ? url({ year: q.year, make: q.make, model: q.model }) : null} value={q.id} onChange={load} />
        <p className="note route" role="status">{note || `${v.name}: ${describeVehicle(v, units)}`}</p>
        <div className="two">
          <div className="field">
            <label htmlFor="car-fuel">Fuel</label>
            <select id="car-fuel" className="input" value={v.fuel} onChange={(e) => {
              const fuel = e.target.value as FuelType;
              // Miles per gallon and miles per kWh are different scales, so switching between them starts over.
              if ((fuel === "electric") !== electric) setV(fuel === "electric" ? { name: "My electric car", fuel, city: 4, highway: 3.3, range: 260 } : { name: "My car", fuel, city: 24, highway: 31, range: 400 });
              else setV({ ...v, fuel, co2: undefined });
            }}>
              {FUEL_TYPES.map((f) => <option key={f} value={f}>{FUEL_LABEL[f]}</option>)}
            </select>
          </div>
          {number("range", electric ? "Range, full battery" : "Range, full tank", units, dist, (x) => (units === "mi" ? x : x / KM))}
          {number("city", "City", unitOf(electric, units), (x) => economy(x, electric, units), (x) => fromEconomy(x, electric, units))}
          {number("highway", "Highway", unitOf(electric, units), (x) => economy(x, electric, units), (x) => fromEconomy(x, electric, units))}
        </div>
        <button className="btn primary wide">Use this car</button>
      </form>
    </Dialog>
  );
}
