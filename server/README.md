# 深岩银河网页版 · 后端

给单文件前端游戏配的云存档后端。目标不是"能跑起来"，而是**换存储不改编排、加实例不改代码、依赖故障不整体挂掉**。

```
server/
├─ src/
│  ├─ domain/            纯领域：存档规则、玩家规则、任务规则、领域错误（零 IO 依赖）
│  ├─ application/       用例 + 端口接口（唯一依赖 domain）
│  │  ├─ ports.js        11 个端口的契约（仓储/缓存/签名/哈希/时钟/ID/日志/事件/限流）
│  │  ├─ auth-service.js
│  │  ├─ save-service.js
│  │  ├─ mission-service.js
│  │  └─ leaderboard-service.js
│  ├─ adapters/          端口的具体实现（可整组替换）
│  │  ├─ persistence/    sqlite（默认） / postgres / memory
│  │  ├─ cache/          memory / redis
│  │  ├─ crypto/         HMAC token / scrypt 密码
│  │  ├─ events/         进程内事件总线
│  │  ├─ ratelimit/      固定窗口（带本地兜底）
│  │  ├─ db/             SQL 迁移器
│  │  └─ system/         时钟 / ID / 结构化日志
│  ├─ http/              路由表、服务器、响应与错误映射、routes/*
│  ├─ bootstrap/         配置校验、组合根、健康检查、createApp
│  ├─ observability/     counter / histogram / Prometheus 文本
│  └─ index.js           进程入口（信号、优雅关闭）
├─ migrations/           版本化 SQL
└─ test/                 unit + integration（真实 HTTP）
```

## 依赖方向

```
http → application → domain
         ↑
     adapters（实现 application/ports.js 声明的接口）
         ↑
     bootstrap/container.js（唯一允许 import 具体适配器的地方）
```

规则只有三条：

1. `domain` 不许 import 任何其他层，也不许出现 `fs`/`http`/`sql`。
2. `application` 只 import `domain` 与 `ports.js`，所有外部能力走构造注入。
3. 具体实现只在 `bootstrap/container.js` 里被 new 出来——**换实现只改这一个文件**。

## 端口一览

| 端口 | 契约要点 | 已有实现 |
| --- | --- | --- |
| `PlayerRepository` | `findByHandle` / `findById` / `create` / `update` | sqlite / postgres / memory |
| `SaveRepository` | `get` / `insert` / `updateIfRevision`（CAS）/ `remove` | 同上 |
| `MissionRepository` | `insertManyIgnoreDup`（幂等）/ `listByPlayer` / `topBy` | 同上 |
| `Cache` | `get` / `set` / `del` / `incr` → `{count, ttlMs}` | memory / redis |
| `TokenSigner` | `sign(claims, ttl)` / `verify(token)`，支持多密钥轮换 | HMAC-SHA256 |
| `PasswordHasher` | `hash` / `verify`，参数随记录走 | scrypt |
| `Clock` / `IdGenerator` / `Logger` | 时间、ID、结构化日志 | 系统实现 + 测试替身 |
| `EventBus` | `subscribe` / `publish`，订阅者失败不影响主流程 | 进程内 |
| `RateLimiter` | `take(key, limit, windowSec)` | 固定窗口 + 本地兜底 |

## 高可用：每条都不是口号，都有对应代码和测试

