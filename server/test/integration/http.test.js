import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, uniqueHandle, VALID_PASSWORD } from '../helpers/app.js';

/** 起一个共享的 app，跑完自动关，减少端口/DB 抖动 */
async function withApp(fn, env = {}) {
  const api = await startTestApp(env);
  try {
    return await fn(api);
  } finally {
    await api.close();
  }
}

async function register(api, handle = uniqueHandle(), password = VALID_PASSWORD) {
  const res = await api.request('POST', '/v1/auth/register', { body: { handle, password } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.token, player: res.body.player, handle, password };
}

test('探针：healthz 永远 200，readyz 依赖就绪返回 200，metrics 是 Prometheus 文本', async () => {
  await withApp(async (api) => {
    const h = await api.request('GET', '/healthz');
    assert.equal(h.status, 200);
    assert.equal(h.body.status, 'ok');

    const r = await api.request('GET', '/readyz');
    assert.equal(r.status, 200);
    assert.equal(r.body.checks.database.ok, true);
    assert.deepEqual(r.body.checks.migrations.pending, []);

    const m = await api.request('GET', '/metrics');
    assert.equal(m.status, 200);
    assert.match(m.headers.get('content-type'), /text\/plain/);
    assert.match(m.text, /drg_http_requests_total/);
    assert.match(m.text, /drg_http_request_duration_ms_bucket/);
  });
});

test('注册：返回 token 与脱敏玩家，绝不返回 passwordHash', async () => {
  await withApp(async (api) => {
    const { player, token } = await register(api);
    assert.ok(token.startsWith('v1.'));
    assert.equal(player.handle, player.handle.toLowerCase());
    assert.equal(player.passwordHash, undefined);
    assert.equal(player.role, 'player');

    const me = await api.request('GET', '/v1/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.body.player.passwordHash, undefined);
    assert.equal(me.body.player.handle, player.handle);
    assert.equal(me.body.save.revision, 1);
  });
});

test('注册：重复账号 409，弱密码 422，非法账号 422', async () => {
  await withApp(async (api) => {
    const h = uniqueHandle();
    await register(api, h);

    const dup = await api.request('POST', '/v1/auth/register', { body: { handle: h, password: VALID_PASSWORD } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'conflict');

    const weak = await api.request('POST', '/v1/auth/register', { body: { handle: uniqueHandle(), password: 'abc' } });
    assert.equal(weak.status, 422);
    assert.equal(weak.body.error.code, 'validation_failed');

    const bad = await api.request('POST', '/v1/auth/register', { body: { handle: 'a b!', password: VALID_PASSWORD } });
    assert.equal(bad.status, 422);
  });
});

test('登录：正确凭证换 token，错误密码与不存在账号返回同一错误（防账号枚举）', async () => {
  await withApp(async (api) => {
    const h = uniqueHandle();
    await register(api, h);

    const ok = await api.request('POST', '/v1/auth/login', { body: { handle: h, password: VALID_PASSWORD } });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);

    const wrong = await api.request('POST', '/v1/auth/login', { body: { handle: h, password: 'wrongpass1' } });
    const ghost = await api.request('POST', '/v1/auth/login', { body: { handle: uniqueHandle(), password: 'wrongpass1' } });
    assert.equal(wrong.status, 401);
    assert.equal(ghost.status, 401);
    assert.equal(wrong.body.error.code, ghost.body.error.code);
    assert.equal(wrong.body.error.message, ghost.body.error.message);
  });
});

test('鉴权：缺失/伪造 token 均为 401', async () => {
  await withApp(async (api) => {
    assert.equal((await api.request('GET', '/v1/save')).status, 401);

    const bad = await api.request('GET', '/v1/save', { token: 'v1.abc.def' });
    assert.equal(bad.status, 401);

    const { token } = await register(api);
    const [v, payload, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'x', exp: 9e9 })).toString('base64url');
    const tampered = await api.request('GET', '/v1/save', { token: `${v}.${forged}.${sig}` });
    assert.equal(tampered.status, 401);
  });
});

