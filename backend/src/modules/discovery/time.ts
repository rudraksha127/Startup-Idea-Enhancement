export const DISCOVERY_SOURCE = "Google Places (daily)";
export const OSM_DISCOVERY_SOURCE = "OpenStreetMap (daily)";
/** Lead `source` values written by daily discovery (the "New today" filter and the summary). */
export const DISCOVERY_SOURCES = [DISCOVERY_SOURCE, OSM_DISCOVERY_SOURCE];
const TZ = "Asia/Kolkata";

export function istDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
/** The instant an IST calendar day starts (IST has no daylight saving). */
export function istDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+05:30`);
}
export function istHour(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(d)) % 24;
}

