/**
 * Weather in the analysis — the US National Weather Service reader
 * (api.weather.gov; owner decision 2026-11-29, docs/sources/research-sources.md).
 * Two reads per stadium: the point gives the forecast grid, the grid gives
 * hourly periods about six days ahead. Public-domain data, no key; the
 * service asks every client to name itself in the User-Agent. US only.
 */

export const NWS_ORIGIN = "https://api.weather.gov";
const TIMEOUT_MS = 3_000;

export interface HourlyPeriod {
  startMs: number;
  endMs: number;
  temperatureF: number;
  windMph: number;
  windDirection: string | null;
  /** Chance of precipitation, 0–100; null when the forecast leaves it out. */
  precipitationPct: number | null;
  summary: string;
}

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * The highest speed in an NWS wind string ("10 mph", "10 to 15 mph").
 * @param raw the forecast's `windSpeed`
 * @returns miles per hour, 0 for calm or an unreadable value
 */
export function windMph(raw: unknown): number {
  if (typeof raw !== "string") return 0;
  const nums = raw.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length === 0) return 0;
  const top = Math.max(...nums);
  return /km\/?h/i.test(raw) ? Math.round(top / 1.609) : top;
}

/**
 * @param payload the body of a `/gridpoints/.../forecast/hourly` response
 * @returns its periods in Fahrenheit and miles per hour, unreadable ones dropped
 */
export function parseHourly(payload: unknown): HourlyPeriod[] {
  const periods = rec(rec(payload)?.["properties"])?.["periods"];
  if (!Array.isArray(periods)) return [];
  const out: HourlyPeriod[] = [];
  for (const raw of periods) {
    const p = rec(raw);
    const startMs = typeof p?.["startTime"] === "string" ? Date.parse(p["startTime"]) : NaN;
    const endMs = typeof p?.["endTime"] === "string" ? Date.parse(p["endTime"]) : NaN;
    const temp = p?.["temperature"];
    if (!p || !Number.isFinite(startMs) || !Number.isFinite(endMs) || typeof temp !== "number")
      continue;
    const pop = rec(p["probabilityOfPrecipitation"])?.["value"];
    out.push({
      startMs,
      endMs,
      temperatureF: p["temperatureUnit"] === "C" ? Math.round((temp * 9) / 5 + 32) : temp,
      windMph: windMph(p["windSpeed"]),
      windDirection: typeof p["windDirection"] === "string" ? p["windDirection"] : null,
      precipitationPct: typeof pop === "number" ? pop : null,
      summary: typeof p["shortForecast"] === "string" ? p["shortForecast"] : "",
    });
  }
  return out;
}

/**
 * @param payload the body of a `/points/{lat},{lon}` response
 * @returns the hourly forecast URL, or null when it is missing or not the service's own
 */
export function hourlyUrl(payload: unknown): string | null {
  const url = rec(rec(payload)?.["properties"])?.["forecastHourly"];
  return typeof url === "string" && url.startsWith(`${NWS_ORIGIN}/gridpoints/`) ? url : null;
}

async function getJson(url: string, userAgent: string, fetchImpl: FetchImpl): Promise<unknown> {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": userAgent, Accept: "application/geo+json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`weather service answered ${String(res.status)}`);
  const body: unknown = await res.json();
  return body;
}

/**
 * @param lat latitude, at most four decimals (the service redirects longer ones)
 * @param lon longitude
 * @param userAgent how this client names itself to the service
 * @returns the grid's hourly forecast URL
 */
export async function fetchHourlyUrl(
  lat: number,
  lon: number,
  userAgent: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string> {
  const url = hourlyUrl(
    await getJson(`${NWS_ORIGIN}/points/${lat.toFixed(4)},${lon.toFixed(4)}`, userAgent, fetchImpl),
  );
  if (!url) throw new Error("weather service gave no hourly forecast for this point");
  return url;
}

/**
 * @param url an hourly forecast URL from `fetchHourlyUrl`
 * @param userAgent how this client names itself to the service
 * @returns the forecast's hourly periods
 */
export async function fetchHourly(
  url: string,
  userAgent: string,
  fetchImpl: FetchImpl = fetch,
): Promise<HourlyPeriod[]> {
  if (!url.startsWith(`${NWS_ORIGIN}/gridpoints/`)) throw new Error("not a weather service URL");
  return parseHourly(await getJson(url, userAgent, fetchImpl));
}
