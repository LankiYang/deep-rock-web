// 内存缓存：单实例部署或不引入 Redis 时的默认实现。
// 有 TTL 与容量上限（LRU 近似：超限时清掉最早过期的一批），避免长时间运行后无限增长。

export function createMemoryCache({ maxEntries = 5000, logger = null } = {}) {
  const store = new Map(); // key -> {value, expireAt}
  let hits = 0;
  let misses = 0;

  const now = () => Date.now();

  const evictIfNeeded = () => {
    if (store.size <= maxEntries) return;
    // 先清过期，再按插入顺序删最旧的
    for (const [k, v] of store) if (v.expireAt <= now()) store.delete(k);
    while (store.size > maxEntries) {
      const oldest = store.keys().next();
      if (oldest.done) break;
      store.delete(oldest.value);
    }
    if (logger) logger.log('debug', 'cache evicted', { size: store.size });
  };

  return {
    async get(key) {
      const e = store.get(key);
      if (!e) {
        misses++;
        return null;
      }
      if (e.expireAt <= now()) {
        store.delete(key);
        misses++;
        return null;
      }
      hits++;
      return e.value;
    },
    async set(key, value, ttlSec = 60) {
      store.set(key, { value, expireAt: now() + ttlSec * 1000 });
      evictIfNeeded();
    },
    async del(key) {
      store.delete(key);
    },
    async incr(key, ttlSec = 60) {
      const e = store.get(key);
      const t = now();
      if (!e || e.expireAt <= t) {
        const entry = { value: 1, expireAt: t + ttlSec * 1000 };
        store.set(key, entry);
        evictIfNeeded();
        return { count: 1, ttlMs: ttlSec * 1000 };
      }
      e.value += 1;
      return { count: e.value, ttlMs: Math.max(0, e.expireAt - t) };
    },
    stats() {
      return { size: store.size, maxEntries, hits, misses, hitRate: hits + misses ? hits / (hits + misses) : 0 };
    },
    async clear() {
      store.clear();
    },
  };
}
