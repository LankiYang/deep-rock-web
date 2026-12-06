// 测试脚手架：起一个真实 HTTP 服务（随机端口），用完即关。
// 走的是和生产完全一样的 createApp 装配路径，避免"测试通过但线上装配不同"。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/bootstrap/app.js';
import { createNullLogger } from '../../src/adapters/system/index.js';

export const TEST_ENV = {
  NODE_ENV: 'test',
  TOKEN_SECRET: 'test-secret-for-unit-tests-0123456789',
  LOG_LEVEL: 'silent',
  CACHE_DRIVER: 'memory',
  SAVE_MAX_BYTES: '4096',
  RL_LOGIN_PER_MIN: '1000',
  RL_REGISTER_PER_MIN: '1000',
  RL_SAVE_PER_MIN: '1000',
  RL_MISSION_PER_MIN: '1000',
  RL_PUBLIC_PER_MIN: '1000',
};

export function tempDbFile(tag = 'test') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `drg-${tag}-`));
  return path.join(dir, 'db.sqlite');
}

export async function startTestApp(envOverrides = {}, portOverrides = {}) {
  const env = { ...TEST_ENV, ...envOverrides };
  if (!env.DB_FILE && env.DB_DRIVER !== 'memory') env.DB_FILE = tempDbFile();

  const app = await createApp({ env, logger: createNullLogger(), overrides: portOverrides });
  const { port } = await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${port}`;

  const api = {
    app,
    base,
    port,
    async request(method, urlPath, { body, token, headers = {}, raw = false } = {}) {
      const init = { method, headers: { ...headers } };
      if (token) init.headers.authorization = `Bearer ${token}`;
      if (body !== undefined) {
        init.headers['content-type'] = init.headers['content-type'] || 'application/json';
        init.body = raw ? body : JSON.stringify(body);
      }
      const res = await fetch(base + urlPath, init);
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status: res.status, headers: res.headers, body: json, text };
    },
    async close() {
      await app.close();
    },
  };
  return api;
}

let handleSeq = 0;
export function uniqueHandle(prefix = 'dwarf') {
  handleSeq += 1;
  return `${prefix}${Date.now().toString(36).slice(-5)}${handleSeq}`.slice(0, 20).toLowerCase();
}

export const VALID_PASSWORD = 'rockstone1';
