import type { LatLon } from "@/lib/types";
import { getJson } from "./http";
import { nearestTown, searchTowns } from "./towns";

export const PHOTON = (process.env.PHOTON_URL ?? "https://photon.komoot.io").replace(/\/$/, "");
const NOMINATIM = (process.env.NOMINATIM_URL ?? "https://nominatim.openstreetmap.org").replace(/\/$/, "");

export type PlaceHit = LatLon & { id: string; name: string; detail: string };

type Photon = {
  features: {
    geometry: { coordinates: [number, number] };
    properties: { osm_type?: string; osm_id?: number; name?: string; housenumber?: string; street?: string; city?: string; county?: string; state?: string; country?: string };
  }[];
};

export function fromPhoton(r: Photon): PlaceHit[] {
  const seen = new Set<string>();
  return r.features.flatMap((f, i) => {
    const p = f.properties;
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const name = p.name || street;
    if (!name) return [];
    const detail = [...new Set([p.name && street ? street : "", p.city, p.state ?? p.county, p.country])].filter((x) => x && x !== name).join(", ");
    const key = `${name}|${detail}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id: `${p.osm_type ?? "x"}${p.osm_id ?? i}`, name, detail, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }];
  });
}

const country = new Intl.DisplayNames("en", { type: "region" });
const offline = (q: string): PlaceHit[] =>
  searchTowns(q).map((t) => ({ id: `t${t.lat},${t.lon}`, name: t.name, detail: [t.admin, country.of(t.country)].filter(Boolean).join(", "), lat: t.lat, lon: t.lon }));

/** Addresses, towns and landmarks as you type. Falls back to the bundled town list when Photon is down. */
export async function searchPlaces(q: string, near?: LatLon): Promise<{ places: PlaceHit[]; limited: boolean }> {
  const u = new URL(`${PHOTON}/api/`);
  u.searchParams.set("q", q);
  u.searchParams.set("limit", "8");
  u.searchParams.set("lang", "en");
  if (near) {
    // One decimal is enough to bias results and keeps the exact position out of the request.
    u.searchParams.set("lat", near.lat.toFixed(1));
    u.searchParams.set("lon", near.lon.toFixed(1));
  }
  try {
    const r = await getJson<Photon>(u.toString(), { service: "Place search", ttl: 86400, timeout: 4000, retries: 0 });
    return { places: fromPhoton(r).slice(0, 6), limited: false };
  } catch {
    return { places: offline(q), limited: true };
  }
}

type Nominatim = { osm_type?: string; osm_id?: number; name?: string; address?: Record<string, string>; error?: string };

/** Names a point someone tapped on the map or shared from their phone. */
export async function describePoint(p: LatLon): Promise<PlaceHit> {
  try {
    const r = await getJson<Nominatim>(`${NOMINATIM}/reverse?format=jsonv2&zoom=17&lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}&accept-language=en`, {
      service: "Place search", ttl: 86400 * 7, timeout: 6000, retries: 0,
    });
    const a = r.address ?? {};
    const town = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.county;
    const street = [a.house_number, a.road].filter(Boolean).join(" ");
    const name = r.name || street || town;
    if (name) return { id: `${r.osm_type}${r.osm_id}`, name, detail: [r.name ? street : "", town, a.state, a.country].filter((x) => x && x !== name).join(", "), ...p };
  } catch {
    // The bundled town list still gives a usable name.
  }
  const t = nearestTown(p);
  return {
    id: `p${p.lat.toFixed(4)},${p.lon.toFixed(4)}`,
    name: t ? `Near ${t.name}` : `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`,
    detail: t ? [t.admin, country.of(t.country)].filter(Boolean).join(", ") : "", ...p,
  };
}
