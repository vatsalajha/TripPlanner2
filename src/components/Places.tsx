"use client";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { findArticles } from "@/lib/articles";
import { useApi } from "@/lib/client";
import { itemTitle } from "@/lib/export";
import { metres } from "@/lib/format";
import { distance, project, sampleLine } from "@/lib/geo";
import type { Plan } from "@/lib/plan";
import { STOP_KINDS, type FoundPlace, type LatLon, type Route, type StopKind, type Trip, type TripStop } from "@/lib/types";
import { Glyph, KINDS } from "./icons";

/** Where to look: a day's whole drive, or one point on it. */
export type Where = { day: number } | { item: string };
export type Listed = FoundPlace & { at: number; off: number };

/** Kinds rare enough to list along a whole day. The rest only make sense near one place. */
const ALONG: Partial<Record<StopKind, number>> = { sights: 10000, charging: 2500, rest: 800, camping: 8000 };
const NEAR: Record<StopKind, number> = { food: 4000, fuel: 6000, charging: 15000, lodging: 7000, sights: 25000, rest: 30000, camping: 25000 };
const STAY: Record<StopKind, Pick<TripStop, "stay" | "nights">> = {
  food: { stay: 45, nights: 0 }, fuel: { stay: 10, nights: 0 }, charging: { stay: 30, nights: 0 }, lodging: { stay: 0, nights: 1 }, camping: { stay: 0, nights: 1 }, sights: { stay: 60, nights: 0 }, rest: { stay: 15, nights: 0 },
};
export const asStop = (p: FoundPlace): TripStop => ({ id: p.id, name: p.name.slice(0, 200), detail: p.type, lat: p.lat, lon: p.lon, kind: p.kind, ...STAY[p.kind] });

export function defaultWhere(plan: Plan, kind: StopKind): Where {
  if (ALONG[kind]) return { day: 0 };
  const want = { food: ["lunch", "dinner", "break"], fuel: ["fuel"], lodging: ["night", "end"] }[kind as "food" | "fuel" | "lodging"] ?? [];
  const item = plan.items.find((i) => want.includes(i.kind) || (kind === "fuel" && i.refuel)) ?? plan.items.at(-1)!;
  return { item: item.id };
}

/** Turns OpenStreetMap hours into something a person reads. Unusual rules are left as written. */
export function hoursText(h: string): string {
  if (h === "24/7") return "Open 24 hours";
  const day: Record<string, string> = { Mo: "Mon", Tu: "Tue", We: "Wed", Th: "Thu", Fr: "Fri", Sa: "Sat", Su: "Sun", PH: "holidays" };
  return h
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (d) => day[d]!)
    .replace(/\b([01]?\d|2[0-4]):([0-5]\d)\b/g, (_, a: string, b: string) => `${+a % 12 || 12}${b === "00" ? "" : `:${b}`} ${+a % 24 < 12 ? "AM" : "PM"}`)
    .replace(/\boff\b/g, "closed").replace(/;\s*/g, "; ").replace(/,(?=\S)/g, ", ");
}

function rank(kind: StopKind) {
  return (a: Listed, b: Listed) => score(b) - score(a);
  function score(p: Listed) {
    const near = -p.off / (kind === "sights" ? 9000 : 1800);
    if (kind === "sights") return near + Math.log10((p.about?.views ?? 0) + 10) * 1.4 + (p.about ? 1 : 0) + (p.type === "Attraction" ? 0 : 0.8);
    // Without ratings, a place that keeps its own details up to date is the best sign of a going concern.
    return near + (p.hours ? 0.6 : 0) + (p.website ? 0.4 : 0) + (p.brand && kind === "food" ? -0.5 : 0) + (kind === "charging" ? Math.min(3, parseFloat(p.facts.find((f) => /kW/.test(f))?.replace("Up to ", "") ?? "0") / 60) : 0);
  }
}

/** Keeps the best two sights on any one spot, so a single park's signposts cannot fill the list. Written-up sights always stay. */
function spread() {
  const kept: Listed[] = [];
  return (p: Listed) => {
    if (!p.about && kept.filter((k) => distance(k, p) < 2500).length >= 2) return false;
    kept.push(p);
    return true;
  };
}

export function usePlaces(trip: Trip, route: Route, plan: Plan, kind: StopKind, where: Where, on: boolean) {
  const item = "item" in where ? plan.items.find((i) => i.id === where.item) : undefined;
  const day = "day" in where ? plan.days[where.day] : undefined;
  const body = useMemo(() => {
    const near = (p: LatLon) => ({ kind, path: [{ lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4) }], radius: NEAR[kind], notable: false });
    if (day && day.to - day.from > 5000 && ALONG[kind]) {
      const n = Math.min(60, Math.max(2, Math.ceil((day.to - day.from) / 10000)));
      return { kind, path: sampleLine(route, day.from, day.to, n).map((p) => ({ lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4) })), radius: ALONG[kind]!, notable: kind === "sights" };
    }
    return near(item ?? plan.items.at(-1)!);
  }, [day, item, kind, plan, route]);
  const r = useApi<{ places: FoundPlace[]; limited: boolean }>(on ? "/api/stops" : null, body);
  const articles = useSWR(on && kind === "sights" && r.data?.places.length ? ["articles", body] : null, () => findArticles(r.data!.places), { revalidateOnFocus: false, shouldRetryOnError: false });
  const places = useMemo<Listed[]>(() => {
    const taken = new Set(trip.stops.map((s) => s.id));
    return (r.data?.places ?? [])
      .filter((p) => !taken.has(p.id))
      .map((p) => ({ ...p, about: articles.data?.get(p.id), ...(day ? project(route, p, day.from, day.to) : { at: project(route, p).at, off: item ? distance(p, item) : project(route, p).off }) }))
      .sort(rank(kind))
      .filter(kind === "sights" ? spread() : () => true);
  }, [r.data, articles.data, trip.stops, route, day, item, kind]);
  return { places, limited: r.data?.limited ?? false, error: r.error, loading: r.isLoading || articles.isLoading, retry: () => void r.mutate(), item, day };
}

