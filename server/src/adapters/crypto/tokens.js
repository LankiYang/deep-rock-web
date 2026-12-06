// HMAC 签名 token：无状态会话，多实例共享同一密钥即可水平扩展。
// 格式 v1.<payload-b64url>.<sig-b64url>；支持多密钥轮换（第一个签名，其余仅校验）。

import crypto from 'node:crypto';
import { AuthError } from '../../domain/errors.js';

const B64 = (buf) => Buffer.from(buf).toString('base64url');
const UNB64 = (str) => Buffer.from(str, 'base64url');

export function createTokenSigner({ secrets, clock, ttlSec = 604800, skewSec = 60, issuer = 'drg-web' }) {
  const keys = (Array.isArray(secrets) ? secrets : [secrets]).filter(Boolean).map((s) => String(s));
  if (!keys.length) throw new Error('token 签名密钥未配置');
  const [primary] = keys;

  const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest();

  return {
    sign(claims, overrideTtl) {
      const iat = Math.floor(clock.nowMs() / 1000);
      const exp = iat + Math.floor(overrideTtl || ttlSec);
      const body = { iss: issuer, iat, exp, ...claims };
      const payload = B64(JSON.stringify(body));
      const sig = B64(hmac(primary, payload));
      return `v1.${payload}.${sig}`;
    },

    verify(token) {
      if (typeof token !== 'string') throw new AuthError('缺少凭证', 'missing_token');
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== 'v1') throw new AuthError('凭证格式不正确', 'invalid_token');
      const [, payload, sig] = parts;
      const given = UNB64(sig);

      // 密钥轮换：任一密钥验证通过即可
      let ok = false;
      for (const secret of keys) {
        const expect = hmac(secret, payload);
        if (expect.length === given.length && crypto.timingSafeEqual(expect, given)) {
          ok = true;
          break;
        }
      }
      if (!ok) throw new AuthError('凭证签名无效', 'invalid_token');

      let body;
      try {
        body = JSON.parse(UNB64(payload).toString('utf8'));
      } catch {
        throw new AuthError('凭证内容损坏', 'invalid_token');
      }

      const now = Math.floor(clock.nowMs() / 1000);
      if (typeof body.exp !== 'number' || body.exp + skewSec < now) throw new AuthError('凭证已过期', 'token_expired');
      if (typeof body.iat !== 'number' || body.iat - skewSec > now) throw new AuthError('凭证时间异常', 'invalid_token');
      if (!body.sub) throw new AuthError('凭证缺少主体', 'invalid_token');
      return body;
    },
  };
}
