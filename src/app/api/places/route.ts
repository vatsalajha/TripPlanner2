import { z } from "zod";
import { endpoint } from "@/server/api";
import { searchPlaces } from "@/server/places";

const schema = z.object({ q: z.string().trim().min(2).max(160), lat: z.coerce.number().min(-90).max(90).optional(), lon: z.coerce.number().min(-180).max(180).optional() });
export const GET = endpoint({ name: "places", perMinute: 120, schema }, ({ q, lat, lon }) =>
  searchPlaces(q, lat !== undefined && lon !== undefined ? { lat, lon } : undefined));
