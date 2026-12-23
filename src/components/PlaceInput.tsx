"use client";
import { LocateFixed } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api, ApiError } from "@/lib/client";
import type { LatLon, TripStop } from "@/lib/types";

type Hit = LatLon & { id: string; name: string; detail: string };
type Props = { label: string; placeholder: string; value: TripStop | null; near?: LatLon; locate?: boolean; onPick: (s: TripStop | null) => void };

/** A search box for one stop. Follows the ARIA combobox pattern: arrows move, Enter picks, Escape closes. */
export function PlaceInput({ label, placeholder, value, near, locate, onPick }: Props) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "done" | "limited" | "error">("idle");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const run = useRef<{ timer?: ReturnType<typeof setTimeout>; abort?: AbortController }>({});
  const shown = text ?? (value ? [value.name, value.detail].filter(Boolean).join(", ") : "");

  const stop = () => {
    clearTimeout(run.current.timer);
    run.current.abort?.abort();
  };
  useEffect(() => stop, []);

  const search = (q: string) => {
    stop();
    if (q.trim().length < 2) {
      setHits([]);
      setState("idle");
      return;
    }
    setState("busy");
    run.current.timer = setTimeout(async () => {
      const abort = (run.current.abort = new AbortController());
      const p = new URLSearchParams({ q: q.trim(), ...(near ? { lat: near.lat.toFixed(1), lon: near.lon.toFixed(1) } : {}) });
      try {
        const r = await api<{ places: Hit[]; limited: boolean }>(`/api/places?${p}`, undefined, abort.signal);
        setHits(r.places);
        setActive(0);
        setState(r.limited ? "limited" : "done");
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
        setState("error");
        setMessage(e instanceof ApiError ? e.message : "Search failed. Try again.");
      }
    }, 220);
  };

  const pick = (h: Hit) => {
    stop();
    onPick({ id: `${h.id}-${Date.now().toString(36)}`, name: h.name.slice(0, 200), detail: h.detail.slice(0, 300) || undefined, lat: h.lat, lon: h.lon, stay: 0, nights: 0 });
    setText(null);
    setOpen(false);
    setHits([]);
  };

  const here = () => {
    setOpen(true);
    setState("busy");
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          pick(await api<Hit>(`/api/places/at?lat=${coords.latitude.toFixed(5)}&lon=${coords.longitude.toFixed(5)}`));
          setState("idle");
        } catch {
          pick({ id: "here", name: "My location", detail: "", lat: coords.latitude, lon: coords.longitude });
        }
      },
      () => {
        setState("error");
        setMessage("Your browser did not share a location. Type a place instead.");
      },
      { timeout: 10000, maximumAge: 300000 },
    );
  };

  const show = open && (state !== "idle" || hits.length > 0);
  return (
    <div className="combo row" style={{ gap: 4 }} onBlur={(e) => {
      if (e.currentTarget.contains(e.relatedTarget)) return;
      setOpen(false);
      // Typed text that was never picked is not a place. Put back what was there.
      setText(null);
    }}>
      <label htmlFor={id} className="sr">{label}</label>
      <input
        id={id} className="input" type="text" role="combobox" autoComplete="off" spellCheck={false} enterKeyHint="search" placeholder={placeholder} value={shown}
        aria-expanded={show} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={show && hits[active] ? `${id}-${active}` : undefined}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (!e.target.value) onPick(null);
          search(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (!hits.length || !open) return;
          if (e.key === "ArrowDown") setActive((active + 1) % hits.length);
          else if (e.key === "ArrowUp") setActive((active + hits.length - 1) % hits.length);
          else if (e.key === "Enter") pick(hits[active]!);
          else return;
          e.preventDefault();
        }}
      />
      {locate && !value && text === null && (
        <button type="button" className="btn icon quiet" title="Use my location" aria-label="Use my location" onClick={here}><LocateFixed size={20} /></button>
      )}
      {show && (
        <ul className="options" id={`${id}-list`} role="listbox" aria-label={label}>
          {hits.map((h, i) => (
            <li key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(h)}>
              {h.name}<small>{h.detail}</small>
            </li>
          ))}
          {state === "busy" && !hits.length && <li className="none">Searching</li>}
          {state === "error" && <li className="none" role="alert">{message}</li>}
          {state === "limited" && <li className="none">Address search is down, so only towns are listed.</li>}
          {state === "done" && !hits.length && <li className="none">No match. Check the spelling, or add a city or state.</li>}
        </ul>
      )}
    </div>
  );
}
