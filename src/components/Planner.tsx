"use client";
import { ChevronDown, Bookmark, CalendarPlus, Download, MapPinned, Pencil, Printer, Share2, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SWRConfig } from "swr";
import { blankDraft, download, listSaved, openingState, storeDraft, storeSaved, toDraft, toTrip, useApi, type Draft, type SavedTrip } from "@/lib/client";
import { googleMapsUrl, toGpx, toIcs } from "@/lib/export";
import { duration, metres, money } from "@/lib/format";
import { project } from "@/lib/geo";
import { betterStart, buildPlan, fuelUse, insertIndex, roadsBetween, weatherPoints, type PlanItem } from "@/lib/plan";
import { encodeTrip } from "@/lib/share";
import { clock, dayName, zoneName } from "@/lib/time";
import type { ConditionsResponse, FuelPrices, Route, RouteResponse, StopKind, Trip, TripStop } from "@/lib/types";
import { Costs, type Pricing } from "./Costs";
import { Dialog } from "./Dialog";
import { Itinerary, type WeatherAt } from "./Itinerary";
import type { Focus } from "./MapView";
import { asStop, defaultWhere, Places, usePlaces, type Listed, type Where } from "./Places";
import { Profile } from "./Profile";
import { TripForm } from "./TripForm";

const MapView = dynamic(() => import("./MapView").then((m) => m.MapView), { ssr: false, loading: () => <div className="map" /> });
const onServer = () => () => {};

/** The server sends the empty form; the browser swaps in the shared link or the last trip. */
export function Planner() {
  const ready = useSyncExternalStore(onServer, () => true, () => false);
  return <SWRConfig value={{ provider: () => new Map() }}><Workspace key={ready ? "live" : "blank"} ready={ready} /></SWRConfig>;
}

type Tab = "plan" | "places" | "costs";
const TABS: [Tab, string][] = [["plan", "Itinerary"], ["places", "Places"], ["costs", "Costs"]];

