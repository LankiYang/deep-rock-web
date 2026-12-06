// 自测场景集合
const ready = (page) => page.waitForFunction(() => window.__game && window.__game.state === 'menu' && window.__game.world, null, { timeout: 180000 });

export async function menu({ page, shot, wait }) {
  await ready(page);
  await wait(1200);
  await shot('title');
  await page.evaluate(() => window.__game.toHub('mission'));
  await wait(500);
  await shot('hub-mission');
  await page.evaluate(() => window.__game.ui.showHub('upgrade'));
  await wait(300);
  await shot('hub-upgrade');
  await page.evaluate(() => window.__game.ui.showHub('codex'));
  await wait(300);
  await shot('hub-codex');
  await page.evaluate(() => window.__game.ui.showHub('settings'));
  await wait(300);
  await shot('hub-settings');
}

// 在目标点周围找一个可站立的安全落点（避免随机地形把玩家传送到悬崖外）
async function placeNear(page, tx, ty, tz, dist) {
  return page.evaluate(([tx, ty, tz, dist]) => {
    const g = window.__game, w = g.world, p = g.player;
    let best = null, bd = 1e9;
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * 6.283;
      for (const d of [dist, dist * 0.7, dist * 1.3, dist * 1.7]) {
        const x = tx + Math.cos(ang) * d, z = tz + Math.sin(ang) * d;
        const gy = w.groundBelow(x, ty + 1.5, z, 4);
        if (gy === null || Math.abs(gy - ty) > 3.5) continue;
        if (w.sample(x, gy + 1.0, z) > -0.45) continue;
        const dd = Math.abs(d - dist);
        if (dd < bd) { bd = dd; best = { x, y: gy, z }; }
      }
    }
    if (!best) return null;
    p.pos.set(best.x, best.y + 0.15, best.z);
    p.vel.set(0, 0, 0);
    return best;
  }, [tx, ty, tz, dist]);
}

async function start(page, cfg) {
  await ready(page);
  await page.evaluate((c) => window.__game.startMission(c), cfg);
  await page.waitForFunction(() => window.__game.state === 'playing', null, { timeout: 180000 });
}

// 等空降阶段结束（无头模式帧率低，游戏时间比真实时间慢）
async function active(page) {
  await page.waitForFunction(() => window.__game.mission && window.__game.mission.state !== 'dropping', null, { timeout: 120000 });
}

// 基础流程：开场、移动、挖掘、射击、刷怪
export async function play({ page, shot, wait }) {
  await start(page, { cls: 'driller', mission: 'mining', biome: 'crystal', length: 2, hazard: 3 });
  await wait(1500);
  await shot('drop');
  await wait(3200);
  await shot('start');
  const info = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player;
    return { pos: [p.pos.x, p.pos.y, p.pos.z].map((v) => +v.toFixed(2)), onGround: p.onGround, state: g.mission.state, fps: +g.fps.toFixed(1), veins: g.gen.veins.length, tris: g.world.chunkMeshes.reduce((a, m) => a + (m ? m.geometry.attributes.position.count / 3 : 0), 0) };
  });
  console.log('info', JSON.stringify(info));
  // 前进 + 跳跃
  await page.keyboard.down('KeyW');
  await wait(900);
  await page.keyboard.press('Space');
  await wait(700);
  await page.keyboard.up('KeyW');
  await shot('walk');
  // 十字镐挖墙
  await page.keyboard.press('Digit1');
  await wait(400);
  for (let i = 0; i < 6; i++) {
    await page.mouse.down();
    await wait(60);
    await page.mouse.up();
    await wait(420);
  }
  await shot('dig');
  const after = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player;
    return { pos: [p.pos.x, p.pos.y, p.pos.z].map((v) => +v.toFixed(2)), onGround: p.onGround, mined: g.stats.mined, nitra: g.mission.nitra, bp: p.backpack, fps: +g.fps.toFixed(1) };
  });
  console.log('after dig', JSON.stringify(after));
  // 刷一批敌人
  await page.evaluate(() => {
    const g = window.__game;
    for (const t of ['grunt', 'grunt', 'swarmer', 'swarmer', 'swarmer', 'slasher', 'exploder', 'spitter']) g.enemies.spawnNear(t, 6, 12);
    g.enemies.spawnAir('mactera');
  });
  await wait(1600);
  await shot('enemies');
  const ed = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player.pos;
    return g.enemies.list.map((e) => ({ t: e.type, st: e.state, d: +Math.hypot(e.pos.x - p.x, e.pos.y - p.y, e.pos.z - p.z).toFixed(1), y: +e.pos.y.toFixed(1), yaw: +e.yaw.toFixed(2), burrow: e.state === 'burrow' }));
  });
  console.log('enemies', JSON.stringify(ed), 'playerYaw', await page.evaluate(() => +window.__game.player.yaw.toFixed(2)));
  // 火焰喷射器
  await page.keyboard.press('Digit2');
  await wait(400);
  await page.mouse.down();
  await wait(1400);
  await shot('flame');
  await wait(800);
  await page.mouse.up();
  const fight = await page.evaluate(() => {
    const g = window.__game;
    return { alive: g.enemies.alive, kills: g.stats.kills, hp: g.player.hp, shield: g.player.shield, ammo: g.weapons.current.ammo };
  });
  console.log('fight', JSON.stringify(fight));
  await wait(600);
  await shot('after-fight');
}