| 关注点 | 做法 | 位置 / 验证 |
| --- | --- | --- |
| 无状态水平扩展 | 会话是 HMAC 签名 token，服务端不存 session；状态全在 DB/缓存 | `adapters/crypto/tokens.js`；`multi-instance.test.js` |
| 并发写不丢档 | 存档带 `revision`，`UPDATE ... WHERE revision = ?` 条件更新；冲突返回 409 + 服务端当前版本 | `save-service.js`、`SaveRepository.updateIfRevision`；`http.test.js` |
| 冲突可恢复 | `?merge=1` 走领域合并（进度只增不减），前端 `CloudSync` 收到 409 会自动合并重试一次 | `domain/save.js`、`src/storage/cloud-sync.js`；`client-store.test.js` |
| 上报幂等 | 任务记录由客户端生成 id，主键去重 + `ON CONFLICT DO NOTHING` | `mission.js`、`MissionRepository.insertManyIgnoreDup` |
| 探针分离 | `/healthz` 恒 200（liveness）；`/readyz` 检查 DB + 迁移版本，失败 503（readiness） | `bootstrap/health.js` |
| 依赖故障降级 | 缓存只做加速：读失败回源、写失败忽略、限流降级为进程内计数 | `leaderboard-service.js`、`ratelimit/fixed-window.js`；`degraded.test.js` |
| 优雅关闭 | 停止接新连接 → 等在途请求（有上限）→ 关缓存/DB；期间新请求返回 503 | `http/server.js`、`src/index.js` |
| 请求超时与背压 | 每路由可配超时、`server.requestTimeout`、请求体上限、keep-alive 调优 | `http/server.js`、`http/respond.js` |
| 限流 | 固定窗口，key 支持按 IP/玩家；返回 `retry-after` | `ratelimit/fixed-window.js` |
| 可观测性 | JSON 行日志（带 requestId）、Prometheus 指标（QPS/延迟直方图/业务计数/inflight） | `observability/metrics.js`、`http/server.js` |
| 启动即校验 | 配置缺失/非法直接退出；端口未装配直接抛错 | `bootstrap/config.js`、`application/ports.js#assertPorts` |
| 迁移安全 | `schema_migrations` + 写事务；多实例同时启动不重复执行；生产可用 CLI 单独跑 | `adapters/db/migrations.js`、`src/cli/migrate.js` |

## 快速开始

```bash
cd server
npm start                      # 默认 sqlite: ./data/drg.sqlite，端口 8787
node src/index.js              # 同上

# 开发
PORT=8788 DB_FILE=./data/dev.sqlite LOG_LEVEL=debug node --watch src/index.js

# 测试（52 个用例，含真实 HTTP 与多实例）
npm test

# 迁移
node src/cli/migrate.js --status
node src/cli/migrate.js
```

前端接线（可选，不配也能单机玩）：

```
index.html?api=http://127.0.0.1:8787
```

打开后在控制台：

```js
await window.__drgCloud.connect('dwarf01', 'rockstone1', { register: true });
window.__drgCloud.status();
await window.__drgCloud.flush();
```

## API

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/healthz` | - | 存活探针 |
| GET | `/readyz` | - | 就绪探针（DB / 迁移 / 缓存） |
| GET | `/metrics` | - | Prometheus 文本 |
| GET | `/v1/config` | - | 版本、特性开关、限制下发 |
| POST | `/v1/auth/register` | - | `{handle, password}` → `{token, player}` |
| POST | `/v1/auth/login` | - | 同上（错误信息不区分账号/密码） |
| GET | `/v1/me` | Bearer | 当前身份 + 存档版本（不含 passwordHash） |
| GET | `/v1/save` | Bearer | `{revision, payload, updatedAt}` |
| PUT | `/v1/save` | Bearer | `If-Match: <revision>`；`?merge=1` 冲突合并 |
| POST | `/v1/save/reset` | Bearer | 重置为默认存档 |
| POST | `/v1/missions` | Bearer | `{records:[...]}`，按 id 幂等 |
| GET | `/v1/missions?limit=` | Bearer | 最近任务 |
| GET | `/v1/profile` | Bearer | 聚合统计 + 存档摘要 |
| GET | `/v1/leaderboard?metric=&limit=` | - | credits / missions / kills / mined / hazard |

错误统一为：

```json
{ "error": { "code": "conflict", "message": "存档已被其他设备更新",
             "details": { "currentRevision": 3, "current": { "...": "..." } },
             "requestId": "..." } }
