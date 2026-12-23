/** Milliseconds a zone is ahead of UTC at an instant. */
export function zoneOffset(epoch: number, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(epoch).map((x) => [x.type, x.value]),
  );
  const wall = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return wall - Math.floor(epoch / 1000) * 1000;
}

/** The instant a wall clock in `tz` reads `local` ("YYYY-MM-DDTHH:mm"). */
export function fromLocal(local: string, tz: string): number {
  const naive = Date.parse(`${local}:00Z`);
  // Two passes settle the offset when the first guess lands across a clock change.
  const first = naive - zoneOffset(naive, tz);
  return naive - zoneOffset(first, tz);
}

/** "YYYY-MM-DDTHH:mm" on the wall clock in `tz`. */
export function toLocal(epoch: number, tz: string): string {
  return new Date(epoch + zoneOffset(epoch, tz)).toISOString().slice(0, 16);
}

export function nextMorning(epoch: number, tz: string, time: string, days = 1): number {
  const day = toLocal(epoch, tz).slice(0, 10);
  const d = new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  return fromLocal(`${d}T${time}`, tz);
}

export const clock = (epoch: number, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(epoch);
export const dayName = (epoch: number, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(epoch);
export const zoneName = (epoch: number, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(epoch).find((p) => p.type === "timeZoneName")?.value ?? tz;

/**
 * Sunrise and sunset for the solar day nearest `epoch`, in epoch ms, within a minute or two.
 * Null when the sun does not cross the horizon that day.
 */
export function sun(epoch: number, lat: number, lon: number): { rise: number; set: number } | null {
  const r = Math.PI / 180;
  const J2000 = 2451545;
  const jd = epoch / 86400000 + 2440587.5;
  const n = Math.round(jd - J2000 - 0.0009 + lon / 360);
  const noon = n + 0.0009 - lon / 360;
  const M = (357.5291 + 0.98560028 * noon) % 360;
  const C = 1.9148 * Math.sin(M * r) + 0.02 * Math.sin(2 * M * r) + 0.0003 * Math.sin(3 * M * r);
  const L = (M + C + 180 + 102.9372) % 360;
  const transit = J2000 + noon + 0.0053 * Math.sin(M * r) - 0.0069 * Math.sin(2 * L * r);
  const decl = Math.asin(Math.sin(L * r) * Math.sin(23.4397 * r));
  const cosH = (Math.sin(-0.833 * r) - Math.sin(lat * r) * Math.sin(decl)) / (Math.cos(lat * r) * Math.cos(decl));
  if (cosH < -1 || cosH > 1) return null;
  const H = Math.acos(cosH) / r / 360;
  const ms = (j: number) => Math.round((j - 2440587.5) * 86400000);
  return { rise: ms(transit - H), set: ms(transit + H) };
}

export function isDark(epoch: number, lat: number, lon: number): boolean {
  const s = sun(epoch, lat, lon);
  // With no sunrise or sunset, the season decides: winter hemisphere is dark.
  if (!s) return (new Date(epoch).getUTCMonth() + 9) % 12 < 6 ? lat < 0 : lat > 0;
  return epoch < s.rise || epoch > s.set;
}
