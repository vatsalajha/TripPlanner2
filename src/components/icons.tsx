import { Bed, Camera, CloudFog, CloudLightning, CloudRain, CloudSnow, Cloud, CloudSun, Flag, Fuel, MapPin, Coffee, Moon, ParkingSquare, PlugZap, Snowflake, Sun, Tent, ThermometerSun, Utensils, Wind, type LucideIcon } from "lucide-react";
import type { ItemKind } from "@/lib/plan";
import type { StopKind } from "@/lib/types";
import type { Hazard } from "@/lib/weather";

export type Tone = "route" | "service" | "sight" | "caution" | "danger" | "";

export const KINDS: Record<StopKind, { label: string; one: string; icon: LucideIcon; tone: Tone }> = {
  food: { label: "Food", one: "food", icon: Utensils, tone: "service" },
  fuel: { label: "Fuel", one: "fuel", icon: Fuel, tone: "service" },
  charging: { label: "Charging", one: "a charger", icon: PlugZap, tone: "service" },
  lodging: { label: "Lodging", one: "lodging", icon: Bed, tone: "service" },
  rest: { label: "Rest areas", one: "a rest area", icon: ParkingSquare, tone: "service" },
  camping: { label: "Camping", one: "camping", icon: Tent, tone: "service" },
  sights: { label: "Sights", one: "sights", icon: Camera, tone: "sight" },
};

const ITEMS: Record<ItemKind, { icon: LucideIcon; tone: Tone }> = {
  start: { icon: MapPin, tone: "route" }, stop: { icon: MapPin, tone: "route" }, end: { icon: Flag, tone: "route" },
  break: { icon: Coffee, tone: "service" }, lunch: { icon: Utensils, tone: "service" }, dinner: { icon: Utensils, tone: "service" },
  fuel: { icon: Fuel, tone: "service" }, night: { icon: Moon, tone: "service" },
};

export function itemIcon(kind: ItemKind, stop: StopKind | undefined, electric: boolean): { icon: LucideIcon; tone: Tone } {
  if (kind === "stop" && stop) return KINDS[stop];
  if (kind === "fuel" && electric) return { icon: PlugZap, tone: "service" };
  return ITEMS[kind];
}

export function Glyph({ icon: Icon, tone, size = 18 }: { icon: LucideIcon; tone: Tone; size?: number }) {
  return <span className={`glyph ${tone}`} aria-hidden="true"><Icon size={size} /></span>;
}

const HAZARD: Record<Hazard, LucideIcon> = { ice: Snowflake, snow: CloudSnow, storm: CloudLightning, rain: CloudRain, fog: CloudFog, wind: Wind, heat: ThermometerSun };
export function HazardIcon({ kind }: { kind: Hazard }) {
  const Icon = HAZARD[kind];
  return <Icon size={16} aria-hidden="true" />;
}

export function SkyIcon({ code, dark }: { code: number; dark: boolean }) {
  const Icon = code <= 2 ? (dark ? Moon : code === 0 ? Sun : CloudSun) : code === 3 ? Cloud : code < 50 ? CloudFog : code >= 95 ? CloudLightning : (code >= 71 && code <= 77) || code === 85 || code === 86 ? CloudSnow : CloudRain;
  return <Icon size={16} aria-hidden="true" />;
}
