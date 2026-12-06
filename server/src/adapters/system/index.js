// 系统适配器：时钟、ID、日志。
// 全部做成可注入的端口，测试里就能冻结时间、固定 ID、断言日志。

import crypto from 'node:crypto';

export function createClock() {
  return {
    nowMs: () => Date.now(),
    nowIso: () => new Date().toISOString(),
  };
}

/** 测试用可控时钟 */
export function createFakeClock(startMs = 1700000000000) {
  let t = startMs;
  return {
    nowMs: () => t,
    nowIso: () => new Date(t).toISOString(),
    advance(ms) {
      t += ms;
      return t;
    },
    set(ms) {
      t = ms;
    },
  };
}

export function createIdGenerator(prefix = '') {
  const p = prefix ? `${prefix}_` : '';
  return {
    next: () => `${p}${crypto.randomUUID()}`,
  };
}

/** 测试用自增 ID，便于断言 */
export function createSeqIdGenerator(prefix = 'id') {
  let n = 0;
  return {
    next: () => `${prefix}_${++n}`,
  };
}

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

/**
 * 结构化 JSON 日志（每行一条），便于被 Loki/ELK/CloudWatch 直接消费。
 * fields 里带 requestId 就能把一次请求的所有日志串起来。
 */
export function createLogger({ level = 'info', base = {}, sink = (line) => process.stdout.write(line + '\n') } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;

  const make = (bound) => ({
    log(lvl, msg, fields = {}) {
      if ((LEVELS[lvl] ?? 20) < min) return;
      const entry = { ts: new Date().toISOString(), level: lvl, msg, ...bound, ...fields };
      let line;
      try {
        line = JSON.stringify(entry);
      } catch {
        line = JSON.stringify({ ts: entry.ts, level: lvl, msg, note: 'fields not serializable' });
      }
      sink(line);
    },
    child(extra) {
      return make({ ...bound, ...extra });
    },
  });

  return make(base);
}

/** 静默日志，测试里用 */
export function createNullLogger() {
  const noop = { log() {}, child() { return noop; } };
  return noop;
}
