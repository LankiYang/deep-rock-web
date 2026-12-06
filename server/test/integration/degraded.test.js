// 故障降级：缓存是加速层，挂了也必须能对外服务。
// 这里注入一个"永远抛错"的缓存实现，验证排行榜与限流链路的行为。

import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, uniqueHandle, VALID_PASSWORD } from '../helpers/app.js';

function brokenCache() {
  const boom = () => {
    throw new Error('cache backend down');
  };
  return {
    async get() {
      return boom();
    },
    async set() {
      return boom();
    },
    async del() {
      return boom();
    },
    async incr() {
      return boom();
    },
  };
}

test('降级：缓存故障时排行榜仍可读（回源数据库）', async () => {
  const api = await startTestApp({}, { cache: brokenCache() });
  try {
    const reg = await api.request('POST', '/v1/auth/register', {
      body: { handle: uniqueHandle('deg'), password: VALID_PASSWORD },
    });
    assert.equal(reg.status, 201);

    await api.request('POST', '/v1/missions', {
      token: reg.body.token,
      body: {
        records: [{ id: 'rec-deg-0001', type: 'mining', biome: 'crystal', credits: 321, kills: 4, durationSec: 60 }],
      },
    });

    const lb = await api.request('GET', '/v1/leaderboard?metric=credits');
    assert.equal(lb.status, 200);
    assert.equal(lb.body.entries.length, 1);
    assert.equal(lb.body.entries[0].value, 321);
    assert.equal(lb.body.cached, false);

    // 就绪探针把缓存标记为非阻塞失败，整体仍 ready
    const ready = await api.request('GET', '/readyz');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.checks.cache.ok, false);
    assert.equal(ready.body.checks.cache.required, false);
  } finally {
    await api.close();
  }
});

test('降级：缓存故障时用本地计数兜底，限流依然生效且服务不中断', async () => {
  // 注册限额设为 1：第一次应成功（本地兜底放行），第二次应 429 而不是 500
  const api = await startTestApp({ RL_REGISTER_PER_MIN: '1' }, { cache: brokenCache() });
  try {
    const first = await api.request('POST', '/v1/auth/register', {
      body: { handle: uniqueHandle('deg'), password: VALID_PASSWORD },
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));

    const second = await api.request('POST', '/v1/auth/register', {
      body: { handle: uniqueHandle('deg'), password: VALID_PASSWORD },
    });
    assert.equal(second.status, 429);
    assert.ok(Number(second.headers.get('retry-after')) >= 1);
  } finally {
    await api.close();
  }
});