export async function closeup({ page, shot, wait }) {
  // 敌人特写：逐个生成在正前方，逐张截图
  await start(page, { cls: 'gunner', mission: 'mining', biome: 'crystal', length: 1, hazard: 1 });
  await active(page);
  await wait(600);
  await page.evaluate(() => {
    const g = window.__game;
    g.mission.invuln = true;
    g.director.paused = true;
    // 传送到最大的房间，隐藏装饰与武器视图，便于观察模型
    const r = g.gen.rooms.reduce((a, b) => (b.rx * b.rz > a.rx * a.rz ? b : a));
    g.player.pos.set(r.x, r.floor + 0.6, r.z);
    g.mission.propMeshes.forEach((m) => { m.visible = false; });
    g.weapons.root.scale.setScalar(0.0001);
  });
  await wait(1200);
  for (const [t, dist] of [['swarmer', 3.2], ['grunt', 4.2], ['slasher', 4.6], ['exploder', 4], ['spitter', 5], ['praetorian', 6.5], ['mactera', 5], ['dreadnought', 10]]) {
    const ok = await page.evaluate(([type, d]) => {
      const g = window.__game;
      const V = g.camera.position.constructor;
      const dir = new V();
      g.camera.getWorldDirection(dir);
      const p = g.player.pos;
      g.enemies.list.forEach((e) => { e.dead = true; });
      g.enemies.list.length = 0;
      const x = p.x + dir.x * d, z = p.z + dir.z * d;
      let y = g.world.groundBelow(x, p.y + 1.5, z, 6);
      if (y === null) y = p.y - 1.2;
      if (type === 'mactera') y += 1.6;
      const e = g.enemies.spawn(type, x, y, z, { state: 'chase' });
      e.yaw = Math.atan2(-(p.x - x), -(p.z - z)) + 0.5;
      e.speed = 0;
      return { y: +y.toFixed(2), st: e.state };
    }, [t, dist]);
    await wait(700);
    await shot('enemy-' + t);
    console.log(t, JSON.stringify(ok));
  }
}

