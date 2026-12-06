// 限流器：固定窗口计数（用 Cache 端口实现）。
// 换成 Redis 缓存后，多实例共享同一个计数窗口，限流才是全局准确的。
//
// 高可用取舍：主缓存不可用时不直接放行（那等于故障期间敞开暴力破解），
// 而是降级到进程内计数器 —— 全局限额暂时退化为"每实例限额"，
// 但服务不中断，安全下限也还在。这是 fail-closed 与可用性之间的折中。

export function createRateLimiter({ cache, fallback = null, keyPrefix = 'rl:', onDegrade = null }) {
  return {
    /**
     * @returns {Promise<{allowed:boolean, remaining:number, retryAfterSec:number, degraded:boolean}>}
     */
    async take(key, limit, windowSec) {
      const bucket = `${keyPrefix}${key}`;
      let res;
      let degraded = false;
      try {
        res = await cache.incr(bucket, windowSec);
      } catch (err) {
        if (!fallback) throw err;
        degraded = true;
        if (onDegrade) onDegrade(err, key);
        res = await fallback.incr(bucket, windowSec);
      }

      // 窗口剩余时间直接来自缓存，避免与注入时钟不同源
      const retryAfterSec = Math.max(1, Math.ceil((res.ttlMs ?? windowSec * 1000) / 1000));
      if (res.count > limit) return { allowed: false, remaining: 0, retryAfterSec, degraded };
      return { allowed: true, remaining: Math.max(0, limit - res.count), retryAfterSec, degraded };
    },
  };
}
