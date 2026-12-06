// 配置：环境变量 -> 强类型配置对象，启动即校验（fail fast）。
// 绝不在运行中读 process.env，避免出现"改了一半环境变量就行为不一致"的实例。

const int = (v, def, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
};

const bool = (v, def = false) => {
  if (v == null || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
};

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  const secrets = String(env.TOKEN_SECRETS || env.TOKEN_SECRET || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!secrets.length) {
    if (isProd) throw new Error('生产环境必须配置 TOKEN_SECRET（至少 32 字符）');
    // 开发环境给一个固定值，保证重启后 token 仍有效，方便调试
    secrets.push('dev-only-insecure-secret-change-me-32chars');
  }
  for (const s of secrets) {
    if (isProd && s.length < 32) throw new Error('TOKEN_SECRET 长度至少 32 字符');
  }

  const dbDriver = env.DB_DRIVER || 'sqlite';
  if (!['sqlite', 'memory', 'postgres'].includes(dbDriver)) {
    throw new Error(`不支持的 DB_DRIVER: ${dbDriver}`);
  }
  if (dbDriver === 'postgres' && !env.DATABASE_URL) {
    throw new Error('DB_DRIVER=postgres 时必须提供 DATABASE_URL');
  }

  const cacheDriver = env.CACHE_DRIVER || 'memory';
  if (!['memory', 'redis'].includes(cacheDriver)) {
    throw new Error(`不支持的 CACHE_DRIVER: ${cacheDriver}`);
  }
  if (cacheDriver === 'redis' && !env.REDIS_URL) {
    throw new Error('CACHE_DRIVER=redis 时必须提供 REDIS_URL');
  }

  return {
    nodeEnv,
    isProd,
    host: env.HOST || '0.0.0.0',
    port: int(env.PORT, 8787, 0, 65535),
    serviceVersion: env.SERVICE_VERSION || '1.0.0',
    minClientVersion: env.MIN_CLIENT_VERSION || '1.0.0',

    db: {
      driver: dbDriver,
      file: env.DB_FILE || './data/drg.sqlite',
      url: env.DATABASE_URL || null,
      autoMigrate: bool(env.AUTO_MIGRATE, true),
      poolMax: int(env.DB_POOL_MAX, 10, 1, 100),
    },

    cache: {
      driver: cacheDriver,
      url: env.REDIS_URL || null,
      ttlSec: int(env.CACHE_TTL_SEC, 10, 1, 3600),
      maxEntries: int(env.CACHE_MAX_ENTRIES, 5000, 100, 200000),
    },

    auth: {
      tokenSecrets: secrets,
      tokenTtlSec: int(env.TOKEN_TTL_SEC, 60 * 60 * 24 * 7, 60, 60 * 60 * 24 * 90),
      passwordPepper: env.PASSWORD_PEPPER || '',
      clockSkewSec: int(env.TOKEN_SKEW_SEC, 60, 0, 600),
    },

    limits: {
      saveBytes: int(env.SAVE_MAX_BYTES, 256 * 1024, 1024, 4 * 1024 * 1024),
      missionBatch: 50,
      loginPerMin: int(env.RL_LOGIN_PER_MIN, 10, 1, 1000),
      registerPerMin: int(env.RL_REGISTER_PER_MIN, 5, 1, 1000),
      saveWritesPerMin: int(env.RL_SAVE_PER_MIN, 60, 1, 10000),
      missionPostsPerMin: int(env.RL_MISSION_PER_MIN, 60, 1, 10000),
      publicPerMin: int(env.RL_PUBLIC_PER_MIN, 120, 1, 100000),
    },

    http: {
      corsOrigins: String(env.CORS_ORIGINS || '*')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      trustProxy: bool(env.TRUST_PROXY, false),
      requestTimeoutMs: int(env.REQUEST_TIMEOUT_MS, 10000, 500, 120000),
      headersTimeoutMs: int(env.HEADERS_TIMEOUT_MS, 15000, 1000, 120000),
      keepAliveTimeoutMs: int(env.KEEP_ALIVE_TIMEOUT_MS, 65000, 1000, 300000),
      shutdownTimeoutMs: int(env.SHUTDOWN_TIMEOUT_MS, 10000, 0, 60000),
      bodyLimitBytes: int(env.BODY_LIMIT_BYTES, 256 * 1024, 1024, 4 * 1024 * 1024),
    },

    features: {
      leaderboard: bool(env.FEATURE_LEADERBOARD, true),
      cloudSync: bool(env.FEATURE_CLOUD_SYNC, true),
      registration: bool(env.FEATURE_REGISTRATION, true),
    },

    logLevel: env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
  };
}

/** 用于日志/诊断，隐去敏感字段 */
export function describeConfig(cfg) {
  return {
    nodeEnv: cfg.nodeEnv,
    port: cfg.port,
    db: { driver: cfg.db.driver, file: cfg.db.driver === 'sqlite' ? cfg.db.file : null },
    cache: { driver: cfg.cache.driver },
    auth: { secrets: cfg.auth.tokenSecrets.length, ttlSec: cfg.auth.tokenTtlSec },
    features: cfg.features,
    version: cfg.serviceVersion,
  };
}