export async function flows({ page, shot, wait }) {
  // 覆盖：歼灭任务（击杀 Boss）、虫蛋任务（拾取+存入）、失败结算、升级购买
  // ---- 歼灭 ----
  await start(page, { cls: 'gunner', mission: 'elimination', biome: 'crystal', length: 1, hazard: 1 });
  await active(page);
  await wait(600);
  await page.evaluate(() => {
    const g = window.__game;
    const o = g.gen.objectives[0];
    g.mission.invuln = true;
    g.mission.onCocoonDug(100, o.x, o.y, o.z);
  });
  await wait(1500);
  const b0 = await page.evaluate(() => ({ boss: !!window.__game.enemies.boss, hp: window.__game.enemies.boss ? Math.round(window.__game.enemies.boss.hp) : 0 }));
  console.log('elim boss', JSON.stringify(b0));
  await page.evaluate(() => {
    const g = window.__game;
    const b = g.enemies.boss;
    g.enemies.damageEnemy(b, b.hp + 9999, { type: 'test' });
  });
  await wait(1200);
  const b1 = await page.evaluate(() => ({ killed: window.__game.mission.bossesKilled, primary: window.__game.mission.primaryDone, state: window.__game.mission.state, kills: window.__game.stats.kills }));
  console.log('elim after', JSON.stringify(b1));
  await shot('elim-done');
  await page.evaluate(() => window.__game.abandon());
  await wait(400);
  await page.evaluate(() => window.__game.toHub('mission'));
  await wait(300);

  // ---- 虫蛋 ----
  await start(page, { cls: 'scout', mission: 'egg', biome: 'salt', length: 1, hazard: 1 });
  await active(page);
  await wait(600);
  const egg = await page.evaluate(() => {
    const g = window.__game;
    const m = g.mission;
    g.mission.invuln = true;
    const o = g.gen.objectives.find((x) => x.type === 'egg' && !x.done);
    if (!o) return { err: 'no egg objective' };
    const p = g.player;
    // 模拟用十字镐挖出虫卵
    g.world.digSphere(o.x, o.y, o.z, 1.6, 99);
    m.onEggDug(60, o.x, o.y, o.z);
    const it = m.eggItems[m.eggItems.length - 1];
    if (!it) return { err: 'egg not spawned', obj: [o.x, o.y, o.z] };
    return { obj: [o.x, o.y, o.z].map((v) => +v.toFixed(1)), total: m.spec.eggs, items: m.eggItems.length, egg: [it.x, it.y, it.z] };
  });
  console.log('egg obj', JSON.stringify(egg));
  let e1 = { carry: false, items: 0 };
  for (let i = 0; i < 3 && egg.egg && !e1.carry; i++) {
    const pl = await placeNear(page, egg.egg[0], egg.egg[1] - 0.55, egg.egg[2], 1.2);
    if (i > 0) console.log('retry pick', JSON.stringify(pl));
    await wait(1200);
    await page.keyboard.press('KeyE');
    await wait(800);
    e1 = await page.evaluate(() => ({ carry: !!window.__game.player.carry, items: window.__game.mission.eggItems.length }));
  }
  console.log('egg pick', JSON.stringify(e1));
  await shot('egg-carry');
  // 送回矿骡
  for (let i = 0; i < 3; i++) {
    const mm = await page.evaluate(() => {
      const m = window.__game.mission.mule;
      return [m.x, m.y, m.z];
    });
    await placeNear(page, mm[0], mm[1], mm[2], 1.8);
    await wait(1200);
    await page.keyboard.press('KeyE');
    await wait(800);
    const dep = await page.evaluate(() => window.__game.mission.eggsDeposited);
    if (dep > 0) break;
  }
  const e2 = await page.evaluate(() => ({ deposited: window.__game.mission.eggsDeposited, carry: !!window.__game.player.carry, state: window.__game.mission.state }));
  console.log('egg deposit', JSON.stringify(e2));
  await shot('egg-deposited');

  // ---- 失败结算 ----
  await page.evaluate(() => {
    const g = window.__game;
    g.mission.invuln = false;
    g.player.damage(9999, null, 'test');
  });
  await wait(1200);
  await shot('death');
  await page.waitForFunction(() => window.__game.state === 'results', null, { timeout: 60000 });
  await wait(1200);
  await shot('results-fail');
  const f = await page.evaluate(() => ({ state: window.__game.state, credits: window.__game.save.credits }));
  console.log('fail', JSON.stringify(f));

  // ---- 升级 ----
  await page.evaluate(() => {
    const g = window.__game;
    g.save.credits = 5000;
    g.save.minerals.croppa = 50;
    g.save.minerals.enor = 50;
    g.toHub('upgrade');
  });
  await wait(400);
  const up = await page.evaluate(() => {
    const g = window.__game;
    const before = g.save.credits;
    const ids = Object.keys(g.save.upgrades);
    const all = ['armor', 'shieldcap', 'ammo', 'pickaxe', 'flares', 'fuel', 'burn', 'drill', 'satchel', 'cryo', 'turretdmg', 'turret2', 'platform', 'shotgun', 'launcher', 'spin', 'belt', 'shield', 'cannon', 'zip', 'grapple', 'weak', 'rifle', 'flaregun', 'boomstick'];
    const tried = [];
    for (const id of all) {
      const ok = g.buyUpgrade(id);
      if (ok) tried.push(id);
    }
    return { before, after: g.save.credits, bought: tried, tiers: g.save.upgrades };
  });
  console.log('upgrade', JSON.stringify(up));
  await page.evaluate(() => window.__game.ui.showHub('upgrade'));
  await wait(400);
  await shot('upgrade-bought');
}