test('存档：首次读取返回默认存档；写入按 If-Match 递增版本', async () => {
  await withApp(async (api) => {
    const { token } = await register(api);

    const s0 = await api.request('GET', '/v1/save', { token });
    assert.equal(s0.status, 200);
    assert.equal(s0.body.revision, 1);
    assert.equal(s0.body.payload.credits, 0);

    const w1 = await api.request('PUT', '/v1/save', {
      token,
      headers: { 'if-match': '1' },
      body: { payload: { credits: 120, minerals: { croppa: 3 } } },
    });
    assert.equal(w1.status, 200);
    assert.equal(w1.body.revision, 2);
    assert.equal(w1.headers.get('etag'), '"2"');

    const s1 = await api.request('GET', '/v1/save', { token });
    assert.equal(s1.body.revision, 2);
    assert.equal(s1.body.payload.credits, 120);
    assert.equal(s1.body.payload.minerals.croppa, 3);
  });
});

test('存档：过期版本写入返回 409 且带服务端当前存档，数据不被覆盖', async () => {
  await withApp(async (api) => {
    const { token } = await register(api);
    await api.request('PUT', '/v1/save', { token, headers: { 'if-match': '1' }, body: { payload: { credits: 50 } } });

    const stale = await api.request('PUT', '/v1/save', {
      token,
      headers: { 'if-match': '1' },
      body: { payload: { credits: 9999 } },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, 'conflict');
    assert.equal(stale.body.error.details.currentRevision, 2);
    assert.equal(stale.body.error.details.current.credits, 50);

    const now = await api.request('GET', '/v1/save', { token });
    assert.equal(now.body.payload.credits, 50);
  });
});

test('存档：merge=1 时冲突被合并（取较大进度）', async () => {
  await withApp(async (api) => {
    const { token } = await register(api);
    await api.request('PUT', '/v1/save', { token, headers: { 'if-match': '1' }, body: { payload: { credits: 100 } } });
    await api.request('PUT', '/v1/save', { token, headers: { 'if-match': '2' }, body: { payload: { credits: 400 } } });

    const merged = await api.request('PUT', '/v1/save?merge=1', {
      token,
      headers: { 'if-match': '1' },
      body: { payload: { credits: 250, minerals: { enor: 6 } } },
    });
    assert.equal(merged.status, 200);
    assert.equal(merged.body.merged, true);
    assert.equal(merged.body.revision, 4);
    assert.equal(merged.body.payload.credits, 400);
    assert.equal(merged.body.payload.minerals.enor, 6);
  });
});

test('存档：非法 If-Match 422，超限体积 413', async () => {
  await withApp(async (api) => {
    const { token } = await register(api);
    const bad = await api.request('PUT', '/v1/save', {
      token,
      headers: { 'if-match': 'abc' },
      body: { payload: {} },
    });
    assert.equal(bad.status, 422);

    const huge = await api.request('PUT', '/v1/save', {
      token,
      body: { payload: { pad: 'x'.repeat(8000) } },
      raw: false,
    });
    // 测试环境把 SAVE_MAX_BYTES 调到 4096：要么被请求体上限拦（413），要么被领域层拦（422）
    assert.ok([413, 422].includes(huge.status), `unexpected status ${huge.status}`);
  });
});

test('任务：批量上报幂等，重复记录计入 duplicates', async () => {
  await withApp(async (api) => {
    const { token } = await register(api);
    const records = [
      {
        id: 'rec-mission-0001',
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
      },
      {
        id: 'rec-mission-0002',
        type: 'egg',
        biome: 'salt',
        hazard: 2,
        length: 1,
        success: false,
        credits: 0,
        xp: 60,
        kills: 3,
        mined: 4,
        durationSec: 90,
      },
    ];
    const first = await api.request('POST', '/v1/missions', { token, body: { records } });
    assert.equal(first.status, 202);
    assert.deepEqual({ accepted: first.body.accepted, duplicates: first.body.duplicates }, { accepted: 2, duplicates: 0 });

    const again = await api.request('POST', '/v1/missions', { token, body: { records } });
    assert.equal(again.body.accepted, 0);
    assert.equal(again.body.duplicates, 2);

    const profile = await api.request('GET', '/v1/profile', { token });
    assert.equal(profile.status, 200);
    assert.equal(profile.body.stats.missions, 2);
    assert.equal(profile.body.stats.successes, 1);
    assert.equal(profile.body.stats.kills, 15);
    assert.equal(profile.body.stats.credits, 160);

    const recent = await api.request('GET', '/v1/missions?limit=1', { token });
    assert.equal(recent.body.items.length, 1);
  });
});

test('任务：空数组/超批量被拒绝', async () => {
  await withApp(async (api) => {
    const { token } = await register(api);
    assert.equal((await api.request('POST', '/v1/missions', { token, body: { records: [] } })).status, 422);

    const many = Array.from({ length: 51 }, (_, i) => ({
      id: `rec-bulk-${String(i).padStart(4, '0')}`,
      type: 'mining',
      biome: 'crystal',
    }));
    assert.equal((await api.request('POST', '/v1/missions', { token, body: { records: many } })).status, 422);
  });
});

test('排行榜：按指标聚合排序，并带缓存标记', async () => {
  await withApp(async (api) => {
    const a = await register(api);
    const b = await register(api);
    const mk = (id, credits, kills) => ({
      id,
      type: 'mining',
      biome: 'crystal',
      hazard: 2,
      length: 1,
      credits,
      kills,
      mined: credits / 2,
      durationSec: 100,
    });
    await api.request('POST', '/v1/missions', { token: a.token, body: { records: [mk('rec-lb-a-0001', 500, 30)] } });
    await api.request('POST', '/v1/missions', { token: b.token, body: { records: [mk('rec-lb-b-0001', 100, 90)] } });

    const byCredits = await api.request('GET', '/v1/leaderboard?metric=credits&limit=10');
    assert.equal(byCredits.status, 200);
    assert.equal(byCredits.body.entries[0].handle, a.player.handle);
    assert.equal(byCredits.body.entries[0].value, 500);
    assert.equal(byCredits.body.cached, false);

    const again = await api.request('GET', '/v1/leaderboard?metric=credits&limit=10');
    assert.equal(again.body.cached, true);

    const byKills = await api.request('GET', '/v1/leaderboard?metric=kills&limit=10');
    assert.equal(byKills.body.entries[0].handle, b.player.handle);
    assert.equal(byKills.body.entries[0].value, 90);
  });
});

test('错误契约：404 / 405 / 非法 JSON 都是统一结构', async () => {
  await withApp(async (api) => {
    const nf = await api.request('GET', '/v1/nope');
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, 'not_found');
    assert.ok(nf.body.error.requestId);

    const mna = await api.request('DELETE', '/healthz');
    assert.equal(mna.status, 405);
    assert.equal(mna.body.error.code, 'method_not_allowed');

    const bad = await api.request('POST', '/v1/auth/login', { body: '{oops', raw: true });
    assert.equal(bad.status, 422);
    assert.equal(bad.body.error.code, 'validation_failed');
  });
});

