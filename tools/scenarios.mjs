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
  await page.evaluate(() => window.__game.ui.showHub('bar'));
  await wait(300);
  await shot('hub-bar');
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
  for (const [t, dist] of [['swarmer', 3.2], ['grunt', 4.2], ['slasher', 4.6], ['exploder', 4], ['spitter', 5], ['webspitter', 5], ['warden', 5.8], ['praetorian', 6.5], ['mactera', 5], ['dreadnought', 10]]) {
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
  await start(page, { cls: 'gunner', mission: 'mining', biome: 'fungus', length: 1, hazard: 1, seed: '100001' });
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
  await page.evaluate(() => {
    const game = window.__game;
    if (!game.renderShot) return;
    const render = game.renderShot;
    game.renderShot = (dt) => {
      const { pod, podYaw } = game.mission;
      const { camera } = game;
      const before = camera.position.clone();
      const rotation = camera.quaternion.clone();
      const angle = podYaw + 0.32;
      camera.position.set(pod.x + Math.sin(angle) * 7.8, pod.y + 2.1, pod.z + Math.cos(angle) * 7.8);
      camera.lookAt(pod.x, pod.y + 2.9, pod.z);
      render(dt);
      camera.position.copy(before);
      camera.quaternion.copy(rotation);
      game.renderShot = render;
    };
  });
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
  await wait(600);
  await shot('results');
  const s4 = await page.evaluate(() => ({ state: window.__game.state, save: window.__game.save }));
  if (!await page.locator('.ui.results.ok').count() || s4.save.stats.successes < 1) {
    throw new Error('extraction did not record a successful mission');
  }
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
    return b ? { hp: b.hp, shell: b.shell, phase: b.phaseNum, state: b.state, pos: [b.pos.x, b.pos.y, b.pos.z].map((v) => +v.toFixed(1)), charge: !!b.charge } : null;
  });
  console.log('boss', JSON.stringify(info));
}