export async function arsenal({ page, shot, wait }) {
  // 全职业武器与技能覆盖：逐槽位开火 / 右键 / 手雷 / 照明弹 / 扫描 / 补给 / 矿骡
  const classes = ['driller', 'engineer', 'gunner', 'scout'];
  for (const cls of classes) {
    await start(page, { cls, mission: 'mining', biome: 'crystal', length: 1, hazard: 1 });
    await active(page);
    await page.evaluate(() => {
      const g = window.__game;
      g.mission.invuln = true;
      g.director.paused = true;
      // 找一块开阔地并朝向前方岩壁
      const r = g.gen.rooms.reduce((a, b) => (b.rx * b.rz > a.rx * a.rz ? b : a));
      g.player.pos.set(r.x, r.floor + 0.6, r.z);
      g.player.vel.set(0, 0, 0);
      // 在正前方刷几只敌人当靶子
      const p = g.player.pos;
      const V = g.camera.position.constructor;
      const dir = new V();
      g.camera.getWorldDirection(dir);
      for (const [t, d] of [['grunt', 7], ['swarmer', 6], ['slasher', 8], ['praetorian', 9]]) {
        const x = p.x + dir.x * d, z = p.z + dir.z * d;
        let y = g.world.groundBelow(x, p.y + 2, z, 6);
        if (y === null) y = p.y - 1.2;
        g.enemies.spawn(t, x, y, z, { state: 'chase' });
      }
      g.mission.nitra = 200;
    });
    await wait(1200);
    const res = [];
    for (let slot = 1; slot <= 5; slot++) {
      await page.keyboard.press('Digit' + slot);
      await wait(500);
      // 左键
      await page.mouse.down();
      await wait(900);
      await page.mouse.up();
      await wait(200);
      // 右键
      await page.mouse.down({ button: 'right' });
      await wait(500);
      await page.mouse.up({ button: 'right' });
      await wait(400);
      const st = await page.evaluate(() => {
        const w = window.__game.weapons;
        const c = w.current;
        return { id: c.id, ammo: Math.round(c.ammo), mag: Math.round(c.mag), sentries: w.sentries.length, zips: w.ziplines.length, satchels: w.satchels.length, zones: w.zones.length, projectiles: w.projectiles.length, platform: !!w.pendingAnchor };
      });
      res.push(st);
      await shot(cls + '-slot' + slot);
    }
    // 手雷 / 照明弹 / 扫描 / 矿骡
    await page.keyboard.press('KeyG');
    await wait(900);
    await page.keyboard.press('KeyF');
    await wait(500);
    await page.keyboard.press('Tab');
    await wait(500);
    await page.keyboard.press('KeyC');
    await wait(600);
    const extra = await page.evaluate(() => {
      const g = window.__game;
      return { grenades: g.player.grenades, flares: g.player.flares, markers: g.mission.markers.length, muleCalling: !!g.mission.mule.calling, kills: g.stats.kills };
    });
    console.log(cls, JSON.stringify(res), JSON.stringify(extra));
    // 补给仓
    await page.keyboard.press('KeyX');
    await wait(1800);
    const sup = await page.evaluate(() => ({ resupplies: window.__game.mission.resupplies.length, nitra: window.__game.mission.nitra }));
    console.log(cls, 'resupply', JSON.stringify(sup));
    await shot(cls + '-resupply');
    // 暂停
    await page.keyboard.press('KeyP');
    await wait(500);
    const paused = await page.evaluate(() => window.__game.state);
    await shot(cls + '-pause');
    await page.evaluate(() => window.__game.resume());
    await wait(300);
    console.log(cls, 'pause', paused, '->', await page.evaluate(() => window.__game.state));
    await page.evaluate(() => window.__game.abandon());
    await wait(400);
    await page.evaluate(() => window.__game.toHub('mission'));
    await wait(300);
  }
}

