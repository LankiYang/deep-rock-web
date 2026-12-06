// Redis 缓存适配器：多实例部署时让限流与排行榜缓存在实例之间共享。
// 同样不硬依赖 redis 包——注入一个最小客户端接口：
//   get(key) / set(key, val, {PX}) / del(key) / incr(key) / pExpire(key, ms)
// 生产可直接传 node-redis 的 client（接口兼容）。

export function createRedisCache(client, { prefix = 'drg:', logger = null } = {}) {
  const k = (key) => `${prefix}${key}`;

  return {
    async get(key) {
      const raw = await client.get(k(key));
      if (raw == null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async set(key, value, ttlSec = 60) {
      await client.set(k(key), JSON.stringify(value), { PX: Math.max(1, ttlSec) * 1000 });
    },
    async del(key) {
      await client.del(k(key));
    },
    async incr(key, ttlSec = 60) {
      const full = k(key);
      const count = await client.incr(full);
      // 第一次自增时设置过期，后续不重置窗口
      if (count === 1) await client.pExpire(full, Math.max(1, ttlSec) * 1000);
      const ttl = await client.pTTL(full);
      return { count, ttlMs: ttl > 0 ? ttl : ttlSec * 1000 };
    },
    async clear() {
      if (logger) logger.log('warn', 'redis clear() 被调用，跳过（避免误删共享数据）');
    },
  };
}