function Workspace({ ready }: { ready: boolean }) {
  const [opening] = useState(() => (ready ? openingState() : { draft: blankDraft("2000-01-01T08:00"), planned: false, badLink: false }));
  const [draft, setDraft] = useState<Draft>(opening.draft);
  const [trip, setTrip] = useState<Trip | null>(() => (opening.planned ? toTrip(opening.draft) : null));
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<"saved" | "share" | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(opening.badLink ? { text: "That trip link is damaged. Start a new trip here." } : null);
  const [routeId, setRouteId] = useState("r0");
  const [tab, setTab] = useState<Tab>("plan");
  const [kind, setKind] = useState<StopKind>("sights");
  const [pickedWhere, setWhere] = useState<Where | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const say = useCallback((text: string, undo?: () => void) => setToast({ text, undo }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => { if (ready) storeDraft(trip ? toDraft(trip) : draft); }, [ready, draft, trip]);
  useEffect(() => {
    if (!ready) return;
    window.history.replaceState(null, "", trip ? `?t=${encodeTrip(trip)}` : location.pathname);
    document.title = trip ? `${trip.stops[0]!.name} to ${trip.stops.at(-1)!.name} | Make My Drive Fun` : "Make My Drive Fun";
  }, [ready, trip]);

  const routing = useApi<RouteResponse>(trip ? "/api/route" : null, trip && { stops: trip.stops.map(({ lat, lon }) => ({ lat, lon })), avoid: trip.avoid });
  const routes = routing.data?.routes;
  const route = routes?.find((r) => r.id === routeId) ?? routes?.[0] ?? null;
  // A new list of stops makes the old route the wrong shape until the next one arrives.
  const usable = trip && route && route.marks.length === trip.stops.length ? route : null;
  const plan = useMemo(() => (trip && usable ? buildPlan(trip, usable) : null), [trip, usable]);

  const points = useMemo(() => (plan && usable ? weatherPoints(plan, usable) : []), [plan, usable]);
  const sky = useApi<ConditionsResponse>(points.length ? "/api/conditions" : null, { points: points.map((p) => ({ lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2), time: Math.round(p.time / 3600000) * 3600000 })) }, { keepPreviousData: true });
  const weather = useMemo<WeatherAt[]>(() => points.map((p, i) => ({ ...p, w: sky.data?.weather.length === points.length ? (sky.data.weather[i] ?? null) : null })), [points, sky.data]);

  const inUs = (usable?.regions.length ?? 0) > 0;
  const fuel = useApi<FuelPrices>(trip && inUs && trip.currency === "USD" && trip.fuelPrice === null ? "/api/fuel-prices" : null);
  const pricing = useMemo<Pricing | null>(() => {
    if (!trip || !usable) return null;
    const p = fuel.data;
    const auto = (code?: string) => (trip.currency !== "USD" || !p || !code ? null : (p.states?.[code]?.[trip.vehicle.fuel] ?? p.national[trip.vehicle.fuel] ?? null));
    const use = fuelUse(usable, trip.vehicle, (code) => trip.fuelPrice ?? auto(code));
    const source = p && use.cost !== null ? (p.states ? `This week's average pump price in each state, US Energy Information Administration${p.asOf ? `, ${p.asOf}` : ""}.` : "US average price today, from fueleconomy.gov. Prices vary a lot by state, so enter your own if you know it.") : "";
    return { use, source, prices: p, failed: Boolean(fuel.error) };
  }, [trip, usable, fuel.data, fuel.error]);

  const earlier = useMemo(() => (trip && usable && plan ? betterStart(trip, usable, plan) : null), [trip, usable, plan]);
  const viewing = trip !== null && !editing;

  const apply = (t: Trip) => {
    setTrip(t);
    setDraft(toDraft(t));
  };
  const planTrip = (d: Draft = draft) => {
    const t = toTrip(d);
    if (!t) return say("Check the stops and numbers, then plan again");
    apply(t);
    setEditing(false);
    setRouteId("r0");
    setTab("plan");
    setWhere(null);
    setSelected(null);
    scroll.current?.scrollTo({ top: 0 });
  };
  const addStop = (s: TripStop) => {
    if (!trip || !usable) return;
    if (trip.stops.length >= 25) return say("A trip can hold 25 stops");
    const i = insertIndex(usable, trip.stops.length, project(usable, s).at);
    const before = trip;
    const id = trip.stops.some((x) => x.id === s.id) ? `${s.id}-${Date.now().toString(36)}`.slice(-80) : s.id;
    apply({ ...trip, stops: [...trip.stops.slice(0, i), { ...s, id }, ...trip.stops.slice(i)] });
    say(`Added ${s.name}`, () => apply(before));
  };
  const changeStop = (i: number, change: Partial<TripStop> | null) => {
    if (!trip) return;
    const before = trip;
    apply({ ...trip, stops: change ? trip.stops.map((s, k) => (k === i ? { ...s, ...change } : s)) : trip.stops.filter((_, k) => k !== i) });
    if (!change) say(`Removed ${before.stops[i]!.name}`, () => apply(before));
  };
  const find = (item: PlanItem, k: StopKind) => {
    setKind(k);
    setWhere({ item: item.id });
    setSelected(null);
    setTab("places");
    scroll.current?.scrollTo({ top: 0 });
  };
  const show = (at: { lat: number; lon: number }, zoom = 12) => setFocus((f) => ({ lat: at.lat, lon: at.lon, zoom, key: (f?.key ?? 0) + 1 }));

  const title = trip ? `${trip.stops[0]!.name} to ${trip.stops.at(-1)!.name}` : "";
  const [listed, setListed] = useState<Listed[]>([]);
  const onListed = useCallback((p: Listed[]) => setListed(p), []);
  const others = useMemo(() => (viewing && usable ? (routes ?? []).filter((r) => r !== usable) : []), [routes, usable, viewing]);

  return (
    <div className={`app${viewing ? "" : " blank"}`}>
      <main className="panel">
        <div className="bar">
          <button type="button" className="wordmark" style={{ border: 0 }} aria-label="Make My Drive Fun, start a new trip" onClick={() => { setTrip(null); setEditing(false); setDraft({ ...draft, slots: [null, null] }); }}><span>Make My Drive Fun</span></button>
          <div className="row" style={{ gap: 0 }}>
            {viewing && plan && <button type="button" className="btn quiet small" onClick={() => setDialog("share")}><Share2 size={18} /><span>Share</span></button>}
            <button type="button" className="btn quiet small" onClick={() => setDialog("saved")}><Bookmark size={18} /><span>Trips</span></button>
          </div>
        </div>
        <div className="scroll" ref={scroll}>
          {!viewing && <TripForm draft={draft} onChange={setDraft} onPlan={planTrip} onToast={say} editing={editing} />}
          {viewing && trip && (
            <div className="stack">
              <div className="row" style={{ alignItems: "flex-start" }}>
                <h1 className="t-title grow" style={{ textWrap: "balance" }}>{title}</h1>
                <button type="button" className="btn small no-print" onClick={() => { setDraft(toDraft(trip)); setEditing(true); }}><Pencil size={16} />Edit</button>
              </div>
              {routing.isLoading && <p className="busy" role="status">Finding the best way there</p>}
              {routing.error && <div className="note danger" role="alert"><p>{routing.error.message} <button type="button" className="link" onClick={() => void routing.mutate()}>Try again</button></p></div>}
              {plan && usable && pricing && (
                <Results {...{ trip, route: usable, routes: routes ?? [], plan, weather, pricing, tab, kind, selected, notice: routing.data?.notice }} sky={sky.data} skyFailed={Boolean(sky.error)} earlier={earlier} where={pickedWhere}
                  onTab={(t) => { setTab(t); setSelected(null); }} onKind={(k) => { setKind(k); setWhere(null); setSelected(null); }} onWhere={(w) => { setWhere(w); setSelected(null); }}
                  onRoute={setRouteId} onTrip={(c) => apply({ ...trip, ...c })} onFind={find} onShow={show} onStop={changeStop} onListed={onListed}
                  onSelect={(id) => { setSelected(id); const p = listed.find((x) => x.id === id); if (p) show(p, 13); }} onAdd={(p) => addStop(asStop(p))} />
              )}
            </div>
          )}
        </div>
      </main>
      <aside className="stage" aria-label="Map and elevation">
        {ready ? (
          <MapView trip={viewing ? trip : null} route={viewing ? usable : null} others={others} plan={viewing ? plan : null} places={viewing && tab === "places" ? listed : []} selected={selected} cursor={cursor} focus={focus}
            onSelect={(id) => { setSelected(id); document.getElementById(`place-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }} onPickRoute={setRouteId} onAddPoint={addStop} />
        ) : <div className="map" />}
        {viewing && plan && usable && trip && <Profile trip={trip} route={usable} plan={plan} weather={weather} cursor={cursor} onCursor={setCursor} />}
      </aside>
      {dialog === "share" && trip && plan && usable && <ShareDialog trip={trip} title={title} onClose={() => setDialog(null)} onToast={say} gpx={() => toGpx(trip, usable, plan)} ics={() => toIcs(trip, plan)} />}
      {dialog === "saved" && <SavedDialog trip={trip} title={title} onClose={() => setDialog(null)} onToast={say} onOpen={(t) => { planTrip(toDraft(t)); setDialog(null); }} />}
      {toast && <div className="toast" role="status">{toast.text}{toast.undo && <button type="button" className="link" onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</div>}
    </div>
  );
}

type ResultsProps = {
  trip: Trip; route: Route; routes: Route[]; plan: ReturnType<typeof buildPlan>; weather: WeatherAt[]; pricing: Pricing; tab: Tab; kind: StopKind; where: Where | null; selected: string | null; notice?: string;
  sky?: ConditionsResponse; skyFailed: boolean; earlier: ReturnType<typeof betterStart>;
  onTab: (t: Tab) => void; onKind: (k: StopKind) => void; onWhere: (w: Where) => void; onRoute: (id: string) => void; onTrip: (c: Partial<Trip>) => void; onFind: (i: PlanItem, k: StopKind) => void;
  onShow: (p: { lat: number; lon: number }) => void; onStop: (i: number, c: Partial<TripStop> | null) => void; onListed: (p: Listed[]) => void; onSelect: (id: string | null) => void; onAdd: (p: Listed) => void;
};

function Results(p: ResultsProps) {
  const { trip, route, routes, plan, pricing, tab, onListed } = p;
  const end = plan.items.at(-1)!;
  // Items get new ids when the plan changes, so a remembered place may be gone.
  const where = p.where && ("day" in p.where ? plan.days[p.where.day] : plan.items.some((i) => i.id === (p.where as { item: string }).item)) ? p.where : defaultWhere(plan, p.kind);
  const found = usePlaces(trip, route, plan, p.kind, where, tab === "places");
  useEffect(() => onListed(found.places), [found.places, onListed]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = TABS.findIndex(([t]) => t === tab);
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]![0];
    p.onTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const dark = plan.dark;
  const time = p.earlier?.depart.slice(11);
  const h = time ? +time.slice(0, 2) : 0;
  return (
    <>
      <p className="t-detail muted">Leave {dayName(plan.start, plan.items[0]!.tz)}, {clock(plan.start, plan.items[0]!.tz)}. Arrive {dayName(plan.arrive, end.tz)}, {clock(plan.arrive, end.tz)} {zoneName(plan.arrive, end.tz)}.</p>
      <dl className="facts num">
        <div><dt>{trip.stops.length > 2 ? `${trip.stops.length - 2} ${trip.stops.length === 3 ? "stop" : "stops"} on the way` : "Distance"}</dt><dd className="t-figure">{metres(plan.distance, trip.units)}</dd></div>
        <div><dt>{plan.nights ? `Driving, over ${plan.days.length} days` : "Driving"}</dt><dd className="t-figure">{Math.floor(plan.driving / 3600)} h {Math.round((plan.driving % 3600) / 60)}</dd></div>
        <div><dt>{trip.vehicle.fuel === "electric" ? "Charging" : "Fuel"}</dt><dd className="t-figure">{pricing.use.cost === null ? <button type="button" className="link t-heading" onClick={() => p.onTab("costs")}>Set price</button> : money(pricing.use.cost, trip.currency)}</dd></div>
      </dl>
      {p.notice && <p className="note caution" role="status">{p.notice}</p>}
      <Alerts list={p.sky?.alerts ?? []} />
      {routes.length > 1 && (
        <div className="routes no-print" role="group" aria-label="Choose a route">
          {routes.map((r) => {
            const roads = roadsBetween(r, 0, r.dist.at(-1)!, 2).map((x) => x.ref).join(" and ");
            return <button type="button" key={r.id} aria-pressed={r === route} onClick={() => p.onRoute(r.id)}><strong className="clip">By {roads || "local roads"}</strong><span className="num" style={{ whiteSpace: "nowrap" }}>{metres(r.dist.at(-1)!, trip.units)}, {duration(Math.round(r.time.at(-1)! / 300) * 300)}</span></button>;
          })}
        </div>
      )}
      {p.earlier && (
        <div className="note route no-print"><p>You would drive {duration(dark)} after dark. Leaving at {h % 12 || 12}:{time!.slice(3)} {h < 12 ? "AM" : "PM"} instead {p.earlier.dark < 300 ? "keeps all of it in daylight" : `cuts that to ${duration(p.earlier.dark)}`}. <button type="button" className="link" onClick={() => p.onTrip({ depart: p.earlier!.depart })}>Change the time</button></p></div>
      )}
      <div>
        <div className="tabs" role="tablist" aria-label="Trip" onKeyDown={keys}>
          {TABS.map(([t, label]) => <button type="button" role="tab" key={t} id={`tab-${t}`} aria-selected={t === tab} aria-controls="tabpanel" tabIndex={t === tab ? 0 : -1} onClick={() => p.onTab(t)}>{label}</button>)}
        </div>
        <div role="tabpanel" id="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === "plan" && (
            <>
              <WeatherNote status={p.sky?.status} alerts={p.sky?.alertsStatus} failed={p.skyFailed} />
              <Itinerary trip={trip} route={route} plan={plan} weather={p.weather} onFind={p.onFind} onShow={p.onShow} onStop={p.onStop} />
              <p className="t-detail muted" style={{ paddingTop: 24 }}>
                Times come from posted speeds and road types, without live traffic. Refills assume you leave with a full {trip.vehicle.fuel === "electric" ? "battery" : "tank"} and stop with a fifth left. Routing by {route.source} on OpenStreetMap data, weather by {p.sky?.source === "MET Norway" ? <a href="https://api.met.no/">MET Norway</a> : <a href="https://open-meteo.com/">Open-Meteo</a>}{route.regions.length ? ", alerts by the US National Weather Service" : ""}.
              </p>
            </>
          )}
          {tab === "places" && <Places trip={trip} plan={plan} kind={p.kind} where={where} found={found} selected={p.selected} onKind={p.onKind} onWhere={p.onWhere} onSelect={p.onSelect} onAdd={p.onAdd} />}
          {tab === "costs" && <Costs trip={trip} route={route} plan={plan} pricing={pricing} onChange={p.onTrip} />}
        </div>
      </div>
    </>
  );
}

function Alerts({ list }: { list: ConditionsResponse["alerts"] }) {
  const show = ({ alert }: (typeof list)[number]) => (
    <div className="note danger" key={alert.id}><p><strong>{alert.event}</strong> while you are there. {alert.area.split(";").slice(0, 3).join(", ")}. <a href={alert.url} target="_blank" rel="noreferrer">Read the alert</a></p></div>
  );
  // The list arrives worst first, so what folds away matters least. It is never dropped.
  const [top, rest] = list.length > 3 ? [list.slice(0, 2), list.slice(2)] : [list, []];
  return (
    <>
      {top.map(show)}
      {rest.length > 0 && <details className="more"><summary>{rest.length} more alerts<ChevronDown size={18} aria-hidden /></summary><div>{rest.map(show)}</div></details>}
    </>
  );
}

function WeatherNote({ status, alerts, failed }: { status?: ConditionsResponse["status"]; alerts?: ConditionsResponse["alertsStatus"]; failed: boolean }) {
  const text = failed || status === "unavailable" ? "The weather service is not answering, so this plan has no forecast." : status === "too-far" ? "No forecast yet. Weather appears one to two weeks before you leave." : status === "past" ? "This trip is in the past. Change the date to see weather." : alerts === "unavailable" ? "Official weather alerts could not be checked. Look at weather.gov before you go." : null;
  return text ? <p className="note" style={{ marginTop: 16 }}>{text}</p> : null;
}

function ShareDialog({ trip, title, onClose, onToast, gpx, ics }: { trip: Trip; title: string; onClose: () => void; onToast: (s: string) => void; gpx: () => string; ics: () => string }) {
  const file = title.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "trip";
  const link = async () => {
    const url = location.href;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        onToast("Link copied. Anyone with it can open this trip.");
      }
      onClose();
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) onToast("Could not copy. Use the address bar instead.");
    }
  };
  return (
    <Dialog title="Take it with you" onClose={onClose}>
      <div className="stack" style={{ gap: 8 }}>
        <button type="button" className="btn primary wide" onClick={link}><Share2 size={18} />Copy trip link</button>
        <a className="btn wide" href={googleMapsUrl(trip)} target="_blank" rel="noreferrer"><MapPinned size={18} />Open in Google Maps</a>
        <button type="button" className="btn wide" onClick={() => download(`${file}.ics`, "text/calendar", ics())}><CalendarPlus size={18} />Add to calendar</button>
        <button type="button" className="btn wide" onClick={() => download(`${file}.gpx`, "application/gpx+xml", gpx())}><Download size={18} />Download GPX</button>
        <button type="button" className="btn wide" onClick={() => { onClose(); setTimeout(() => window.print(), 50); }}><Printer size={18} />Print the itinerary</button>
        <p className="t-detail muted">The link holds the whole trip, starting point included. Nothing is stored on a server.{trip.stops.length > 11 ? " Google Maps takes nine stops on the way, so it leaves out the rest." : ""}</p>
      </div>
    </Dialog>
  );
}

function SavedDialog({ trip, title, onClose, onToast, onOpen }: { trip: Trip | null; title: string; onClose: () => void; onToast: (s: string) => void; onOpen: (t: Trip) => void }) {
  const [list, setList] = useState<SavedTrip[]>(listSaved);
  const [gone, setGone] = useState<{ title: string; before: SavedTrip[] } | null>(null);
  const save = (next: SavedTrip[]) => {
    if (storeSaved(next)) setList(next);
    else onToast("This browser is not letting the page save. Copy the trip link instead.");
  };
  return (
    <Dialog title="Your trips" onClose={onClose}>
      <div className="stack">
        {trip && <button type="button" className="btn primary wide" onClick={() => { save([{ id: Date.now().toString(36), title, trip, savedAt: Date.now() }, ...list]); onToast(`Saved ${title}`); onClose(); }}><Bookmark size={18} />Save this trip</button>}
        {list.length ? (
          <ul className="saved">
            {list.map((s) => (
              <li key={s.id}>
                <button type="button" className="open" onClick={() => onOpen(s.trip)}><strong>{s.title}</strong><small>Leaving {dayName(Date.parse(`${s.trip.depart}:00Z`), "UTC")}, {s.trip.stops.length} stops</small></button>
                <button type="button" className="btn icon quiet small" aria-label={`Delete ${s.title}`} onClick={() => { setGone({ title: s.title, before: list }); save(list.filter((x) => x.id !== s.id)); }}><Trash2 size={18} /></button>
              </li>
            ))}
          </ul>
        ) : <p>No saved trips yet. {trip ? "" : "Plan one, then save it here."}</p>}
        {gone && <p className="note" role="status">Deleted {gone.title}. <button type="button" className="link" onClick={() => { save(gone.before); setGone(null); }}>Undo</button></p>}
        <p className="t-detail muted">Trips are kept in this browser only.</p>
      </div>
    </Dialog>
  );
}
