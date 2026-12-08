// 组合根（Composition Root）：整个进程里唯一允许 import 具体适配器的地方。
// 应用层只看到端口；换数据库/缓存/加密实现，只改这一个文件。

import { createRouter } from '../http/router.js';
import { createHttpServer } from '../http/server.js';
import { createLogger } from '../adapters/system/index.js';
import { createClock, createIdGenerator } from '../adapters/system/index.js';
import { createTokenSigner } from '../adapters/crypto/tokens.js';
import { createPasswordHasher } from '../adapters/crypto/passwords.js';
import { createEventBus } from '../adapters/events/memory-bus.js';
import { createMemoryCache } from '../adapters/cache/memory.js';
import { createRedisCache } from '../adapters/cache/redis.js';
import { createRateLimiter } from '../adapters/ratelimit/fixed-window.js';
import { createMemoryRepositories } from '../adapters/persistence/memory.js';
import { createSqliteDatabase, createSqliteRepositories } from '../adapters/persistence/sqlite.js';
import { createPgRepositories } from '../adapters/persistence/postgres.js';
import { AuthService } from '../application/auth-service.js';
import { SaveService } from '../application/save-service.js';
import { MissionService } from '../application/mission-service.js';
import { LeaderboardService } from '../application/leaderboard-service.js';
import { assertPorts } from '../application/ports.js';
import { createMetrics } from '../observability/metrics.js';
import { createHealthCheck } from './health.js';
import { registerHealthRoutes } from '../http/routes/health.js';
import { registerAuthRoutes } from '../http/routes/auth.js';
import { registerSaveRoutes } from '../http/routes/save.js';
import { registerMissionRoutes } from '../http/routes/missions.js';
import { registerPublicRoutes } from '../http/routes/public.js';
import { createCoopHub } from '../ws/coop-hub.js';

