import type { FoundPlace, LatLon, StopKind } from "@/lib/types";
import { distance, project } from "@/lib/geo";
import { getJson, UpstreamError } from "./http";
import { PHOTON } from "./places";

const OVERPASS = (process.env.OVERPASS_URLS ?? "https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter").split(",").map((s) => s.trim());

const SELECT: Record<StopKind, string[]> = {
  food: ['["amenity"~"^(restaurant|cafe|fast_food|bar|pub|ice_cream)$"]["name"]', '["shop"~"^(bakery|farm)$"]["name"]'],
  fuel: ['["amenity"="fuel"]'],
  charging: ['["amenity"="charging_station"]["access"!~"^(private|no|customers)$"]'],
  lodging: ['["tourism"~"^(hotel|motel|guest_house|hostel|apartment|chalet)$"]["name"]'],
  camping: ['["tourism"~"^(camp_site|caravan_site)$"]["access"!="private"]'],
  rest: ['["highway"~"^(rest_area|services)$"]', '["amenity"="toilets"]["access"!~"^(private|customers|no)$"]["highway"="rest_area"]'],
  sights: ['["tourism"~"^(attraction|museum|viewpoint|zoo|aquarium|theme_park|gallery)$"]["name"]', '["historic"]["wikidata"]["name"]', '["boundary"="national_park"]["name"]', '["leisure"="nature_reserve"]["wikidata"]["name"]'],
};
/** Along a whole day's drive, only sights someone has written about. */
const NOTABLE = [
  '["tourism"~"^(attraction|museum|viewpoint|zoo|aquarium|theme_park)$"]["name"]["wikidata"]',
  '["boundary"="national_park"]["name"]["wikidata"]',
  '["historic"~"^(monument|memorial|castle|fort|ruins|archaeological_site|ship|building)$"]["name"]["wikipedia"]',
  '["natural"~"^(arch|cave_entrance|geyser|volcano|waterfall|hot_spring)$"]["name"]["wikidata"]',
];

type Element = { type: string; id: number; lat?: number; lon?: number; center?: LatLon; tags?: Record<string, string> };

const words = (s: string) => s.replaceAll("_", " ").replaceAll(";", ", ");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function typeOf(kind: StopKind, t: Record<string, string>): string {
  switch (kind) {
    case "food": {
      const what = words(t.amenity ?? t.shop ?? "restaurant");
      const c = t.cuisine?.split(";")[0];
      return cap(c && c !== t.amenity ? `${words(c)}${/restaurant/.test(what) ? " restaurant" : `, ${what}`}` : what);
    }
    case "fuel": return "Fuel station";
    case "charging": return "Charging station";
    case "lodging": return cap(words(t.tourism ?? "hotel"));
    case "camping": return t.tourism === "caravan_site" ? "RV park" : "Campground";
    case "rest": return t.highway === "services" ? "Service plaza" : "Rest area";
    case "sights": return cap(words(t.boundary === "national_park" ? "park" : (t.tourism ?? t.natural ?? (t.historic && t.historic !== "yes" ? t.historic : "") ?? "") || "Landmark"));
  }
}

const PLUGS: [RegExp, string][] = [[/socket:(type2_combo|type1_combo|ccs)/, "CCS"], [/socket:(nacs|tesla_supercharger|tesla_destination)/, "NACS"], [/socket:chademo/, "CHAdeMO"], [/socket:type1$/, "J1772"], [/socket:type2$/, "Type 2"]];

function factsOf(kind: StopKind, t: Record<string, string>): string[] {
  const f: string[] = [];
  const yes = (k: string) => t[k] === "yes";
  if (kind === "fuel") {
    if (yes("fuel:diesel")) f.push("Diesel");
    if (yes("fuel:e85")) f.push("E85");
    if (yes("fuel:octane_91") || yes("fuel:octane_93")) f.push("Premium");
    if (yes("toilets")) f.push("Toilets");
  }
  if (kind === "charging") {
    const keys = Object.keys(t).filter((k) => t[k] !== "no");
    for (const [re, label] of PLUGS) if (keys.some((k) => re.test(k))) f.push(label);
    const kw = Object.entries(t).filter(([k]) => /output$/.test(k)).map(([, v]) => parseFloat(v) * (/[^k]W$/i.test(v) && !/kW/i.test(v) ? 0.001 : 1)).filter((v) => v > 0 && v < 2000);
    if (kw.length) f.push(`Up to ${Math.round(Math.max(...kw))} kW`);
    if (t.capacity && /^\d+$/.test(t.capacity)) f.push(`${t.capacity} ${t.capacity === "1" ? "plug" : "plugs"}`);
    if (t.fee === "no") f.push("Free");
  }
  if (kind === "food") {
    if (yes("diet:vegetarian") || yes("diet:vegan") || t["diet:vegan"] === "only") f.push("Vegetarian options");
    if (yes("outdoor_seating")) f.push("Outdoor seating");
    if (yes("drive_through")) f.push("Drive-through");
  }
  if (kind === "lodging" || kind === "camping") {
    if (t.stars && /^\d/.test(t.stars)) f.push(`${t.stars}-star`);
    if (yes("dog") || yes("dogs") || yes("pets")) f.push("Pets allowed");
    if (kind === "camping" && yes("power_supply")) f.push("Power hookups");
    if (yes("shower") || t.shower === "hot") f.push("Showers");
  }
  if (kind === "rest") {
    if (yes("toilets")) f.push("Toilets");
    if (yes("drinking_water")) f.push("Drinking water");
  }
  if (yes("wheelchair")) f.push("Wheelchair access");
  if (t.fee === "yes" && kind === "sights") f.push("Entry fee");
  return f.slice(0, 5);
}