```

`code` 是稳定契约（`validation_failed` / `unauthenticated` / `conflict` / `rate_limited` / `dependency_unavailable` / `internal_error` …），客户端按 code 分支，不要靠 message 匹配。

## 扩展指南

### 换数据库

1. 在 `adapters/persistence/` 新建文件，实现 `PlayerRepository` / `SaveRepository` / `MissionRepository` 三个对象。
2. 在 `bootstrap/container.js` 的分支里 new 出来。
3. 跑 `npm test`：仓储契约测试会验证 CAS、幂等、排序语义。

不需要动 `application/`、`http/`、路由。

### 加一个新业务域（例如成就）

1. `domain/achievement.js`：纯规则（什么条件解锁）。
2. `application/achievement-service.js`：依赖 `ports.js` 里的仓储与事件。
3. `adapters/persistence/*`：加一个 `achievements` 仓储实现（三套存储各加一次）。
4. `migrations/002_achievements.sql`。
5. `http/routes/achievements.js`：`registerAchievementRoutes(router)`，在 container 里挂上。
6. 订阅已有事件即可复用现有流程：`events.subscribe('mission.recorded', ...)`。

### 换缓存为 Redis

```bash
CACHE_DRIVER=redis REDIS_URL=redis://127.0.0.1:6379 npm start
```

需要 `npm i redis`。`adapters/cache/redis.js` 只依赖 `get/set/del/incr/pExpire/pTTL` 六个方法，换成别的客户端只要满足这六个。

### 换事件总线为消息队列

实现 `EventBus` 的 `subscribe/publish` 即可（例如 Kafka producer 的 `publish` + 消费者回调 `subscribe`）。用例代码不变。

## 部署（多实例 + 网关）

```
            ┌────────────┐
client ───▶ │ Nginx/LB   │  keep-alive, 健康检查 /readyz
            └─────┬──────┘
        ┌─────────┼─────────┐
   ┌────▼───┐ ┌───▼────┐ ┌──▼─────┐
   │ app #1 │ │ app #2 │ │ app #3 │   无状态，可随意增减
   └────┬───┘ └───┬────┘ └──┬─────┘
        └─────────┼─────────┘
            ┌─────▼──────┐   ┌──────────┐
            │ PostgreSQL │   │  Redis   │  共享状态：存档/任务/限流/缓存
            └────────────┘   └──────────┘
```

要点：

1. **所有实例 `TOKEN_SECRETS` 必须一致**（支持逗号分隔做轮换：新密钥放第一位，旧密钥留着验签，过期后再删）。
2. 迁移在发布流水线里跑（`node src/cli/migrate.js`），应用侧 `AUTO_MIGRATE=false`，避免多实例抢 DDL 锁。
3. LB 摘流延迟要大于 `SHUTDOWN_TIMEOUT_MS`，否则优雅关闭等不到在途请求。
4. SQLite 只适合单机/小规模；多实例请用 `DB_DRIVER=postgres`。
5. `TRUST_PROXY=true` 让限流按真实客户端 IP 计数（否则所有请求都算在网关 IP 上）。

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `8787` / `0.0.0.0` | 监听地址 |
| `NODE_ENV` | `development` | `production` 下强制要求强密钥 |
| `TOKEN_SECRETS` | dev 内置 | 逗号分隔，第一个用于签名 |
| `TOKEN_TTL_SEC` | `604800` | token 有效期 |
| `PASSWORD_PEPPER` | 空 | 参与 scrypt，换掉等于全员改密 |
| `DB_DRIVER` | `sqlite` | `sqlite` / `postgres` / `memory` |
| `DB_FILE` | `./data/drg.sqlite` | sqlite 路径 |
| `DATABASE_URL` | - | postgres 连接串 |
| `AUTO_MIGRATE` | `true` | 启动时自动迁移 |
| `CACHE_DRIVER` | `memory` | `memory` / `redis` |
| `REDIS_URL` | - | redis 连接串 |
| `CORS_ORIGINS` | `*` | 逗号分隔的白名单 |
| `TRUST_PROXY` | `false` | 是否信任 `x-forwarded-for` |
| `RL_LOGIN_PER_MIN` 等 | 见 `config.js` | 各接口限流阈值 |
| `SAVE_MAX_BYTES` | `262144` | 单存档上限 |
| `REQUEST_TIMEOUT_MS` | `10000` | 单请求超时 |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | 优雅关闭等待上限 |
| `FEATURE_*` | 全开 | 特性开关（注册、排行榜、云同步） |

## 已知取舍

- **进程内事件总线**不跨实例。多实例下若要"事件只处理一次"，需要换消息队列 + 消费组，或在订阅者里做幂等。
- **内存缓存**在多实例下不共享，限流会是"每实例一份"。生产多实例请用 Redis。
- **排行榜**基于 `missions` 聚合，未上报任务的玩家不会出现（存档里的金币不参与排名）。
- **token 无法主动吊销**（无状态代价）。需要"立即踢下线"时，在 players 表加 `token_version` 并在签名里带上，校验时比对。
- **SQLite 不适合多写入实例**。WAL 允许并发读，但写仍是全局串行；高并发请换 Postgres。
