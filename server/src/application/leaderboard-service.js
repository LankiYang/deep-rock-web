// 用例：排行榜。
// 缓存只是加速层：读写缓存失败都 fail-open，直接回源，保证缓存故障不影响可用性。

export const METRICS = Object.freeze({
  credits: { column: 'credits', label: '金币' },
  missions: { column: 'missions', label: '任务数' },
  kills: { column: 'kills', label: '击杀' },
  mined: { column: 'mined', label: '开采' },
  hazard: { column: 'best_hazard', label: '最高危险等级' },
});

export class LeaderboardService {
  constructor({ missions, cache, logger, ttlSec = 10 }) {
    this.missions = missions;
    this.cache = cache;
    this.logger = logger;
    this.ttlSec = ttlSec;
  }

  async top(metric = 'credits', limit = 20) {
    if (!METRICS[metric]) metric = 'credits';
    const n = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const key = `lb:${metric}:${n}`;

    const cached = await this.safeCacheGet(key);
    if (cached) return { metric, label: METRICS[metric].label, entries: cached, cached: true };

    const entries = await this.missions.topBy(metric, n);
    await this.safeCacheSet(key, entries);
    return { metric, label: METRICS[metric].label, entries, cached: false };
  }

  async safeCacheGet(key) {
    try {
      return await this.cache.get(key);
    } catch (err) {
      this.logger.log('warn', 'cache get failed, falling back to db', { key, err: String(err && err.message) });
      return null;
    }
  }

  async safeCacheSet(key, value) {
    try {
      await this.cache.set(key, value, this.ttlSec);
    } catch (err) {
      this.logger.log('warn', 'cache set failed', { key, err: String(err && err.message) });
    }
  }
}
