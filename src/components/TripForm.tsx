"use client";
import { ArrowDown, ArrowUp, Car, ChevronDown, Plus, Route as RouteIcon, X } from "lucide-react";
import { useState } from "react";
import { api, ApiError, type Draft } from "@/lib/client";
import { CURRENCIES, type TripStop } from "@/lib/types";
import { PlaceInput } from "./PlaceInput";
import { describeVehicle, VehicleDialog } from "./VehicleDialog";

const at = (name: string, detail: string, lat: number, lon: number, nights = 0): TripStop => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, detail, lat, lon, stay: 0, nights });
const EXAMPLES: { title: string; via: string; stops: TripStop[] }[] = [
  { title: "Route 66, Chicago to Santa Monica", via: "By St. Louis, Tulsa, Santa Fe and Flagstaff", stops: [at("Chicago", "Illinois", 41.8789, -87.6359), at("St. Louis", "Missouri", 38.627, -90.1994), at("Tulsa", "Oklahoma", 36.154, -95.9928), at("Santa Fe", "New Mexico", 35.687, -105.9378, 1), at("Flagstaff", "Arizona", 35.1983, -111.6513), at("Santa Monica", "California", 34.0195, -118.4912)] },
  { title: "Utah's national parks from Las Vegas", via: "By Zion, Bryce Canyon and Moab, a night at each", stops: [at("Las Vegas", "Nevada", 36.1716, -115.1391), at("Springdale", "Utah, at Zion", 37.1889, -112.9986, 1), at("Bryce", "Utah, at Bryce Canyon", 37.6739, -112.1569, 1), at("Moab", "Utah, at Arches", 38.5733, -109.5498, 1), at("Salt Lake City", "Utah", 40.7608, -111.891)] },
  { title: "San Francisco to Denver", via: "The straight shot on I 80", stops: [at("San Francisco", "California", 37.7749, -122.4194), at("Denver", "Colorado", 39.7392, -104.9903)] },
];

type Props = { draft: Draft; onChange: (d: Draft) => void; onPlan: (d?: Draft) => void; onToast: (s: string) => void; editing: boolean };

