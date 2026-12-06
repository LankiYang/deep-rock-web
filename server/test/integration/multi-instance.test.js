// 多实例一致性：两个独立进程内实例共享同一份 SQLite（WAL）。
// 这是水平扩展的最小可信验证：一个实例写的，另一个马上能读到；
// 并发写同一版本只有一个成功（CAS），不会互相覆盖。

import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/bootstrap/app.js';
import { createNullLogger } from '../../src/adapters/system/index.js';
import { TEST_ENV, tempDbFile, uniqueHandle, VALID_PASSWORD } from '../helpers/app.js';

async function boot(dbFile) {
  const app = await createApp({
    env: { ...TEST_ENV, DB_FILE: dbFile },
    logger: createNullLogger(),
  });
  const { port } = await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${port}`;
  return {
    app,
    base,
    async req(method, path, { token, body, headers = {} } = {}) {
      const init = { method, headers: { ...headers } };
      if (token) init.headers.authorization = `Bearer ${token}`;
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      const res = await fetch(base + path, init);
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
    },
  };
}

test('多实例：共享存储，跨实例登录与存档可见', async () => {
  const dbFile = tempDbFile('multi');
  const A = await boot(dbFile);
  const B = await boot(dbFile);
  try {
    const handle = uniqueHandle('shared');
    const reg = await A.req('POST', '/v1/auth/register', { body: { handle, password: VALID_PASSWORD } });
    assert.equal(reg.status, 201);

    // B 实例没有 A 的内存状态，但能靠共享库登录
    const login = await B.req('POST', '/v1/auth/login', { body: { handle, password: VALID_PASSWORD } });
    assert.equal(login.status, 200);
    assert.equal(login.body.player.id, reg.body.player.id);

    // A 写，B 立刻读到
    const w = await A.req('PUT', '/v1/save', {
      token: reg.body.token,
      headers: { 'if-match': '1' },
      body: { payload: { credits: 777 } },
    });
    assert.equal(w.status, 200);
    assert.equal(w.body.revision, 2);

    const readB = await B.req('GET', '/v1/save', { token: login.body.token });
    assert.equal(readB.status, 200);
    assert.equal(readB.body.revision, 2);
    assert.equal(readB.body.payload.credits, 777);
  } finally {
    await A.app.close();
    await B.app.close();
  }
});

test('多实例：同一版本的并发写入只有一个成功（乐观锁跨实例生效）', async () => {
  const dbFile = tempDbFile('race');
  const A = await boot(dbFile);
  const B = await boot(dbFile);
  try {
    const { body } = await A.req('POST', '/v1/auth/register', {
      body: { handle: uniqueHandle('race'), password: VALID_PASSWORD },
    });
    const token = body.token;

    // 同一 baseRevision=1，两个实例同时写
    const [r1, r2] = await Promise.all([
      A.req('PUT', '/v1/save', { token, headers: { 'if-match': '1' }, body: { payload: { credits: 111 } } }),
      B.req('PUT', '/v1/save', { token, headers: { 'if-match': '1' }, body: { payload: { credits: 222 } } }),
    ]);

    const okCount = [r1, r2].filter((r) => r.status === 200).length;
    const conflictCount = [r1, r2].filter((r) => r.status === 409).length;
    assert.equal(okCount, 1, '只允许一个写入成功');
    assert.equal(conflictCount, 1, '另一个必须收到冲突');

    const final = await A.req('GET', '/v1/save', { token });
    assert.equal(final.body.revision, 2);
    // 最终值必须是"成功那次"写入的值，不能被失败请求污染
    const winner = [r1, r2].find((r) => r.status === 200);
    assert.equal(final.body.payload.credits, winner.body.payload.credits);
  } finally {
    await A.app.close();
    await B.app.close();
  }
});

test('多实例：任务上报幂等跨实例生效（同一批记录只计一次）', async () => {
  const dbFile = tempDbFile('idem');
  const A = await boot(dbFile);
  const B = await boot(dbFile);
  try {
    const { body } = await A.req('POST', '/v1/auth/register', {
      body: { handle: uniqueHandle('idem'), password: VALID_PASSWORD },
    });
    const token = body.token;
    const records = [
      { id: 'rec-idem-0001', type: 'mining', biome: 'crystal', hazard: 2, length: 1, credits: 100, durationSec: 60 },
    ];

    const first = await A.req('POST', '/v1/missions', { token, body: { records } });
    const second = await B.req('POST', '/v1/missions', { token, body: { records } });
    assert.equal(first.body.accepted, 1);
    assert.equal(second.body.accepted, 0);
    assert.equal(second.body.duplicates, 1);

    const profile = await B.req('GET', '/v1/profile', { token });
    assert.equal(profile.body.stats.missions, 1);
  } finally {
    await A.app.close();
    await B.app.close();
  }
});
