// 端口（Ports）：应用层对内只依赖这些接口，不依赖任何具体数据库/缓存/加密实现。
// 适配器只要满足契约即可替换（SQLite ↔ Postgres ↔ 内存 ↔ 远端服务）。
//
// 契约约定：
//  - 所有方法返回 Promise；错误用 domain/errors.js 中的领域错误表达。
//  - 仓储不负责业务校验，只负责持久化与唯一约束（唯一冲突抛 ConflictError）。

/**
 * @typedef {Object} PlayerRepository
 * @property {(handle: string) => Promise<PlayerRecord|null>} findByHandle
 * @property {(id: string) => Promise<PlayerRecord|null>} findById
 * @property {(input: {id:string, handle:string, passwordHash:string, role:string, status:string, createdAt:string}) => Promise<PlayerRecord>} create
 * @property {(id: string, patch: {status?:string, role?:string}) => Promise<PlayerRecord>} update
 */

/**
 * @typedef {Object} SaveRepository
 * @property {(playerId: string) => Promise<{revision:number, payload:object, updatedAt:string}|null>} get
 * @property {(playerId: string, payload: object, now: string) => Promise<{revision:number}>} insert
 * @property {(playerId: string, expectedRevision: number, payload: object, now: string) => Promise<{revision:number}|null>} updateIfRevision
 * @property {(playerId: string) => Promise<boolean>} remove
 */

/**
 * @typedef {Object} MissionRepository
 * @property {(records: object[]) => Promise<number>} insertManyIgnoreDup 返回实际写入条数
 * @property {(playerId: string, limit: number) => Promise<object[]>} listByPlayer
 * @property {(metric: string, limit: number) => Promise<Array<{playerId:string, handle:string, value:number}>>} topBy
 */

/**
 * @typedef {Object} Cache
 * @property {(key: string) => Promise<any|null>} get
 * @property {(key: string, value: any, ttlSec: number) => Promise<void>} set
 * @property {(key: string) => Promise<void>} del
 * @property {(key: string, ttlSec: number) => Promise<{count:number, ttlMs:number}>} incr 用于限流计数，ttlMs 是当前窗口剩余毫秒
 */

/**
 * @typedef {Object} TokenSigner
 * @property {(claims: object, ttlSec: number) => string} sign
 * @property {(token: string) => object} verify  失败抛 AuthError
 */

/**
 * @typedef {Object} PasswordHasher
 * @property {(password: string) => Promise<string>} hash
 * @property {(password: string, stored: string) => Promise<boolean>} verify
 */

/**
 * @typedef {Object} Clock
 * @property {() => number} nowMs
 * @property {() => string} nowIso
 */

/**
 * @typedef {Object} IdGenerator
 * @property {() => string} next
 */

/**
 * @typedef {Object} Logger
 * @property {(level: string, msg: string, fields?: object) => void} log
 * @property {(fields?: object) => Logger} child
 */

/**
 * @typedef {Object} EventBus
 * @property {(topic: string, handler: (payload: object) => void|Promise<void>) => () => void} subscribe 返回取消订阅函数
 * @property {(topic: string, payload: object) => Promise<void>} publish 单个订阅者失败不影响其他订阅者
 */

/**
 * @typedef {Object} RateLimiter
 * @property {(key: string, limit: number, windowSec: number) => Promise<{allowed:boolean, remaining:number, retryAfterSec:number}>} take
 */

export const PORT_NAMES = Object.freeze([
  'players',
  'saves',
  'missions',
  'cache',
  'tokens',
  'passwords',
  'clock',
  'ids',
  'logger',
  'events',
  'rateLimiter',
]);

/** 组合根用它做启动自检：少装配一个端口就 fail fast，而不是运行到一半才炸。 */
export function assertPorts(deps) {
  const missing = PORT_NAMES.filter((k) => deps[k] == null);
  if (missing.length) throw new Error(`依赖未装配: ${missing.join(', ')}`);
  return deps;
}