export function TripForm({ draft, onChange, onPlan, onToast, editing }: Props) {
  const [car, setCar] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [missing, setMissing] = useState(false);
  const { slots, units } = draft;
  const set = (d: Partial<Draft>) => onChange({ ...draft, ...d });
  const setSlots = (s: Draft["slots"]) => set({ slots: s });
  const filled = slots.filter((s) => s !== null);
  const ready = filled.length === slots.length && slots.length >= 2;
  const loops = slots.length > 2 && slots[0] && slots.at(-1) && slots[0].lat === slots.at(-1)!.lat && slots[0].lon === slots.at(-1)!.lon;
  const swap = (i: number, j: number) => {
    const s = [...slots];
    [s[i], s[j]] = [s[j]!, s[i]!];
    setSlots(s);
  };
  const sort = async () => {
    setSorting(true);
    try {
      const { order } = await api<{ order: number[] }>("/api/order", { stops: filled.map(({ lat, lon }) => ({ lat, lon })) });
      const same = order.every((o, i) => o === i);
      setSlots(order.map((i) => filled[i]!));
      onToast(same ? "Your stops are already in the quickest order" : "Stops put in the quickest order");
    } catch (e) {
      onToast(e instanceof ApiError ? e.message : "Could not sort the stops");
    }
    setSorting(false);
  };
  const price = (key: "lodging" | "food" | "tolls", label: string) => (
    <div className="field">
      <label htmlFor={`b-${key}`}>{label}</label>
      <input id={`b-${key}`} className="input num" type="number" inputMode="decimal" min="0" step="any" placeholder="Not set" value={draft[key] ?? ""} onChange={(e) => set({ [key]: e.target.value === "" ? null : Math.max(0, +e.target.value) })} />
    </div>
  );
  const avoiding = Object.entries(draft.avoid).filter(([, v]) => v).map(([k]) => k);

  return (
    <>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready) onPlan(); else setMissing(true); }} noValidate>
      <h1 className="t-sign">{editing ? "Change your trip" : "Where are you headed?"}</h1>
      <ol className={`stops${slots.length > 2 ? " many" : ""}`} aria-label="Stops, in driving order">
        {slots.map((s, i) => (
          <li key={s?.id ?? `empty-${i}`}>
            <span className="pin num" aria-hidden="true">{i + 1}</span>
            <PlaceInput label={i === 0 ? "Start" : i === slots.length - 1 ? "Destination" : `Stop ${i}`} placeholder={i === 0 ? "Starting from" : i === slots.length - 1 ? "Going to" : "Stop on the way"}
              value={s} near={slots[i - 1] ?? slots[0] ?? undefined} locate={i === 0} onPick={(p) => { setMissing(false); setSlots(slots.map((x, k) => (k === i ? p : x))); }} />
            {slots.length > 2 ? (
              <div className="row" style={{ gap: 0 }}>
                <button type="button" className="btn icon quiet small" aria-label={`Move ${s?.name ?? "stop"} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={18} /></button>
                <button type="button" className="btn icon quiet small" aria-label={`Move ${s?.name ?? "stop"} down`} disabled={i === slots.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown size={18} /></button>
                <button type="button" className="btn icon quiet small" aria-label={`Remove ${s?.name ?? "stop"}`} onClick={() => setSlots(slots.filter((_, k) => k !== i))}><X size={18} /></button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {missing && <p className="note danger" role="alert">Pick a place from the list for every stop, or remove the empty ones.</p>}
      <div className="row wrap">
        <button type="button" className="btn small" disabled={slots.length >= 25} onClick={() => setSlots([...slots.slice(0, -1), null, slots.at(-1)!])}><Plus size={18} />Add stop</button>
        {slots[0] && !loops && filled.length >= 2 && ready && <button type="button" className="btn small" onClick={() => setSlots([...slots, { ...slots[0]!, id: `back-${slots[0]!.id}`.slice(0, 80) }])}>Return to start</button>}
        {ready && slots.length >= 4 && <button type="button" className="btn small" onClick={sort} disabled={sorting}><RouteIcon size={18} />{sorting ? "Sorting" : "Quickest order"}</button>}
      </div>

      <div className="two when">
        <div className="field">
          <label htmlFor="depart">Leave</label>
          <input id="depart" className="input" type="datetime-local" value={draft.depart} onChange={(e) => { if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(e.target.value)) set({ depart: e.target.value }); }} />
        </div>
        <div className="field">
          <label htmlFor="people">Travellers</label>
          <input id="people" className="input num" type="number" min={1} max={20} value={draft.people} onChange={(e) => set({ people: Math.min(20, Math.max(1, Math.round(+e.target.value) || 1)) })} />
        </div>
      </div>
      <button type="button" className="example" onClick={() => setCar(true)}>
        <span className="row"><Car size={20} aria-hidden="true" /><span><strong>{draft.vehicle.name}</strong><small>{describeVehicle(draft.vehicle, units)}</small></span></span>
        <span className="link">Change car</span>
      </button>

      <div>
        <details className="more">
          <summary>Pace<span className="row grow" style={{ justifyContent: "flex-end" }}><small>{draft.dayHours} h a day, a break every {draft.breakHours} h</small><ChevronDown size={18} /></span></summary>
          <div>
            <div className="two">
              <div className="field">
                <label htmlFor="day">Most driving in a day</label>
                <select id="day" className="input" value={draft.dayHours} onChange={(e) => set({ dayHours: +e.target.value })}>{[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16].map((h) => <option key={h} value={h}>{h} hours</option>)}</select>
              </div>
              <div className="field">
                <label htmlFor="break">Take a break every</label>
                <select id="break" className="input" value={draft.breakHours} onChange={(e) => set({ breakHours: +e.target.value })}>{[1, 1.5, 2, 2.5, 3, 4, 5].map((h) => <option key={h} value={h}>{h} {h === 1 ? "hour" : "hours"}</option>)}</select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="morning">Start driving on later days at</label>
              <input id="morning" className="input" type="time" value={draft.dayStart} onChange={(e) => { if (e.target.value) set({ dayStart: e.target.value.slice(0, 5) }); }} />
            </div>
          </div>
        </details>
        <details className="more">
          <summary>Avoid<span className="row grow" style={{ justifyContent: "flex-end" }}><small>{avoiding.length ? avoiding.join(", ") : "Nothing"}</small><ChevronDown size={18} /></span></summary>
          <div className="row wrap" style={{ gap: "0 24px" }}>
            {(["tolls", "highways", "ferries"] as const).map((k) => (
              <label key={k} className="check"><input type="checkbox" checked={draft.avoid[k]} onChange={(e) => set({ avoid: { ...draft.avoid, [k]: e.target.checked } })} />{k[0]!.toUpperCase() + k.slice(1)}</label>
            ))}
          </div>
        </details>
        <details className="more">
          <summary>Budget and units<span className="row grow" style={{ justifyContent: "flex-end" }}><small>{units === "mi" ? "Miles" : "Kilometres"}, {draft.currency}</small><ChevronDown size={18} /></span></summary>
          <div>
            <div className="two">
              {price("lodging", "Lodging, per night")}
              {price("food", "Food, per person a day")}
              {price("tolls", "Tolls, whole trip")}
              <div className="field">
                <label htmlFor="currency">Currency</label>
                <select id="currency" className="input" value={draft.currency} onChange={(e) => set({ currency: e.target.value as Draft["currency"], fuelPrice: null })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
              </div>
              <div className="field">
                <label htmlFor="units">Distance</label>
                <select id="units" className="input" value={units} onChange={(e) => set({ units: e.target.value as Draft["units"] })}><option value="mi">Miles</option><option value="km">Kilometres</option></select>
              </div>
            </div>
          </div>
        </details>
      </div>
      <button className="btn primary wide">{editing ? "Update trip" : "Plan trip"}</button>

      {!editing && (
        <section className="section">
          <h2 className="t-heading">Or start from one of these</h2>
          <div className="examples">
            {EXAMPLES.map((x) => (
              <button type="button" className="example" key={x.title} onClick={() => onPlan({ ...draft, slots: x.stops })}>
                <span><strong>{x.title}</strong><small>{x.via}</small></span><RouteIcon size={20} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}
    </form>
    {/* Outside the trip form: it has a form of its own. */}
    {car && <VehicleDialog vehicle={draft.vehicle} units={units} onClose={() => setCar(false)} onSave={(vehicle) => { set({ vehicle, fuelPrice: null }); setCar(false); }} />}
    </>
  );
}
