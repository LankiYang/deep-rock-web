// 前端存档层测试：本地存储、合并规则（与服务端一致性）、云同步（含冲突合并与失败重试）。
// 直接 import 浏览器端模块，用注入的 storage/fetch 摆脱 DOM 依赖。

import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStore, createMemoryStore, defaultSave } from '../../../src/storage/save-store.js';
import { mergeSaves as clientMerge } from '../../../src/storage/merge.js';
import { mergeSaves as serverMerge } from '../../src/domain/save.js';
import { createCloudSync } from '../../../src/storage/cloud-sync.js';

test('local-store: 首次读取得到默认存档，写入后能读回，reset 清空', () => {
  const store = createMemoryStore();
  const s0 = store.load();
  assert.deepEqual(s0, defaultSave());

  const s = { ...s0, credits: 42 };
  store.write(s);
  assert.equal(store.load().credits, 42);

  const reset = store.reset();
  assert.equal(reset.credits, 0);
  assert.equal(store.load().credits, 0);
});

test('local-store: 旧存档缺字段会被补齐，坏数据回退默认值', () => {
  const store = createMemoryStore();
  store.write({ version: 1, credits: 7 }); // 缺 minerals/classes/stats
  const s = store.load();
  assert.equal(s.credits, 7);
  assert.equal(s.minerals.croppa, 0);
  assert.equal(s.classes.driller.level, 1);

  store.write({ version: 99 });
  assert.deepEqual(store.load(), defaultSave());
});

test('local-store: 订阅者在写入时收到通知，取消订阅后不再收到', () => {
  const store = createMemoryStore();
  const seen = [];
  const off = store.subscribe((s) => seen.push(s.credits));
  store.write({ ...defaultSave(), credits: 1 });
  store.write({ ...defaultSave(), credits: 2 });
  off();
  store.write({ ...defaultSave(), credits: 3 });
  assert.deepEqual(seen, [1, 2]);
});

test('merge: 前端与服务端的合并规则必须一致（防两端分叉）', () => {
  const server = {
    version: 1,
    credits: 500,
    minerals: { croppa: 10, enor: 0, jadiz: 0, magnite: 0 },
    classes: { driller: { level: 3, xp: 50 }, engineer: { level: 1, xp: 0 }, gunner: { level: 1, xp: 0 }, scout: { level: 1, xp: 0 } },
    upgrades: { ammo: 1 },
    stats: { missions: 5, successes: 4, kills: 100, time: 0, mined: 20, bestHazard: 3 },
    seen: { swarmer: true },
    tips: {},
    settings: { sens: 1, vol: 0.7, music: 0.5, fov: 80, quality: 'med', invertY: false, shake: 1 },
    last: { cls: 'driller', mission: 'mining', biome: 'crystal', length: 2, hazard: 2 },
  };
  const client = {
    ...server,
    credits: 900,
    minerals: { croppa: 4, enor: 7, jadiz: 0, magnite: 0 },
    classes: { ...server.classes, driller: { level: 2, xp: 999 }, gunner: { level: 4, xp: 10 } },
    upgrades: { ammo: 2, belt: 1 },
    stats: { ...server.stats, missions: 3, successes: 3, kills: 40 },
  };

  const a = clientMerge(server, client);
  const b = serverMerge(server, client);
  assert.equal(a.credits, b.credits);
  assert.deepEqual(a.minerals, b.minerals);
  assert.equal(a.classes.driller.level, b.classes.driller.level);
  assert.equal(a.classes.gunner.level, b.classes.gunner.level);
  assert.deepEqual(a.upgrades, b.upgrades);
  assert.deepEqual(a.stats, b.stats);
});

function fakeFetch(routes, calls = []) {
  return async (url, init = {}) => {
    const method = init.method || 'GET';
    const path = new URL(url).pathname;
    calls.push({ method, path, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined });
    let handler = routes[`${method} ${path}`];
    if (typeof handler === 'function') handler = handler(init);
    if (!handler) return new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404 });
    return new Response(JSON.stringify(handler.body ?? {}), {
      status: handler.status ?? 200,
      headers: handler.headers || {},
    });
  };
}

