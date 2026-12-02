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
