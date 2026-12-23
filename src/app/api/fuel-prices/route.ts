import { z } from "zod";
import { endpoint } from "@/server/api";
import { fuelPrices } from "@/server/vehicles";

export const GET = endpoint({ name: "fuel-prices", perMinute: 30, schema: z.object({}), cache: 3600 }, fuelPrices);
export const dynamic = "force-dynamic";
