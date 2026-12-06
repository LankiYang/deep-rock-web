// 用例：注册 / 登录 / 换取身份。
// 只依赖端口，不关心密码怎么哈希、token 怎么签、玩家存在哪里。

import { assertPassword, assertLoginable, normalizeHandle, makePlayer, ROLE, STATUS } from '../domain/player.js';
import { ConflictError, AuthError, ForbiddenError } from '../domain/errors.js';
import { defaultSave } from '../domain/save.js';

export class AuthService {
  constructor({ players, saves, tokens, passwords, clock, ids, events, logger, tokenTtlSec = 604800 }) {
    this.players = players;
    this.saves = saves;
    this.tokens = tokens;
    this.passwords = passwords;
    this.clock = clock;
    this.ids = ids;
    this.events = events;
    this.logger = logger;
    this.tokenTtlSec = tokenTtlSec;
  }

  async register({ handle, password, role = ROLE.PLAYER }) {
    const h = normalizeHandle(handle);
    const pwd = assertPassword(password);

    if (await this.players.findByHandle(h)) {
      throw new ConflictError('该账号已被占用', { handle: h });
    }

    const now = this.clock.nowIso();
    const passwordHash = await this.passwords.hash(pwd);
    let record;
    try {
      record = await this.players.create({
        id: this.ids.next(),
        handle: h,
        passwordHash,
        role: role === ROLE.ADMIN ? ROLE.ADMIN : ROLE.PLAYER,
        status: STATUS.ACTIVE,
        createdAt: now,
      });
    } catch (err) {
      // 并发注册同一 handle：由唯一索引兜底，转成语义错误
      if (err && err.code === 'conflict') throw err;
      throw err;
    }

    // 首次注册即建档，避免客户端第一次读存档要处理 404
    const payload = defaultSave();
    await this.saves.insert(record.id, payload, now);

    await this.events.publish('player.registered', { playerId: record.id, handle: h, at: now });
    this.logger.log('info', 'player registered', { playerId: record.id, handle: h });

    return { player: makePlayer(record).toPublic(), token: this.issueToken(record) };
  }

  async login({ handle, password }) {
    const h = normalizeHandle(handle);
    const record = await this.players.findByHandle(h);
    // 账号不存在与密码错误返回同一错误，避免账号枚举
    if (!record || !(await this.passwords.verify(String(password ?? ''), record.passwordHash))) {
      throw new AuthError('账号或密码不正确', 'invalid_credentials');
    }
    if (!assertLoginable(record)) throw new ForbiddenError('账号已被锁定');

    await this.events.publish('player.login', { playerId: record.id, at: this.clock.nowIso() });
    return { player: makePlayer(record).toPublic(), token: this.issueToken(record) };
  }

  /** HTTP 鉴权中间件用：token 有效且玩家仍存在/未锁定。 */
  async authenticate(token) {
    const claims = this.tokens.verify(token);
    const record = await this.players.findById(claims.sub);
    if (!record) throw new AuthError('身份已失效', 'invalid_token');
    if (!assertLoginable(record)) throw new ForbiddenError('账号已被锁定');
    // 只把脱敏后的实体交给上层：passwordHash 不允许离开应用层
    return makePlayer(record);
  }

  requireRole(record, role) {
    if (record.role !== role) throw new ForbiddenError('需要更高权限');
    return record;
  }

  issueToken(record) {
    return this.tokens.sign(
      { sub: record.id, handle: record.handle, role: record.role, ver: 1 },
      this.tokenTtlSec ?? 60 * 60 * 24 * 7
    );
  }
}