export async function buildContainer(config, { logger: injectedLogger, overrides = {} } = {}) {
  const logger =
    injectedLogger || createLogger({ level: config.logLevel, base: { service: 'drg-web-server', env: config.nodeEnv } });
  const metrics = createMetrics({ service: 'drg-web-server' });
  const clock = createClock();
  const ids = createIdGenerator();

  // ---- 持久化 ----
  let db = null;
  let repos;
  if (config.db.driver === 'sqlite') {
    db = createSqliteDatabase({ file: config.db.file, logger, autoMigrate: config.db.autoMigrate });
    repos = createSqliteRepositories(db);
    logger.log('info', 'persistence ready', { driver: 'sqlite', file: config.db.file, schema: db.version() });
  } else if (config.db.driver === 'postgres') {
    // 动态引入，避免没装 pg 的环境在启动时因为缺少可选依赖而崩溃
    let pg;
    try {
      pg = await import('pg');
    } catch {
      throw new Error('DB_DRIVER=postgres 需要安装 pg 依赖：npm i pg');
    }
    const pool = new pg.default.Pool({ connectionString: config.db.url, max: config.db.poolMax });
    await pool.query('SELECT 1');
    repos = createPgRepositories({
      query: (sql, params) => pool.query(sql, params),
      transaction: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = await fn(client);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    });
    db = {
      driver: 'postgres',
      ping: async () => {
        await pool.query('SELECT 1');
        return true;
      },
      pending: () => [],
      version: () => 'postgres',
      close: () => pool.end(),
    };
    logger.log('info', 'persistence ready', { driver: 'postgres' });
  } else {
    repos = createMemoryRepositories();
    db = {
      driver: 'memory',
      ping: () => true,
      pending: () => [],
      version: () => 'memory',
      close: () => {},
    };
    logger.log('warn', 'persistence ready (memory, 数据不会持久化)', { driver: 'memory' });
  }

  // ---- 缓存 ----
  // overrides.cache 让测试可以注入故障实现，验证"缓存挂了业务仍然可用"
  let cache = overrides.cache || null;
  let cacheDispose = async () => {};
  if (cache) {
    logger.log('info', 'cache ready', { driver: 'injected' });
  } else if (config.cache.driver === 'redis') {
    let redis;
    try {
      redis = await import('redis');
    } catch {
      throw new Error('CACHE_DRIVER=redis 需要安装 redis 依赖：npm i redis');
    }
    const client = redis.createClient({ url: config.cache.url });
    client.on('error', (e) => logger.log('error', 'redis error', { err: String(e && e.message) }));
    await client.connect();
    cache = createRedisCache(client, { logger });
    cacheDispose = async () => client.quit().catch(() => {});
    logger.log('info', 'cache ready', { driver: 'redis' });
  } else {
    cache = createMemoryCache({ maxEntries: config.cache.maxEntries, logger });
    logger.log('info', 'cache ready', { driver: 'memory' });
  }

  // ---- 基础能力 ----
  const tokens = createTokenSigner({
    secrets: config.auth.tokenSecrets,
    clock,
    ttlSec: config.auth.tokenTtlSec,
    skewSec: config.auth.clockSkewSec,
  });
  const passwords = createPasswordHasher({ pepper: config.auth.passwordPepper });
  const events = createEventBus({ logger });
  // 本地兜底限流：主缓存故障时仍能限流（限额退化为每实例），不让登录注册整体不可用
  const localLimiterCache = createMemoryCache({ maxEntries: 20000 });
  const rateLimiter = createRateLimiter({
    cache,
    fallback: localLimiterCache,
    onDegrade: (err, key) => {
      metrics.counter('drg_ratelimit_degraded_total', {}, 1);
      logger.log('warn', 'ratelimit degraded to local counter', { key, err: String(err && err.message) });
    },
  });

  // ---- 用例 ----
  const services = {
    auth: new AuthService({
      players: repos.players,
      saves: repos.saves,
      tokens,
      passwords,
      clock,
      ids,
      events,
      logger,
      tokenTtlSec: config.auth.tokenTtlSec,
    }),
    save: new SaveService({ saves: repos.saves, clock, events, logger }),
    mission: new MissionService({ missions: repos.missions, clock, events, logger }),
    leaderboard: new LeaderboardService({
      missions: repos.missions,
      cache,
      logger,
      ttlSec: config.cache.ttlSec,
    }),
  };

  assertPorts({
    players: repos.players,
    saves: repos.saves,
    missions: repos.missions,
    cache,
    tokens,
    passwords,
    clock,
    ids,
    logger,
    events,
    rateLimiter,
  });

  // ---- 路由 ----
  const router = createRouter();
  const deps = {
    config,
    router,
    logger,
    metrics,
    cache,
    db,
    rateLimiter,
    services,
    health: createHealthCheck({ db, cache, config, logger }),
  };

  registerHealthRoutes(router);
  registerAuthRoutes(router, { limits: config.limits, allowRegistration: config.features.registration });
  registerSaveRoutes(router, { limits: config.limits });
  registerMissionRoutes(router, { limits: config.limits });
  if (config.features.leaderboard) registerPublicRoutes(router, { config, limits: config.limits });

  const coopHub = createCoopHub({ logger, metrics });
  coopHub.registerRoutes(router);

  // 领域事件订阅示例：把关键动作打成日志/指标，业务用例完全不知道有这回事
  events.subscribe('save.updated', (e) => metrics.counter('drg_save_updated_events_total', {}, 1));
  events.subscribe('mission.recorded', (e) => metrics.counter('drg_missions_accepted_total', {}, e.accepted));

  const httpServer = createHttpServer({ deps, config });
  coopHub.attach(httpServer.server);

  return {
    config,
    deps: { ...deps, coopHub },
    http: httpServer,
    async close() {
      coopHub.close();
      await httpServer.close();
      await cacheDispose();
      if (db && db.close) await db.close();
    },
  };
}