export async function showcase({ page, shot, wait }) {
  // 新功能全面验收：啤酒 + 矿物交易 + hitscan 真实伤害 + 岩铁敬礼(V) + 3D 声呐波(Tab) + 博斯科标记(T) + 战利品甲虫 + 定点采集 + 护盾线框 + 新敌人 + 3阶段破甲
  await ready(page);
  const eco = await page.evaluate(() => {
    const g = window.__game;
    g.save.credits = 1000;
    const boughtBeer = g.buyBeer('redrock');
    const boughtMin = g.tradeMineral('croppa', 'buy', 5);
    const soldMin = g.tradeMineral('croppa', 'sell', 2);
    return { boughtBeer, boughtMin, soldMin, beer: g.activeBeer?.id, croppa: g.save.minerals.croppa, credits: g.save.credits };
  });
  console.log('eco', JSON.stringify(eco));
  if (!eco.boughtBeer || !eco.boughtMin || !eco.soldMin) throw new Error('economy failed: ' + JSON.stringify(eco));

  await start(page, { cls: 'scout', mission: 'aquarq', biome: 'crystal', length: 1, hazard: 2, mutator: 'goldrush', squadMode: 'solo' });
  await active(page);
  await wait(500);

  // 验证啤酒加成生效 + 博斯科生成 + 定点采集目标
  const bootInfo = await page.evaluate(() => {
    const g = window.__game;
    g.mission.invuln = true;
    g.director.paused = true;
    return {
      maxHp: g.player.maxHp,
      boscoRevives: g.bosco ? g.bosco.revives : 0,
      aquarqs: g.gen.objectives.length,
      lootbugs: g.mission.lootbugs.length,
      ceilDecos: g.gen.ceilDecos.length,
      hazards: g.mission.hazardItems.length,
      secondary: g.mission.secondaryDef.id,
    };
  });
  console.log('boot', JSON.stringify(bootInfo));
  if (bootInfo.maxHp < 110) throw new Error('redrock beer hp buff did not apply');
  if (bootInfo.aquarqs < 4) throw new Error('aquarq objectives missing');

  // 触发 3D 声呐扫描波 + 截图
  await page.keyboard.press('Tab');
  await wait(450);
  await shot('sonar-wave');

  // 触发 ROCK AND STONE 敬礼 + 截图
  await page.keyboard.press('KeyV');
  await wait(400);
  await shot('rock-and-stone');
  await wait(900);

  // 验证 hitscan 真实伤害（GK2 步枪 14 单发伤害，而非旧版 1 伤害 bug！）+ 新敌人 webspitter & warden + 伤害数字
  const dmgCheck = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player;
    const w = g.world;
    const r = g.gen.rooms.find((rm) => Math.hypot(rm.x - g.gen.pod.x, rm.z - g.gen.pod.z) > 10 && rm.rx >= 6) || g.gen.rooms[1] || g.gen.rooms[0];
    const px = r.x;
    const pz = r.z + 2.6;
    const py = w.groundBelow(px, r.floor + 2.5, pz, 6) ?? r.floor;
    p.pos.set(px, py + 0.15, pz);
    p.vel.set(0, 0, 0);
    p.yaw = 0;
    const gy = w.groundBelow(px, r.floor + 2.5, pz - 5.6, 6) ?? r.floor;
    const wy = w.groundBelow(px - 2.1, r.floor + 2.5, pz - 6.0, 6) ?? r.floor;
    const dy = w.groundBelow(px + 2.2, r.floor + 2.5, pz - 6.6, 6) ?? r.floor;
    const grunt = g.enemies.spawn('grunt', px, gy, pz - 5.6, { state: 'chase' });
    const web = g.enemies.spawn('webspitter', px - 2.1, wy, pz - 6.0, { state: 'chase' });
    const ward = g.enemies.spawn('warden', px + 2.2, dy, pz - 6.6, { state: 'chase' });
    grunt.speed = 0; web.speed = 0; ward.speed = 0;
    grunt.yaw = 0; web.yaw = 0.25; ward.yaw = -0.25;
    g.fx.flash(px, gy + 2.8, pz - 4.2, 0xfff0d4, 48, 22, 1.5);
    const hp0 = grunt.hp;
    const aimPitch = Math.atan2(gy + 0.62 - (p.pos.y + 1.28), 5.6);
    p.pitch = aimPitch;
    // 强制相机同步后用步枪射 1 发
    g.camera.position.set(p.pos.x, p.pos.y + 1.28, p.pos.z);
    g.camera.rotation.set(aimPitch, 0, 0, 'YXZ');
    g.camera.updateMatrixWorld(true);
    g.weapons.bullet(g.weapons.slots[1], 1, { spreadMul: 0 });
    return { hp0: +hp0.toFixed(1), hp1: +grunt.hp.toFixed(1), dealt: +(hp0 - grunt.hp).toFixed(1), seen: Object.keys(g.save.seen) };
  });
  console.log('hitscan', JSON.stringify(dmgCheck));
  if (dmgCheck.dealt < 10) throw new Error('hitscan def.dmg bug still present: dealt=' + dmgCheck.dealt);
  await wait(300);
  await shot('new-enemies');

  // 激光标记指挥博斯科集火 + 蹲下 + 静音切换
  await page.keyboard.press('KeyT');
  await wait(400);
  const boscoMode = await page.evaluate(() => window.__game.bosco.mode);
  console.log('boscoMode', boscoMode);

  // 验证博斯科单人倒地救援（SwiftShader 下帧率较低，按游戏内状态等待完成）
  const rev = await page.evaluate(() => {
    const g = window.__game;
    const before = g.bosco.revives;
    g.mission.invuln = false;
    g.player.damage(9999, null, 'melee');
    return { downed: g.player.downed, dead: g.player.dead, mode: g.bosco.mode, before, after: g.bosco.revives };
  });
  console.log('revive-start', JSON.stringify(rev));
  if (!rev.downed || rev.dead || rev.after !== rev.before - 1) throw new Error('bosco revive failed: ' + JSON.stringify(rev));
  await page.waitForFunction(() => window.__game.player && !window.__game.player.downed, null, { timeout: 110000 });
  const revEnd = await page.evaluate(() => ({ downed: window.__game.player.downed, hp: Math.round(window.__game.player.hp), shield: Math.round(window.__game.player.shield) }));
  console.log('revive-end', JSON.stringify(revEnd));
  if (revEnd.downed || revEnd.hp <= 0) throw new Error('bosco revive did not finish: ' + JSON.stringify(revEnd));

  // 验证耀晶核挖出 -> 拾取 -> 抛投 -> 存矿
  const aq = await page.evaluate(() => {
    const g = window.__game;
    const m = g.mission;
    m.invuln = true;
    const o = g.gen.objectives[0];
    g.world.digSphere(o.x, o.y, o.z, 1.8, 99);
    m.onAquarqDug(10, o.x, o.y, o.z);
    const spawned = m.eggItems.length;
    m.pickCarry(0);
    const carried = g.player.carry?.kind;
    m.throwCarry();
    const afterThrow = { carry: g.player.carry, items: m.eggItems.length, grounded: m.eggItems[0]?.grounded };
    return { spawned, carried, afterThrow };
  });
  console.log('aquarq', JSON.stringify(aq));
  if (aq.carried !== 'aquarq' || aq.afterThrow.items !== 1) throw new Error('aquarq throw failed');

  // 验证 C4 警戒圈与引爆后无残留
  await page.evaluate(() => window.__game.toHub('mission'));
  await wait(250);
  await start(page, { cls: 'driller', mission: 'mining', biome: 'magma', length: 1, hazard: 1 });
  await active(page);
  await page.evaluate(() => {
    const g = window.__game;
    g.mission.invuln = true;
    g.director.paused = true;
    g.weapons.select(4);
    g.weapons.switchT = 0;
  });
  await page.mouse.down();
  await page.waitForFunction(() => window.__game.weapons.satchels.length > 0 || window.__game.weapons.projectiles.some((p) => p.kind === 'satchel'), null, { timeout: 40000 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__game.weapons.satchels.length > 0, null, { timeout: 40000 });
  const c4Before = await page.evaluate(() => window.__game.weapons.satchels.length);
  await shot('c4-armed');
  await page.mouse.click(640, 360, { button: 'right' });
  await page.waitForFunction(() => window.__game.weapons.satchels.length === 0, null, { timeout: 40000 });
  await wait(400);
  const c4After = await page.evaluate(() => ({
    satchels: window.__game.weapons.satchels.length,
    stuckProjs: window.__game.weapons.projectiles.filter((p) => p.kind === 'satchel').length,
  }));
  console.log('c4', JSON.stringify({ c4Before, c4After }));
  if (c4Before < 1 || c4After.satchels !== 0 || c4After.stuckProjs !== 0) throw new Error('c4 cleanup failed');
}

