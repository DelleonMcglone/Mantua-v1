/**
 * Task 004 (WS2) — where each team plays at home, by season, for travel
 * and time-zone features. Coordinates are the home stadium's; relocations
 * follow the season (Rams St. Louis → Los Angeles in 2016, Chargers San
 * Diego → Los Angeles in 2017, Raiders Oakland → Las Vegas in 2020). Time
 * zones are standard-time hours relative to Eastern (Arizona keeps
 * Mountain standard time all year). Codes are Mantua's canonical ones.
 */

export interface Place {
  lat: number;
  lon: number;
  /** Hours relative to US Eastern (0 = ET, −3 = PT). */
  tz: number;
}

const P = (lat: number, lon: number, tz: number): Place => ({ lat, lon, tz });

const FIXED: Readonly<Record<string, Place>> = {
  ARI: P(33.528, -112.263, -2),
  ATL: P(33.755, -84.401, 0),
  BAL: P(39.278, -76.623, 0),
  BUF: P(42.774, -78.787, 0),
  CAR: P(35.226, -80.853, 0),
  CHI: P(41.862, -87.617, -1),
  CIN: P(39.095, -84.516, 0),
  CLE: P(41.506, -81.7, 0),
  DAL: P(32.748, -97.093, -1),
  DEN: P(39.744, -105.02, -2),
  DET: P(42.34, -83.046, 0),
  GB: P(44.501, -88.062, -1),
  HOU: P(29.685, -95.411, -1),
  IND: P(39.76, -86.164, 0),
  JAC: P(30.324, -81.637, 0),
  KC: P(39.049, -94.484, -1),
  MIA: P(25.958, -80.239, 0),
  MIN: P(44.974, -93.258, -1),
  NE: P(42.091, -71.264, 0),
  NO: P(29.951, -90.081, -1),
  NYG: P(40.813, -74.074, 0),
  NYJ: P(40.813, -74.074, 0),
  PHI: P(39.901, -75.168, 0),
  PIT: P(40.447, -80.016, 0),
  SF: P(37.403, -121.97, -3),
  SEA: P(47.595, -122.332, -3),
  TB: P(27.976, -82.503, 0),
  TEN: P(36.166, -86.771, -1),
  WAS: P(38.908, -76.865, 0),
};

/**
 * The home place of a team in a season.
 * @param code canonical code (LA, LAC, LV for the relocated franchises)
 * @returns the place, or null for an unknown code
 */
export function homePlace(code: string, season: number): Place | null {
  if (code === "LA") return season >= 2016 ? P(34.014, -118.288, -3) : P(38.633, -90.188, -1);
  if (code === "LAC") return season >= 2017 ? P(33.953, -118.339, -3) : P(32.783, -117.12, -3);
  if (code === "LV") return season >= 2020 ? P(36.091, -115.184, -3) : P(37.752, -122.201, -3);
  return FIXED[code] ?? null;
}

/** Great-circle distance in kilometres (haversine, R = 6371 km). */
export function distanceKm(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
