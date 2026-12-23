import { z } from "zod";
import { latLon } from "@/lib/types";
import { endpoint } from "@/server/api";
import { orderStops } from "@/server/routing";

const schema = z.object({ stops: z.array(latLon).min(4).max(25) });
export const POST = endpoint({ name: "order", perMinute: 10, schema }, async ({ stops }) => ({ order: await orderStops(stops) }));
