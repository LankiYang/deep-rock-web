import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveService } from '../../src/application/save-service.js';
import { createMemoryRepositories } from '../../src/adapters/persistence/memory.js';
import { createEventBus } from '../../src/adapters/events/memory-bus.js';
import { createFakeClock, createNullLogger } from '../../src/adapters/system/index.js';
import { ConflictError, ValidationError } from '../../src/domain/errors.js';
import { defaultSave } from '../../src/domain/save.js';

function makeService() {
  const repos = createMemoryRepositories();
  const clock = createFakeClock();
  const events = createEventBus();
  const published = [];
  events.subscribe('save.updated', (e) => published.push(e));
  const svc = new SaveService({ saves: repos.saves, clock, events, logger: createNullLogger() });
  return { svc, repos, clock, published };
}

test('save-service: 无记录时用 null 基线建档，revision=1', async () => {
  const { svc } = makeService();
  const r = await svc.put('p1', { payload: { credits: 5 }, baseRevision: null });
  assert.equal(r.revision, 1);
  assert.equal(r.payload.credits, 5);
  assert.equal(r.merged, false);
});

test('save-service: 基线匹配时递增 revision；不匹配时抛冲突并带当前存档', async () => {
  const { svc } = makeService();
  await svc.put('p1', { payload: { credits: 5 }, baseRevision: null });

  const r2 = await svc.put('p1', { payload: { credits: 10 }, baseRevision: 1 });
  assert.equal(r2.revision, 2);

  await assert.rejects(
    () => svc.put('p1', { payload: { credits: 999 }, baseRevision: 1 }),
    (err) => {
      assert.ok(err instanceof ConflictError);
      assert.equal(err.details.currentRevision, 2);
      assert.equal(err.details.current.credits, 10);
      return true;
    }
  );

  // 失败不应改变服务端数据
  const cur = await svc.get('p1');
  assert.equal(cur.payload.credits, 10);
  assert.equal(cur.revision, 2);
});

test('save-service: merge 模式下冲突会被合并而不是报错', async () => {
  const { svc, published } = makeService();
  await svc.put('p1', { payload: { credits: 100, minerals: { croppa: 5 } }, baseRevision: null });
  await svc.put('p1', { payload: { credits: 300, minerals: { croppa: 1 } }, baseRevision: 1 });

  // 客户端还停在 revision 1，但改出了更高的金币
  const merged = await svc.put('p1', {
    payload: { credits: 250, minerals: { enor: 9 } },
    baseRevision: 1,
    merge: true,
  });
  assert.equal(merged.merged, true);
  assert.equal(merged.revision, 3);
  // 存档是整体替换：revision 2 的 croppa 已是 1，客户端这次没提交 croppa（规范化为 0），
  // 合并取较大值 -> 1；客户端新提交的 enor 被保留。
  assert.equal(merged.payload.credits, 300);
  assert.equal(merged.payload.minerals.croppa, 1);
  assert.equal(merged.payload.minerals.enor, 9);
  // 每次成功写入都发事件（供审计/成就等扩展订阅）
  assert.deepEqual(
    published.map((e) => e.revision),
    [1, 2, 3]
  );
});

test('save-service: 存档体积超限被拒绝', async () => {
  const { svc } = makeService();
  const huge = { padding: 'x'.repeat(300 * 1024) };
  await assert.rejects(() => svc.put('p1', { payload: huge }), (err) => err instanceof ValidationError);
});

test('save-service: get 不存在时抛 404 语义错误', async () => {
  const { svc } = makeService();
  await assert.rejects(() => svc.get('nobody'), (err) => err.code === 'save_not_found');
});

test('save-service: reset 把存档恢复到默认值并递增 revision', async () => {
  const { svc } = makeService();
  await svc.put('p1', { payload: { credits: 777 } });
  const reset = await svc.reset('p1');
  assert.equal(reset.revision, 2);
  assert.deepEqual(reset.payload, defaultSave());
});

test('save-service: 非法 payload 被规范化后落库（不写入脏数据）', async () => {
  const { svc } = makeService();
  await svc.put('p1', {
    payload: { credits: 'lots', minerals: { croppa: -3 }, settings: { quality: 'ultra' } },
  });
  const cur = await svc.get('p1');
  assert.equal(cur.payload.credits, 0);
  assert.equal(cur.payload.minerals.croppa, 0);
  assert.equal(cur.payload.settings.quality, 'med');
});