export async function coop({ page, shot, wait }) {
  // 四人合作小队 + 立体可完成洞穴专项验收：联机大厅界面 + 3D 矮人队友同屏 + 岩铁齐声敬礼 + 四职业协同 + 倒地互救 + 洞穴可完成性报告
  await ready(page);
  await page.evaluate(() => window.__game.toHub('coop'));
  await wait(300);
  await shot('lobby');

  await start(page, { cls: 'scout', mission: 'mining', biome: 'crystal', length: 1, hazard: 2, squadMode: 'squad' });
  await active(page);
  await wait(500);

  // 把 3 名不同职业的 AI 矮人兄弟列队站到玩家正前方，展示完整 3D 多面体矮人建模 + 四人小队 HUD 名册
  const squadInfo = await page.evaluate(() => {
    const g = window.__game;
    g.mission.invuln = true;
    g.director.paused = true;
    const p = g.player;
    const w = g.world;
    const r = g.gen.rooms[1] || g.gen.rooms[0];
    const py = w.groundBelow(r.x, r.floor + 3.5, r.z + 4.0, 6) ?? r.floor;
    p.pos.set(r.x, py + 0.12, r.z + 4.0);
    p.vel.set(0, 0, 0);
    p.yaw = 0;
    p.pitch = -0.05;
    const offsets = [[-1.65, -3.5], [0.0, -3.9], [1.65, -3.5]];
    g.squad.members.forEach((m, i) => {
      const [ox, oz] = offsets[i] || [0, -3.8];
      const mx = p.pos.x + ox, mz = p.pos.z + oz;
      const my = w.groundBelow(mx, r.floor + 3.5, mz, 7) ?? py;
      m.pos.set(mx, my, mz);
      // 面向玩家（模型朝 -Z，玩家在 +Z，所以 yaw = Math.PI）
      m.yaw = Math.PI + (i - 1) * 0.22;
      m.group.position.copy(m.pos);
      m.group.rotation.y = m.yaw;
    });
    g.fx.flash(p.pos.x, py + 3.0, p.pos.z - 2.2, 0xfff0d4, 72, 22, 2.8);
    return {
      squadCount: g.squad.members.length,
      classes: [p.clsId, ...g.squad.members.map((m) => m.clsId)],
      solvability: g.gen.solvability,
    };
  });
  console.log('squad', JSON.stringify(squadInfo));
  if (squadInfo.squadCount !== 3) throw new Error('expected 3 AI squadmates, got ' + squadInfo.squadCount);
  if (!squadInfo.solvability.ok) throw new Error('cave solvability failed: ' + JSON.stringify(squadInfo.solvability));
  await wait(350);
  await shot('squad');

  // 全队 V 岩铁敬礼（4 名矮人同时高举十字镐！）
  await page.keyboard.press('KeyV');
  await wait(450);
  await shot('salute');

  // 触发枪手保护罩 + 救援倒地玩家验证
  const rescue = await page.evaluate(() => {
    const g = window.__game;
    const gunner = g.squad.members.find((m) => m.clsId === 'gunner');
    if (gunner) gunner.utilCd = 0;
    g.mission.invuln = false;
    g.player.damage(9999, null, 'melee');
    return { downed: g.player.downed, dead: g.player.dead, hasAlive: g.squad.hasAliveAlly() };
  });
  console.log('rescue-start', JSON.stringify(rescue));
  if (!rescue.downed || rescue.dead) throw new Error('squad downed state failed: ' + JSON.stringify(rescue));
  await page.waitForFunction(() => window.__game.player && !window.__game.player.downed, null, { timeout: 110000 });
  const rescueEnd = await page.evaluate(() => ({
    downed: window.__game.player.downed,
    hp: Math.round(window.__game.player.hp),
    shields: window.__game.weapons.zones.filter((z) => z.type === 'shield').length,
  }));
  console.log('rescue-end', JSON.stringify(rescueEnd));
  if (rescueEnd.downed || rescueEnd.hp <= 0) throw new Error('squad revive failed');
  await shot('after-revive');
}

