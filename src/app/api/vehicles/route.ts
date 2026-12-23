import { z } from "zod";
import { endpoint, UserError } from "@/server/api";
import { vehicleById, vehicleMenu } from "@/server/vehicles";

const text = z.string().max(80).optional();
const schema = z.object({ id: z.string().regex(/^\d{1,8}$/).optional(), year: z.string().regex(/^\d{4}$/).optional(), make: text, model: text });
export const GET = endpoint({ name: "vehicles", perMinute: 60, schema, cache: 86400 }, async ({ id, ...menu }) => {
  if (!id) return { items: await vehicleMenu(menu) };
  const vehicle = await vehicleById(id);
  if (!vehicle) throw new UserError("The EPA has no mileage rating we can use for that one. Enter it yourself.", 404);
  return { vehicle };
});
