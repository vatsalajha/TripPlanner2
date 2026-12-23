import { z } from "zod";
import { endpoint } from "@/server/api";
import { describePoint } from "@/server/places";

const schema = z.object({ lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180) });
export const GET = endpoint({ name: "point", perMinute: 30, schema }, describePoint);
