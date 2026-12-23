"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi } from "@/lib/client";
import { height, metres, temp } from "@/lib/format";
import { interpolate, pointAt, sampleLine } from "@/lib/geo";
import { clockAt, regionAt, zoneAt, type Plan } from "@/lib/plan";
import { clock, dayName, isDark } from "@/lib/time";
import type { Route, Trip } from "@/lib/types";
import { hazard, HAZARD_TEXT } from "@/lib/weather";
import type { WeatherAt } from "./Itinerary";

const H = 124;
const TOP = 20;
const BASE = 102;

/** Elevation along the route, with night driving shaded. Pointing at it moves the car on the map. */
export function Profile({ trip, route, plan, weather, cursor, onCursor }: { trip: Trip; route: Route; plan: Plan; weather: WeatherAt[]; cursor: number | null; onCursor: (at: number | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, e!.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const total = plan.distance;
  const points = useMemo(() => sampleLine(route, 0, total, 100).map((p) => ({ lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4) })), [route, total]);
  const { data, error } = useApi<{ metres: number[] }>("/api/elevation", { points });
  const elev = data?.metres;
  const xs = useMemo(() => points.map((_, i) => (total * i) / (points.length - 1)), [points, total]);

  const nights = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < 240; i++) {
      const a = (total * i) / 240;
      const p = pointAt(route, a);
      if (!isDark(clockAt(plan, route, a), p.lat, p.lon)) continue;
      const last = out.at(-1);
      if (last && Math.abs(last[1] - a) < 1) last[1] = (total * (i + 1)) / 240;
      else out.push([a, (total * (i + 1)) / 240]);
    }
    return out;
  }, [plan, route, total]);

  const x = (d: number) => (d / total) * width;
  const lo = elev ? Math.min(...elev) : 0;
  const hi = elev ? Math.max(...elev) : 1;
  const y = (e: number) => BASE - 8 - ((e - lo) / Math.max(150, hi - lo)) * (BASE - TOP - 12);
  const line = elev?.map((e, i) => `${i ? "L" : "M"}${x(xs[i]!).toFixed(1)} ${y(e).toFixed(1)}`).join("");
  const climb = elev ? elev.reduce((s, e, i) => s + (i ? Math.max(0, e - elev[i - 1]!) : 0), 0) : 0;

  // Distance ticks at round numbers, at least 90px apart.
  const per = trip.units === "mi" ? 1609.344 : 1000;
  const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => x(s * per) >= 90) ?? 5000;
  const ticks = Array.from({ length: Math.floor(total / per / step) }, (_, i) => (i + 1) * step).filter((t) => x(t * per) < width - 40);

  const at = cursor;
  const near = at === null ? undefined : weather.reduce<WeatherAt | undefined>((b, w) => (w.w && (!b || Math.abs(w.at - at) < Math.abs(b.at - at)) ? w : b), undefined);
  const time = at === null ? 0 : clockAt(plan, route, at);
  const tz = at === null ? "UTC" : zoneAt(route, at);
  const danger = near?.w ? hazard(near.w) : null;

  return (
    <div className="profile">
      <header className="num">
        {at === null ? (
          <>
            <strong>{elev ? `${height(lo, trip.units)} to ${height(hi, trip.units)}` : error ? "Elevation is not available right now" : "Loading elevation"}</strong>
            <span className="row muted" style={{ gap: 16 }}>
              {elev && climb > 100 && <span>High point {metres(xs[elev.indexOf(hi)]!, trip.units)} in</span>}
              {nights.length > 0 && <span className="key"><i style={{ background: "var(--ink)", opacity: 0.22 }} />After dark</span>}
            </span>
          </>
        ) : (
          <>
            <strong>{metres(at, trip.units)}{elev ? `, ${height(interpolate(xs, elev, at), trip.units)} up` : ""}</strong>
            <span>{[regionAt(route, at)?.name, `${dayName(time, tz)}, ${clock(time, tz)}`, near?.w && Math.abs(near.at - at) < total / 8 ? `${temp(near.w.tempC, trip.units)}${danger ? `, ${HAZARD_TEXT[danger].toLowerCase()}` : ""}` : null].filter(Boolean).join(", ")}</span>
          </>
        )}
      </header>
      <div ref={box}>
        <svg viewBox={`0 0 ${width} ${H}`} role="img" aria-label={elev ? `Elevation from ${height(lo, trip.units)} to ${height(hi, trip.units)} over ${metres(total, trip.units)}` : "Elevation along the route"}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); onCursor(Math.max(0, Math.min(total, ((e.clientX - r.left) / r.width) * total))); }}
          onPointerLeave={() => onCursor(null)}>
          {nights.map(([a, b]) => <rect key={a} x={x(a)} y={TOP} width={Math.max(1, x(b) - x(a))} height={BASE - TOP} fill="var(--ink)" opacity={0.14} />)}
          {line && <path d={`${line}L${width} ${BASE}L0 ${BASE}Z`} fill="var(--route)" opacity={0.16} />}
          {line && <path d={line} fill="none" stroke="var(--route)" strokeWidth={2} strokeLinejoin="round" />}
          <line x1={0} x2={width} y1={BASE} y2={BASE} stroke="var(--line-strong)" />
          {plan.days.slice(1).map((d) => (
            <g key={d.index}><line x1={x(d.from)} x2={x(d.from)} y1={TOP} y2={BASE} stroke="var(--line-strong)" />{x(d.to) - x(d.from) > 40 && <text x={Math.min(x(d.from), width - 40)} y={TOP - 5}>Day {d.index + 1}</text>}</g>
          ))}
          {ticks.map((t) => <g key={t}><line x1={x(t * per)} x2={x(t * per)} y1={BASE} y2={BASE + 4} stroke="var(--line-strong)" /><text x={x(t * per)} y={H - 5} textAnchor="middle">{t.toLocaleString("en-US")} {trip.units}</text></g>)}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={TOP} y2={BASE} stroke="var(--ink)" strokeWidth={1.5} />}
          {at !== null && elev && <circle cx={x(at)} cy={y(interpolate(xs, elev, at))} r={5} fill="var(--route)" stroke="var(--surface)" strokeWidth={2} />}
        </svg>
      </div>
    </div>
  );
}