test('CORS：预检返回 204 并带允许头', async () => {
  await withApp(async (api) => {
    const res = await api.request('OPTIONS', '/v1/save', { headers: { origin: 'http://localhost:5173' } });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.match(res.headers.get('access-control-allow-headers') || '', /authorization/);
  });
});

test('限流：超过阈值返回 429 并带 retry-after', async () => {
  await withApp(
    async (api) => {
      const statuses = [];
      for (let i = 0; i < 4; i++) {
        const r = await api.request('POST', '/v1/auth/register', {
          body: { handle: uniqueHandle('rl'), password: VALID_PASSWORD },
        });
        statuses.push(r.status);
      }
      assert.deepEqual(statuses.slice(0, 2), [201, 201]);
      assert.equal(statuses[3], 429);
      const last = await api.request('POST', '/v1/auth/register', {
        body: { handle: uniqueHandle('rl'), password: VALID_PASSWORD },
      });
      assert.equal(last.status, 429);
      assert.ok(Number(last.headers.get('retry-after')) >= 1);
    },
    { RL_REGISTER_PER_MIN: '2' }
  );
});

test('配置下发：包含版本、特性开关与限制', async () => {
  await withApp(async (api) => {
    const cfg = await api.request('GET', '/v1/config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.body.saveSchemaVersion, 1);
    assert.equal(typeof cfg.body.features.cloudSync, 'boolean');
    assert.ok(cfg.body.limits.saveBytes > 0);
  });
});

test('关闭：close 幂等且关闭后端口不再监听', async () => {
  const api = await startTestApp();
  await api.close();
  await api.close();
  assert.equal(api.app.http.server.listening, false);
});