function fakeStorage() {
  const mem = new Map();
  return {
    get: (k) => mem.get(k) ?? null,
    set: (k, v) => mem.set(k, v),
    remove: (k) => mem.delete(k),
  };
}

test('cloud-sync: 登录拿到 token，拉取后用 revision 推送', async () => {
  const calls = [];
  const storage = fakeStorage();
  const fetchImpl = fakeFetch(
    {
      'POST /v1/auth/login': { body: { token: 'v1.tok', player: { id: 'p1', handle: 'dwarf' } } },
      'GET /v1/save': { body: { revision: 4, payload: { ...defaultSave(), credits: 10 } } },
      'PUT /v1/save': { body: { revision: 5, payload: { ...defaultSave(), credits: 20 } } },
    },
    calls
  );
  const cloud = createCloudSync({ baseUrl: 'http://api', storage, fetchImpl, onStatus: () => {} });

  const player = await cloud.login('dwarf', 'rockstone1');
  assert.equal(player.handle, 'dwarf');
  assert.equal(cloud.authed, true);

  const remote = await cloud.pull();
  assert.equal(remote.revision, 4);
  assert.equal(remote.payload.credits, 10);
  assert.equal(cloud.revision, 4);

  const ok = await cloud.push({ ...defaultSave(), credits: 20 });
  assert.equal(ok, true);
  assert.equal(cloud.revision, 5);
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.headers['if-match'], '4', '必须携带基线版本做乐观锁');
  cloud.destroy();
});

test('cloud-sync: 409 冲突时自动合并并重试一次', async () => {
  const storage = fakeStorage();
  let putCount = 0;
  const fetchImpl = fakeFetch({
    'POST /v1/auth/login': { body: { token: 'v1.tok', player: { id: 'p1', handle: 'dwarf' } } },
    'GET /v1/save': { body: { revision: 2, payload: { ...defaultSave(), credits: 100 } } },
    'PUT /v1/save': () => {
      putCount++;
      if (putCount === 1) {
        return {
          status: 409,
          body: {
            error: {
              code: 'conflict',
              details: { expectedRevision: 1, currentRevision: 3, current: { ...defaultSave(), credits: 500 } },
            },
          },
        };
      }
      return { status: 200, body: { revision: 4, merged: true } };
    },
  });

  const cloud = createCloudSync({ baseUrl: 'http://api', storage, fetchImpl });
  await cloud.login('dwarf', 'rockstone1');
  await cloud.pull();

  const ok = await cloud.push({ ...defaultSave(), credits: 300 });
  assert.equal(ok, true);
  assert.equal(putCount, 2);
  assert.equal(cloud.revision, 4);
  assert.equal(cloud.state, 'synced');
  cloud.destroy();
});

test('cloud-sync: 网络失败保留待同步状态，不抛出到游戏逻辑', async () => {
  const storage = fakeStorage();
  const fetchImpl = async () => {
    throw new Error('network down');
  };
  const cloud = createCloudSync({ baseUrl: 'http://api', storage, fetchImpl, maxBackoffMs: 10 });
  cloud.setApi('http://api');
  // 未登录时 push 直接返回 false，不排队
  assert.equal(await cloud.push({ ...defaultSave() }), false);

  // 伪造已登录状态
  storage.set('drg-web-token', 'v1.tok');
  const cloud2 = createCloudSync({ baseUrl: 'http://api', storage, fetchImpl, maxBackoffMs: 10 });
  const ok = await cloud2.push({ ...defaultSave(), credits: 1 });
  assert.equal(ok, false);
  assert.equal(cloud2.state, 'offline');
  assert.equal(cloud2.pending, true, '失败后必须保留待推送内容');
  cloud.destroy();
  cloud2.destroy();
});

test('cloud-sync: 退出登录清除 token', async () => {
  const storage = fakeStorage();
  const fetchImpl = fakeFetch({ 'POST /v1/auth/login': { body: { token: 'v1.tok', player: { id: 'p' } } } });
  const cloud = createCloudSync({ baseUrl: 'http://api', storage, fetchImpl });
  await cloud.login('dwarf', 'rockstone1');
  assert.equal(cloud.authed, true);
  cloud.logout();
  assert.equal(cloud.authed, false);
  assert.equal(storage.get('drg-web-token'), null);
  cloud.destroy();
});
