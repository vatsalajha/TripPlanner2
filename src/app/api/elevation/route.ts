import { z } from "zod";
import { latLon } from "@/lib/types";
import { endpoint } from "@/server/api";
import { elevation } from "@/server/elevation";

const schema = z.object({ points: z.array(latLon).min(2).max(100) });
export const POST = endpoint({ name: "elevation", perMinute: 20, schema }, async ({ points }) => ({ metres: await elevation(points) }));