type Props = {
  trip: Trip; plan: Plan; kind: StopKind; where: Where; found: ReturnType<typeof usePlaces>; selected: string | null;
  onKind: (k: StopKind) => void; onWhere: (w: Where) => void; onSelect: (id: string | null) => void; onAdd: (p: Listed) => void;
};

export function Places({ trip, plan, kind, where, found, selected, onKind, onWhere, onSelect, onAdd }: Props) {
  const [local, setLocal] = useState(false);
  const [limit, setLimit] = useState(20);
  const [last, setLast] = useState(kind);
  if (last !== kind) {
    setLast(kind);
    setLimit(20);
  }
  const ev = trip.vehicle.fuel === "electric";
  const { places, error, loading, item, day } = found;
  const list = local && kind === "food" ? places.filter((p) => !p.brand) : places;
  const pick = list.findIndex((p) => p.id === selected);
  const shown = list.slice(0, Math.max(limit, pick + 1));
  const K = KINDS[kind];
  return (
    <div className="section">
      <div className="kinds" role="group" aria-label="What to look for">
        {STOP_KINDS.filter((k) => (ev ? k !== "fuel" : k !== "charging")).map((k) => (
          <button type="button" key={k} aria-pressed={k === kind} onClick={() => onKind(k)}><Glyph icon={KINDS[k].icon} tone={KINDS[k].tone} size={16} />{KINDS[k].label}</button>
        ))}
      </div>
      <div className="field">
        <label htmlFor="where">Where</label>
        <select id="where" className="input" value={JSON.stringify(where)} onChange={(e) => onWhere(JSON.parse(e.target.value) as Where)}>
          {ALONG[kind] && <optgroup label="Along the drive">{plan.days.map((d) => <option key={d.index} value={JSON.stringify({ day: d.index })}>{plan.days.length > 1 ? `Day ${d.index + 1}: ` : ""}{d.items[0]!.near?.name ?? d.items[0]!.stop?.name ?? "Start"} to {d.items.at(-1)!.near?.name ?? d.items.at(-1)!.stop?.name ?? "the end"}</option>)}</optgroup>}
          <optgroup label="Near one stop">{plan.items.map((i) => <option key={i.id} value={JSON.stringify({ item: i.id })}>{itemTitle(i, ev)}</option>)}</optgroup>
        </select>
      </div>
      {kind === "food" && <label className="check"><input type="checkbox" checked={local} onChange={(e) => setLocal(e.target.checked)} />Hide chains</label>}

      <div aria-live="polite">
        {loading && <p className="busy">Looking for {K.label.toLowerCase()} {day ? "along the drive" : "nearby"}</p>}
        {error && <div className="note danger" role="alert"><p>{error.message} <button type="button" className="link" onClick={found.retry}>Try again</button></p></div>}
        {!loading && !error && !list.length && <p className="note">Nothing mapped here{local ? " that is not a chain" : ""}. {kind === "rest" || kind === "charging" ? "That can mean a long gap, so plan around it." : "Try another stop on the trip."}</p>}
      </div>

      {list.length > 0 && (
        <>
          {found.limited && <p className="note">The main places database is busy, so this is a shorter list without hours or websites.</p>}
          <p className="t-detail muted">{kind === "sights" ? (list.some((p) => p.about) ? "Ordered by how much people read about them, and how close they are." : "Ordered by how close they are.") : kind === "charging" ? "Ordered by speed, and how close they are." : "Ordered by distance. Places with listed hours and a website come first."} Data from OpenStreetMap contributors{list.some((p) => p.about) ? " and Wikipedia" : ""}.</p>
          <ul className="places">
            {shown.map((p) => (
              <li key={p.id} id={`place-${p.id}`} className={p.id === selected ? "on" : ""}>
                <div className="stack" style={{ gap: 4, alignContent: "start" }}>
                  <h3 className="t-heading"><button type="button" style={{ all: "unset", cursor: "pointer" }} onClick={() => onSelect(p.id)}>{p.name}</button></h3>
                  <p className="muted">{[p.name === p.type ? null : p.type, `${metres(p.off, trip.units)} ${item ? "away" : "off the route"}`, day ? `at ${metres(p.at, trip.units)}` : null, ...p.facts].filter(Boolean).join(", ")}</p>
                  {p.hours && <p>{hoursText(p.hours)}</p>}
                  {p.about && <p>{p.about.text}</p>}
                </div>
                {/* Remote thumbnails are already the right size; the image optimiser would only add a hop. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.about?.image ? <img className="photo" src={p.about.image} alt="" loading="lazy" width={104} height={84} /> : <span />}
                <div className="acts">
                  <button type="button" className="btn small" onClick={() => onAdd(p)}>Add to trip</button>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.address ?? ""} ${p.lat},${p.lon}`)}`} target="_blank" rel="noreferrer">Reviews</a>
                  {p.website && <a href={p.website} target="_blank" rel="noreferrer nofollow">Website</a>}
                  {p.about && <a href={p.about.url} target="_blank" rel="noreferrer">Wikipedia</a>}
                  {p.phone && /^[+\d][\d\s().-]{5,}$/.test(p.phone) && <a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`}>Call</a>}
                </div>
              </li>
            ))}
          </ul>
          {shown.length < list.length && <button type="button" className="btn" onClick={() => setLimit(shown.length + 20)}>Show more</button>}
        </>
      )}
    </div>
  );
}
