"use client";
import { X } from "lucide-react";
import { Fragment } from "react";
import { itemTitle } from "@/lib/export";
import { duration, metres, temp, wind } from "@/lib/format";
import { interpolate, pointAt } from "@/lib/geo";
import { clockAt, roadsBetween, type Plan, type PlanItem } from "@/lib/plan";
import { clock, dayName, isDark, zoneName } from "@/lib/time";
import type { ConditionsResponse, Route, StopKind, Trip } from "@/lib/types";
import { describe, hazard, HAZARD_TEXT, type Hazard } from "@/lib/weather";
import { Glyph, HazardIcon, itemIcon, KINDS, SkyIcon } from "./icons";

export type WeatherAt = { at: number; time: number; lat: number; lon: number; w: ConditionsResponse["weather"][number] };

const FINDS: Partial<Record<PlanItem["kind"], StopKind[]>> = { break: ["rest", "food"], lunch: ["food"], dinner: ["food"], fuel: ["fuel"], night: ["lodging", "food"], end: ["lodging", "food"], stop: ["food", "sights"] };

const readable = (ref: string) => /^[A-Z]{1,3}[ -]?\d+\w?$/.test(ref);

function Leg({ from, to, trip, route, plan, weather }: { from: PlanItem; to: PlanItem; trip: Trip; route: Route; plan: Plan; weather: WeatherAt[] }) {
  const mid = (from.at + to.at) / 2;
  const p = pointAt(route, mid);
  const dark = isDark(clockAt(plan, route, mid), p.lat, p.lon);
  const secs = interpolate(route.dist, route.time, to.at) - interpolate(route.dist, route.time, from.at);
  const here = weather.filter((x) => x.w && x.at > from.at && x.time > from.leave && x.time <= to.arrive);
  const hazards = new Map<Hazard, number[]>();
  for (const x of here) {
    const h = hazard(x.w!);
    if (h) hazards.set(h, [...(hazards.get(h) ?? []), x.w!.gustKmh]);
  }
  const states = route.regions.filter((r) => r.from > from.at && r.from <= to.at).map((r) => r.name);
  const zone = route.zones.find((z) => z.from > from.at && z.from <= to.at);
  return (
    <li className={`leg${dark ? " night" : ""}`}>
      <span />
      <span />
      <div className="leg-body num">
        {roadsBetween(route, from.at, to.at).map((r) => (readable(r.ref) ? <span className="shield" key={r.ref}>{r.ref.replace("-", " ")}</span> : <span key={r.ref}>{r.ref}</span>))}
        <span>{metres(to.at - from.at, trip.units)}, {duration(secs)}{dark ? ", after dark" : ""}</span>
        {[...hazards].map(([h, gusts]) => (
          <span className="warn" key={h}><HazardIcon kind={h} />{HAZARD_TEXT[h]}{h === "wind" ? `, ${wind(Math.max(...gusts), trip.units)}` : ""}</span>
        ))}
        {states.length > 0 && <span>Into {states.join(", then ")}</span>}
        {zone && <span>Clocks change to {zoneName(clockAt(plan, route, zone.from), zone.tz)}</span>}
      </div>
    </li>
  );
}

type Props = {
  trip: Trip; route: Route; plan: Plan; weather: WeatherAt[];
  onFind: (item: PlanItem, kind: StopKind) => void;
  onShow: (item: PlanItem) => void;
  onStop: (index: number, change: { stay?: number; nights?: number } | null) => void;
};

const STAYS = [0, 10, 15, 30, 45, 60, 90, 120, 180, 240, 360];

