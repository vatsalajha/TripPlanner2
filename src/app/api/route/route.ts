import { z } from "zod";
import { latLon, trip } from "@/lib/types";
import { endpoint } from "@/server/api";
import { findRoutes } from "@/server/routing";

export const maxDuration = 60;
const schema = z.object({ stops: z.array(latLon).min(2).max(25), avoid: trip.shape.avoid });
export const POST = endpoint({ name: "route", perMinute: 30, schema }, ({ stops, avoid }) => findRoutes(stops, avoid));