export async function design({ page, shot, wait }) {
  await ready(page);
  await page.locator('[data-act="hub"]').click();
  const scroll = page.locator('.hub-scroll');
  const deploy = page.locator('[data-act="deploy"]');
  const visibleDeploy = async () => {
    const bounds = await deploy.boundingBox();
    const { width, height } = page.viewportSize();
    if (!bounds || bounds.x < 0 || bounds.y < 0 ||
        bounds.x + bounds.width > width || bounds.y + bounds.height > height) {
      throw new Error('deploy action outside viewport');
    }
  };

  await visibleDeploy();
  await page.locator('[data-mission="mining"]').focus();
  await page.keyboard.press('Tab');
  if (!await page.locator('[data-mission="egg"]:focus').count()) throw new Error('Tab did not move between mission buttons');
  await page.keyboard.press('Enter');
  if (await page.locator('.brief-main h1').textContent() !== '虫蛋狩猎' ||
      !await page.locator('[data-mission="egg"]:focus[aria-pressed="true"]').count()) {
    throw new Error('keyboard mission selection lost focus or failed to update the brief');
  }
  await page.locator('[data-biome="magma"]').click();
  if (await page.locator('.brief-region strong').textContent() !== '熔火核心') {
    throw new Error('biome selection did not update the brief');
  }
  await shot('terminal');

  await page.setViewportSize({ width: 390, height: 720 });
  await visibleDeploy();
  const narrow = await scroll.evaluate((el) => ({
    width: el.clientWidth, scrollWidth: el.scrollWidth,
  }));
  if (narrow.scrollWidth > narrow.width + 1) throw new Error('terminal has horizontal overflow');
  await shot('compact');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('[data-mission="mining"]').click();
  await page.locator('[data-biome="crystal"]').click();
  await page.locator('[data-cls="scout"]').click();
  await page.locator('[data-squadmode="solo"]').click();
  await page.locator('[data-length="1"]').click();
  await page.locator('[data-hazard="1"]').click();
  await page.locator('[data-seed]').fill('100001');
  const modifier = page.locator('[data-mut="none"]');
  await modifier.scrollIntoViewIfNeeded();
  const before = await scroll.evaluate((el) => el.scrollTop);
  await modifier.click();
  if (before <= 0 || Math.abs(await scroll.evaluate((el) => el.scrollTop) - before) > 2) {
    throw new Error('changing an anomaly reset the terminal scroll');
  }
  if (!(await page.locator('.sum-a').textContent()).includes('采集墨晶 150')) {
    throw new Error('brief does not show selected length quota');
  }
  await visibleDeploy();
  await deploy.click();
  await page.waitForFunction(() => window.__game.state === 'playing', null, { timeout: 120000 });
  await active(page);
  await page.locator('.primary-obj .obj-count').waitFor({ state: 'visible' });
  const info = await page.evaluate(() => {
    const { gen, mission, player, world } = window.__game;
    const { x, y, z } = player.pos;
    return {
      seed: gen.seed, board: mission.state,
      reachable: gen.solvability.reachableRooms, rooms: gen.rooms.length,
      headClear: world.sample(x, y + 1.45, z) < 0,
    };
  });
  if (info.seed !== 100001 || info.board !== 'active' || !info.headClear || info.reachable !== info.rooms) {
    throw new Error('invalid landing: ' + JSON.stringify(info));
  }
  const start = await page.evaluate(() => window.__game.player.pos.toArray());
  await page.keyboard.down('KeyW');
  await wait(650);
  await page.keyboard.up('KeyW');
  const moved = await page.evaluate(([x, , z]) => Math.hypot(window.__game.player.pos.x - x, window.__game.player.pos.z - z), start);
  if (moved < 0.6) throw new Error('player could not walk out of the landing spot');
  await page.keyboard.down('Tab');
  await page.locator('.radar.big').waitFor({ state: 'visible' });
  await page.keyboard.up('Tab');
  await page.locator('.radar.big').waitFor({ state: 'detached' });
  await shot('landing');
  console.log('design', JSON.stringify({ ...info, moved: Math.round(moved * 100) / 100 }));
}

