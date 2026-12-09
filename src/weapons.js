// 武器与工具系统：修复 hitscan def.dmg  bug、全 17 种武器右键副功能、十字镐重击、岩铁敬礼(V)、激光标记(T/中键)、抛投重物
import * as THREE from 'three';
import { WEAPONS, GRENADES, SALUTES } from './data.js';
import { MAT, MAT_INFO } from './materials.js';
import { clamp, damp, distToSegment } from './util.js';

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m = new THREE.Vector3();
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _z = new THREE.Vector3(0, 0, 1);

export class WeaponSystem {
  constructor(G, clsId, stats, upgrades) {
    this.G = G;
    this.stats = stats;
    this.up = upgrades || {};
    this.clsId = clsId;
    this.root = new THREE.Group();
    this.root.position.set(0.16, -0.14, -0.34);
    this.root.scale.setScalar(0.45);
    G.camera.add(this.root);

    // 独立敬礼十字镐（V 键任意槽位随时高举欢呼！）
    this.saluteMesh = new THREE.Mesh(G.viewModels.pickaxe, G.viewMat);
    this.saluteMesh.visible = false;
    this.root.add(this.saluteMesh);
    this.saluteT = 0;

    this.slots = [];
    this.cur = 1;
    this.last = 2;
    this.switchT = 0.25;
    this.raise = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.spreadVis = 0;
    this.powerCd = 0;
    this.powerMax = Math.max(6, (15 - 2.2 * this.tier('pickaxe')) * (stats.powerCdMul || 1));

    this.projectiles = [];
    this.flares = [];
    this.satchels = [];
    this.zones = [];
    this.sentries = [];
    this.ziplines = [];
    this.pendingAnchor = null;
    this.lure = null;
    this.grenadeDef = GRENADES[G.player.cls.grenade];
    this.ray = { type: null, enemy: null, weak: false, weakMul: 1, armor: 1, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 0, mat: 0 };
    this.flameSrc = { x: 0, y: 0, z: 0, color: new THREE.Color(0xff9a3a), intensity: 0, dist: 14, on: false, flicker: true, priority: -80 };
    G.fx.sources.push(this.flameSrc);
    this.scanCd = 0;
    this.pingCd = 0;

    for (const id of G.player.cls.slots) this.slots.push(this.makeWeapon(id));
    this.slots[this.cur].group.visible = true;
  }

  tier(id) {
    return this.up[id] || 0;
  }

  maxAmmo(id) {
    const def = WEAPONS[id];
    let a = def.ammo || 0;
    if (a <= 0) return a;
    let mul = this.stats.ammoMul;
    switch (id) {
      case 'flamethrower': mul *= 1 + 0.35 * this.tier('fuel'); break;
      case 'shotgun': mul *= 1 + 0.25 * this.tier('shotgun'); break;
      case 'minigun': mul *= 1 + 0.35 * this.tier('belt'); break;
      case 'platformgun': a += 4 * this.tier('platform'); break;
      case 'satchel': a += this.tier('satchel'); break;
      case 'zipline': a += 2 * this.tier('zip'); break;
    }
    return Math.round(a * mul);
  }

  makeWeapon(id) {
    const def = WEAPONS[id];
    const w = {
      id, def, ammo: 0, mag: 0, cd: 0, reloadT: 0, shieldCd: 0,
      heat: 0, over: 0, spin: 0, swing: -1, swingHit: false, swingPower: false,
      kickT: 0, acc: 0, digAcc: 0, altCd: 0,
    };
    w.maxAmmo = () => this.maxAmmo(id);
    w.magSize = () => def.mag || 0;
    w.refill = () => {
      w.ammo = w.maxAmmo();
      w.mag = w.magSize();
      w.heat = 0;
      w.over = 0;
      w.reloadT = 0;
    };
    w.refill();
    const vm = this.G.viewModels[id];
    w.group = new THREE.Group();
    if (vm.spinL && vm.spinR) {
      w.group.add(new THREE.Mesh(vm.body, this.G.viewMat));
      const [ox, oy, oz] = vm.spinOffset;
      w.spinL = new THREE.Mesh(vm.spinL, this.G.viewMat);
      w.spinR = new THREE.Mesh(vm.spinR, this.G.viewMat);
      w.spinL.position.set(-ox, oy, oz);
      w.spinR.position.set(ox, oy, oz);
      w.group.add(w.spinL, w.spinR);
    } else if (vm.body) {
      w.group.add(new THREE.Mesh(vm.body, this.G.viewMat));
      w.spinMesh = new THREE.Mesh(vm.spin, this.G.viewMat);
      w.spinMesh.position.z = vm.spinZ || 0;
      w.group.add(w.spinMesh);
    } else {
      w.group.add(new THREE.Mesh(vm, this.G.viewMat));
    }
    w.group.visible = false;
    this.root.add(w.group);
    return w;
  }

  refillAll() {
    for (const w of this.slots) w.refill();
    const p = this.G.player;
    p.grenades = this.grenadeDef.ammo;
    p.flares = this.stats.flareMax;
    p.flareCharge = 0;
    for (const s of this.sentries) s.ammo = s.maxAmmo;
  }

  get current() {
    return this.slots[this.cur];
  }

  select(i) {
    if (i === this.cur || i < 0 || i >= this.slots.length) return;
    const old = this.current;
    old.group.visible = false;
    old.spin = 0;
    this.stopLoops(old);
    // 修复：切走转管机枪时立刻恢复移速与开镜状态
    this.G.player.speedMul = 1;
    this.last = this.cur;
    this.cur = i;
    this.current.group.visible = this.saluteT <= 0;
    this.switchT = 0.22;
    this.G.audio.play('ui', { vol: 0.38, pitch: 0.82 });
  }

  stopLoops(w) {
    if (w && (w.id === 'flamethrower' || w.id === 'cryocannon' || w.id === 'drills' || w.id === 'minigun')) {
      this.G.audio.stopLoop('wloop');
    }
    this.flameSrc.on = false;
  }

  reload() {
    const w = this.current;
    if (w.id === 'zipline' && this.pendingAnchor) {
      this.G.scene.remove(this.pendingAnchor.mesh);
      this.pendingAnchor = null;
      this.G.hud.toast('已取消滑索锚点');
      return;
    }
    if (!w.def.mag || w.reloadT > 0 || w.mag >= w.magSize() || w.ammo <= 0) return;
    w.reloadT = w.def.reload;
    this.G.audio.play('reload');
  }

  finishReload(w) {
    const need = w.magSize() - w.mag;
    const take = Math.min(need, w.ammo);
    w.mag += take;
    w.ammo -= take;
  }

  // ---------- 岩铁敬礼（ROCK AND STONE! V 键） ----------
  salute() {
    const G = this.G;
    if (this.saluteT > 0.2 || G.player.dead || G.player.downed || G.player.carry) return;
    this.saluteT = 1.05;
    this.stopLoops(this.current);
    this.current.group.visible = false;
    this.saluteMesh.visible = true;
    const line = SALUTES[Math.floor(Math.random() * SALUTES.length)];
    G.audio.play('rockAndStone', { vol: 0.85 });
    G.hud.salute(line);
    if (G.bosco) G.bosco.salute();
    if (G.squad) G.squad.saluteAll();
    if (G.coop && G.coop.connected && G.coop.room) G.coop.markSalute();
  }

  // ---------- 激光标记器 & 指挥博斯科（T 键 / 鼠标中键） ----------
  ping() {
    const G = this.G;
    if (this.pingCd > 0 || G.player.dead || G.player.downed) return;
    this.pingCd = 0.35;
    this.origin(_o);
    this.aim(0, _d);
    this.muzzle(_m);
    const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 65);
    G.fx.tracer(_m.x, _m.y, _m.z, r.x, r.y, r.z, 0x58e6ff, 0.032, 0.22);
    G.fx.burst(r.x, r.y, r.z, 8, 0x58e6ff, { speed: 2.6, life: 0.35, size: 0.16, grav: 0, sharp: true });
    G.audio.play('ping', { vol: 0.72 });

    // 若标记在脚边 2.8m 内，召回岩蜂无人机
    if (r.type === 'terrain' && r.dist < 2.8) {
      if (G.bosco) G.bosco.recall(false);
      G.hud.toast('岩蜂 X-17：返回护航');
      return;
    }

    if (r.type === 'enemy' && r.enemy) {
      G.mission.addPing(r.x, r.y + 0.5, r.z, r.enemy.name, '#ff5a4a', 7);
      if (G.bosco) G.bosco.command({ kind: 'enemy', enemy: r.enemy, x: r.x, y: r.y, z: r.z });
      if (G.squad) G.squad.command({ kind: 'enemy', enemy: r.enemy, x: r.x, y: r.y, z: r.z });
      if (G.coop) G.coop.sendEvent('ping', { x: r.x, y: r.y + 0.5, z: r.z, label: r.enemy.name, color: '#ff5a4a' });
      return;
    }

