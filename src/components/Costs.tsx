"use client";
import { fuelAmount, GALLON_L, money } from "@/lib/format";
import type { FuelUse, Plan } from "@/lib/plan";
import type { FuelPrices, Route, Trip } from "@/lib/types";
import { describeVehicle, FUEL_LABEL } from "./VehicleDialog";

export type Pricing = { use: FuelUse; source: string; prices?: FuelPrices; failed: boolean };

export function totals(trip: Trip, plan: Plan, use: FuelUse) {
  // Rooms sleep two, so a third traveller means a second room.
  const rooms = Math.ceil(trip.people / 2);
  const lines = {
    fuel: use.cost,
    lodging: plan.nights === 0 ? 0 : trip.lodging === null ? null : trip.lodging * plan.nights * rooms,
    food: trip.food === null ? null : trip.food * trip.people * (plan.nights + 1),
    tolls: trip.tolls,
  };
  const known = Object.values(lines).filter((v) => v !== null);
  return { ...lines, rooms, days: plan.nights + 1, total: known.length ? known.reduce((a, b) => a + b, 0) : null, complete: known.length === 4 };
}

type Props = { trip: Trip; route: Route; plan: Plan; pricing: Pricing; onChange: (t: Partial<Trip>) => void };

export function Costs({ trip, route, plan, pricing, onChange }: Props) {
  const { use } = pricing;
  const ev = trip.vehicle.fuel === "electric";
  const t = totals(trip, plan, use);
  const cash = (v: number | null) => (v === null ? <span className="muted">Not set</span> : money(v, trip.currency));
  const litres = !ev && trip.units === "km";
  const unit = ev ? "kWh" : litres ? "litre" : "gallon";
  const shown = trip.fuelPrice === null ? "" : +(litres ? trip.fuelPrice / GALLON_L : trip.fuelPrice).toFixed(3);
  const field = (key: "lodging" | "food" | "tolls", label: string) => (
    <div className="field">
      <label htmlFor={`c-${key}`}>{label}</label>
      <input id={`c-${key}`} className="input num" type="number" inputMode="decimal" min="0" step="any" placeholder="Not set" value={trip[key] ?? ""} onChange={(e) => onChange({ [key]: e.target.value === "" ? null : Math.min(1e6, Math.max(0, +e.target.value)) })} />
    </div>
  );
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return (
    <div className="section">
      <table className="costs num">
        <caption className="sr">What the trip costs</caption>
        <tbody>
          <tr><th scope="row">{ev ? "Charging" : "Fuel"}<small>{fuelAmount(use.units, ev, trip.units)}{ev ? "" : ` of ${FUEL_LABEL[trip.vehicle.fuel].toLowerCase()}`}. {trip.vehicle.name}, {describeVehicle(trip.vehicle, trip.units)}</small></th><td>{cash(t.fuel)}</td></tr>
          <tr><th scope="row">Lodging<small>{plan.nights ? `${plural(plan.nights, "night")}, ${plural(t.rooms, "room")}` : "No nights away"}</small></th><td>{cash(t.lodging)}</td></tr>
          <tr><th scope="row">Food<small>{plural(t.days, "day")}, {plural(trip.people, "person").replace("persons", "people")}</small></th><td>{cash(t.food)}</td></tr>
          <tr><th scope="row">Tolls<small>{route.tollMeters === null ? "The route may use toll roads. Check before you go." : route.tollMeters > 0 ? "Part of this route is tolled." : "No toll roads on this route."}</small></th><td>{cash(t.tolls)}</td></tr>
        </tbody>
        <tfoot>
          <tr><th scope="row"><strong>{t.complete ? "Total" : "Total so far"}</strong></th><td className="t-heading">{t.total === null ? "Not set" : money(t.total, trip.currency)}</td></tr>
          {trip.people > 1 && t.total !== null && <tr><th scope="row">Each</th><td>{money(t.total / trip.people, trip.currency)}</td></tr>}
        </tfoot>
      </table>

      <div className="two">
        <div className="field">
          <label htmlFor="c-fuel">{ev ? "Electricity" : "Fuel"}, per {unit}</label>
          <input id="c-fuel" key={`${trip.units}-${trip.currency}-${trip.vehicle.fuel}`} className="input num" type="number" inputMode="decimal" min="0" step="any" placeholder={use.byRegion.length && trip.fuelPrice === null ? "Automatic" : "Not set"} defaultValue={shown}
            onChange={(e) => { const v = +e.target.value; onChange({ fuelPrice: v > 0 ? (litres ? v * GALLON_L : v) : null }); }} />
        </div>
        {field("lodging", "Lodging, per night")}
        {field("food", "Food, per person a day")}
        {field("tolls", "Tolls, whole trip")}
      </div>

      <div className="note">
        <p>
          {trip.fuelPrice !== null ? "Fuel uses the price you entered." : pricing.source ? pricing.source : pricing.failed ? "Current prices could not be loaded. Enter the price you expect to pay." : "Automatic prices cover the US in dollars. Enter the price you expect to pay."}
          {ev && trip.fuelPrice === null && use.cost !== null && " That is the home rate. Fast chargers on the road usually cost more."}
          {use.co2Kg !== null && ` The drive puts out about ${Math.round(use.co2Kg).toLocaleString("en-US")} kg of CO₂ from the tailpipe.`}
        </p>
      </div>
      {trip.fuelPrice === null && pricing.prices?.states && use.byRegion.length > 1 && (
        <table className="costs num">
          <caption className="t-heading" style={{ textAlign: "left" }}>Fuel by state</caption>
          <tbody>{use.byRegion.map((r) => <tr key={r.code}><th scope="row">{route.regions.find((x) => x.code === r.code)?.name ?? "Elsewhere"}<small>{fuelAmount(r.units, ev, trip.units)} at {money(litres ? r.price / GALLON_L : r.price, trip.currency)}</small></th><td>{money(r.units * r.price, trip.currency)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}
