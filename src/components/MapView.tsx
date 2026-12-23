"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibre from "maplibre-gl";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { pointAt } from "@/lib/geo";
import { mapStyle } from "@/lib/map-style";
import { itemTitle } from "@/lib/export";
import { type Plan, slice } from "@/lib/plan";
import type { LatLon, Route, Trip, TripStop } from "@/lib/types";
import { itemIcon, KINDS } from "./icons";
import type { Listed } from "./Places";

maplibre.setWorkerUrl("/vendor/maplibre/maplibre-gl-worker.mjs");

const query = "(prefers-color-scheme: dark)";
const useDark = () => useSyncExternalStore((f) => { const m = matchMedia(query); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => matchMedia(query).matches, () => false);
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function Pin({ map, at, className, label, z = 1, onClick, children }: { map: maplibre.Map; at: LatLon; className: string; label?: string; z?: number; onClick?: () => void; children?: ReactNode }) {
  const [el] = useState(() => document.createElement("div"));
  const marker = useRef<maplibre.Marker | null>(null);
  useEffect(() => {
    marker.current = new maplibre.Marker({ element: el }).setLngLat([0, 0]).addTo(map);
    return () => void marker.current?.remove();
  }, [map, el]);
  useEffect(() => void marker.current?.setLngLat([at.lon, at.lat]), [at.lat, at.lon]);
  useEffect(() => { if (marker.current) marker.current.getElement().style.zIndex = String(z); }, [z]);
  return createPortal(label ? <button type="button" className={`marker ${className}`} aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); onClick?.(); }}>{children}</button> : <div className={`marker ${className}`} />, el);
}

export type Focus = { lat: number; lon: number; zoom?: number; key: number };
type Props = {
  trip: Trip | null; route: Route | null; others: Route[]; plan: Plan | null; places: Listed[]; selected: string | null; cursor: number | null; focus: Focus | null;
  onSelect: (id: string) => void; onPickRoute: (id: string) => void; onAddPoint: (s: TripStop) => void;
};

const empty = { type: "FeatureCollection" as const, features: [] };
const line = (coords: [number, number][], id: string) => ({ type: "Feature" as const, properties: { id }, geometry: { type: "LineString" as const, coordinates: coords } });

