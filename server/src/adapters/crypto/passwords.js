// 密码哈希：scrypt（Node 内置，无需外部依赖）。
// 存储格式 scrypt$N$r$p$saltB64$hashB64，参数随记录走，未来提高强度不影响老密码校验。

import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

const DEFAULTS = { N: 16384, r: 8, p: 1, keyLen: 32, saltLen: 16 };

export function createPasswordHasher({ params = {}, pepper = '' } = {}) {
  const P = { ...DEFAULTS, ...params };

  return {
    async hash(password) {
      const salt = crypto.randomBytes(P.saltLen);
      const derived = await scrypt(String(password) + pepper, salt, P.keyLen, { N: P.N, r: P.r, p: P.p });
      return ['scrypt', P.N, P.r, P.p, salt.toString('base64'), derived.toString('base64')].join('$');
    },

    async verify(password, stored) {
      try {
        const [scheme, N, r, p, saltB64, hashB64] = String(stored).split('$');
        if (scheme !== 'scrypt') return false;
        const salt = Buffer.from(saltB64, 'base64');
        const expect = Buffer.from(hashB64, 'base64');
        const derived = await scrypt(String(password) + pepper, salt, expect.length, {
          N: Number(N),
          r: Number(r),
          p: Number(p),
        });
        return derived.length === expect.length && crypto.timingSafeEqual(derived, expect);
      } catch {
        return false;
      }
    },
  };
}
