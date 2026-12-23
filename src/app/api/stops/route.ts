import { z } from "zod";
import { latLon, STOP_KINDS } from "@/lib/types";
import { endpoint } from "@/server/api";
import { findStops } from "@/server/stops";

export const maxDuration = 60;
const schema = z.object({ kind: z.enum(STOP_KINDS), path: z.array(latLon).min(1).max(60), radius: z.number().min(200).max(30000), notable: z.boolean().default(false) });
export const POST = endpoint({ name: "stops", perMinute: 30, schema }, ({ kind, path, radius, notable }) => findStops(kind, path, radius, notable));
