import { z } from "zod";
import { latLon } from "@/lib/types";
import { endpoint } from "@/server/api";
import { conditions } from "@/server/conditions";

const schema = z.object({ points: z.array(latLon.extend({ time: z.number().int().positive() })).min(1).max(300) });
export const POST = endpoint({ name: "conditions", perMinute: 30, schema }, ({ points }) => conditions(points));
