export const dynamic = "force-dynamic";
export const GET = () => Response.json({ ok: true, statePrices: Boolean(process.env.EIA_API_KEY) });
