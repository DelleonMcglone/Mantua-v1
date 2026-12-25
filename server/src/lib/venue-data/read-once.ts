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
 * too, and none older does: a week's figures barely move in minutes, and
 * reading them again for every clock minute took longer than a trade preview
 * is good for. It is never one measured after as_of, unless in the same
 * bucket, as before. A past as_of (a replay, a report) is measured for its
 * own bucket, unless this process answered for that bucket while it was the
 * present: a long run at one as_of keeps the measure it began with.
 * @param bucketMs as_of times in one bucket share a read
 * @param reuseMs how old a measure may be when asked about now
 * @param max keys kept before the cache is cleared
 */
export function venueMeasure<T>(bucketMs: number, reuseMs: number, max = 256) {
  const cache = new Map<string, Promise<T>>();
  const latest = new Map<string, Promise<T>>();
  /** The as_of each was measured for: its age counts from there, wherever it is kept. */
  const measuredFor = new WeakMap<Promise<T>, number>();
  const ageAt = (asOf: number, m: Promise<T> | undefined): number =>
    m ? asOf - (measuredFor.get(m) ?? -Infinity) : Infinity;
  return {
    at: (venue: string, asOf: number, read: () => Promise<T>, now = Date.now()): Promise<T> => {
      const live = Math.abs(now - asOf) <= LIVE_MS;
      const key = `${venue}:${String(Math.floor(asOf / bucketMs))}`;
      const kept = cache.get(key);
      if (live && kept && ageAt(asOf, kept) > reuseMs) cache.delete(key);
      const start = (): Promise<T> => {
        const last = latest.get(venue);
        const age = ageAt(asOf, last);
        if (live && last && age >= 0 && age <= reuseMs) return last;
        const value = read();
        measuredFor.set(value, asOf);
        if (live && age >= 0) {
          latest.set(venue, value);
          value.catch(() => {
            if (latest.get(venue) === value) latest.delete(venue);
          });
        }
        return value;
      };
      return readOnce(cache, key, start, max);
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
