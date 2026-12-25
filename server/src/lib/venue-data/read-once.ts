/**
 * One read per key, shared by callers in flight: the venue-wide 7-day
 * reads are cached as their promise, so parallel calls at one as_of wait
 * on one query instead of each starting their own. A failed read is not
 * kept: the next call tries again. The cache is cleared past `max` keys.
 */

/**
 * @param cache the caller's cache
 * @param key the read's key (venue and time bucket)
 * @param read starts the read
 * @param max keys kept before the cache is cleared
 */
export function readOnce<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  read: () => Promise<T>,
  max = 256,
): Promise<T> {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (cache.size > max) cache.clear();
  const p = read();
  cache.set(key, p);
  p.catch(() => {
    if (cache.get(key) === p) cache.delete(key);
  });
  return p;
}

/** How near the present an as_of must be to count as asked now; any other is a replay, read for its own time. */
const LIVE_MS = 2 * 60_000;

/**
 * A venue-wide measure over a long window (a week), read once per time
 * bucket. Asked about now, one measured up to `reuseMs` before as_of answers
 * too: a week's figures barely move in minutes, and reading them again for
 * every clock minute took longer than a trade preview is good for. It is
 * never one measured after as_of, unless in the same bucket, as before. A
 * past as_of (a replay, a report) never gets another time's measure.
 * @param bucketMs as_of times in one bucket share a read
 * @param reuseMs how old a measure may be when asked about now
 * @param max keys kept before the cache is cleared
 */
export function venueMeasure<T>(bucketMs: number, reuseMs: number, max = 256) {
  const cache = new Map<string, Promise<T>>();
  const latest = new Map<string, { asOf: number; value: Promise<T> }>();
  return {
    at: (venue: string, asOf: number, read: () => Promise<T>, now = Date.now()): Promise<T> => {
      const live = Math.abs(now - asOf) <= LIVE_MS;
      const last = latest.get(venue);
      const age = last ? asOf - last.asOf : Infinity;
      const start = (): Promise<T> => {
        if (live && last && age >= 0 && age <= reuseMs) return last.value;
        const value = read();
        if (live && age >= 0) {
          latest.set(venue, { asOf, value });
          value.catch(() => {
            if (latest.get(venue)?.value === value) latest.delete(venue);
          });
        }
        return value;
      };
      // kept under this as_of's own bucket too: a long run at one as_of keeps one measure throughout
      return readOnce(cache, `${venue}:${String(Math.floor(asOf / bucketMs))}`, start, max);
    },
    forget: (): void => {
      cache.clear();
      latest.clear();
    },
  };
}

/** The bucket and the reuse of the measures over a week of best prices and trades. */
export const MINUTE = 60_000;
export const WEEK_MEASURE_REUSE_MS = 5 * MINUTE;
