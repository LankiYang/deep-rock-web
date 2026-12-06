import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMissionRecord, aggregateMissions } from '../../src/domain/mission.js';
import { createMemoryCache } from '../../src/adapters/cache/memory.js';
import { createRateLimiter } from '../../src/adapters/ratelimit/fixed-window.js';
import { createFakeClock } from '../../src/adapters/system/index.js';
import { createEventBus } from '../../src/adapters/events/memory-bus.js';

test('mission: 合法记录被规范化', () => {
  const now = '2026-01-01T00:00:00.000Z';
  const r = normalizeMissionRecord(
    {
      id: 'rec-0001-abcd',
      type: 'mining',
      biome: 'crystal',
      hazard: 3,
      length: 2,
      success: true,
      credits: 160,
      xp: 450,
      kills: 12,
      mined: 88,
      durationSec: 300,
      playedAt: now,
    },
    { playerId: 'p1', now }
  );
  assert.equal(r.playerId, 'p1');
  assert.equal(r.hazard, 3);
  assert.equal(r.success, true);
  assert.equal(r.createdAt, now);
});

test('mission: 非法类型/群系/id 被拒绝', () => {
  const now = '2026-01-01T00:00:00.000Z';
  const ok = { id: 'rec-0001-abcd', type: 'mining', biome: 'crystal' };
  assert.throws(() => normalizeMissionRecord({ ...ok, type: 'pvp' }, { playerId: 'p', now }), /未知任务类型/);
  assert.throws(() => normalizeMissionRecord({ ...ok, biome: 'moon' }, { playerId: 'p', now }), /未知群系/);
  assert.throws(() => normalizeMissionRecord({ ...ok, id: 'x' }, { playerId: 'p', now }), /合法的 id/);
  assert.throws(() => normalizeMissionRecord(null, { playerId: 'p', now }), /必须是对象/);
});

test('mission: 数值越界被夹紧而不是拒绝', () => {
  const now = '2026-01-01T00:00:00.000Z';
  const r = normalizeMissionRecord(
    { id: 'rec-0001-abcd', type: 'egg', biome: 'salt', hazard: 99, length: -3, kills: -5, durationSec: 1e9 },
    { playerId: 'p', now }
  );
  assert.equal(r.hazard, 5);
  assert.equal(r.length, 1);
  assert.equal(r.kills, 0);
  assert.equal(r.durationSec, 86400);
});

test('mission: 聚合统计与成功率', () => {
  const rows = [
    { success: true, kills: 10, mined: 5, credits: 100, durationSec: 60 },
    { success: false, kills: 2, mined: 1, credits: 0, durationSec: 30 },
  ];
  const a = aggregateMissions(rows);
  assert.equal(a.missions, 2);
  assert.equal(a.successes, 1);
  assert.equal(a.kills, 12);
  assert.equal(a.mined, 6);
  assert.equal(a.credits, 100);
  assert.equal(a.playtimeSec, 90);
  assert.equal(a.successRate, 0.5);
  assert.equal(aggregateMissions([]).successRate, 0);
});

test('cache: TTL 生效且 incr 计数随窗口重置', async () => {
  const cache = createMemoryCache({ maxEntries: 3 });
  await cache.set('a', 1, 1);
  assert.equal(await cache.get('a'), 1);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(await cache.get('a'), null);

  const first = await cache.incr('b', 1);
  const second = await cache.incr('b', 1);
  assert.equal(first.count, 1);
  assert.equal(second.count, 2);
  await new Promise((r) => setTimeout(r, 1100));
  const third = await cache.incr('b', 1);
  assert.equal(third.count, 1);
});

test('cache: 超过容量会淘汰旧条目，不会无限增长', async () => {
  const cache = createMemoryCache({ maxEntries: 3 });
  for (let i = 0; i < 10; i++) await cache.set('k' + i, i, 60);
  assert.ok(cache.stats().size <= 3);
});

test('ratelimit: 窗口内放行到上限后拒绝并给出重试秒数', async () => {
  const cache = createMemoryCache();
  const rl = createRateLimiter({ cache });

  const results = [];
  for (let i = 0; i < 4; i++) results.push(await rl.take('u1', 3, 60));
  assert.deepEqual(
    results.map((r) => r.allowed),
    [true, true, true, false]
  );
  assert.equal(results[3].remaining, 0);
  assert.ok(results[3].retryAfterSec >= 1 && results[3].retryAfterSec <= 60);

  // 不同 key 独立计数
  assert.equal((await rl.take('u2', 3, 60)).allowed, true);
});

test('event-bus: 订阅者可取消，单个订阅者抛错不影响其他订阅者', async () => {
  const bus = createEventBus();
  const seen = [];
  const off = bus.subscribe('x', () => {
    throw new Error('boom');
  });
  bus.subscribe('x', (payload) => seen.push(payload.n));
  bus.subscribe('*', (payload, topic) => seen.push(topic));

  await bus.publish('x', { n: 1 });
  assert.deepEqual(seen, [1, 'x']);

  off();
  await bus.publish('x', { n: 2 });
  assert.deepEqual(seen, [1, 'x', 2, 'x']);
});
