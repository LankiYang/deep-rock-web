import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSave, normalizeSave, mergeSaves, summarizeSave, SAVE_SCHEMA_VERSION } from '../../src/domain/save.js';

test('save: 默认存档字段完整且可被规范化', () => {
  const d = defaultSave();
  assert.equal(d.version, SAVE_SCHEMA_VERSION);
  assert.equal(d.credits, 0);
  for (const k of ['croppa', 'enor', 'jadiz', 'magnite']) assert.equal(d.minerals[k], 0);
  assert.deepEqual(Object.keys(d.classes).sort(), ['driller', 'engineer', 'gunner', 'scout']);
  assert.doesNotThrow(() => normalizeSave(d));
});

test('save: 缺字段会被补齐，未知字段被丢弃', () => {
  const out = normalizeSave({ credits: 10, hacker: 'rm -rf', minerals: { croppa: 3 } });
  assert.equal(out.credits, 10);
  assert.equal(out.minerals.croppa, 3);
  assert.equal(out.minerals.enor, 0);
  assert.equal(out.hacker, undefined);
  assert.equal(out.stats.missions, 0);
});

test('save: 非法数值被裁剪而不是写入', () => {
  const out = normalizeSave({
    credits: -500,
    minerals: { croppa: Number.MAX_SAFE_INTEGER },
    settings: { sens: 99, vol: -1, fov: 500, quality: 'ultra' },
    stats: { missions: 2, successes: 9 },
  });
  assert.equal(out.credits, 0);
  assert.ok(out.minerals.croppa <= 1e9);
  assert.equal(out.settings.sens, 3);
  assert.equal(out.settings.vol, 0);
  assert.equal(out.settings.fov, 110);
  assert.equal(out.settings.quality, 'med');
  // 成功数不能超过任务数
  assert.equal(out.stats.successes, 2);
});

test('save: 不支持的版本被拒绝', () => {
  assert.throws(() => normalizeSave({ version: 99 }), /不支持的存档版本/);
  assert.throws(() => normalizeSave(null), /存档必须是对象/);
  assert.throws(() => normalizeSave([]), /存档必须是对象/);
});

test('save: 合并时进度只增不减', () => {
  const server = normalizeSave({
    credits: 500,
    minerals: { croppa: 10 },
    classes: { driller: { level: 3, xp: 50 } },
    upgrades: { ammo: 1 },
    stats: { missions: 5, successes: 4, kills: 100 },
  });
  const client = normalizeSave({
    credits: 900,
    minerals: { croppa: 4, enor: 7 },
    classes: { driller: { level: 2, xp: 999 }, gunner: { level: 4, xp: 10 } },
    upgrades: { ammo: 2, belt: 1 },
    stats: { missions: 3, successes: 3, kills: 40 },
  });
  const m = mergeSaves(server, client);
  assert.equal(m.credits, 900);
  assert.equal(m.minerals.croppa, 10);
  assert.equal(m.minerals.enor, 7);
  // 等级高的保留（服务端 3 级）
  assert.equal(m.classes.driller.level, 3);
  // 客户端独有的职业进度保留
  assert.equal(m.classes.gunner.level, 4);
  assert.equal(m.upgrades.ammo, 2);
  assert.equal(m.upgrades.belt, 1);
  assert.equal(m.stats.missions, 5);
  assert.equal(m.stats.kills, 100);
  assert.ok(m.stats.successes <= m.stats.missions);
});

test('save: 摘要用于列表页，不返回完整存档', () => {
  const s = normalizeSave({
    credits: 42,
    classes: { driller: { level: 5 }, gunner: { level: 2 } },
    stats: { missions: 7, successes: 6, bestHazard: 4 },
  });
  const sum = summarizeSave(s);
  assert.equal(sum.credits, 42);
  assert.equal(sum.totalLevel, 1 + 1 + 5 + 2);
  assert.equal(sum.missions, 7);
  assert.equal(sum.bestHazard, 4);
  assert.equal(sum.classes, undefined);
});
