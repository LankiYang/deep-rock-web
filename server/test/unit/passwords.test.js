import test from 'node:test';
import assert from 'node:assert/strict';
import { createPasswordHasher } from '../../src/adapters/crypto/passwords.js';

// 用低成本参数，避免测试跑 200ms/次
const hasher = createPasswordHasher({ params: { N: 1024, r: 8, p: 1 } });

test('password: 哈希后可校验，且同一密码两次哈希不同（有盐）', async () => {
  const a = await hasher.hash('rockstone1');
  const b = await hasher.hash('rockstone1');
  assert.notEqual(a, b);
  assert.ok(a.startsWith('scrypt$'));
  assert.equal(await hasher.verify('rockstone1', a), true);
  assert.equal(await hasher.verify('rockstone2', a), false);
});

test('password: 错误密码与损坏的存储值都返回 false 而不是抛错', async () => {
  const h = await hasher.hash('rockstone1');
  assert.equal(await hasher.verify('', h), false);
  assert.equal(await hasher.verify('rockstone1', 'garbage'), false);
  assert.equal(await hasher.verify('rockstone1', 'bcrypt$1$2$3$4$5'), false);
  assert.equal(await hasher.verify('rockstone1', null), false);
});

test('password: pepper 参与派生，换 pepper 则旧密码失效', async () => {
  const withPepper = createPasswordHasher({ params: { N: 1024 }, pepper: 'pepper-A' });
  const without = createPasswordHasher({ params: { N: 1024 }, pepper: 'pepper-B' });
  const h = await withPepper.hash('rockstone1');
  assert.equal(await withPepper.verify('rockstone1', h), true);
  assert.equal(await without.verify('rockstone1', h), false);
});