    if (r.type === 'terrain') {
      const mat = r.mat;
      const info = MAT_INFO[mat];
      const mineable =
        (info && info.res) ||
        mat === MAT.EGG || mat === MAT.ORGANIC ||
        mat === MAT.AQUARQ || mat === MAT.AQUARQ_ROCK ||
        mat === MAT.COCOON || mat === MAT.DIRT;
      if (mineable) {
        const col = info ? '#' + new THREE.Color(...info.color).getHexString() : '#58e6ff';
        G.mission.addPing(r.x, r.y, r.z, info.name, col, 12);
        if (G.bosco) G.bosco.command({ kind: 'mine', x: r.x, y: r.y, z: r.z, nx: r.nx, ny: r.ny, nz: r.nz, mat, label: info.name });
        if (G.squad) G.squad.command({ kind: 'mine', x: r.x, y: r.y, z: r.z, nx: r.nx, ny: r.ny, nz: r.nz, mat, label: info.name });
        if (G.coop) G.coop.sendEvent('ping', { x: r.x, y: r.y, z: r.z, label: info.name, color: col });
      } else {
        G.mission.addPing(r.x, r.y, r.z, '标记点', '#58e6ff', 10);
        if (G.bosco) G.bosco.command({ kind: 'light', x: r.x, y: r.y, z: r.z, nx: r.nx, ny: r.ny, nz: r.nz });
        if (G.squad) G.squad.command({ kind: 'light', x: r.x, y: r.y, z: r.z, nx: r.nx, ny: r.ny, nz: r.nz });
        if (G.coop) G.coop.sendEvent('ping', { x: r.x, y: r.y, z: r.z, label: '标记点', color: '#58e6ff' });
      }
    }
  }

  // ---------- 瞄准辅助 ----------
  origin(out) {
    return this.G.camera.getWorldPosition(out);
  }

  muzzle(out, extraFwd = 0) {
    const ads = this.G.player.ads || 0;
    out.set(0.11 * (1 - ads * 0.85), -0.095 * (1 - ads * 0.4), -0.52 - extraFwd);
    return this.G.camera.localToWorld(out);
  }

  ejectCasing(color = 0xe8c45a) {
    const G = this.G;
    const p = G.player;
    _v.set(0.18, -0.09, -0.34);
    G.camera.localToWorld(_v);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    G.fx.casing(_v.x, _v.y, _v.z, rx, 0, rz, color);
  }

  aim(spread, out) {
    this.G.player.forward(out);
    if (spread) {
      out.x += (Math.random() - 0.5) * 2 * spread;
      out.y += (Math.random() - 0.5) * 2 * spread;
      out.z += (Math.random() - 0.5) * 2 * spread;
      out.normalize();
    }
    return out;
  }

  castRay(ox, oy, oz, dx, dy, dz, range) {
    const r = this.ray;
    const w = this.G.world;
    const th = w.raycast(ox, oy, oz, dx, dy, dz, range);
    let best = th.hit ? th.dist : range;
    r.type = th.hit ? 'terrain' : null;
    r.enemy = null;
    r.weak = false;
    r.weakMul = 1;
    r.armor = 1;
    if (th.hit) {
      r.x = th.x; r.y = th.y; r.z = th.z;
      r.nx = th.nx; r.ny = th.ny; r.nz = th.nz;
      r.mat = th.mat;
    }
    const eh = this.G.enemies.raycast(ox, oy, oz, dx, dy, dz, best);
    if (eh) {
      r.type = 'enemy';
      r.enemy = eh.enemy;
      r.weak = eh.weak;
      r.weakMul = eh.weakMul || 1.8;
      r.armor = eh.armor;
      r.dist = eh.t;
      r.x = ox + dx * eh.t; r.y = oy + dy * eh.t; r.z = oz + dz * eh.t;
      r.nx = -dx; r.ny = -dy; r.nz = -dz;
    } else {
      r.dist = best;
      if (!th.hit) {
        r.x = ox + dx * range; r.y = oy + dy * range; r.z = oz + dz * range;
      }
    }
    return r;
  }

  falloff(def, dist) {
    if (!def.falloff) return 1;
    const [a, b] = def.falloff;
    if (dist <= a) return 1;
    if (dist >= b) return 0.38;
    return 1 - 0.62 * ((dist - a) / (b - a));
  }

  // 发射一发子弹（修复：乘上 def.dmg，支持弱点真实倍率，并可射击虫茧 / 群系灾害 / 战利品甲虫）
  bullet(w, dmgMul = 1, extra = {}) {
    const G = this.G;
    const def = w.def;
    const spread = def.spread * (extra.spreadMul || 1);
    this.origin(_o);
    this.aim(spread, _d);
    const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, def.range || 60);
    this.muzzle(_m);
    const baseDmg = (def.dmg || 10) * dmgMul;
    let killed = false;

    // 优先检测可交互实体（战利品甲虫 / 群系灾害）
    const propHit = G.mission.raycastProps(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, r.dist);
    if (propHit) {
      G.mission.damageProp(propHit, baseDmg);
      G.fx.tracer(_m.x, _m.y, _m.z, propHit.x, propHit.y, propHit.z, extra.color || 0xffe2a0, extra.width || 0.032, 0.06);
      G.hud.hitMarker(false, propHit.killed);
      return false;
    }

    if (r.type === 'enemy') {
      const e = r.enemy;
      const wMul = r.weak ? Math.max(r.weakMul || 1.8, def.weak || 1.5) + (extra.weakBonus || 0) : 1;
      const mul = wMul * this.falloff(def, r.dist);
      const res = e.damage(baseDmg * mul, {
        weak: r.weak, armor: r.armor, armorBreak: def.armorBreak || 1, type: 'bullet',
        x: r.x, y: r.y, z: r.z, dx: _d.x, dy: _d.y, dz: _d.z,
        knock: extra.knock || 0,
      });
      killed = !!(res && res.killed);
      if (!res || !res.deflected) {
        G.fx.burst(r.x, r.y, r.z, r.weak ? 7 : 4, e.ichor, { speed: 3.5, life: 0.34, size: 0.2, grav: 6, sharp: r.weak });
        G.hud.hitMarker(r.weak, killed);
      }
    } else if (r.type === 'terrain') {
      if (r.mat === MAT.COCOON) {
        G.mission.hitCocoon(r.x, r.y, r.z, baseDmg * 0.25);
        G.hud.hitMarker(false, false);
      } else {
        G.fx.burst(r.x, r.y, r.z, 3, 0xffd9a0, { speed: 4.2, life: 0.16, size: 0.09, grav: 9, sharp: true });
        G.fx.dust(r.x + r.nx * 0.1, r.y + r.ny * 0.1, r.z + r.nz * 0.1, 1, G.world.biome.rockC, 0.32, 0.75);
      }
    }
    G.fx.tracer(_m.x, _m.y, _m.z, r.x, r.y, r.z, extra.color || 0xffe2a0, extra.width || 0.032, 0.055);
    return killed;
  }

  muzzleFlash(color = 0xffc870, intensity = 24, size = 0.2) {
    const G = this.G;
    this.muzzle(_m, 0.1);
    G.fx.flash(_m.x, _m.y, _m.z, color, intensity, 9, 0.055);
    this.G.player.forward(_d);
    G.fx.cone(_m.x, _m.y, _m.z, _d.x, _d.y, _d.z, 3, color, { speed: 7, spread: 0.32, life: 0.06, size, grow: 0.25, sharp: true });
  }

  // ---------- 爆炸 ----------
  explode(x, y, z, radius, dmg, o = {}) {
    const G = this.G;
    const selfMul = o.selfMul === undefined ? 0.35 : o.selfMul;
    if (o.hurtEnemies !== false) {
      G.enemies.forEachInRadius(x, y, z, radius + 0.5, (e, dist) => {
        const k = clamp(1 - 0.65 * (dist / radius), 0, 1);
        const dx = e.pos.x - x, dy = e.pos.y + e.height * 0.5 - y, dz = e.pos.z - z;
        const l = Math.hypot(dx, dy, dz) || 1;
        const res = e.damage(dmg * k, { type: 'explosive', armorBreak: o.armorBreak || 2.8, x: e.pos.x, y: e.pos.y + e.height * 0.5, z: e.pos.z, dx: dx / l, dy: dy / l, dz: dz / l, knock: 7.5 * k });
        if (res && res.killed) G.hud.hitMarker(false, true);
      });
      G.mission.explodeProps(x, y, z, radius, dmg);
    }
    if (o.hurtPlayer !== false) {
      const p = G.player;
      const d = Math.hypot(p.pos.x - x, p.pos.y + 0.9 - y, p.pos.z - z);
      if (d < radius) p.damage(dmg * selfMul * clamp(1 - d / radius, 0, 1), _v.set(x, y, z), 'explosive');
    }
    if (o.digR) {
      const res = G.world.digSphere(x, y, z, o.digR, o.power || 3);
      if (!o.noScorch) G.world.scorchSphere(x, y, z, o.digR, o.scorchMat || MAT.SCORCH, o.scorchThick || 1.25);
      if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('dig', { x, y, z, r: o.digR, power: o.power || 3 });
      G.mission.onDig(res, x, y, z, o.digR);
      const sh = G.world.shatterFloatingOre(x, y, z, Math.ceil(o.digR) + 2);
      if (sh.total > 0) G.mission.onAutoShatter(sh);
    }
    const col = o.color || 0xff9a38;
    G.fx.burst(x, y, z, 24, col, { speed: 9, life: 0.46, size: 0.72, grav: 2, drag: 2.6, up: 2 });
    G.fx.burst(x, y, z, 16, 0xfff0c0, { speed: 15, life: 0.24, size: 0.34, grav: 1, drag: 3, sharp: true });
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * 6.28;
      G.fx.p(x, y + 0.3, z, Math.cos(a) * 3, 1 + Math.random() * 2, Math.sin(a) * 3, 1.25, 0.9, 2.4, 0x2b2f38, 0.44, -0.45, 1.7, false);
    }
    G.fx.flash(x, y, z, col, 150, radius * 3.2, 0.26);
    G.fx.ring(x, Math.max(y - 0.6, G.world.groundBelow(x, y + 0.5, z, 4) ?? y - 0.6), z, col, 0.5, radius, 0.35);
    G.fx.debris(x, y, z, o.digR ? 14 : 6, G.world.biome.rockB, 7, 1.25);
    G.fx.addShake(clamp(1.25 - Math.hypot(G.player.pos.x - x, G.player.pos.z - z) * 0.05, 0.1, 1.15));
    G.audio.play('explosion', { pos: { x, y, z }, ref: 12, vol: 1 });
  }

  // ---------- 投射物 ----------
  spawnProjectile(kind, pos, vel, o = {}) {
    const G = this.G;
    const mesh = new THREE.Mesh(G.projModels[kind] || G.projModels.grenade, kind === 'icespear' ? G.crystalMat : G.propMat);
    mesh.position.copy(pos);
    G.scene.add(mesh);
    const p = {
      kind, mesh, pos: mesh.position, vel: vel.clone(), gravity: o.gravity || 0, life: o.life || 6, radius: o.radius || 0.15,
      onHit: o.onHit || null, owner: o.owner || 'player', stuck: false, spin: o.spin || 0, trail: o.trail || null, t: 0,
      airburst: !!o.airburst, removed: false, bounces: o.bounces || 0, bounceRest: o.bounceRest ?? 0.46,
    };
    this.projectiles.push(p);
    return p;
  }

  updateProjectiles(dt) {
    const G = this.G;
    const w = G.world;
    const pl = G.player;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.removed) {
        G.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }
      p.t += dt;
      p.life -= dt;
      let hit = null;
      if (!p.stuck) {
        p.vel.y -= p.gravity * dt;
        const sp = p.vel.length();
        const steps = Math.max(1, Math.ceil((sp * dt) / 0.3));
        const sdt = dt / steps;
        for (let s = 0; s < steps && !hit; s++) {
          p.pos.addScaledVector(p.vel, sdt);
          if (p.owner === 'player') {
            const e = G.enemies.hitTest(p.pos.x, p.pos.y, p.pos.z, p.radius);
            if (e) hit = { type: 'enemy', enemy: e, x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: 0, ny: 1, nz: 0 };
          } else {
            if (!pl.dead && !pl.downed && Math.hypot(p.pos.x - pl.pos.x, p.pos.y - (pl.pos.y + 0.9), p.pos.z - pl.pos.z) < p.radius + 0.5) {
              hit = { type: 'player', x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: 0, ny: 1, nz: 0 };
            }
            for (const z of this.zones) {
              if (z.type === 'shield' && Math.hypot(p.pos.x - z.x, p.pos.y - z.y, p.pos.z - z.z) < z.r) {
                hit = { type: 'shield', x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: 0, ny: 1, nz: 0 };
                G.fx.burst(p.pos.x, p.pos.y, p.pos.z, 6, 0x7ddc6a, { speed: 3, life: 0.25, size: 0.16, sharp: true });
              }
            }
          }
          if (!hit && w.sample(p.pos.x, p.pos.y, p.pos.z) > 0) {
            const n = w.normal(p.pos.x, p.pos.y, p.pos.z, _v);
            hit = { type: 'terrain', x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: n.x, ny: n.y, nz: n.z, mat: w.matAt(p.pos.x - n.x * 0.4, p.pos.y - n.y * 0.4, p.pos.z - n.z * 0.4) };
          }
        }
        if (p.spin) {
          p.mesh.rotation.x += p.spin * dt;
          p.mesh.rotation.z += p.spin * 0.7 * dt;
        } else if (sp > 0.5) {
          _d.copy(p.vel).normalize();
          p.mesh.quaternion.setFromUnitVectors(_z, _d);
        }
        if (p.trail && Math.random() < dt * 55) {
          G.fx.p(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, p.trail.life, p.trail.size, p.trail.size * 0.15, p.trail.color, 0.85, 0, 1);
        }
      }
      let remove = p.life <= 0;
      if (hit && hit.type === 'terrain' && p.bounces > 0 && p.vel.lengthSq() > 4.8) {
        // 物理弹性反弹（照明弹撞岩壁叮当弹跳、滚落深坑！）
        p.bounces--;
        const vn = p.vel.x * hit.nx + p.vel.y * hit.ny + p.vel.z * hit.nz;
        const rest = p.bounceRest;
        p.vel.x = (p.vel.x - (1 + rest) * vn * hit.nx) * 0.78;
        p.vel.y = (p.vel.y - (1 + rest) * vn * hit.ny) * 0.78;
        p.vel.z = (p.vel.z - (1 + rest) * vn * hit.nz) * 0.78;
        p.pos.set(hit.x + hit.nx * 0.16, hit.y + hit.ny * 0.16, hit.z + hit.nz * 0.16);
        p.spin *= 0.72;
        if (p.kind === 'flare') {
          G.audio.play('flareBounce', { pos: hit, vol: 0.56, pitch: 0.92 + Math.random() * 0.25 });
          G.fx.burst(hit.x, hit.y, hit.z, 5, 0xffc070, { speed: 3.2, life: 0.24, size: 0.14, sharp: true });
        }
      } else if (hit && p.onHit) {
        const keep = p.onHit(p, hit);
        if (keep === 'stick') {
          p.stuck = true;
          p.vel.set(0, 0, 0);
        } else remove = true;
      } else if (hit) remove = true;
      if (remove) {
        G.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  // ---------- 照明弹 ----------
  addFlare(x, y, z, bright, life, radius, warm = false) {
    const G = this.G;
    const mesh = new THREE.Mesh(G.projModels.flare, G.propMat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 3, Math.random() * 6, Math.random() * 3);
    mesh.scale.setScalar(bright > 1.3 ? 1.55 : 1.0);
    G.scene.add(mesh);
    const col = warm ? 0xffcb80 : bright > 1.3 ? 0xd2ebff : 0xffb270;
    const src = {
      x, y: y + 0.25, z, color: new THREE.Color(col), intensity: 64 * bright, dist: radius,
      on: true, flicker: true, priority: -50,
      haloSize: bright > 1.3 ? 3.8 : 2.6, haloAlpha: bright > 1.3 ? 0.34 : 0.26,
    };
    G.fx.sources.push(src);
    this.flares.push({ mesh, src, life, max: life, base: src.intensity, col, seed: Math.random() * 20 });
    if (this.flares.length > 10) this.removeFlare(0);
  }

  removeFlare(i) {
    const f = this.flares[i];
    this.G.scene.remove(f.mesh);
    const k = this.G.fx.sources.indexOf(f.src);
    if (k >= 0) this.G.fx.sources.splice(k, 1);
    this.flares.splice(i, 1);
  }

  throwFlare() {
    const G = this.G;
    const p = G.player;
    if (p.flares <= 0 || p.dead || p.downed) {
      G.audio.play('empty');
      return;
    }
    p.flares--;
    this.origin(_o);
    this.aim(0, _d);
    _o.addScaledVector(_d, 0.5);
    _v.copy(_d).multiplyScalar(18);
    _v.y += 3.2;
    this.spawnProjectile('flare', _o, _v, {
      gravity: 13, life: 5, radius: 0.12, spin: 12, bounces: 2, bounceRest: 0.48,
      trail: { color: 0xffb870, size: 0.11, life: 0.18 },
      onHit: (pr, h) => {
        this.addFlare(h.x + h.nx * 0.15, h.y + h.ny * 0.15, h.z + h.nz * 0.15, 1.08, this.stats.flareLife, 15);
        G.audio.play('flare', { pos: h, vol: 0.78 });
        G.fx.burst(h.x, h.y, h.z, 10, 0xffc070, { speed: 4, life: 0.35, size: 0.24, sharp: true });
      },
    });
    G.audio.play('ui', { vol: 0.45, pitch: 0.65 });
  }

  // ---------- 手雷 ----------
  throwGrenade() {
    const G = this.G;
    const p = G.player;
    const def = this.grenadeDef;
    if (p.grenades <= 0 || p.dead || p.downed || p.carry) {
      G.audio.play('empty');
      return;
    }
    p.grenades--;
    this.origin(_o);
    this.aim(0, _d);
    _o.addScaledVector(_d, 0.5);
    _v.copy(_d).multiplyScalar(20);
    _v.y += 3.6;
    const kind = p.cls.grenade;
    this.spawnProjectile(kind === 'axe' ? 'axe' : kind, _o, _v, {
      gravity: 15, life: 6, radius: 0.22, spin: kind === 'axe' ? 18 : 6,
      trail: { color: kind === 'axe' ? 0xbfe8ff : 0xffb040, size: 0.14, life: 0.24 },
      onHit: (pr, h) => this.grenadeHit(kind, def, pr, h),
    });
    G.audio.play('jump', { vol: 0.9 });
  }

  grenadeHit(kind, def, pr, h) {
    const G = this.G;
    if (kind === 'axe') {
      if (h.type === 'enemy') {
        const res = h.enemy.damage(def.dmg, { type: 'melee', weak: true, x: h.x, y: h.y, z: h.z, dx: pr.vel.x, dy: pr.vel.y, dz: pr.vel.z, knock: 6 });
        G.hud.hitMarker(true, res && res.killed);
      }
      this.explode(h.x, h.y, h.z, def.radius, 70, { selfMul: 0.18, color: 0xbfe8ff });
    } else if (kind === 'cluster') {
      this.explode(h.x, h.y, h.z, def.radius, def.dmg, { digR: 1.6, power: 3 });
      for (let i = 0; i < def.bomblets; i++) {
        const a = (i / def.bomblets) * 6.28 + Math.random() * 0.5;
        _v.set(Math.cos(a) * (4.5 + Math.random() * 3.5), 5.2 + Math.random() * 2.8, Math.sin(a) * (4.5 + Math.random() * 3.5));
        this.spawnProjectile('bomblet', _o.set(h.x, h.y + 0.35, h.z), _v, {
          gravity: 16, life: 3, radius: 0.15,
          onHit: (p2, h2) => this.explode(h2.x, h2.y, h2.z, 3.3, 72, { digR: 1.0, power: 3 }),
        });
      }
    } else if (kind === 'lure') {
      this.addZone('lure', h.x + h.nx * 0.3, h.y + h.ny * 0.3 + 0.5, h.z + h.nz * 0.3, 1.2, def.lure, def);
      G.audio.play('deploy', { pos: h });
      return 'stick';
    } else if (kind === 'ifg') {
      this.addZone('ifg', h.x + h.nx * 0.3, h.y + h.ny * 0.3 + 0.4, h.z + h.nz * 0.3, def.radius, def.duration, def);
      G.audio.play('shieldUp', { pos: h });
      return 'stick';
    }
    return null;
  }

  // ---------- 区域效果（含六角/线框科技穹顶！） ----------
  addZone(type, x, y, z, r, life, def) {
    const G = this.G;
    const col = type === 'shield' ? 0x7ddc6a : type === 'ifg' ? 0xffe066 : 0x58e6ff;
    const geo = new THREE.IcosahedronGeometry(1, type === 'lure' ? 1 : 2);
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: type === 'lure' ? 0.32 : 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(type === 'lure' ? 0.55 : r);
    // 线框网格罩，视觉立刻像真正的科幻力场护盾！
    const wireGeo = new THREE.EdgesGeometry(geo);
    const wireMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: type === 'lure' ? 0.8 : 0.36, blending: THREE.AdditiveBlending, depthWrite: false });
    const wire = new THREE.LineSegments(wireGeo, wireMat);
    mesh.add(wire);
    G.scene.add(mesh);

    const src = { x, y: y + 0.5, z, color: new THREE.Color(col), intensity: type === 'lure' ? 42 : 34, dist: r * 2.2, on: true, flicker: type === 'lure', priority: -60 };
    G.fx.sources.push(src);
    this.zones.push({ type, x, y, z, r, life, max: life, mesh, wireMat, wireGeo, src, def });
    if (type === 'lure') this.lure = this.zones[this.zones.length - 1];
    G.fx.ring(x, y - 0.3, z, col, 0.3, type === 'lure' ? 3 : r, 0.4);
  }

  removeZone(i) {
    const z = this.zones[i];
    this.G.scene.remove(z.mesh);
    z.mesh.geometry.dispose();
    z.mesh.material.dispose();
    z.wireGeo.dispose();
    z.wireMat.dispose();
    const k = this.G.fx.sources.indexOf(z.src);
    if (k >= 0) this.G.fx.sources.splice(k, 1);
    if (this.lure === z) this.lure = null;
    this.zones.splice(i, 1);
  }

  updateZones(dt) {
    const G = this.G;
    const p = G.player;
    let inShield = false;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt;
      if (z.type === 'lure') {
        z.mesh.rotation.y += dt * 3.2;
        z.mesh.scale.setScalar(0.55 + Math.sin(z.life * 8) * 0.14);
        if (z.life <= 0) {
          this.explode(z.x, z.y, z.z, z.def.radius, z.def.dmg, { digR: 1.5, power: 3, color: 0x58e6ff });
          this.removeZone(i);
          continue;
        }
      } else {
        const fade = Math.min(1, z.life * 1.8) * (0.82 + 0.18 * Math.sin(z.life * 6));
        z.mesh.material.opacity = 0.08 * fade;
        z.wireMat.opacity = 0.38 * fade;
        z.mesh.rotation.y += dt * 0.32;
      }
      if (z.type === 'shield') {
        if (Math.hypot(p.pos.x - z.x, p.pos.y + 0.9 - z.y, p.pos.z - z.z) < z.r) inShield = true;
        G.enemies.forEachInRadius(z.x, z.y, z.z, z.r, (e) => {
          e.slowT = 0.25;
          e.slowMul = 0.4;
          e.damage(14 * dt, { type: 'electric', silent: true });
        });
      } else if (z.type === 'ifg') {
        G.enemies.forEachInRadius(z.x, z.y, z.z, z.r, (e) => {
          e.slowT = 0.25;
          e.slowMul = 0.28;
          e.vulnT = 0.25;
        });
      }
      if (z.life <= 0) this.removeZone(i);
    }
    G.mission.inShield = inShield;
  }

  // ---------- C4 炸药包（修复引爆后模型悬空残留 + 红色爆炸警戒圈！） ----------
  detonateSatchels() {
    if (!this.satchels.length) return;
    const def = WEAPONS.satchel;
    const r = def.radius * (1 + 0.15 * this.tier('satchel'));
    for (const s of this.satchels) {
      if (s.proj) s.proj.removed = true;
      if (s.ring) {
        this.G.scene.remove(s.ring);
        s.ring.geometry.dispose();
        s.ring.material.dispose();
      }
      this.explode(s.x, s.y, s.z, r, def.dmg, { digR: def.digR, power: 3, selfMul: 0.42 });
    }
    this.satchels.length = 0;
  }

  updateSatchels(dt) {
    for (let i = this.satchels.length - 1; i >= 0; i--) {
      const s = this.satchels[i];
      s.t += dt;
      if (s.ring) {
        s.ring.material.opacity = 0.16 + 0.12 * Math.sin(s.t * 10);
      }
      if (Math.random() < dt * 9) this.G.fx.p(s.x, s.y + 0.16, s.z, 0, 0.7, 0, 0.28, 0.22, 0.04, 0xff3a3a, 1, 0, 0, true, true);
      if (Math.floor(s.t * 2.5) !== Math.floor((s.t - dt) * 2.5)) this.G.audio.play('beep', { pos: s, vol: 0.42 });
    }
  }

  // ---------- 炮台 ----------
  deploySentry() {
    const G = this.G;
    const w = G.world;
    const max = 1 + this.tier('turret2');
    this.origin(_o);
    this.aim(0, _d);
    const h = w.raycast(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 4.8);
    let x, y, z;
    if (h.hit) {
      x = h.x + h.nx * 0.5; y = h.y + h.ny * 0.5; z = h.z + h.nz * 0.5;
      const gy = w.groundBelow(x, y + 0.5, z, 3);
      if (gy !== null) y = gy;
    } else {
      x = _o.x + _d.x * 3; z = _o.z + _d.z * 3;
      y = w.groundBelow(x, _o.y, z, 5);
      if (y === null) {
        G.hud.toast('无法在这里部署炮台');
        return;
      }
    }
    if (this.sentries.length >= max) this.recallSentry(0);
    this.deploySentryAt(x, y, z, G.player.yaw, 260 + 60 * this.tier('turretdmg'));
    if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('sentry', { x, y, z, yaw: G.player.yaw });
  }

  deploySentryAt(x, y, z, yaw = 0, maxAmmo = 240, maxTotal = 3) {
    const G = this.G;
    if (this.sentries.length >= maxTotal) this.recallSentry(0);
    const base = new THREE.Mesh(G.sentryModel.base, G.propMat);
    const head = new THREE.Mesh(G.sentryModel.head, G.propMat);
    base.position.set(x, y, z);
    head.position.set(x, y + 1.05, z);
    base.castShadow = base.receiveShadow = true;
    head.castShadow = head.receiveShadow = true;
    G.scene.add(base, head);
    this.sentries.push({ x, y: y + 1.05, z, baseY: y, base, head, yaw, cd: 0, target: null, scan: 0, ammo: maxAmmo, maxAmmo, pitch: 0 });
    G.audio.play('deploy', { pos: { x, y, z } });
    G.fx.dust(x, y + 0.2, z, 6, G.world.biome.rockC, 0.5);
  }

  recallSentry(i) {
    const s = this.sentries[i];
    if (!s) return;
    this.G.scene.remove(s.base, s.head);
    this.sentries.splice(i, 1);
    this.G.audio.play('ui', { vol: 0.6, pitch: 0.7 });
  }

  tryReloadSentry() {
    const p = this.G.player.pos;
    for (const s of this.sentries) {
      if (s.ammo < s.maxAmmo && Math.hypot(s.x - p.x, s.z - p.z) < 2.8 && Math.abs(s.baseY - p.y) < 2.5) {
        s.ammo = s.maxAmmo;
        this.G.audio.play('reload', { pos: s, vol: 0.85 });
        this.G.hud.pickup('炮台弹药已填满', '#4fc3ff');
        return true;
      }
    }
    return false;
  }

  updateSentries(dt) {
    const G = this.G;
    const w = G.world;
    for (const s of this.sentries) {
      s.cd -= dt;
      s.scan -= dt;
      if (s.scan <= 0) {
        s.scan = 0.16;
        s.target = G.enemies.nearestWithLos(s.x, s.y, s.z, 25, w);
      }
      const t = s.target;
      if (t && !t.dead && s.ammo > 0) {
        const tx = t.pos.x - s.x, ty = t.pos.y + t.height * 0.5 - s.y, tz = t.pos.z - s.z;
        const want = Math.atan2(tx, tz);
        let d = want - s.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        s.yaw += clamp(d, -7.5 * dt, 7.5 * dt);
        s.pitch = damp(s.pitch, Math.atan2(ty, Math.hypot(tx, tz)), 10, dt);
        if (Math.abs(d) < 0.22 && s.cd <= 0) {
          s.cd = 0.11;
          s.ammo--;
          const sp = 0.028;
          _d.set(tx + (Math.random() - 0.5) * sp * 18, ty + (Math.random() - 0.5) * sp * 18, tz + (Math.random() - 0.5) * sp * 18).normalize();
          const r = this.castRay(s.x, s.y, s.z, _d.x, _d.y, _d.z, 27);
          if (r.type === 'enemy') {
            const res = r.enemy.damage(8.5 * (1 + 0.3 * this.tier('turretdmg')) * (r.weak ? 1.5 : 1), { type: 'bullet', x: r.x, y: r.y, z: r.z, dx: _d.x, dy: _d.y, dz: _d.z });
            G.fx.burst(r.x, r.y, r.z, 3, r.enemy.ichor, { speed: 3, life: 0.28, size: 0.18, grav: 6 });
            if (res && res.killed) G.hud.hitMarker(r.weak, true);
          } else if (r.type === 'terrain') {
            G.fx.burst(r.x, r.y, r.z, 2, 0xffd9a0, { speed: 3, life: 0.14, size: 0.09, grav: 9, sharp: true });
          }
          G.fx.tracer(s.x + _d.x * 0.72, s.y + _d.y * 0.72, s.z + _d.z * 0.72, r.x, r.y, r.z, 0x9fe8ff, 0.028, 0.05);
          G.fx.flash(s.x + _d.x * 0.8, s.y, s.z + _d.z * 0.8, 0x9fe8ff, 14, 6, 0.05);
          G.audio.play('sentry', { pos: s, vol: 0.55 });
        }
      } else {
        s.yaw += dt * (s.ammo > 0 ? 0.65 : 0.12);
        s.pitch = damp(s.pitch, s.ammo > 0 ? 0 : -0.35, 5, dt);
      }
      s.head.rotation.order = 'YXZ';
      s.head.rotation.y = s.yaw;
      s.head.rotation.x = -s.pitch;
    }
  }

  // ---------- 滑索（修复左右键文案不一致 + 每条滑索扣 1 发弹药） ----------
  addAnchor(x, y, z) {
    const G = this.G;
    const mesh = new THREE.Mesh(G.projModels.zipanchor, G.propMat);
    mesh.position.set(x, y, z);
    G.scene.add(mesh);
    return { x, y, z, mesh };
  }

  makeZipline(a, b) {
    const G = this.G;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    const geo = new THREE.CylinderGeometry(0.036, 0.036, len, 5);
    const mat = new THREE.MeshBasicMaterial({ color: 0xb6ff8a });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    _d.set(dx / len, dy / len, dz / len);
    mesh.quaternion.setFromUnitVectors(_up, _d);
    G.scene.add(mesh);
    const line = { ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, len, dir: _d.clone(), mesh, a, b };
    this.ziplines.push(line);
    if (this.ziplines.length > 5) this.removeZipline(0);
    G.audio.play('platform', { pos: b });
    G.hud.toast('滑索架设完成！靠近按 E 搭乘');
    return line;
  }

  shootZipAnchor(w) {
    const G = this.G;
    if (w.ammo <= 0) {
      G.audio.play('empty');
      return;
    }
    this.origin(_o);
    this.aim(0, _d);
    this.muzzle(_m);
    _v.copy(_d).multiplyScalar(64);
    const ws = this;
    this.spawnProjectile('zipanchor', _m, _v, {
      gravity: 1.5, life: 2.5, radius: 0.15,
      onHit: (pr, h) => {
        const a = ws.addAnchor(h.x + h.nx * 0.12, h.y + h.ny * 0.12, h.z + h.nz * 0.12);
        if (ws.pendingAnchor) {
          const b0 = ws.pendingAnchor;
          const d = Math.hypot(a.x - b0.x, a.y - b0.y, a.z - b0.z);
          if (d < 3) {
            G.scene.remove(a.mesh);
            G.hud.toast('滑索距离过短（至少 3 米）');
          } else {
            ws.makeZipline(b0, a);
            if (G.coop && G.coop.connected && G.coop.room) {
              G.coop.sendEvent('zipline', { ax: b0.x, ay: b0.y, az: b0.z, bx: a.x, by: a.y, bz: a.z });
            }
            ws.pendingAnchor = null;
            w.ammo = Math.max(0, w.ammo - 1);
          }
        } else {
          ws.pendingAnchor = a;
          G.hud.toast('已钉入起点锚点 —— 左/右键射出终点，R 取消');
        }
        G.audio.play('pick', { pos: h, vol: 0.7 });
      },
    });
    G.audio.play('shotgun', { vol: 0.45, pitch: 1.55 });
    w.kickT = 0.75;
  }

  removeZipline(i) {
    const l = this.ziplines[i];
    this.G.scene.remove(l.mesh, l.a.mesh, l.b.mesh);
    l.mesh.geometry.dispose();
    l.mesh.material.dispose();
    this.ziplines.splice(i, 1);
  }

  tryRideZip() {
    const G = this.G;
    const p = G.player;
    if (p.zip || p.grapple) return false;
    let best = null, bd = 2.0;
    for (const l of this.ziplines) {
      const out = this._seg || (this._seg = {});
      const d = distToSegment(p.pos.x, p.pos.y + 1.2, p.pos.z, l.ax, l.ay, l.az, l.bx, l.by, l.bz, out);
      if (d < bd) {
        bd = d;
        best = { l, t: out.t };
      }
    }
    if (!best) return false;
    p.forward(_d);
    const dot = _d.x * best.l.dir.x + _d.y * best.l.dir.y + _d.z * best.l.dir.z;
    p.zip = { line: best.l, s: best.t * best.l.len, dir: dot >= 0 ? 1 : -1 };
    G.audio.play('zip');
    return true;
  }

  // ---------- 3D 声呐地形扫描（Tab） ----------
  scan() {
    const G = this.G;
    if (this.scanCd > 0) return;
    this.scanCd = 8.5;
    G.audio.play('scan');
    const p = G.player;
    G.fx.ring(p.pos.x, p.pos.y + 0.25, p.pos.z, 0x58e6ff, 1, 52, 1.35);
    G.triggerScanWave(p.pos.x, p.pos.y + 1.1, p.pos.z);
    G.world.markExplored(p.pos.x, p.pos.z, 38);
    G.mission.reveal(50, 10);
  }

  // ---------- 主更新 ----------
  update(dt) {
    const G = this.G;
    const inp = G.input;
    const p = G.player;
    const blocked = p.dead || p.downed || !!p.grabbedBy || G.mission.inPod || G.mission.over || G.mission.state === 'dropping';

    if (!blocked) {
      for (let i = 0; i < this.slots.length; i++) if (inp.hit('Digit' + (i + 1))) this.select(i);
      if (inp.mouse.wheel) this.select((this.cur + (inp.mouse.wheel > 0 ? 1 : -1) + this.slots.length) % this.slots.length);
      if (inp.hit('KeyQ')) this.select(this.last);
      if (inp.hit('KeyG')) this.throwGrenade();
      if (inp.hit('KeyF')) this.throwFlare();
      if (inp.hit('KeyR')) this.reload();
      if (inp.hit('Tab')) this.scan();
      if (inp.hit('KeyV')) this.salute();
      if (inp.hit('KeyT') || inp.mouse.pressed[1]) this.ping();
    }

    if (this.scanCd > 0) this.scanCd -= dt;
    if (this.pingCd > 0) this.pingCd -= dt;
    if (this.powerCd > 0) this.powerCd = Math.max(0, this.powerCd - dt);

    if (this.saluteT > 0) {
      this.saluteT -= dt;
      if (this.saluteT <= 0) {
        this.saluteT = 0;
        this.saluteMesh.visible = false;
        this.current.group.visible = true;
      }
    }

    this.switchT -= dt;
    this.raise = damp(this.raise, this.switchT > 0 ? 0 : 1, 16, dt);

    // 所有槽位后台冷却（修复护盾发生器切枪后冷却冻结 + 机枪/钻机后台散热！）
    for (const s of this.slots) {
      s.cd -= dt;
      s.altCd -= dt;
      if (s.shieldCd > 0) s.shieldCd = Math.max(0, s.shieldCd - dt);
      s.kickT = damp(s.kickT, 0, 13, dt);
      if (s !== this.current) {
        if (s.heat > 0) s.heat = Math.max(0, s.heat - dt * 2.4);
        if (s.over > 0) s.over = Math.max(0, s.over - dt);
        if (s.spin > 0) s.spin = Math.max(0, s.spin - dt * 1.5);
      }
      if (s.reloadT > 0) {
        s.reloadT -= dt;
        if (s.reloadT <= 0) this.finishReload(s);
      }
    }

    const w = this.current;
    if (w.id !== 'minigun') p.speedMul = 1;

    // 携带重物（虫卵 / 耀晶核）时：左键向前抛投，右键轻放！
    if (!blocked && p.carry && !p.grapple && !p.zip) {
      if (inp.mouse.pressed[0]) {
        G.mission.throwCarry();
      } else if (inp.mouse.pressed[2]) {
        G.mission.dropCarry();
      }
    }

    const canAct = this.switchT <= 0 && this.saluteT <= 0 && !blocked && !p.grapple && !p.zip && !p.carry;
    const fire = canAct && inp.mouse.down[0];
    const firePressed = canAct && inp.mouse.pressed[0];
    const alt = canAct && inp.mouse.down[2];
    const altPressed = canAct && inp.mouse.pressed[2];

    // 开镜插值（侦察兵步枪右键）
    const wantAds = canAct && w.id === 'rifle' && alt && w.reloadT <= 0 ? 1 : 0;
    p.ads = damp(p.ads, wantAds, 14, dt);

    // 动态准星扩散视觉值
    const hs = Math.hypot(p.vel.x, p.vel.z);
    const targetSpread = clamp(
      (w.def.spread || 0.02) * 160 * (1 - p.ads * 0.65) * (p.crouching ? 0.72 : 1) +
      (p.onGround ? hs * 0.45 : 8) +
      w.kickT * 10,
      2,
      28
    );
    this.spreadVis = damp(this.spreadVis, targetSpread, 14, dt);

    if (canAct && w.swing < 0) this.fire(w, fire, firePressed, alt, altPressed, dt);
    else if (!fire && !(w.id === 'minigun' && alt)) this.stopLoops(w);
    if (w.swing >= 0) this.updateSwing(w, dt);

    this.updateView(dt, w);
    this.updateProjectiles(dt);
    this.updateSatchels(dt);
    this.updateZones(dt);
    this.updateSentries(dt);
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      if (f.life < 4.0) {
        const frac = clamp(f.life / 4.0, 0, 1);
        const stutter = f.life < 2.6 && Math.sin(f.life * 34 + f.seed) * Math.sin(f.life * 17 + f.seed * 0.5) > 0.32 ? 0.16 : 1.0;
        f.src.intensity = f.base * (0.22 + 0.78 * frac) * stutter;
      } else {
        f.src.intensity = f.base;
      }
      if (Math.random() < dt * (f.life < 3.0 ? 12 : 7)) {
        G.fx.p(f.mesh.position.x, f.mesh.position.y, f.mesh.position.z, (Math.random() - 0.5) * 1.4, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 1.4, 0.42, 0.11, 0.02, f.col, 0.9, 2.5, 1, true, true);
      }
      if (f.life <= 0) this.removeFlare(i);
    }
  }

  // ---------- 十字镐挥击 & 重击（Power Attack） ----------
  updateSwing(w, dt) {
    const G = this.G;
    const isPow = w.swingPower;
    w.swing += dt / (isPow ? 0.42 : 0.31);
    if (!w.swingHit && w.swing > 0.4) {
      w.swingHit = true;
      this.origin(_o);
      this.aim(0, _d);
      const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, isPow ? 3.8 : 3.25);

      const propHit = G.mission.raycastProps(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, isPow ? 3.8 : 3.25);
      if (propHit) {
        G.mission.damageProp(propHit, isPow ? 120 : 42);
        G.audio.play('hit', { vol: 0.9 });
        G.hud.hitMarker(isPow, propHit.killed);
      }

      if (isPow) {
        // 十字镐重击：范围劈砍 + 强击退 + 双倍深挖破岩！
        const px = r.type ? r.x : _o.x + _d.x * 2.5;
        const py = r.type ? r.y : _o.y + _d.y * 2.5;
        const pz = r.type ? r.z : _o.z + _d.z * 2.5;
        const pDmg = 128 * this.stats.meleeMul * (this.stats.powerDmgMul || 1);
        G.enemies.forEachInRadius(px, py, pz, 3.1, (e) => {
          const res = e.damage(pDmg, { type: 'melee', weak: true, armorBreak: 3.2, x: e.pos.x, y: e.pos.y + e.height * 0.6, z: e.pos.z, dx: _d.x, dy: _d.y, dz: _d.z, knock: 12 });
          e.slowT = Math.max(e.slowT, 1.4);
          e.slowMul = Math.min(e.slowMul, 0.35);
          G.fx.burst(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z, 10, e.ichor, { speed: 5.5, life: 0.4, size: 0.25, grav: 7, sharp: true });
          G.hud.hitMarker(true, res && res.killed);
        });
        const rad = 2.25 * this.stats.digMul;
        const digX = px - (r.nx || 0) * 0.4, digY = py - (r.ny || 0) * 0.4, digZ = pz - (r.nz || 0) * 0.4;
        const res = G.world.digSphere(digX, digY, digZ, rad, 2 + (this.stats.digPowerBonus || 0));
        if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('dig', { x: digX, y: digY, z: digZ, r: rad, power: 2 });
        G.mission.onDig(res, px, py, pz, true);
        const sh = G.world.shatterFloatingOre(digX, digY, digZ, Math.ceil(rad) + 2);
        if (sh.total > 0) G.mission.onAutoShatter(sh);
        G.fx.ring(px, py, pz, 0xffe066, 0.4, 3.2, 0.3, false);
        G.fx.burst(px, py, pz, 16, 0xffe066, { speed: 7, life: 0.32, size: 0.2, grav: 6, sharp: true });
        G.fx.debris(px, py, pz, 12, G.world.biome.rockB, 6.2, 1.2);
        G.fx.flash(px, py, pz, 0xffd27a, 75, 11, 0.16);
        G.audio.play('powerAttack', { vol: 0.95 });
        G.fx.addShake(0.32);
        G.player.kick += 0.045;
      } else if (r.type === 'enemy') {
        const res = r.enemy.damage(42 * this.stats.meleeMul * (r.weak ? 1.8 : 1), { weak: r.weak, armor: r.armor, armorBreak: 2.2, type: 'melee', x: r.x, y: r.y, z: r.z, dx: _d.x, dy: _d.y, dz: _d.z, knock: 6.5 });
        G.fx.burst(r.x, r.y, r.z, 8, r.enemy.ichor, { speed: 4, life: 0.35, size: 0.22, grav: 6 });
        G.audio.play('hit', { vol: 1 });
        G.hud.hitMarker(r.weak, res && res.killed);
      } else if (r.type === 'terrain') {
        const rad = 1.3 * this.stats.digMul;
        const digX = r.x - r.nx * 0.35, digY = r.y - r.ny * 0.35, digZ = r.z - r.nz * 0.35;
        const res = G.world.digSphere(digX, digY, digZ, rad, 1 + (this.stats.digPowerBonus || 0));
        if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('dig', { x: digX, y: digY, z: digZ, r: rad, power: 1 });
        G.mission.onDig(res, r.x, r.y, r.z, true);
        const sh = G.world.shatterFloatingOre(digX, digY, digZ, 4);
        if (sh.total > 0) G.mission.onAutoShatter(sh);
        G.fx.debris(r.x + r.nx * 0.2, r.y + r.ny * 0.2, r.z + r.nz * 0.2, 7, G.world.biome.rockB, 4.5, 0.95);
        G.fx.dust(r.x + r.nx * 0.3, r.y + r.ny * 0.3, r.z + r.nz * 0.3, 4, G.world.biome.rockC, 0.6, 1.3);
        G.fx.burst(r.x + r.nx * 0.1, r.y + r.ny * 0.1, r.z + r.nz * 0.1, 4, 0xffe4a0, { speed: 4.5, life: 0.18, size: 0.1, grav: 9, sharp: true });
        G.audio.play('pick', { vol: 0.9 });
        G.audio.play('dig', { vol: 0.7 });
        G.fx.addShake(0.11);
        G.player.kick += 0.012;
      }
    }
    if (w.swing >= 1) {
      w.swing = -1;
      w.swingPower = false;
    }
  }

  fire(w, fire, firePressed, alt, altPressed, dt) {
    const G = this.G;
    const p = G.player;
    const def = w.def;
    const kind = def.kind;
    const world = G.world;
    const crouchMul = p.crouching ? 0.68 : 1;

    switch (kind) {
      case 'melee': {
        // 支持按住左键连续挥镐 + 右键重击！
        if (altPressed && this.powerCd <= 0 && w.swing < 0) {
          w.swing = 0;
          w.swingHit = false;
          w.swingPower = true;
          w.cd = 0.56;
          this.powerCd = this.powerMax;
          G.audio.play('jump', { vol: 0.85, pitch: 0.72 });
        } else if (fire && w.cd <= 0 && w.swing < 0) {
          w.swing = 0;
          w.swingHit = false;
          w.swingPower = false;
          w.cd = 0.4;
          G.audio.play('jump', { vol: 0.48, pitch: 1.3 });
        }
        break;
      }
      case 'hitscan': {
        if (w.reloadT > 0) break;
        // 工程师霰弹枪右键：双发收束重击
        if (w.id === 'shotgun' && altPressed && w.cd <= 0) {
          if (w.mag < 2) {
            if (w.ammo > 0) this.reload();
            else G.audio.play('empty');
            break;
          }
          w.mag -= 2;
          w.cd = 0.85;
          const dmgMul = (1 + 0.2 * this.tier('shotgun')) * 1.4;
          for (let i = 0; i < def.pellets + 4; i++) {
            this.bullet(w, dmgMul, { spreadMul: 0.42 * crouchMul, width: 0.036, color: 0x9fe8ff, knock: 2.2 });
          }
          this.ejectCasing(0xd9483b);
          this.muzzleFlash(0x9fe8ff, 44, 0.32);
          w.kickT = 1.35;
          p.kick += 0.068;
          G.audio.play('shotgun', { vol: 1.0, pitch: 0.78 });
          G.fx.addShake(0.28);
          if (w.mag <= 0 && w.ammo > 0) this.reload();
          break;
        }
        // 侦察兵双管霰弹枪右键：双管齐射 + 特制火药反向推进！
        if (w.id === 'boomstick' && altPressed && w.cd <= 0) {
          const shots = Math.min(2, w.mag);
          if (shots <= 0) {
            if (w.ammo > 0) this.reload();
            else G.audio.play('empty');
            break;
          }
          w.mag -= shots;
          w.cd = 0.55;
          const pellets = (def.pellets + 3 * this.tier('boomstick')) * shots;
          for (let i = 0; i < pellets; i++) {
            this.bullet(w, 1.08, { spreadMul: 1.18 * crouchMul, width: 0.032, knock: 1.8 });
          }
          // 空中/跳跃时反向推进（DRG 最爽的特制火药飞跃！）
          p.forward(_d);
          const boost = p.onGround ? 5.5 : 13.5;
          p.vel.x -= _d.x * boost;
          p.vel.z -= _d.z * boost;
          p.vel.y = Math.max(p.vel.y - _d.y * boost, p.onGround ? 1.5 : p.vel.y);
          if (-_d.y * boost > 3.5) p.onGround = false;
          this.ejectCasing(0xd9483b);
          this.ejectCasing(0xd9483b);
          this.muzzleFlash(0xffe080, 52, 0.36);
          w.kickT = 1.5;
          p.kick += 0.1;
          G.audio.play('shotgun', { vol: 1.0, pitch: 0.72 });
          G.fx.addShake(0.36);
          if (w.mag <= 0 && w.ammo > 0) this.reload();
          break;
        }
        if (fire && w.cd <= 0) {
          if (w.mag <= 0) {
            if (w.ammo > 0) this.reload();
            else if (firePressed) G.audio.play('empty');
            break;
          }
          w.mag--;
          w.cd = 60 / def.rpm;
          let dmgMul = 1;
          let pellets = def.pellets;
          let weakBonus = 0;
          let spreadMul = crouchMul;
          if (w.id === 'shotgun') dmgMul *= 1 + 0.2 * this.tier('shotgun');
          if (w.id === 'rifle') {
            dmgMul *= 1 + 0.18 * this.tier('rifle');
            weakBonus = 0.4 * this.tier('weak');
            if (p.ads > 0.3) spreadMul *= 0.28;
          }
          if (w.id === 'boomstick') pellets += 3 * this.tier('boomstick');
          if (!p.onGround) spreadMul *= 1.45;
          for (let i = 0; i < pellets; i++) {
            this.bullet(w, dmgMul, { weakBonus, spreadMul, width: w.id === 'rifle' ? 0.028 : 0.026 });
          }
          this.ejectCasing(w.id === 'rifle' ? 0xe8c45a : 0xd9483b);
          this.muzzleFlash(0xffc870, w.id === 'rifle' ? 18 : 34, w.id === 'rifle' ? 0.15 : 0.26);
          w.kickT = w.id === 'rifle' ? (p.ads > 0.3 ? 0.28 : 0.48) : 1.0;
          p.kick += w.id === 'rifle' ? (p.ads > 0.3 ? 0.007 : 0.011) : w.id === 'shotgun' ? 0.036 : 0.062;
          G.audio.play(w.id === 'rifle' ? 'rifle' : 'shotgun', { vol: 0.88 });
          G.fx.addShake(w.id === 'rifle' ? 0.032 : 0.16);
          if (w.mag <= 0 && w.ammo > 0) this.reload();
        }
        break;
      }
      case 'minigun': {
        const spinUp = def.spinUp * (1 - 0.3 * this.tier('spin'));
        const rpm = def.rpm * (1 + 0.12 * this.tier('spin'));
        const heatMax = (def.heatMax || 9) * (1 + 0.22 * this.tier('belt'));
        if (w.over > 0) {
          w.over -= dt;
          w.heat = Math.max(0, w.heat - dt * heatMax * 0.38);
          w.spin = Math.max(0, w.spin - dt * 1.4);
          if (Math.random() < dt * 18) this.muzzleSmoke();
          p.speedMul = 1;
          G.audio.stopLoop('wloop');
          break;
        }
        const wantSpin = (fire || alt) && w.ammo > 0;
        if (wantSpin) w.spin = Math.min(1, w.spin + dt / spinUp);
        else {
          w.spin = Math.max(0, w.spin - dt / 0.72);
          if (firePressed && w.ammo <= 0) G.audio.play('empty');
        }
        p.speedMul = 1 - 0.38 * w.spin;
        if (w.spin > 0.05) {
          const lp = G.audio.loop('wloop', { type: 'bandpass', f: 320 + w.spin * 880, q: 2, vol: 0 });
          if (lp) lp.set(0.09 * w.spin);
        } else G.audio.stopLoop('wloop');

        if (w.spin >= 0.96 && fire && w.ammo > 0) {
          w.heat += dt;
          if (w.heat >= heatMax) {
            w.over = 2.6;
            G.audio.play('vent', { vol: 0.9 });
            G.hud.toast('转管机枪过热！正在散热…');
            break;
          }
          w.acc += dt;
          const iv = 60 / rpm;
          let n = 0;
          while (w.acc >= iv && w.ammo > 0 && n < 4) {
            w.acc -= iv;
            w.ammo--;
            n++;
            this.bullet(w, 1, { width: 0.03, color: 0xffe9a0, spreadMul: crouchMul });
          }
          if (n > 0) {
            if (Math.random() < 0.65) this.ejectCasing(0xe8c45a);
            this.muzzleFlash(0xffd27a, 28, 0.22);
            w.kickT = 0.52;
            p.kick += 0.0055;
            G.audio.play('minigun', { vol: 0.8 });
            G.fx.addShake(0.042);
          }
        } else {
          w.heat = Math.max(0, w.heat - dt * heatMax * 0.32 * (1 + 0.15 * this.tier('belt')));
        }
        break;
      }
      case 'projectile': {
        if (w.reloadT > 0) break;
        // 工程师榴弹发射器右键：引爆空中榴弹（空爆）
        if (w.id === 'launcher' && altPressed) {
          let popped = false;
          for (const pr of this.projectiles) {
            if (pr.airburst && !pr.stuck && !pr.removed && pr.onHit) {
              pr.onHit(pr, { type: 'air', x: pr.pos.x, y: pr.pos.y, z: pr.pos.z, nx: 0, ny: 1, nz: 0 });
              pr.removed = true;
              popped = true;
            }
          }
          if (popped) G.audio.play('beep', { vol: 0.6, pitch: 1.5 });
          break;
        }
        // 枪手加农炮右键：高速平射穿甲弹
        const apShot = w.id === 'cannon' && altPressed && w.cd <= 0;
        if ((fire || apShot) && w.cd <= 0) {
          if (w.mag <= 0) {
            if (w.ammo > 0) this.reload();
            else if (firePressed || apShot) G.audio.play('empty');
            break;
          }
          w.mag--;
          w.cd = 60 / def.rpm;
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m, 0.12);
          const speed = apShot ? def.speed * 1.45 : def.speed;
          const grav = apShot ? 0.4 : def.gravity;
          _v.copy(_d).multiplyScalar(speed);
          const dmg = def.dmg * (w.id === 'cannon' ? 1 + 0.25 * this.tier('cannon') : 1) * (apShot ? 1.38 : 1);
          const rad = def.radius * (w.id === 'launcher' ? 1 + 0.2 * this.tier('launcher') : 1) * (apShot ? 0.65 : 1);
          const pk = w.id === 'cannon' ? 'rocket' : 'grenade';
          this.spawnProjectile(pk, _m, _v, {
            gravity: grav, life: 5, radius: 0.22, airburst: w.id === 'launcher',
            trail: { color: apShot ? 0x9fe8ff : w.id === 'cannon' ? 0xffa63a : 0xffd9a0, size: 0.18, life: 0.3 },
            onHit: (pr, h) => {
              if (h.mat === MAT.COCOON) G.mission.hitCocoon(h.x, h.y, h.z, 18);
              this.explode(h.x, h.y, h.z, rad, dmg, {
                digR: apShot ? 0.9 : w.id === 'cannon' ? 2.4 : 2.0,
                power: 3, selfMul: 0.28, color: apShot ? 0x9fe8ff : 0xff9a38,
              });
            },
          });
          this.muzzleFlash(apShot ? 0x9fe8ff : 0xffc870, 38, 0.28);
          w.kickT = 1.15;
          p.kick += 0.045;
          G.audio.play(w.id === 'cannon' ? 'cannon' : 'launcher', { vol: 0.9, pitch: apShot ? 1.25 : 1 });
          G.fx.addShake(0.14);
          if (w.mag <= 0 && w.ammo > 0) this.reload();
        }
        break;
      }
      case 'flame':
      case 'cryo': {
        const isFlame = kind === 'flame';
        // 右键副功能：凝固汽油团（火焰）/ 穿刺冰矛（急冻）
        if (altPressed && w.altCd <= 0) {
          const cost = 25;
          if (w.ammo < cost) {
            G.audio.play('empty');
            break;
          }
          w.ammo -= cost;
          w.altCd = 0.85;
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m, 0.16);
          if (isFlame) {
            const mul = 1 + 0.25 * this.tier('burn');
            _v.copy(_d).multiplyScalar(24);
            _v.y += 2.2;
            this.spawnProjectile('fire', _m, _v, {
              gravity: 14, life: 4, radius: 0.24,
              trail: { color: 0xff8a2a, size: 0.22, life: 0.28 },
              onHit: (pr, h) => {
                this.explode(h.x, h.y, h.z, 3.6, 58 * mul, { selfMul: 0.15, digR: 0, color: 0xff7a22 });
                for (let k = 0; k < 4; k++) {
                  const a = (k / 4) * 6.28;
                  G.enemies.addPlayerFlame(h.x + Math.cos(a) * 1.4, h.y, h.z + Math.sin(a) * 1.4, 2.2, 6.5, 28 * mul);
                }
              },
            });
            G.audio.play('launcher', { vol: 0.8, pitch: 0.85 });
          } else {
            const spearDmg = 135 * (1 + 0.35 * this.tier('cryo'));
            _v.copy(_d).multiplyScalar(58);
            this.spawnProjectile('icespear', _m, _v, {
              gravity: 1.2, life: 3, radius: 0.24,
              trail: { color: 0x9ef4ff, size: 0.18, life: 0.28 },
              onHit: (pr, h) => {
                if (h.type === 'enemy' && h.enemy) {
                  const res = h.enemy.damage(spearDmg, { type: 'icespear', weak: true, x: h.x, y: h.y, z: h.z, dx: _d.x, dy: _d.y, dz: _d.z, knock: 8 });
                  h.enemy.addFreeze(0.8);
                  G.hud.hitMarker(true, res && res.killed);
                } else if (h.mat === MAT.COCOON) {
                  G.mission.hitCocoon(h.x, h.y, h.z, 14);
                }
                G.fx.burst(h.x, h.y, h.z, 18, 0xbfe8ff, { speed: 7, life: 0.45, size: 0.24, grav: 7, sharp: true });
                G.fx.ring(h.x, h.y, h.z, 0x9ef4ff, 0.3, 2.6, 0.28, false);
                G.audio.play('freeze', { pos: h, vol: 0.9, pitch: 1.2 });
              },
            });
            G.audio.play('iceSpear', { vol: 0.9 });
          }
          w.kickT = 0.9;
          break;
        }

        if (fire && w.ammo > 0) {
          w.ammo = Math.max(0, w.ammo - dt * 32);
          w.acc += dt;
          const lp = G.audio.loop('wloop', { type: isFlame ? 'bandpass' : 'highpass', f: isFlame ? 520 : 4200, q: 0.6, vol: 0 });
          if (lp) lp.set(0.18);
          this.muzzle(_m, 0.24);
          this.flameSrc.on = true;
          this.flameSrc.x = _m.x + _d.x * 1.4;
          this.flameSrc.y = _m.y + _d.y * 1.4;
          this.flameSrc.z = _m.z + _d.z * 1.4;
          this.flameSrc.color.set(isFlame ? 0xff8c2e : 0x8de2ff);
          this.flameSrc.intensity = 42;
          this.aim(0, _d);
          while (w.acc >= 0.036) {
            w.acc -= 0.036;
            const mul = isFlame ? 1 + 0.25 * this.tier('burn') : 1;
            // 多层清晰火舌 / 冰晶射流（从喷嘴斜向射出，流束饱满且不糊屏）
            for (let i = 0; i < 8; i++) {
              const sp = (isFlame ? 21 : 19) * (0.45 + Math.random() * 0.62);
              const isCore = i < 2;
              const isSpark = i === 2;
              const spread = isCore ? 1.2 : isSpark ? 3.4 : 2.3;
              const jx = (Math.random() - 0.5) * spread, jy = (Math.random() - 0.5) * spread, jz = (Math.random() - 0.5) * spread;
              const col = isFlame
                ? isCore ? 0xfff0a0 : isSpark ? 0xffcc55 : Math.random() < 0.6 ? 0xeb6a1e : 0xb02e14
                : isCore ? 0xe8fbff : isSpark ? 0xffffff : Math.random() < 0.55 ? 0x7fd8f5 : 0x4ca8d6;
              G.fx.p(
                _m.x + _d.x * 0.25, _m.y + _d.y * 0.25, _m.z + _d.z * 0.25,
                _d.x * sp + jx, _d.y * sp + jy + (isFlame ? 0.65 : -0.15), _d.z * sp + jz,
                isSpark ? 0.58 : 0.42 + Math.random() * 0.18,
                isSpark ? 0.11 : isCore ? 0.14 : 0.2,
                isSpark ? 0.03 : isCore ? 0.36 : 0.72,
                col,
                isCore ? 0.68 : isSpark ? 0.92 : 0.64,
                isFlame ? -1.4 : 0.55,
                0.88,
                isCore || isSpark,
                isSpark || (!isFlame && Math.random() < 0.5)
              );
            }
            // 伴生热浪浓烟 / 寒雾（增强立体体积层次）
            G.fx.p(
              _m.x + _d.x * 1.15, _m.y + _d.y * 1.15, _m.z + _d.z * 1.15,
              _d.x * 11.5 + (Math.random() - 0.5) * 2.2, _d.y * 11.5 + (isFlame ? 1.8 : -0.5), _d.z * 11.5 + (Math.random() - 0.5) * 2.2,
              0.56, 0.24, 0.92,
              isFlame ? 0x261d1a : 0xb2e4f8, isFlame ? 0.28 : 0.22, isFlame ? -1.3 : 0.6, 2.6, false
            );
            // 在命中的岩壁 / 地面留下粘性火海！
            if (isFlame && Math.random() < 0.34) {
              const th = world.raycast(_m.x, _m.y, _m.z, _d.x, _d.y, _d.z, def.range * 0.92);
              if (th.hit) {
                if (th.mat === MAT.COCOON) G.mission.hitCocoon(th.x, th.y, th.z, 0.8);
                else if (th.ny > 0.35) G.enemies.addPlayerFlame(th.x, th.y, th.z, 1.55, 4.4, 22 * mul);
              }
            }
            // 伤害
            const range = def.range;
            const cosCone = Math.cos(def.cone + 0.08);
            G.enemies.forEachInRadius(_m.x + _d.x * range * 0.5, _m.y + _d.y * range * 0.5, _m.z + _d.z * range * 0.5, range * 0.62 + 2, (e) => {
              const ex = e.pos.x - _m.x, ey = e.pos.y + e.height * 0.55 - _m.y, ez = e.pos.z - _m.z;
              const dist = Math.hypot(ex, ey, ez);
              if (dist > range + e.radius) return;
              const dot = (ex * _d.x + ey * _d.y + ez * _d.z) / (dist || 1);
              if (dot < cosCone && dist > e.radius + 0.8) return;
              if (!world.los(_m.x, _m.y, _m.z, e.pos.x, e.pos.y + e.height * 0.55, e.pos.z)) return;
              if (isFlame) {
                const res = e.damage(def.dmg * 0.55 * mul, { type: 'fire', silent: true, x: e.pos.x, y: e.pos.y + e.height * 0.5, z: e.pos.z });
                if (!res || !res.thermal) {
                  e.burn = Math.max(e.burn, def.burnTime);
                  e.burnDps = Math.max(e.burnDps, def.burn * mul);
                }
                if (res && res.killed) G.hud.hitMarker(false, true);
              } else {
                const res = e.damage(def.dmg * 0.5, { type: 'cryo', silent: true, x: e.pos.x, y: e.pos.y + e.height * 0.5, z: e.pos.z });
                e.addFreeze(def.freeze * (1 + 0.35 * this.tier('cryo')));
                if (res && res.killed) G.hud.hitMarker(false, true);
              }
            });
            G.audio.play(isFlame ? 'flameTick' : 'cryoTick', { vol: 0.52 });
          }
        } else {
          G.audio.stopLoop('wloop');
          this.flameSrc.on = false;
          if (firePressed && w.ammo <= 0) G.audio.play('empty');
        }
        break;
      }
      case 'drill': {
        const maxHeat = def.heat * (1 + 0.25 * this.tier('drill'));
        if (w.over > 0) {
          w.over -= dt * (alt ? 1.55 : 1);
          w.heat = Math.max(0, w.heat - dt * maxHeat * (alt ? 0.62 : 0.4));
          if (Math.random() < dt * 20) this.muzzleSmoke();
          if (w.over <= 0) w.heat = 0;
          G.audio.stopLoop('wloop');
        } else if (alt && w.heat > 0.2) {
          // 右键高压散热排气
          w.heat = Math.max(0, w.heat - dt * maxHeat * 0.9);
          if (Math.random() < dt * 24) this.muzzleSmoke();
          if (altPressed) G.audio.play('vent', { vol: 0.7 });
          G.audio.stopLoop('wloop');
        } else if (fire) {
          w.heat += dt;
          if (w.heat >= maxHeat) {
            w.over = 2.2;
            G.audio.play('vent', { vol: 0.85 });
            G.hud.toast('钻机过热！按右键可加速散热');
          }
          const lp = G.audio.loop('wloop', { type: 'bandpass', f: 900 + w.heat * 60, q: 1.2, vol: 0 });
          if (lp) lp.set(0.2);
          this.origin(_o);
          this.aim(0, _d);
          const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, def.range);
          w.digAcc += dt;
          if (r.type === 'terrain' && w.digAcc >= 0.045) {
            w.digAcc = 0;
            const rad = def.digR * (1 + 0.2 * this.tier('drill')) * this.stats.digMul;
            const digX = r.x - r.nx * 0.7, digY = r.y - r.ny * 0.7, digZ = r.z - r.nz * 0.7;
            const res = world.digSphere(digX, digY, digZ, rad, 3);
            if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('dig', { x: digX, y: digY, z: digZ, r: rad, power: 3 });
            G.mission.onDig(res, r.x, r.y, r.z, false);
            const sh = world.shatterFloatingOre(digX, digY, digZ, 4);
            if (sh.total > 0) G.mission.onAutoShatter(sh);
            G.fx.debris(r.x + r.nx * 0.2, r.y + r.ny * 0.2, r.z + r.nz * 0.2, 4, G.world.biome.rockB, 5, 0.88);
            G.fx.dust(r.x + r.nx * 0.3, r.y + r.ny * 0.3, r.z + r.nz * 0.3, 2, G.world.biome.rockC, 0.55, 1.5);
            G.fx.burst(r.x, r.y, r.z, 2, 0xffd27a, { speed: 5, life: 0.14, size: 0.1, grav: 9, sharp: true });
            G.fx.addShake(0.045);
            G.audio.play('drill', { vol: 0.48 });
          }
          if (r.type === 'enemy') {
            const res = r.enemy.damage(def.dps * dt, { type: 'melee', armorBreak: 2.5, silent: true, dx: _d.x, dy: _d.y, dz: _d.z });
            if (Math.random() < dt * 20) G.fx.burst(r.x, r.y, r.z, 3, r.enemy.ichor, { speed: 4, life: 0.28, size: 0.2, grav: 6 });
            if (res && res.killed) G.hud.hitMarker(false, true);
          }
          w.kickT = 0.25 + Math.random() * 0.15;
        } else {
          w.heat = Math.max(0, w.heat - dt * maxHeat * 0.38);
          G.audio.stopLoop('wloop');
        }
        break;
      }
      case 'satchel': {
        if (firePressed && w.ammo > 0) {
          w.ammo--;
          this.origin(_o);
          this.aim(0, _d);
          _o.addScaledVector(_d, 0.5);
          _v.copy(_d).multiplyScalar(17);
          _v.y += 3;
          const blastR = def.radius * (1 + 0.15 * this.tier('satchel'));
          this.spawnProjectile('satchel', _o, _v, {
            gravity: 17, life: 120, radius: 0.2, spin: 5,
            onHit: (pr, h) => {
              const sx = h.x + h.nx * 0.12, sy = h.y + h.ny * 0.12, sz = h.z + h.nz * 0.12;
              // 红色半透明爆炸范围警戒球
              const rGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(blastR, 1));
              const rMat = new THREE.LineBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });
              const ring = new THREE.LineSegments(rGeo, rMat);
              ring.position.set(sx, sy, sz);
              G.scene.add(ring);
              this.satchels.push({ x: sx, y: sy, z: sz, t: 0, proj: pr, ring });
              G.audio.play('pick', { pos: { x: sx, y: sy, z: sz }, vol: 0.65 });
              G.hud.toast('C4 已就位 —— 右键远程引爆');
              return 'stick';
            },
          });
          G.audio.play('jump', { vol: 0.9 });
        } else if (firePressed) G.audio.play('empty');
        if (altPressed) this.detonateSatchels();
        break;
      }
      case 'sentry': {
        if (firePressed) this.deploySentry();
        if (altPressed && this.sentries.length) this.recallSentry(this.sentries.length - 1);
        break;
      }
      case 'platform': {
        if (altPressed && w.ammo > 0) {
          // 右键：脚下紧急铺设塑钢缓冲平台
          w.ammo--;
          const cx = p.pos.x, cy = p.pos.y - 0.65, cz = p.pos.z;
          world.addPlatform(cx, cy, cz, def.radius, 0.52);
          if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('platform', { x: cx, y: cy, z: cz, r: def.radius });
          G.audio.play('platform', { pos: p.pos });
          G.fx.ring(cx, cy + 0.4, cz, 0xffe066, 0.4, def.radius, 0.3);
          w.kickT = 0.6;
        } else if (firePressed && w.ammo > 0) {
          w.ammo--;
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m);
          _v.copy(_d).multiplyScalar(def.speed);
          this.spawnProjectile('platform', _m, _v, {
            gravity: def.gravity, life: 4, radius: 0.15,
            trail: { color: 0xffe066, size: 0.18, life: 0.22 },
            onHit: (pr, h) => {
              const n = h.nx !== undefined ? h : { nx: 0, ny: 1, nz: 0 };
              const rad = def.radius;
              const cx = h.x + n.nx * rad * 0.52, cy = h.y + n.ny * 0.18, cz = h.z + n.nz * rad * 0.52;
              world.addPlatform(cx, cy, cz, rad, 0.52);
              if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('platform', { x: cx, y: cy, z: cz, r: rad });
              G.audio.play('platform', { pos: h });
              G.fx.burst(cx, cy, cz, 12, 0xffe066, { speed: 4, life: 0.38, size: 0.26 });
              G.fx.ring(cx, cy, cz, 0xffe066, 0.4, rad, 0.3);
            },
          });
          G.audio.play('launcher', { vol: 0.68, pitch: 1.4 });
          w.kickT = 0.78;
        } else if (firePressed || altPressed) G.audio.play('empty');
        break;
      }
      case 'shield': {
        const canDrop = w.ammo > 0 && w.shieldCd <= 0;
        if (altPressed && canDrop) {
          w.ammo--;
          w.shieldCd = def.cooldown;
          const rad = def.radius * (1 + 0.12 * this.tier('shield'));
          const dur = def.duration + 3 * this.tier('shield');
          this.addZone('shield', p.pos.x, p.pos.y + 0.6, p.pos.z, rad, dur, def);
          if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('shield', { x: p.pos.x, y: p.pos.y + 0.6, z: p.pos.z, r: rad, life: dur });
          G.audio.play('shieldUp', { pos: p.pos, vol: 1 });
        } else if (firePressed && canDrop) {
          w.ammo--;
          w.shieldCd = def.cooldown;
          this.origin(_o);
          this.aim(0, _d);
          _o.addScaledVector(_d, 0.5);
          _v.copy(_d).multiplyScalar(16);
          _v.y += 2.5;
          const rad = def.radius * (1 + 0.12 * this.tier('shield'));
          const dur = def.duration + 3 * this.tier('shield');
          this.spawnProjectile('shield', _o, _v, {
            gravity: 12, life: 5, radius: 0.2,
            onHit: (pr, h) => {
              this.addZone('shield', h.x, h.y + 0.7, h.z, rad, dur, def);
              if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('shield', { x: h.x, y: h.y + 0.7, z: h.z, r: rad, life: dur });
              G.audio.play('shieldUp', { pos: h, vol: 1 });
            },
          });
          G.audio.play('jump', { vol: 0.9 });
        } else if (firePressed || altPressed) G.audio.play('empty');
        break;
      }
      case 'zipline': {
        if (firePressed) {
          this.shootZipAnchor(w);
        } else if (altPressed) {
          if (this.pendingAnchor) {
            this.origin(_o);
            this.aim(0, _d);
            const th = world.raycast(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 55);
            if (th.hit && Math.hypot(th.x - this.pendingAnchor.x, th.y - this.pendingAnchor.y, th.z - this.pendingAnchor.z) >= 3) {
              this.shootZipAnchor(w);
            } else {
              G.scene.remove(this.pendingAnchor.mesh);
              this.pendingAnchor = null;
              G.hud.toast('已取消滑索锚点');
            }
          }
        }
        break;
      }
      case 'grapple': {
        if (firePressed) {
          if (p.grappleCd > 0) {
            G.audio.play('empty');
            break;
          }
          this.origin(_o);
          this.aim(0, _d);
          const h = world.raycast(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, def.range);
          if (!h.hit) {
            G.audio.play('empty');
            G.hud.toast('抓钩超出射程（38m）');
            break;
          }
          p.grappleCd = def.cooldown * (1 - 0.25 * this.tier('grapple'));
          p.startGrapple(h.x - _d.x * 0.4, h.y - _d.y * 0.4, h.z - _d.z * 0.4);
          G.fx.burst(h.x, h.y, h.z, 6, 0xffe9a0, { speed: 3, life: 0.28, size: 0.18, sharp: true });
        }
        break;
      }
      case 'flaregun': {
        if (firePressed || altPressed) {
          const warm = !!altPressed;
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m);
          _v.copy(_d).multiplyScalar(38);
          _v.y += 1.6;
          const bright = (warm ? 1.5 : 1.75) + 0.3 * this.tier('flaregun');
          const life = (warm ? 28 : 24) + 6 * this.tier('flaregun');
          const col = warm ? 0xffd28a : 0xd2ebff;
          this.spawnProjectile('flare', _m, _v, {
            gravity: 6.5, life: 5, radius: 0.12,
            trail: { color: col, size: 0.22, life: 0.35 },
            onHit: (pr, h) => {
              this.addFlare(h.x + h.nx * 0.16, h.y + h.ny * 0.16, h.z + h.nz * 0.16, bright, life, warm ? 26 : 22, warm);
              G.audio.play('flare', { pos: h });
              G.fx.burst(h.x, h.y, h.z, 14, col, { speed: 5, life: 0.45, size: 0.28, sharp: true });
            },
          });
          this.muzzleFlash(col, 38, 0.26);
          w.kickT = 0.85;
          G.audio.play('launcher', { vol: 0.68, pitch: warm ? 1.35 : 1.65 });
        }
        break;
      }
    }
  }

  muzzleSmoke() {
    const G = this.G;
    this.muzzle(_m, 0.1);
    G.fx.p(_m.x, _m.y, _m.z, (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 0.5, 0.75, 0.15, 0.55, 0x626875, 0.34, -0.45, 1.2, false);
  }

  updateView(dt, w) {
    const G = this.G;
    const inp = G.input;
    const p = G.player;

    // 敬礼十字镐高举动画
    if (this.saluteT > 0) {
      const k = 1 - this.saluteT / 1.05;
      const lift = Math.sin(clamp(k * 1.15, 0, 1) * Math.PI);
      const thrust = k > 0.2 && k < 0.75 ? Math.sin(((k - 0.2) / 0.55) * Math.PI * 2) * 0.08 : 0;
      this.saluteMesh.position.set(-0.22 * lift, 0.22 * lift + thrust, -0.1 * lift);
      this.saluteMesh.rotation.set(0.45 * lift, -0.35 * lift, 0.22 * lift);
      this.root.visible = !p.dead && !p.downed && !G.mission.inPod && !G.mission.over;
      return;
    }

    const g = w.group;
    this.swayX = damp(this.swayX, clamp(-inp.mouse.dx * 0.0009, -0.055, 0.055), 9, dt);
    this.swayY = damp(this.swayY, clamp(inp.mouse.dy * 0.0009, -0.045, 0.045), 9, dt);
    const ads = p.ads || 0;
    let px = (this.swayX * 0.5 + Math.cos(p.bob) * 0.012 * p.bobAmp) * (1 - ads * 0.75) - ads * 0.355;
    let py = (-this.swayY * 0.4 - Math.abs(Math.sin(p.bob)) * 0.014 * p.bobAmp) * (1 - ads * 0.75) - (1 - this.raise) * 0.36 + ads * 0.14;
    let pz = w.kickT * (ads > 0.3 ? 0.045 : 0.09) + ads * 0.08;
    let rx = -(1 - this.raise) * 0.7 + w.kickT * (ads > 0.3 ? 0.07 : 0.2) - this.swayY * 0.55 * (1 - ads * 0.6);
    let ry = this.swayX * 0.85 * (1 - ads * 0.6);
    let rz = 0;

    // 换弹倾斜动画
    if (w.reloadT > 0 && w.def.reload) {
      const rf = Math.sin((1 - w.reloadT / w.def.reload) * Math.PI);
      py -= rf * 0.18;
      rx -= rf * 0.42;
      rz += rf * 0.35;
    }

    if (w.swing >= 0) {
      const s = w.swing;
      const amp = w.swingPower ? 1.35 : 1.0;
      if (s < 0.35) rx += (s / 0.35) * 0.78 * amp;
      else if (s < 0.62) rx += (0.78 - ((s - 0.35) / 0.27) * 1.82) * amp;
      else rx += -1.04 * amp * (1 - (s - 0.62) / 0.38);
      pz -= Math.sin(Math.min(1, s * 1.6) * Math.PI) * 0.16 * amp;
      px -= Math.sin(s * Math.PI) * 0.07 * amp;
    }
    if (w.id === 'drills') {
      const spinning = inp.mouse.down[0] && w.over <= 0 && !p.carry && this.switchT <= 0;
      const drSp = spinning ? 26 : 1.6;
      if (w.spinL) w.spinL.rotation.z += drSp * dt;
      if (w.spinR) w.spinR.rotation.z -= drSp * dt;
      if (spinning) {
        rx += (Math.random() - 0.5) * 0.045;
        rz += (Math.random() - 0.5) * 0.045;
      }
    }
    if (w.id === 'minigun') {
      rz += (1 - w.spin) * 0.22;
      py -= 0.02;
      if (w.spinMesh) w.spinMesh.rotation.z += w.spin * 36 * dt;
    }
    if (p.carry) py -= 0.55;
    g.position.set(px, py, pz);
    g.rotation.set(rx, ry, rz);
    this.root.visible = !p.dead && !p.downed && !G.mission.inPod && !G.mission.over;
  }

  hud() {
    const w = this.current;
    const def = w.def;
    let main = '';
    let sub = def.alt || '';
    let heatFrac = -1;
    let over = false;
    if (def.kind === 'melee') {
      main = '∞';
      sub = this.powerCd > 0 ? `重击冷却 ${this.powerCd.toFixed(1)}s` : '右键：重击就绪';
    } else if (def.ammo === -1) {
      main = '∞';
    } else if (def.kind === 'minigun') {
      main = `${Math.max(0, Math.ceil(w.ammo))}`;
      const hm = (def.heatMax || 9) * (1 + 0.22 * this.tier('belt'));
      heatFrac = clamp(w.heat / hm, 0, 1);
      over = w.over > 0;
      sub = over ? '过热散热中…' : `枪管热量 ${Math.round(heatFrac * 100)}% · 右键预热`;
    } else if (def.mag) {
      main = `${Math.max(0, Math.ceil(w.mag))} / ${Math.max(0, Math.ceil(w.ammo))}`;
      if (w.reloadT > 0) sub = '换弹中…';
    } else if (def.ammo) {
      main = `${Math.max(0, Math.ceil(w.ammo))}`;
    } else {
      main = '—';
    }
    if (w.id === 'drills') {
      const hm = def.heat * (1 + 0.25 * this.tier('drill'));
      heatFrac = clamp(w.heat / hm, 0, 1);
      over = w.over > 0;
      sub = over ? '过热 · 右键加速散热' : `热量 ${Math.round(heatFrac * 100)}% · 右键散热`;
    }
    if (w.id === 'grapple') sub = this.G.player.grappleCd > 0 ? `冷却 ${this.G.player.grappleCd.toFixed(1)}s` : '就绪 · 空格可提前松钩';
    if (w.id === 'shieldgen') sub = w.shieldCd > 0 ? `冷却 ${w.shieldCd.toFixed(0)}s` : '就绪 · 右键脚下展开';
    if (w.id === 'sentry') {
      const totalAmmo = this.sentries.reduce((a, s) => a + s.ammo, 0);
      sub = `已部署 ${this.sentries.length}/${1 + this.tier('turret2')}` + (this.sentries.length ? ` · 弹药 ${totalAmmo}` : '');
    }
    if (w.id === 'zipline') sub = this.pendingAnchor ? '已钉起点 · 左/右键连终点' : `滑索 ${this.ziplines.length} · 剩余 ${w.ammo}`;
    if (w.id === 'satchel') sub = this.satchels.length ? `已安放 ${this.satchels.length} · 右键引爆！` : '左键投掷 · 右键引爆';
    return {
      id: w.id, name: def.name, icon: def.icon, main, sub, heatFrac, over,
      reloading: w.reloadT > 0, reloadFrac: w.reloadT > 0 ? 1 - w.reloadT / def.reload : 0,
      powerFrac: clamp(1 - this.powerCd / this.powerMax, 0, 1), powerReady: this.powerCd <= 0,
    };
  }

  dispose() {
    const G = this.G;
    G.camera.remove(this.root);
    for (const p of this.projectiles) G.scene.remove(p.mesh);
    for (const s of this.satchels) {
      if (s.ring) {
        G.scene.remove(s.ring);
        s.ring.geometry.dispose();
        s.ring.material.dispose();
      }
    }
    this.satchels.length = 0;
    for (let i = this.flares.length - 1; i >= 0; i--) this.removeFlare(i);
    for (let i = this.zones.length - 1; i >= 0; i--) this.removeZone(i);
    for (const s of this.sentries) G.scene.remove(s.base, s.head);
    for (let i = this.ziplines.length - 1; i >= 0; i--) this.removeZipline(i);
    if (this.pendingAnchor) G.scene.remove(this.pendingAnchor.mesh);
    const k = G.fx.sources.indexOf(this.flameSrc);
    if (k >= 0) G.fx.sources.splice(k, 1);
    G.audio.stopLoop('wloop');
    this.projectiles.length = 0;
  }
}
