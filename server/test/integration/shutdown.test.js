// 优雅关闭：关闭时必须等在途请求处理完，不能把响应截断。
// 这条是滚动发布不产生 5xx 的前提。

import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers/app.js';
import { sendJson } from '../../src/http/respond.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('优雅关闭：等待在途请求返回后才断开连接', async () => {
  const api = await startTestApp();

  // 注入一个慢接口（模拟慢查询/大响应），路由表是运行时注册的，不需要改核心
  api.app.deps.router.get('/__slow', async (ctx) => {
    await sleep(400);
    sendJson(ctx.res, 200, { ok: true, slow: true });
  });

  const pending = fetch(`${api.base}/__slow`);
  await sleep(80); // 确保请求已进入 handler

  const t0 = Date.now();
  await api.close();
  const elapsed = Date.now() - t0;

  const res = await pending;
  const body = await res.json();

  assert.equal(res.status, 200, '关闭期间在途请求不能被截断');
  assert.equal(body.slow, true);
  assert.ok(elapsed >= 250, `close 应等待在途请求完成，实际 ${elapsed}ms`);
});

test('优雅关闭：关闭后不再接受新连接', async () => {
  const api = await startTestApp();
  const { port } = api;
  await api.close();

  await assert.rejects(
    () => fetch(`http://127.0.0.1:${port}/healthz`),
    (err) => {
      assert.ok(err, '应当连接失败');
      return true;
    }
  );
});

test('优雅关闭：isClosing 标记可用于区分"正在退出"', async () => {
  const api = await startTestApp();
  assert.equal(api.app.http.isClosing, false);
  const closing = api.close();
  assert.equal(api.app.http.isClosing, true);
  await closing;
});
