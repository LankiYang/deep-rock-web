// 玩家账号领域模型：句柄规则、密码策略、账号状态。
// 密码哈希属于基础设施细节，这里只约束"什么样的密码可以接受"。

import { ValidationError } from './errors.js';

export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

export const ROLE = Object.freeze({ PLAYER: 'player', ADMIN: 'admin' });
export const STATUS = Object.freeze({ ACTIVE: 'active', LOCKED: 'locked' });

export function normalizeHandle(raw) {
  const handle = String(raw ?? '').trim().toLowerCase();
  if (!HANDLE_RE.test(handle)) {
    throw new ValidationError('账号需为 3-20 位小写字母、数字或下划线', { handle: raw ?? null });
  }
  return handle;
}

export function assertPassword(password) {
  const pwd = String(password ?? '');
  if (pwd.length < MIN_PASSWORD || pwd.length > MAX_PASSWORD) {
    throw new ValidationError(`密码长度需在 ${MIN_PASSWORD}-${MAX_PASSWORD} 之间`);
  }
  if (!/[a-zA-Z]/.test(pwd) || !/[0-9]/.test(pwd)) {
    throw new ValidationError('密码需同时包含字母和数字');
  }
  return pwd;
}

export function makePlayer({ id, handle, role = ROLE.PLAYER, status = STATUS.ACTIVE, createdAt, updatedAt }) {
  return {
    id,
    handle,
    role,
    status,
    createdAt,
    updatedAt,
    toPublic() {
      return { id, handle, role, status, createdAt, updatedAt };
    },
  };
}

export function assertLoginable(player) {
  return player && player.status === STATUS.ACTIVE;
}