export async function hands({ page, shot }) {
  await start(page, { cls: 'engineer', mission: 'mining', biome: 'crystal', length: 1, hazard: 1, seed: '100001', squadMode: 'solo' });
  await active(page);
  await page.waitForFunction(() => window.__game.weapons.raise > 0.94);
  const before = await page.evaluate(() => window.__game.weapons.current.mag);
  await shot('shotgun');
  await page.mouse.move(640, 360);
  await page.mouse.down();
  try {
    await page.waitForFunction((mag) => window.__game.weapons.current.mag < mag, before);
  } finally {
    await page.mouse.up();
  }
  console.log('shotgun fired');
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__game.weapons.current.reloadT > 0);
  await shot('reload');
  await page.waitForFunction((mag) => {
    const w = window.__game.weapons.current;
    return w.reloadT <= 0 && w.mag === mag;
  }, before);
  await page.keyboard.press('Digit1');
  await page.waitForFunction(() => {
    const w = window.__game.weapons;
    return w.current.id === 'pickaxe' && w.raise > 0.94 && w.current.group.visible;
  });
  await shot('pickaxe');
  await page.mouse.down();
  try {
    await page.waitForFunction(() => window.__game.weapons.current.swing >= 0);
  } finally {
    await page.mouse.up();
  }
  await page.waitForFunction(() => window.__game.weapons.current.swing < 0);
  await page.keyboard.press('KeyV');
  await page.waitForFunction(() => window.__game.weapons.saluteMesh.visible);
  await shot('salute');
  console.log('shotgun, reload, pickaxe swing and salute verified');
}
