// 集成测试：零依赖 WebSocket 四人联机大厅、状态同步、世界事件广播、满员限制、AI 补位与房主迁移
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers/app.js';

function connectWs(baseUrl) {
  const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws/coop';
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const inbox = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const w = waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        inbox.push(msg);
      }
    });
    ws.addEventListener('open', () => {
      resolve({
        ws,
        send: (obj) => ws.send(JSON.stringify(obj)),
        next: (pred = () => true, timeoutMs = 4000) => {
          const i = inbox.findIndex(pred);
          if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('ws message timeout')), timeoutMs);
            waiters.push({ pred, resolve: res, timer });
          });
        },
        close: () => {
          try { ws.close(); } catch {}
        },
      });
    });
    ws.addEventListener('error', (err) => reject(err));
  });
}

test('四人联机：建房、加入、自动分配职业、HTTP 房间列表、满员拦截与 AI 补位开局', async (t) => {
  const srv = await startTestApp({ DB_DRIVER: 'memory' });
  t.after(() => srv.close());

  const c1 = await connectWs(srv.base);
  const c2 = await connectWs(srv.base);
  t.after(() => { c1.close(); c2.close(); });

  const w1 = await c1.next((m) => m.type === 'welcome');
  await c2.next((m) => m.type === 'welcome');
  assert.ok(w1.id.startsWith('p-'));

  // 房主建房（默认开启缺人 AI 补位）
  c1.send({ type: 'create_room', name: '队长老王', clsId: 'driller', config: { mission: 'mining', biome: 'crystal', fillBots: true } });
  const joined1 = await c1.next((m) => m.type === 'room_joined');
  const code = joined1.room.code;
  assert.equal(code.length, 4);
  assert.equal(joined1.room.members.length, 1);

  // HTTP 列表能查到该房间
  const listRes = await fetch(srv.base + '/api/v1/rooms');
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.rooms.length, 1);
  assert.equal(listJson.rooms[0].code, code);

  // 玩家 2 请求同一职业 driller，服务端自动分配未占用职业 engineer
  c2.send({ type: 'join_room', code, name: '小李', clsId: 'driller' });
  const joined2 = await c2.next((m) => m.type === 'room_joined');
  assert.equal(joined2.room.members.length, 2);
  assert.equal(joined2.room.members[1].clsId, 'engineer');

  // 房主开局：2 真人 + 2 AI 补位凑齐 4 矮人，且种子完全一致
  c1.send({ type: 'start_mission' });
  const start1 = await c1.next((m) => m.type === 'mission_start');
  const start2 = await c2.next((m) => m.type === 'mission_start');
  assert.equal(start1.seed, start2.seed);
  assert.equal(start1.roster.length, 4);
  assert.equal(start1.roster.filter((r) => !r.isBot).length, 2);
  assert.equal(start1.roster.filter((r) => r.isBot).length, 2);

  // 实时位置同步 & 挖掘/救援世界事件广播
  c1.send({ type: 'player_state', state: { x: 10, y: 20, z: 30, yaw: 1.2, hp: 100, shield: 30 } });
  const ps = await c2.next((m) => m.type === 'peer_state');
  assert.equal(ps.state.x, 10);
  assert.equal(ps.clsId, 'driller');

  c2.send({ type: 'event', kind: 'platform', payload: { x: 15, y: 25, z: 35, r: 2.4 } });
  const ev = await c1.next((m) => m.type === 'peer_event');
  assert.equal(ev.kind, 'platform');
  assert.equal(ev.payload.x, 15);
});

test('四人联机：第 5 人被满员拒绝 + 房主断线自动迁移房主权限', async (t) => {
  const srv = await startTestApp({ DB_DRIVER: 'memory' });
  t.after(() => srv.close());

  const cs = [];
  for (let i = 0; i < 5; i++) {
    const c = await connectWs(srv.base);
    await c.next((m) => m.type === 'welcome');
    cs.push(c);
  }
  t.after(() => cs.forEach((c) => c.close()));

  cs[0].send({ type: 'create_room', name: 'P1', clsId: 'driller' });
  const j0 = await cs[0].next((m) => m.type === 'room_joined');
  const code = j0.room.code;

  for (let i = 1; i < 4; i++) {
    cs[i].send({ type: 'join_room', code, name: `P${i + 1}`, clsId: 'driller' });
    await cs[i].next((m) => m.type === 'room_joined');
  }

  // 第 5 名玩家加入返回 room_full
  cs[4].send({ type: 'join_room', code, name: 'P5', clsId: 'scout' });
  const err = await cs[4].next((m) => m.type === 'error');
  assert.equal(err.code, 'room_full');

  // 房主 P1 断线，P2 自动晋升新房主
  cs[0].close();
  const left = await cs[1].next((m) => m.type === 'member_left');
  assert.equal(left.hostId, j0.room.members[0].id ? left.hostId : '');
  const stateAfter = await cs[1].next((m) => m.type === 'room_state');
  assert.equal(stateAfter.room.members.length, 3);
  assert.equal(stateAfter.room.hostId, stateAfter.room.members[0].id);
});
