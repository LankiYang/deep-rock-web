import test from 'node:test';
import assert from 'node:assert/strict';
import { createTokenSigner } from '../../src/adapters/crypto/tokens.js';
import { createFakeClock } from '../../src/adapters/system/index.js';

const clock = createFakeClock();
const base = { secrets: ['secret-a-0123456789abcdef0123456789'], clock, ttlSec: 3600, issuer: 'drg-web' };

test('token: 签发后可验签并带回 claims', () => {
  const t = createTokenSigner(base);
  const token = t.sign({ sub: 'p1', handle: 'dwarf' });
  const claims = t.verify(token);
  assert.equal(claims.sub, 'p1');
  assert.equal(claims.handle, 'dwarf');
  assert.equal(claims.iss, 'drg-web');
});

test('token: 过期后拒绝', () => {
  const c = createFakeClock();
  const t = createTokenSigner({ ...base, clock: c, ttlSec: 60, skewSec: 0 });
  const token = t.sign({ sub: 'p1' });
  c.advance(61_000);
  assert.throws(() => t.verify(token), /凭证已过期/);
});

test('token: 时钟容差内的过期仍接受', () => {
  const c = createFakeClock();
  const t = createTokenSigner({ ...base, clock: c, ttlSec: 60, skewSec: 30 });
  const token = t.sign({ sub: 'p1' });
  c.advance(80_000); // 过期 20s，但在 30s 容差内
  assert.equal(t.verify(token).sub, 'p1');
});

test('token: 篡改 payload 会被拒绝', () => {
  const t = createTokenSigner(base);
  const token = t.sign({ sub: 'p1' });
  const [v, payload, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 'admin', exp: 9e9 })).toString('base64url');
  assert.throws(() => t.verify(`${v}.${forged}.${sig}`), /凭证签名无效/);
  assert.throws(() => t.verify(`${v}.${payload}.${sig.slice(0, -2)}AA`), /凭证签名无效/);
});

test('token: 密钥轮换期间新旧密钥都能验签', () => {
  const oldSigner = createTokenSigner({ ...base, secrets: ['old-secret-0123456789abcdef0123456789'] });
  const token = oldSigner.sign({ sub: 'p1' });
  const rotated = createTokenSigner({
    ...base,
    secrets: ['new-secret-0123456789abcdef0123456789', 'old-secret-0123456789abcdef0123456789'],
  });
  assert.equal(rotated.verify(token).sub, 'p1');
  // 旧密钥签发的 token 在只保留新密钥后失效
  const strict = createTokenSigner({ ...base, secrets: ['new-secret-0123456789abcdef0123456789'] });
  assert.throws(() => strict.verify(token), /凭证签名无效/);
});

test('token: 格式错误与空值被拒绝', () => {
  const t = createTokenSigner(base);
  assert.throws(() => t.verify('nope'), /凭证格式不正确/);
  assert.throws(() => t.verify(undefined), /缺少凭证/);
  assert.throws(() => t.verify('v2.a.b'), /凭证格式不正确/);
});