export function Itinerary({ trip, route, plan, weather, onFind, onShow, onStop }: Props) {
  const ev = trip.vehicle.fuel === "electric";
  return (
    <div>
      {plan.days.map((d) => {
        const first = d.items[0]!;
        return (
          <section className="day" key={d.index} aria-labelledby={`day-${d.index}`}>
            <header>
              <h3 className="t-title" id={`day-${d.index}`}>{plan.days.length > 1 ? `Day ${d.index + 1}, ` : ""}{dayName(first.leave, first.tz)}</h3>
              <p className="t-detail muted num">
                {metres(d.to - d.from, trip.units)}, {duration(d.driving)} driving{d.sunset ? `. Sunset ${clock(d.sunset, d.items.at(-1)!.tz)}` : ""}
              </p>
            </header>
            <ol className="strip">
              {d.items.map((i, n) => {
                const opens = n === 0;
                const { icon, tone } = itemIcon(i.kind, i.stop?.kind, ev);
                const time = opens ? i.leave : i.arrive;
                const w = (weather.find((x) => x.at === i.at && x.time === time) ?? weather.find((x) => x.at === i.at))?.w;
                const next = d.items[n + 1];
                const mine = i.stop && i.stopIndex! > 0 && i.stopIndex! < trip.stops.length - 1;
                const finds = opens && d.index > 0 ? [] : ev && i.refuel && !i.stop ? (["charging", ...(i.kind === "fuel" ? [] : ["food"])] as StopKind[]) : i.refuel && !i.stop ? ([...new Set([...(FINDS[i.kind] ?? []), "fuel"])] as StopKind[]) : i.stop?.kind ? [] : FINDS[i.kind] ?? [];
                return (
                  <Fragment key={`${i.id}-${opens ? "leave" : "reach"}`}>
                    <li>
                      <p className="mile num"><b>{clock(time, i.tz)}</b><span>{metres(i.at, trip.units)}</span></p>
                      <Glyph icon={icon} tone={tone} />
                      <div className="item">
                        <h4 className="t-heading"><button type="button" onClick={() => onShow(i)}>{opens && d.index > 0 ? `Leave ${i.near?.name ?? i.stop?.name ?? "for the day"}` : itemTitle(i, ev)}</button></h4>
                        <p className="row wrap muted" style={{ gap: "2px 12px" }}>
                          {w && <span className="wx num"><SkyIcon code={w.code} dark={isDark(time, i.lat, i.lon)} />{temp(w.tempC, trip.units)} {describe(w.code).toLowerCase()}{w.rainChance !== null && w.rainChance >= 30 ? `, ${w.rainChance}% chance of rain or snow` : ""}</span>}
                          {i.refuel && <span className="num">Arriving with {metres(i.rangeLeft * 1609.344, trip.units)} of range</span>}
                          {!opens && i.leave > i.arrive && i.kind !== "night" && !mine && <span>Allow {duration((i.leave - i.arrive) / 1000)}</span>}
                        </p>
                        {!opens && mine && (
                          <div className="row wrap no-print">
                            <label className="sr" htmlFor={`stay-${i.id}`}>Time at {i.stop!.name}</label>
                            <select id={`stay-${i.id}`} className="input" style={{ width: "auto", minHeight: 36, padding: "2px 8px", fontSize: 14 }} value={i.stop!.nights ? `n${i.stop!.nights}` : `${i.stop!.stay}`}
                              onChange={(e) => { const v = e.target.value; onStop(i.stopIndex!, v.startsWith("n") ? { nights: +v.slice(1), stay: 0 } : { nights: 0, stay: +v }); }}>
                              {[...new Set([...STAYS, i.stop!.stay])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m ? `Stay ${duration(m * 60)}` : "Drive through"}</option>)}
                              {[...new Set([1, 2, 3, 4, 5, 7, ...(i.stop!.nights ? [i.stop!.nights] : [])])].sort((a, b) => a - b).map((m) => <option key={`n${m}`} value={`n${m}`}>{m === 1 ? "1 night" : `${m} nights`}</option>)}
                            </select>
                            <button type="button" className="btn small quiet" onClick={() => onStop(i.stopIndex!, null)}><X size={16} />Remove</button>
                          </div>
                        )}
                        {finds.length > 0 && <p className="row wrap no-print" style={{ gap: "0 16px" }}>{finds.map((k) => <button type="button" className="link" key={k} onClick={() => onFind(i, k)}>Find {KINDS[k].one}</button>)}</p>}
                      </div>
                    </li>
                    {next && <Leg from={i} to={next} trip={trip} route={route} plan={plan} weather={weather} />}
                  </Fragment>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