export async function flame({ page, shot, wait }) {
  // 火焰/急冻视觉检查：开阔房间对着岩壁喷
  for (const [cls, slot, name] of [['driller', 2, 'flame'], ['driller', 3, 'cryo']]) {
    await start(page, { cls, mission: 'mining', biome: 'crystal', length: 1, hazard: 1 });
    await active(page);
    await page.evaluate(() => {
      const g = window.__game;
      g.mission.invuln = true;
      g.director.paused = true;
      const r = g.gen.rooms.reduce((a, b) => (b.rx * b.rz > a.rx * a.rz ? b : a));
      const p = g.player;
      p.pos.set(r.x, r.floor + 0.6, r.z);
      p.vel.set(0, 0, 0);
      p.yaw = 0;
      p.pitch = 0;
      g.mission.propMeshes.forEach((m) => { m.visible = false; });
    });
    await wait(800);
    await page.keyboard.press('Digit' + slot);
    await wait(500);
    await page.mouse.down();
    await wait(500);
    await shot(name + '-a');
    await wait(500);
    await shot(name + '-b');
    const st = await page.evaluate(() => {
      const g = window.__game;
      const P = g.fx.add;
      return { particles: P.count, ammo: Math.round(g.weapons.current.ammo), srcOn: g.weapons.flameSrc.on };
    });
    console.log(name, JSON.stringify(st));
    await page.mouse.up();
    await page.evaluate(() => window.__game.abandon());
    await wait(400);
    await page.evaluate(() => window.__game.toHub('mission'));
    await wait(300);
  }
}

export async function biomes({ page, shot, wait }) {
  for (const biome of ['fungus', 'magma', 'salt', 'glacial']) {
    await start(page, { cls: 'scout', mission: 'egg', biome, length: 2, hazard: 2 });
    await active(page);
    await wait(1500);
    await shot(biome);
    await page.evaluate(() => window.__game.abandon());
    await wait(300);
    await page.evaluate(() => window.__game.toHub('mission'));
    await wait(200);
  }
}

export async function classes({ page, shot, wait }) {
  for (const cls of ['engineer', 'gunner', 'scout']) {
    await start(page, { cls, mission: 'elimination', biome: 'crystal', length: 1, hazard: 2 });
    await active(page);
    await wait(1500);
    await shot(cls + '-a');
    await page.evaluate(() => {
      const g = window.__game;
      for (const t of ['grunt', 'grunt', 'swarmer', 'swarmer', 'slasher', 'spitter', 'praetorian']) g.enemies.spawnNear(t, 5, 10);
    });
    await wait(1500);
    await shot(cls + '-b');
    await page.evaluate(() => window.__game.abandon());
    await wait(300);
    await page.evaluate(() => window.__game.toHub('mission'));
    await wait(200);
  }
}

