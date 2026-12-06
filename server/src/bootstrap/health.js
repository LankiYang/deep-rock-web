// 健康检查：存活与就绪分离。
//  - live：进程是否活着（永远 200，用于 liveness probe，避免依赖抖动引发重启风暴）
//  - ready：能否接流量（DB 可用、迁移已完成、缓存降级信息），失败返回 503 让 LB 摘除

export function createHealthCheck({ db, cache, config, logger }) {
  const startedAt = Date.now();

  return {
    live() {
      return {
        status: 'ok',
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        pid: process.pid,
        version: config.serviceVersion,
      };
    },

    async ready() {
      const checks = {};
      let ok = true;

      try {
        const t0 = process.hrtime.bigint();
        const alive = db ? db.ping() : true;
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        checks.database = { ok: !!alive, latencyMs: Number(ms.toFixed(2)) };
        if (!alive) ok = false;
      } catch (err) {
        checks.database = { ok: false, error: String(err && err.message) };
        ok = false;
      }

      try {
        const pending = db && typeof db.pending === 'function' ? db.pending() : [];
        checks.migrations = { ok: pending.length === 0, pending };
        if (pending.length) ok = false;
      } catch (err) {
        checks.migrations = { ok: false, error: String(err && err.message) };
        ok = false;
      }

      // 缓存是可降级依赖：不参与就绪判定，只暴露状态供监控观察
      try {
        const t0 = process.hrtime.bigint();
        await cache.set('__ready_probe', 1, 2);
        const v = await cache.get('__ready_probe');
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        checks.cache = { ok: v === 1, latencyMs: Number(ms.toFixed(2)), required: false };
      } catch (err) {
        checks.cache = { ok: false, error: String(err && err.message), required: false };
        if (logger) logger.log('warn', 'cache not ready (degraded, not blocking)', { err: String(err && err.message) });
      }

      return { ok, checks };
    },
  };
}