/** Only ever returns http(s) links: these values are typed in by the public. */
const link = (v?: string) => {
  if (!v) return undefined;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
};

export function toPlaces(kind: StopKind, elements: Element[]): FoundPlace[] {
  const seen = new Map<string, FoundPlace>();
  for (const e of elements) {
    const at = e.center ?? (e.lat !== undefined && e.lon !== undefined ? { lat: e.lat, lon: e.lon } : null);
    const t = e.tags ?? {};
    if (!at || t.disused === "yes" || t.abandoned === "yes") continue;
    const type = typeOf(kind, t);
    const name = t["name:en"] ?? t.name ?? t.brand ?? t.operator ?? type;
    const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    const wiki = t.wikipedia?.startsWith("en:") ? t.wikipedia.slice(3) : undefined;
    // One place is often mapped twice, as a building and a point.
    const key = t.wikidata && kind === "sights" ? t.wikidata : `${name}|${at.lat.toFixed(3)}|${at.lon.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      id: `${e.type[0]}${e.id}`, name, kind, type, lat: +at.lat.toFixed(6), lon: +at.lon.toFixed(6),
      brand: t.brand, hours: t.opening_hours, phone: t.phone ?? t["contact:phone"], website: link(t.website ?? t["contact:website"]),
      address: [street, t["addr:city"]].filter(Boolean).join(", ") || undefined, facts: factsOf(kind, t), ...(kind === "sights" ? { wiki, qid: t.wikidata } : {}),
    });
  }
  return [...seen.values()];
}

export function overpassQuery(kind: StopKind, path: LatLon[], radius: number, notable: boolean): string {
  const line = path.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(",");
  const parts = (kind === "sights" && notable ? NOTABLE : SELECT[kind]).map((s) => `nwr${s}(around:${Math.round(radius)},${line});`).join("");
  return `[out:json][timeout:25];(${parts});out tags center 400;`;
}

const TAGS: Record<StopKind, string[]> = {
  food: ["amenity:restaurant", "amenity:cafe", "amenity:fast_food"], fuel: ["amenity:fuel"], charging: ["amenity:charging_station"],
  lodging: ["tourism:hotel", "tourism:motel", "tourism:guest_house", "tourism:hostel"], camping: ["tourism:camp_site", "tourism:caravan_site"],
  rest: ["highway:rest_area", "highway:services"], sights: ["tourism:attraction", "tourism:museum", "tourism:viewpoint", "tourism:zoo", "tourism:theme_park"],
};
type Nearby = { features: { geometry: { coordinates: [number, number] }; properties: { osm_type: string; osm_id: number; osm_key: string; osm_value: string; name?: string; housenumber?: string; street?: string; city?: string } }[] };

/** The backup search. Same places, but without hours, websites or links to articles. */
async function nearby(kind: StopKind, path: LatLon[], radius: number): Promise<FoundPlace[]> {
  const step = Math.max(1, Math.ceil(path.length / 8));
  const spots = path.filter((_, i) => i % step === step >> 1 || path.length === 1);
  const reach = path.length > 1 ? Math.max(radius, (distance(path[0]!, path[1]!) * step) / 2) : radius;
  const got = await Promise.allSettled(spots.map((p) => {
    const q = new URLSearchParams({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), radius: String(Math.ceil(reach / 1000)), limit: "50", lang: "en" });
    for (const t of TAGS[kind]) q.append("osm_tag", t);
    return getJson<Nearby>(`${PHOTON}/reverse?${q}`, { service: "The places database", ttl: 86400, timeout: 8000 });
  }));
  const ok = got.flatMap((g) => (g.status === "fulfilled" ? g.value.features : []));
  if (!got.some((g) => g.status === "fulfilled")) throw new UpstreamError("The places database", "no answer");
  const dist = path.map(() => 0);
  for (let i = 1; i < path.length; i++) dist[i] = dist[i - 1]! + distance(path[i - 1]!, path[i]!);
  const line = { coords: path.map((p) => [p.lon, p.lat] as [number, number]), dist };
  return toPlaces(kind, ok.map(({ geometry, properties: p }) => ({
    type: { N: "node", W: "way", R: "relation" }[p.osm_type] ?? "node", id: p.osm_id, lat: geometry.coordinates[1], lon: geometry.coordinates[0],
    tags: { [p.osm_key]: p.osm_value, ...(p.name ? { name: p.name } : {}), ...(p.housenumber ? { "addr:housenumber": p.housenumber } : {}), ...(p.street ? { "addr:street": p.street } : {}), ...(p.city ? { "addr:city": p.city } : {}) },
  }))).filter((p) => (path.length > 1 ? project(line, p).off : distance(path[0]!, p)) <= radius);
}

export async function findStops(kind: StopKind, path: LatLon[], radius: number, notable: boolean): Promise<{ places: FoundPlace[]; limited: boolean }> {
  const body = `data=${encodeURIComponent(overpassQuery(kind, path, radius, notable))}`;
  for (const url of OVERPASS) {
    try {
      const r = await getJson<{ elements: Element[]; remark?: string }>(url, {
        service: "The places database", ttl: 86400, timeout: path.length > 1 ? 25000 : 12000, retries: 0, method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });
      if (r.remark && /error/i.test(r.remark) && !r.elements.length) continue;
      return { places: toPlaces(kind, r.elements), limited: false };
    } catch {
      // Try the next one, then the backup search.
    }
  }
  return { places: await nearby(kind, path, radius), limited: true };
}
