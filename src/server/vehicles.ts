import type { FuelPrices, FuelType, Vehicle } from "@/lib/types";
import { getJson } from "./http";

const FE = "https://www.fueleconomy.gov/ws/rest";
const MONTH = 30 * 86400;
const SERVICE = "fueleconomy.gov";
/** EPA's gallon-equivalent of energy, in kWh. */
const KWH_PER_GALLON = 33.705;
/** The EPA does not publish tank sizes. Drivers can correct the range this gives. */
export const ASSUMED_TANK = 14;

type Menu = { menuItem?: { text: string; value: string } | { text: string; value: string }[] } | null;
const items = (m: Menu) => (!m?.menuItem ? [] : Array.isArray(m.menuItem) ? m.menuItem : [m.menuItem]);

export async function vehicleMenu(q: { year?: string; make?: string; model?: string }) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
  const level = q.model ? "options" : q.make ? "model" : q.year ? "make" : "year";
  return items(await getJson<Menu>(`${FE}/vehicle/menu/${level}${p.size ? `?${p}` : ""}`, { service: SERVICE, ttl: MONTH }));
}

const FUEL: [RegExp, FuelType][] = [[/^electric/i, "electric"], [/diesel/i, "diesel"], [/premium/i, "premium"], [/midgrade/i, "midgrade"], [/e85/i, "e85"], [/regular/i, "regular"]];

type Record_ = { year: string; make: string; model: string; fuelType1: string; city08: string; highway08: string; range?: string; co2TailpipeGpm?: string };

export function toVehicle(r: Record_): Vehicle | null {
  const fuel = FUEL.find(([re]) => re.test(r.fuelType1))?.[1];
  const city = +r.city08;
  const highway = +r.highway08;
  if (!fuel || !(city > 0) || !(highway > 0)) return null;
  const name = `${r.year} ${r.make} ${r.model}`;
  if (fuel === "electric") {
    const range = +(r.range ?? 0);
    return { name, fuel, city: +(city / KWH_PER_GALLON).toFixed(2), highway: +(highway / KWH_PER_GALLON).toFixed(2), range: range >= 30 ? range : 250, co2: 0, rangeSet: range >= 30 };
  }
  const co2 = +(r.co2TailpipeGpm ?? 0);
  return { name, fuel, city, highway, range: Math.round((ASSUMED_TANK * highway) / 10) * 10, ...(co2 > 0 ? { co2: Math.round(co2) } : {}) };
}

export async function vehicleById(id: string): Promise<Vehicle | null> {
  return toVehicle(await getJson<Record_>(`${FE}/vehicle/${id}`, { service: SERVICE, ttl: MONTH }));
}

// Which EIA price region each state falls in, for states without a price of their own.
const REGION: Record<string, string> = {
  CT: "R1X", ME: "R1X", MA: "R1X", NH: "R1X", RI: "R1X", VT: "R1X", DE: "R1Y", DC: "R1Y", MD: "R1Y", NJ: "R1Y", NY: "R1Y", PA: "R1Y",
  FL: "R1Z", GA: "R1Z", NC: "R1Z", SC: "R1Z", VA: "R1Z", WV: "R1Z",
  IL: "R20", IN: "R20", IA: "R20", KS: "R20", KY: "R20", MI: "R20", MN: "R20", MO: "R20", NE: "R20", ND: "R20", OH: "R20", OK: "R20", SD: "R20", TN: "R20", WI: "R20",
  AL: "R30", AR: "R30", LA: "R30", MS: "R30", NM: "R30", TX: "R30", CO: "R40", ID: "R40", MT: "R40", UT: "R40", WY: "R40",
  AK: "R50", AZ: "R50", CA: "R50", HI: "R50", NV: "R50", OR: "R50", WA: "R50",
};
const GRADE: Record<string, FuelType> = { EPMR: "regular", EPMM: "midgrade", EPMP: "premium", EPD2D: "diesel" };

type Eia = { response: { data: { period: string; duoarea: string; product: string; value: string | number | null }[] } };

export function statePrices(rows: Eia["response"]["data"]): { states: NonNullable<FuelPrices["states"]>; asOf: string } {
  const latest = rows.reduce((m, r) => (r.period > m ? r.period : m), "");
  const by = new Map(rows.filter((r) => r.period === latest && r.value !== null).map((r) => [`${r.duoarea}/${r.product}`, Number(r.value)]));
  const states: NonNullable<FuelPrices["states"]> = {};
  for (const [st, region] of Object.entries(REGION)) {
    const p: Partial<Record<FuelType, number>> = {};
    for (const [code, fuel] of Object.entries(GRADE)) {
      const v = by.get(`S${st}/${code}`) ?? by.get(`${region}/${code}`);
      if (v) p[fuel] = v;
    }
    states[st] = p;
  }
  return { states, asOf: latest };
}

async function eia() {
  const key = process.env.EIA_API_KEY;
  if (!key) return null;
  const q = new URLSearchParams({ api_key: key, frequency: "weekly", "data[0]": "value", "sort[0][column]": "period", "sort[0][direction]": "desc", length: "400" });
  for (const g of Object.keys(GRADE)) q.append("facets[product][]", g);
  const r = await getJson<Eia>(`https://api.eia.gov/v2/petroleum/pri/gnd/data/?${q}`, { service: "The Energy Information Administration", ttl: 6 * 3600 });
  return statePrices(r.response.data);
}

/** US average prices, with state prices on top when an EIA key is set. */
export async function fuelPrices(): Promise<FuelPrices> {
  const [avg, st] = await Promise.allSettled([getJson<Record<string, string>>(`${FE}/fuelprices`, { service: SERVICE, ttl: 6 * 3600 }), eia()]);
  if (st.status === "rejected") console.warn("[fuel-prices] state prices failed:", (st.reason as Error).message);
  const states = st.status === "fulfilled" ? st.value : null;
  if (avg.status === "rejected" && !states) throw avg.reason;
  const national: FuelPrices["national"] = {};
  if (avg.status === "fulfilled")
    for (const k of ["regular", "midgrade", "premium", "diesel", "e85", "electric"] as const) if (+avg.value[k]! > 0) national[k] = +avg.value[k]!;
  return { national, ...(states ?? {}), source: states ? "US Energy Information Administration" : "fueleconomy.gov" };
}