export async function mission({ page, shot, wait }) {
  // 完整任务流程：采矿 → 存入 → 呼叫撤离 → 登舱 → 结算
  await start(page, { cls: 'gunner', mission: 'mining', biome: 'fungus', length: 1, hazard: 1 });
  await active(page);
  await wait(600);
  const r = await page.evaluate(() => {
    const g = window.__game;
    const m = g.mission;
    // 直接给够墨晶
    g.player.backpack.morkite = 200;
    return { mule: [m.mule.x, m.mule.y, m.mule.z] };
  });
  await placeNear(page, r.mule[0], r.mule[1], r.mule[2], 1.8);
  console.log('teleport', JSON.stringify(r));
  await wait(1500);
  // 矿骡周围地形不稳时重试
  for (let i = 0; i < 3; i++) {
    const st = await page.evaluate(() => ({ banked: window.__game.mission.banked.morkite, d: +Math.hypot(window.__game.mission.mule.x - window.__game.player.pos.x, window.__game.mission.mule.z - window.__game.player.pos.z).toFixed(2) }));
    if (st.banked > 0) break;
    if (i > 0) console.log('retry deposit', JSON.stringify(st));
    await page.keyboard.press('KeyE');
    await wait(900);
  }
  const pre = await page.evaluate(() => {
    const g = window.__game;
    const m = g.mission.mule, p = g.player.pos;
    if (!g.__ic) {
      g.__ic = 0;
      const orig = g.mission.interact.bind(g.mission);
      g.mission.interact = () => { g.__ic++; return orig(); };
    }
    return { d: +Math.hypot(m.x - p.x, m.z - p.z).toFixed(2), dy: +(m.y - p.y).toFixed(2), enabled: g.input.enabled, state: g.mission.state, muleCalling: !!m.calling, onGround: g.player.onGround };
  });
  console.log('pre-E', JSON.stringify(pre));
  await shot('near-mule');
  await page.keyboard.press('KeyE');
  await wait(900);
  const s1 = await page.evaluate(() => ({ state: window.__game.mission.state, banked: window.__game.mission.banked, primary: window.__game.mission.primaryDone, cd: window.__game.mission.countdown, interacts: window.__game.__ic }));
  console.log('after deposit', JSON.stringify(s1));
  await shot('primary-done');
  if (s1.state === 'extract_ready') {
    await page.keyboard.press('KeyE');
    await wait(1200);
  }
  await shot('extract');
  const s2 = await page.evaluate(() => ({ state: window.__game.mission.state, cd: window.__game.mission.countdown }));
  console.log('extraction', JSON.stringify(s2));
  await page.waitForFunction(() => window.__game.mission.state === 'pod', null, { timeout: 90000 });
  await wait(400);
  await shot('pod-landed');
  const s3 = await page.evaluate(() => {
    const g = window.__game;
    const m = g.mission;
    g.mission.invuln = true;
    return { state: m.state, pod: [m.pod.x, m.pod.y, m.pod.z] };
  });
  const placed = await placeNear(page, s3.pod[0], s3.pod[1], s3.pod[2], 3.4);
  console.log('pod place', JSON.stringify(placed));
  console.log('pod', JSON.stringify(s3));
  await wait(1600);
  await shot('boarding');
  for (let i = 0; i < 6; i++) {
    const d = await page.evaluate(() => {
      const g = window.__game, m = g.mission, p = g.player;
      return { st: m.state, boarding: +m.boarding.toFixed(2), d: +Math.hypot(p.pos.x - m.pod.x, p.pos.z - m.pod.z).toFixed(2), py: +p.pos.y.toFixed(2), pody: +m.pod.y.toFixed(2), dead: p.dead, over: m.over, cd: +m.countdown.toFixed(1), hp: Math.round(p.hp) };
    });
    console.log('board', JSON.stringify(d));
    if (d.st !== 'pod') break;
    await wait(1000);
  }
  await page.waitForFunction(() => window.__game.mission.state === 'launch' || window.__game.state === 'results', null, { timeout: 60000 });
  await wait(900);
  await shot('launch');
  await page.waitForFunction(() => window.__game.state === 'results', null, { timeout: 60000 });
  await wait(1500);
  await shot('results');
  const s4 = await page.evaluate(() => ({ state: window.__game.state, save: window.__game.save }));
  console.log('end', JSON.stringify({ state: s4.state, credits: s4.save.credits, stats: s4.save.stats, cls: s4.save.classes.gunner }));
}

export async function boss({ page, shot, wait }) {
  await start(page, { cls: 'gunner', mission: 'elimination', biome: 'magma', length: 1, hazard: 2 });
  await active(page);
  await wait(600);
  await page.evaluate(() => {
    const g = window.__game;
    const o = g.gen.objectives[0];
    const p = g.player;
    p.pos.set(o.x + 11, o.room.floor + 0.5, o.z);
    p.vel.set(0, 0, 0);
    p.yaw = Math.atan2(-(o.x - p.pos.x), -(o.z - p.pos.z));
    p.pitch = 0.05;
    g.mission.invuln = true;
  });
  await wait(500);
  await shot('cocoon');
  await page.evaluate(() => {
    const g = window.__game;
    const o = g.gen.objectives[0];
    g.mission.onCocoonDug(100, o.x, o.y, o.z);
  });
  await wait(2500);
  await shot('boss-a');
  await wait(2500);
  await shot('boss-b');
  await wait(2500);
  await shot('boss-c');
  const info = await page.evaluate(() => {
    const g = window.__game;
    const b = g.enemies.boss;
    return b ? { hp: b.hp, state: b.state, pos: [b.pos.x, b.pos.y, b.pos.z].map((v) => +v.toFixed(1)), charge: !!b.charge } : null;
  });
  console.log('boss', JSON.stringify(info));
}