export function MapView({ trip, route, others, plan, places, selected, cursor, focus, onSelect, onPickRoute, onAddPoint }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibre.Map | null>(null);
  const [styled, setStyled] = useState(0);
  const [note, setNote] = useState("");
  const [tap, setTap] = useState<{ at: LatLon; el: HTMLElement; place: { id: string; name: string; detail: string } | null } | null>(null);
  const popup = useRef<maplibre.Popup | null>(null);
  const night = useDark();
  const colors = useRef({ night });
  const act = useRef({ onPickRoute, ready: false });
  useEffect(() => { act.current = { onPickRoute, ready: Boolean(route) }; });

  useEffect(() => {
    let m: maplibre.Map;
    try {
      m = new maplibre.Map({
        container: box.current!, style: mapStyle(colors.current.night), bounds: [[-125, 24.5], [-66.5, 49.5]], fitBoundsOptions: { padding: 24 }, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false,
        cooperativeGestures: matchMedia("(max-width: 900px) and (pointer: coarse)").matches,
      });
    } catch {
      // No WebGL. Everything beside the map still works.
      queueMicrotask(() => setNote("This browser cannot draw the map. The itinerary beside it still works."));
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
    let loaded = false;
    m.on("sourcedata", (e) => {
      if (e.sourceId === "osm" && e.tile && !loaded) {
        loaded = true;
        setNote("");
      }
    });
    m.on("error", (e) => {
      if (loaded || (e as { sourceId?: string }).sourceId !== "osm") return;
      setNote("Map tiles are not loading. Your route is still drawn to scale.");
      // State outlines ship with the app, so there is always something to get your bearings by.
      if (m.getSource("outline")) return;
      const dark = colors.current.night;
      m.addSource("outline", { type: "geojson", data: "/vendor/states.json", attribution: "US Census Bureau" });
      m.addLayer({ id: "outline", type: "line", source: "outline", paint: { "line-color": dark ? "#667074" : "#8b9088", "line-width": 1 } }, m.getLayer("others") ? "others" : undefined);
    });
    m.on("styledata", () => {
      if (m.getSource("route")) return;
      m.addSource("others", { type: "geojson", data: empty });
      m.addSource("route", { type: "geojson", data: empty });
      const under = m.getLayer("road-name") ? "road-name" : undefined;
      const round = { "line-cap": "round", "line-join": "round" } as const;
      const dark = colors.current.night;
      m.addLayer({ id: "others", type: "line", source: "others", layout: round, paint: { "line-color": dark ? "#8d9a9c" : "#7b8587", "line-width": 5 } }, under);
      m.addLayer({ id: "route-edge", type: "line", source: "route", layout: round, paint: { "line-color": dark ? "#05211a" : "#ffffff", "line-width": 9 } }, under);
      m.addLayer({ id: "route-line", type: "line", source: "route", layout: round, paint: { "line-color": dark ? "#46c79f" : "#00664f", "line-width": 5.5 } }, under);
      setStyled((n) => n + 1);
    });
    m.on("click", (e) => {
      const hit = m.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ["others"] })[0];
      if (hit) return act.current.onPickRoute(String(hit.properties.id));
      if (!act.current.ready) return;
      popup.current?.remove();
      const el = document.createElement("div");
      const at = { lat: e.lngLat.lat, lon: e.lngLat.wrap().lng };
      popup.current = new maplibre.Popup({ maxWidth: "260px", closeButton: false }).setLngLat(e.lngLat).setDOMContent(el).addTo(m);
      setTap({ at, el, place: null });
      const settle = (place: { id: string; name: string; detail: string }) => setTap((t) => (t?.el === el ? { ...t, place } : t));
      api<{ id: string; name: string; detail: string }>(`/api/places/at?lat=${at.lat.toFixed(5)}&lon=${at.lon.toFixed(5)}`).then(settle, () => settle({ id: `p${at.lat},${at.lon}`, name: `${at.lat.toFixed(4)}, ${at.lon.toFixed(4)}`, detail: "" }));
    });
    m.on("mouseenter", "others", () => { m.getCanvas().style.cursor = "pointer"; });
    m.on("mouseleave", "others", () => { m.getCanvas().style.cursor = ""; });
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(box.current!);
    queueMicrotask(() => setMap(m));
    return () => {
      ro.disconnect();
      setMap(null);
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (!map || colors.current.night === night) return;
    colors.current.night = night;
    map.setStyle(mapStyle(night), { diff: false });
  }, [map, night]);

  useEffect(() => {
    if (!map || !styled) return;
    (map.getSource("route") as maplibre.GeoJSONSource | undefined)?.setData(route ? line(route.coords, route.id) : empty);
    (map.getSource("others") as maplibre.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: others.map((r) => line(r.coords, r.id)) });
  }, [map, styled, route, others]);

  const fit = (coords: [number, number][]) => {
    if (!map || !coords.length) return;
    const b = new maplibre.LngLatBounds(coords[0], coords[0]);
    for (const p of coords) b.extend(p);
    map.fitBounds(b, { padding: { top: 56, bottom: 40, left: 48, right: 56 }, maxZoom: 14, duration: calm() ? 0 : 600 });
  };
  const fitRef = useRef(fit);
  useEffect(() => { fitRef.current = fit; });
  const ends = route ? route.marks.map((m) => route.coords[m]!.join()).join() : "";
  const shown = useRef({ route, plan });
  useEffect(() => { shown.current = { route, plan }; });
  useEffect(() => { if (map && ends) fitRef.current(shown.current.route!.coords); }, [map, ends]);

  useEffect(() => {
    if (map && focus) map.easeTo({ center: [focus.lon, focus.lat], zoom: focus.zoom ?? Math.max(map.getZoom(), 11), duration: calm() ? 0 : 600 });
  }, [map, focus]);

  // Show the whole set when a new search lands.
  const set = places.slice(0, 30).map((p) => p.id).join();
  const latest = useRef(places);
  useEffect(() => { latest.current = places; });
  const had = useRef(false);
  useEffect(() => {
    if (set) fitRef.current(latest.current.slice(0, 30).map((p) => [p.lon, p.lat]));
    else if (had.current && shown.current.route) fitRef.current(shown.current.route.coords);
    had.current = Boolean(set);
  }, [set]);

  const ev = trip?.vehicle.fuel === "electric";
  const car = route && cursor !== null ? pointAt(route, cursor) : null;
  return (
    <div className="map">
      <div ref={box} role="region" aria-label="Map" />
      {note && <p className="map-note" role="status">{note}</p>}
      {map && plan?.items.map((i) => {
        if (i.stop) return <Pin key={i.id} map={map} at={i.stop} className="stop num" z={3} label={i.stop.name} onClick={() => map.easeTo({ center: [i.stop!.lon, i.stop!.lat], zoom: 12 })}>{i.stopIndex! + 1}</Pin>;
        const { icon: Icon, tone } = itemIcon(i.kind, undefined, ev);
        return <Pin key={i.id} map={map} at={i} className={`small ${tone}`} z={1} label={itemTitle(i, ev)} onClick={() => map.easeTo({ center: [i.lon, i.lat], zoom: 12 })}><Icon size={14} /></Pin>;
      })}
      {map && places.slice(0, 60).map((p) => {
        const { icon: Icon, tone } = KINDS[p.kind];
        return <Pin key={p.id} map={map} at={p} className={`small ${tone}${p.id === selected ? " on" : ""}`} z={p.id === selected ? 5 : 2} label={p.name} onClick={() => onSelect(p.id)}><Icon size={14} /></Pin>;
      })}
      {map && car && <Pin map={map} at={car} className="car" z={6} />}
      {tap && createPortal(
        tap.place ? (
          <div className="stack" style={{ gap: 8 }}>
            <p><strong>{tap.place.name}</strong><br />{tap.place.detail}</p>
            <button type="button" className="btn small" onClick={() => { onAddPoint({ id: `${tap.place!.id}`.slice(0, 80), name: tap.place!.name.slice(0, 200), detail: tap.place!.detail.slice(0, 300) || undefined, ...tap.at, stay: 30, nights: 0 }); popup.current?.remove(); setTap(null); }}>Add to trip</button>
          </div>
        ) : <p>Finding out what is here</p>, tap.el)}
    </div>
  );
}

/** The part of the route a day covers, for zooming the map to it. */
export const dayCoords = (route: Route, from: number, to: number) => route.coords.slice(...slice(route, from, to));
