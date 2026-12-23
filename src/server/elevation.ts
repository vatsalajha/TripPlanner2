import { LRUCache } from "lru-cache";
import { PNG } from "pngjs";
import { distance } from "@/lib/geo";
import type { LatLon } from "@/lib/types";
import { getBytes, getJson, UpstreamError } from "./http";

/** Terrain Tiles, an open dataset on AWS. Each pixel's colour spells out a height in metres. */
const TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const SIZE = 256;
const cache = new LRUCache<string, Int16Array>({ max: 120 });

/** Web Mercator pixel position of a point at a zoom. */
export function pixel(p: LatLon, z: number) {
  const n = 2 ** z;
  const r = (Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180;
  const x = ((p.lon + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
  const at = (v: number) => Math.min(SIZE - 1, Math.floor((v % 1) * SIZE));
  return { x: Math.floor(x) % n, y: Math.floor(y), px: at(x), py: at(y) };
}

async function tile(z: number, x: number, y: number): Promise<Int16Array> {
  const key = `${z}/${x}/${y}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { data } = PNG.sync.read(Buffer.from(await getBytes(`${TILES}/${key}.png`, "The elevation service")));
  const out = new Int16Array(SIZE * SIZE);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4]! * 256 + data[i * 4 + 1]! + data[i * 4 + 2]! / 256 - 32768;
  cache.set(key, out);
  return out;
}

async function fromTiles(points: LatLon[]): Promise<number[]> {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1]!, points[i]!);
  // Sharp enough to catch passes, coarse enough that a coast-to-coast drive needs a few dozen tiles.
  const z = length < 100_000 ? 11 : length < 400_000 ? 10 : length < 1_500_000 ? 9 : 8;
  const at = points.map((p) => pixel(p, z));
  const keys = [...new Set(at.map((a) => `${a.x}/${a.y}`))];
  const tiles = new Map(await Promise.all(keys.map(async (k) => {
    const [x, y] = k.split("/").map(Number) as [number, number];
    return [k, await tile(z, x, y)] as const;
  })));
  return at.map((a) => Math.max(-430, tiles.get(`${a.x}/${a.y}`)![a.py * SIZE + a.px]!));
}

/** Metres above sea level at up to 100 points. */
export async function elevation(points: LatLon[]): Promise<number[]> {
  try {
    return await fromTiles(points);
  } catch (e) {
    if (!(e instanceof UpstreamError)) console.warn("[elevation]", e);
    const q = new URLSearchParams({ latitude: points.map((p) => p.lat.toFixed(4)).join(","), longitude: points.map((p) => p.lon.toFixed(4)).join(",") });
    const r = await getJson<{ elevation: number[] }>(`https://api.open-meteo.com/v1/elevation?${q}`, { service: "The elevation service", ttl: 30 * 86400 });
    return r.elevation;
  }
}
