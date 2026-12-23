import { clock, zoneName } from "./time";
import { duration, metres } from "./format";
import type { Plan, PlanItem } from "./plan";
import type { Route, Trip } from "./types";

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function itemTitle(i: PlanItem, electric = false): string {
  const town = i.near ? `${i.near.name}${i.near.admin ? `, ${i.near.admin}` : ""}` : "";
  const fill = electric ? "Charge" : "Fill up";
  switch (i.kind) {
    case "start": case "stop": case "end": return i.stop!.name;
    case "night": return town ? `Night in ${town}` : "Overnight stop";
    case "lunch": return `Lunch${i.refuel ? ` and ${fill.toLowerCase()}` : ""}${town ? ` in ${town}` : ""}`;
    case "dinner": return `Dinner${i.refuel ? ` and ${fill.toLowerCase()}` : ""}${town ? ` in ${town}` : ""}`;
    case "fuel": return `${fill}${town ? ` in ${town}` : ""}`;
    case "break": return town ? `Break in ${town}` : "Take a break";
  }
}

export function toGpx(trip: Trip, route: Route, plan: Plan): string {
  const name = `${trip.stops[0]!.name} to ${trip.stops.at(-1)!.name}`;
  const ev = trip.vehicle.fuel === "electric";
  const wpt = plan.items
    .map((i) => `  <wpt lat="${i.lat.toFixed(6)}" lon="${i.lon.toFixed(6)}"><time>${new Date(i.arrive).toISOString()}</time><name>${xml(itemTitle(i, ev))}</name></wpt>`)
    .join("\n");
  const pts = route.coords.map(([lon, lat]) => `<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Make My Drive Fun" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xml(name)}</name></metadata>
${wpt}
  <trk><name>${xml(name)}</name><trkseg>${pts}</trkseg></trk>
</gpx>
`;
}

/** Folds lines at 75 octets, as RFC 5545 asks. */
function fold(line: string): string {
  const enc = new TextEncoder();
  let out = "";
  let len = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (len + b > 74) {
      out += "\r\n ";
      len = 1;
    }
    out += ch;
    len += b;
  }
  return out;
}

export function toIcs(trip: Trip, plan: Plan): string {
  const esc = (s: string) => s.replace(/([\\;,])/g, "\\$1").replace(/\n/g, "\\n");
  const stamp = (ms: number) => `${new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const ev = trip.vehicle.fuel === "electric";
  const events = plan.days.map((d) => {
    const a = d.items[0]!;
    const b = d.items.at(-1)!;
    const lines = d.items.slice(1).map((i) => `${clock(i.arrive, i.tz)} ${zoneName(i.arrive, i.tz)}: ${itemTitle(i, ev)}`);
    const place = (i: PlanItem) => i.near?.name ?? i.stop?.name ?? "the road";
    return [
      "BEGIN:VEVENT",
      `UID:${plan.start}-${d.index}-${Math.round(plan.distance)}@make-my-drive-fun`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(a.leave)}`,
      `DTEND:${stamp(b.arrive)}`,
      `SUMMARY:${esc(`Drive: ${place(a)} to ${place(b)}`)}`,
      `DESCRIPTION:${esc([`${metres(d.to - d.from, trip.units)}, ${duration(d.driving)} at the wheel`, ...lines].join("\n"))}`,
      "END:VEVENT",
    ];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Make My Drive Fun//EN", ...events.flat(), "END:VCALENDAR", ""].map(fold).join("\r\n");
}

/** Opens the trip in Google Maps for turn-by-turn. Google accepts nine stops between the ends. */
export function googleMapsUrl(trip: Trip): string {
  const at = (s: { lat: number; lon: number }) => `${s.lat.toFixed(5)},${s.lon.toFixed(5)}`;
  const u = new URL("https://www.google.com/maps/dir/");
  u.searchParams.set("api", "1");
  u.searchParams.set("origin", at(trip.stops[0]!));
  u.searchParams.set("destination", at(trip.stops.at(-1)!));
  const mid = trip.stops.slice(1, -1).slice(0, 9);
  if (mid.length) u.searchParams.set("waypoints", mid.map(at).join("|"));
  u.searchParams.set("travelmode", "driving");
  return u.toString();
}
