// 敌人系统：10 种异虫 + 三阶段破甲无畏巨虫、寻路、打洞出土、状态效果、粘性火海、图鉴解锁
import * as THREE from 'three';
import { ENEMIES } from './data.js';
import { buildEnemyModels } from './models.js';
import { raySphere, damp, clamp, angleDiff } from './util.js';

const _m = new THREE.Matrix4();
const _mA = new THREE.Matrix4();
const _mB = new THREE.Matrix4();
const _t1 = new THREE.Matrix4();
const _t2 = new THREE.Matrix4();
const _t3 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _np = { x: 0, y: 0, z: 0 };
const _g = { x: 0, y: 0, z: 0 };

const CAP = {
  swarmer: 110, grunt: 72, slasher: 42, exploder: 40, spitter: 30,
  webspitter: 30, warden: 12, praetorian: 14, mactera: 32, dreadnought: 4,
};
const ICHOR = {
  swarmer: 0xd8a04a, grunt: 0xb8e04a, slasher: 0xe05a4a, exploder: 0xff9a2a, spitter: 0x9dff4a,
  webspitter: 0xc870ff, warden: 0xff6ad5, praetorian: 0xd8ff5a, mactera: 0x7ab8ff, dreadnought: 0xffa030,
};

export class EnemySystem {
  constructor(G) {
    this.G = G;
    this.list = [];
    this.models = buildEnemyModels();
    this.meshes = {};
    for (const type in this.models) {
      const md = this.models[type];
      const cap = CAP[type] || 20;
      const mk = (geo) => {
        const im = new THREE.InstancedMesh(geo, G.enemyMat, cap);
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
        im.castShadow = true;
        im.receiveShadow = true;
        im.frustumCulled = false;
        im.count = 0;
        G.scene.add(im);
        return im;
      };
      this.meshes[type] = { body: mk(md.body), legsA: mk(md.legsA), legsB: mk(md.legsB) };
    }
    this.pending = [];
    this.patches = []; // 敌方火焰地面
    this.playerPatches = []; // 玩家粘性火海（钻机手火焰喷射器）
    this.flowT = 0;
    this.aim = null;
    this.aimT = 0;
    this.seenT = 0;
    this.boss = null;
    this.alive = 0;
    this.mutator = 'none';
    this.killStreak = 0;
    this.streakT = 0;
  }

  setHazard(h, mutator = 'none') {
    this.hazard = h;
    this.mutator = mutator;
  }

  markSeen(type) {
    const seen = this.G.save.seen;
    if (!seen[type]) {
      seen[type] = true;
      this.G.hud.pickup(`图鉴解锁：${ENEMIES[type]?.name || type}`, '#ffb347');
    }
  }

  addPlayerFlame(x, y, z, r = 1.6, life = 4.2, dps = 22) {
    // 合并邻近火滩，控制总量
    for (const p of this.playerPatches) {
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < 1.3 * 1.3 && Math.abs(p.y - y) < 1.5) {
        p.life = Math.max(p.life, life);
        p.r = Math.max(p.r, r);
        p.dps = Math.max(p.dps, dps);
        return;
      }
    }
    if (this.playerPatches.length >= 22) this.playerPatches.shift();
    this.playerPatches.push({ x, y, z, r, life, tick: 0.12, dps });
  }

  clear() {
    this.list.length = 0;
    this.pending.length = 0;
    this.patches.length = 0;
    this.playerPatches.length = 0;
    this.boss = null;
    for (const t in this.meshes) {
      const m = this.meshes[t];
      m.body.count = m.legsA.count = m.legsB.count = 0;
    }
  }

  // ---------- 生成 ----------
  spawn(type, x, y, z, o = {}) {
    const def = ENEMIES[type];
    if (!def) return null;
    const md = this.models[type];
    const hz = this.hazard;
    const G = this.G;
    const cap = CAP[type] || 20;
    let curCnt = 0;
    for (const it of this.list) if (!it.dead && it.type === type) curCnt++;
    if (curCnt >= cap) return null;

    const elite = !!o.elite;
    const lethalMul = this.mutator === 'lethal' ? 1.3 : 1;
    const e = {
      type, def, model: md, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw: Math.random() * 6.28,
      maxHp: def.hp * hz.hp * (elite ? 2.4 : 1) * (o.hpMul || 1),
      speed: def.speed * hz.speed * (0.92 + Math.random() * 0.16) * (elite ? 1.12 : 1),
      dmgMul: hz.dmg * lethalMul * (elite ? 1.45 : 1),
      radius: def.radius * (elite ? 1.22 : 1),
      height: def.height * (elite ? 1.22 : 1),
      scale: md.scale * (elite ? 1.22 : 1),
      state: o.state || 'spawn', stateT: 0, cd: 0.4 + Math.random() * 0.6, phase: Math.random() * 6,
      flash: 0, burn: 0, burnDps: 0, freeze: 0, frozen: 0, slowT: 0, slowMul: 1, vulnT: 0, buffedT: 0,
      auraT: 0.5, elite, dead: false, ichor: ICHOR[type], node: -1, nodeT: Math.random() * 0.3,
      stuckT: 0, noPathT: 0, lastX: x, lastZ: z, progT: 0,
      fuse: 0, orbit: Math.random() * 6.28, orbitDir: Math.random() < 0.5 ? 1 : -1, burst: 0,
      sprayCd: 2, chargeCd: 4 + Math.random() * 3, charge: null,
      boss: !!def.boss, weakMul: 1, armorOff: 0, atkDur: 0.34, spawnY: y, hitT: 99, name: def.name,
      shell: 0, maxShell: 0, phaseNum: 1, shellRegenT: 0, doubleSlam: false, dmgNumAcc: 0, dmgNumT: 0,
    };
    e.hp = e.maxHp;
    e.damage = (amount, info) => this.damageEnemy(e, amount, info);
    e.addFreeze = (amt) => this.addFreeze(e, amt);
    if (def.boss) {
      this.boss = e;
      e.state = 'chase';
      e.atkCd = 3;
      e.slamCd = 6;
      e.spitCd = 4.5;
      e.summonCd = 14;
      e.maxShell = Math.round(e.maxHp * 0.24);
      e.shell = e.maxShell;
      e.phaseNum = 1;
      e.name = def.name;
      this.markSeen(type);
    }
    this.list.push(e);
    if (e.state === 'spawn') {
      e.spawnY = y;
      e.pos.y = y - e.height * 0.9;
      G.fx.dust(x, y + 0.1, z, 6, G.world.biome.rockC, 0.7 * e.scale, 1.6);
      if (Math.random() < 0.45) {
        G.audio.play('screech', { pos: e.pos, vol: 0.48, pitch: type === 'swarmer' ? 1.8 : type === 'praetorian' ? 0.6 : type === 'warden' ? 1.35 : 1 });
      }
    }
    return e;
  }

  spawnNear(type, minD = 12, maxD = 26, o = {}) {
    const G = this.G;
    const w = G.world;
    const p = G.player.pos;
    for (let t = 0; t < 22; t++) {
      const a = Math.random() * 6.28;
      const d = minD + Math.random() * (maxD - minD);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const y = p.y + (Math.random() - 0.4) * 8;
      const nd = w.findNode(x, y, z, 3, 3);
      if (nd < 0) continue;
      if (w.navDist[nd] === 32767) continue;
      w.nodePos(nd, _np);
      const gy = w.groundBelow(_np.x, _np.y + 0.3, _np.z, 3);
      if (gy === null) continue;
      if (Math.hypot(_np.x - p.x, _np.z - p.z) < minD * 0.6) continue;
      if (o.avoidPod && Math.hypot(_np.x - G.mission.pod.x, _np.z - G.mission.pod.z) < 5) continue;
      return this.spawn(type, _np.x, gy, _np.z, o);
    }
    return null;
  }

  spawnAir(type, o = {}) {
    const G = this.G;
    const w = G.world;
    const p = G.player.pos;
    for (let t = 0; t < 24; t++) {
      const a = Math.random() * 6.28;
      const d = 14 + Math.random() * 12;
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, y = p.y + 2 + Math.random() * 7;
      if (w.sample(x, y, z) > -1.2 || w.sample(x, y + 1.5, z) > -0.8) continue;
      return this.spawn(type, x, y, z, { ...o, state: 'chase' });
    }
    return null;
  }

  // ---------- 查询 ----------
  raycast(ox, oy, oz, dx, dy, dz, maxT) {
    let best = null, bt = maxT;
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow') continue;
      const cy = e.pos.y + (e.def.flying ? 0 : e.height * 0.5);
      const br = e.radius + e.height * 0.65 + 0.55;
      if (raySphere(ox, oy, oz, dx, dy, dz, e.pos.x, cy, e.pos.z, br) < 0) continue;
      const cs = Math.cos(e.yaw), sn = Math.sin(e.yaw);
      let et = 1e9, weak = false, weakMul = 1, armor = 1;
      for (const h of e.model.hits) {
        const hx = e.pos.x + (h.x * cs + h.z * sn) * e.scale;
        const hy = e.pos.y + h.y * e.scale;
        const hz = e.pos.z + (-h.x * sn + h.z * cs) * e.scale;
        const t = raySphere(ox, oy, oz, dx, dy, dz, hx, hy, hz, h.r * e.scale * 1.06);
        if (t < 0) continue;
        if (h.weak && t <= et + 0.48) {
          weak = true;
          weakMul = h.weak;
          armor = 1;
          et = Math.min(et, t);
        } else if (t < et) {
          et = t;
          if (!weak) {
            weak = false;
            weakMul = 1;
            armor = h.armor && e.armorOff <= 0 ? h.armor : 1;
          }
        }
      }
      if (et < bt) {
        bt = et;
        best = { enemy: e, t: et, weak, weakMul, armor };
      }
    }
    return best;
  }

  hitTest(x, y, z, r) {
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow') continue;
      const cy = e.pos.y + (e.def.flying ? 0 : e.height * 0.5);
      const rr = e.radius + r + 0.35;
      if ((e.pos.x - x) ** 2 + (cy - y) ** 2 + (e.pos.z - z) ** 2 < rr * rr) return e;
    }
    return null;
  }

  forEachInRadius(x, y, z, r, fn) {
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow') continue;
      const cy = e.pos.y + (e.def.flying ? 0 : e.height * 0.5);
      const d = Math.hypot(e.pos.x - x, cy - y, e.pos.z - z) - e.radius;
      if (d < r) fn(e, Math.max(0, d));
    }
  }

  nearestWithLos(x, y, z, range, world) {
    const cand = [];
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow') continue;
      const cy = e.pos.y + (e.def.flying ? 0 : e.height * 0.5);
      const d = Math.hypot(e.pos.x - x, cy - y, e.pos.z - z);
      if (d < range) cand.push({ e, d, cy });
    }
    cand.sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(6, cand.length); i++) {
      const c = cand[i];
      if (world.los(x, y, z, c.e.pos.x, c.cy, c.e.pos.z)) return c.e;
    }
    return null;
  }

  // ---------- 伤害 ----------
  damageEnemy(e, amount, info = {}) {
    if (e.dead) return null;
    const G = this.G;
    this.markSeen(e.type);

    // 自动化测试直伤绕过 Boss 护甲锁血
    if (info.type === 'test') {
      e.shell = 0;
      e.hp -= amount;
      if (e.hp <= 0) {
        this.kill(e, info);
        return { killed: true, dmg: amount };
      }
      return { killed: false, dmg: amount };
    }

    let mul = info.armor || 1;
    if (e.buffedT > 0 && e.type !== 'warden') mul *= 0.68;
    if (e.frozen > 0) mul *= info.type === 'cryo' ? 1 : info.type === 'icespear' ? 2.4 : 1.85;
    if (e.vulnT > 0) mul *= 1.35;
    if (info.weak) {
      mul *= e.weakMul * (this.mutator === 'critweak' ? 1.4 : 1);
    }

    let dealt = amount * mul;
    let hitShell = false;

    // Boss 可击破再生重甲壳机制
    if (e.boss && e.shell > 0) {
      hitShell = true;
      const shellDmg = amount * (info.type === 'explosive' ? 1.35 : info.weak ? 1.45 : 0.9);
      e.shell -= shellDmg;
      // 少量穿透伤害保持反馈
      e.hp = Math.max(e.maxHp * 0.05, e.hp - dealt * 0.14);
      dealt = shellDmg;
      if (e.shell <= 0) {
        e.shell = 0;
        e.armorOff = 11.5;
        e.weakMul = 1.45;
        e.shellRegenT = 11.5;
        G.audio.play('armorBreak', { pos: e.pos, vol: 1, ref: 18 });
        G.fx.ring(e.pos.x, e.pos.y + 1.5, e.pos.z, 0xffe066, 1.2, 11, 0.55);
        G.fx.burst(e.pos.x, e.pos.y + 2.2, e.pos.z, 26, 0xffe066, { speed: 8, life: 0.6, size: 0.38, grav: 8, sharp: true });
        G.fx.debris(e.pos.x, e.pos.y + 2.2, e.pos.z, 14, 0xb88b5a, 7, 1.4);
        G.fx.addShake(0.65);
        G.mission.radio('bossArmor');
        G.hud.toast('重甲已击破！全力攻击背部发光囊泡！');
      }
    } else {
      e.hp -= dealt;
    }

    // Boss 阶段切换（66% -> Phase 2，33% -> Phase 3）
    if (e.boss && e.hp > 0) {
      const frac = e.hp / e.maxHp;
      if (e.phaseNum === 1 && frac <= 0.66) {
        this._enterBossPhase(e, 2);
      } else if (e.phaseNum === 2 && frac <= 0.33) {
        this._enterBossPhase(e, 3);
      }
    }

    e.flash = 0.085;
    e.hitT = 0;

    // 漂浮伤害数字（对持续 DOT 做聚合适配）
    if (dealt >= 1 && G.hud && G.hud.dmgNum) {
      const hx = info.x ?? e.pos.x;
      const hy = info.y ?? e.pos.y + e.height * 0.75;
      const hz = info.z ?? e.pos.z;
      if (info.silent) {
        e.dmgNumAcc += dealt;
        if (e.dmgNumAcc >= 12) {
          G.hud.dmgNum(hx, hy, hz, Math.round(e.dmgNumAcc), info.type === 'fire' ? 'fire' : info.type === 'cryo' ? 'cryo' : 'norm');
          e.dmgNumAcc = 0;
        }
      } else {
        const style = hitShell ? 'armor' : info.weak ? 'weak' : e.frozen > 0 ? 'cryo' : info.type === 'explosive' ? 'fire' : 'norm';
        G.hud.dmgNum(hx, hy, hz, Math.round(dealt), style);
      }
    }

    if (info.knock && info.dx !== undefined) {
      const k = info.knock / (e.boss ? 12 : e.def.cost > 5 ? 4 : e.def.cost > 1.5 ? 1.6 : 1);
      e.vel.x += info.dx * k;
      e.vel.z += info.dz * k;
      if (e.def.flying) e.vel.y += info.dy * k;
    }
    if (!info.silent) {
      if (info.weak) G.audio.play('weak', { vol: 0.62 });
      else G.audio.play('hit', { vol: 0.36, pitch: hitShell ? 0.68 : 1 });
    }
    if (e.hp <= 0) {
      this.kill(e, info);
      return { killed: true, dmg: dealt };
    }
    return { killed: false, dmg: dealt };
  }

  _enterBossPhase(e, phase) {
    const G = this.G;
    e.phaseNum = phase;
    e.shell = Math.round(e.maxShell * (phase === 3 ? 0.78 : 0.9));
    e.armorOff = 0;
    e.weakMul = 1;
    e.speed = e.def.speed * this.hazard.speed * (phase === 3 ? 1.28 : 1.14);
    G.audio.play('roar', { pos: e.pos, vol: 1, ref: 20, pitch: phase === 3 ? 0.85 : 0.95 });
    G.fx.ring(e.pos.x, e.pos.y + 0.6, e.pos.z, 0xff5a3a, 1.5, 14, 0.7);
    G.fx.addShake(0.95);
    G.mission.radio('bossPhase');
    G.hud.banner(`无畏巨虫 · 第 ${phase} 阶段`, phase === 3 ? '狂暴双连震地！重甲再生' : '重甲再生 · 召唤虫群援军');
    // 召唤蜂拥幼虫援军
    const n = phase === 3 ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const sx = e.pos.x + Math.cos(a) * 5.2, sz = e.pos.z + Math.sin(a) * 5.2;
      const gy = G.world.groundBelow(sx, e.pos.y + 2.5, sz, 6);
      if (gy !== null) this.spawn('swarmer', sx, gy, sz);
    }
  }

  kill(e, info = {}) {
    if (e.dead) return;
    const G = this.G;
    e.dead = true;
    const cy = e.pos.y + (e.def.flying ? 0 : e.height * 0.5);
    const big = e.scale;
    G.fx.burst(e.pos.x, cy, e.pos.z, Math.round(10 + 8 * big), e.ichor, { speed: 4.2 + big, life: 0.55, size: 0.28 + 0.1 * big, grav: 9, drag: 1 });
    G.fx.burst(e.pos.x, cy, e.pos.z, Math.round(4 + 3 * big), 0xfff0c0, { speed: 3.5, life: 0.24, size: 0.18, sharp: true });
    G.fx.debris(e.pos.x, cy, e.pos.z, Math.round(3 + 3 * big), e.type === 'praetorian' || e.type === 'dreadnought' ? 0xcbb894 : 0x52394a, 4.2 + big, 0.78 + big * 0.45);
    if (e.frozen > 0) {
      G.fx.burst(e.pos.x, cy, e.pos.z, 18, 0xbfe8ff, { speed: 6.5, life: 0.55, size: 0.26, grav: 10, sharp: true });
      G.audio.play('freeze', { pos: e.pos, vol: 0.7, pitch: 1.3 });
    }
    G.audio.play(e.boss ? 'roar' : 'bugDie', { pos: e.pos, vol: 0.78, pitch: e.type === 'swarmer' ? 1.7 : e.type === 'praetorian' ? 0.6 : 1 });
    G.stats.kills++;

    // 连杀播报
    this.killStreak++;
    this.streakT = 3.2;
    if (this.killStreak === 5 || this.killStreak === 10 || (this.killStreak > 10 && this.killStreak % 10 === 0)) {
      G.hud.pickup(`×${this.killStreak} 虫群清扫！`, '#ffd24a');
    }

    // 自爆虫：爆头或冻结击杀可哑火！
    if (e.type === 'exploder' && !info.weak && e.frozen <= 0) {
      this.pending.push({ t: 0.08, fn: () => this.exploderBoom(e) });
    } else if (e.type === 'exploder' && info.weak) {
      G.fx.burst(e.pos.x, cy, e.pos.z, 8, 0xffe066, { speed: 3, life: 0.35, size: 0.16, sharp: true });
    }

    if (e.boss) {
      this.boss = null;
      G.fx.ring(e.pos.x, e.pos.y + 0.5, e.pos.z, 0xffa030, 1, 16, 0.9);
      G.fx.addShake(1.2);
      for (let i = 0; i < 4; i++) {
        this.pending.push({
          t: 0.15 + i * 0.2,
          fn: () => G.fx.burst(e.pos.x + (Math.random() - 0.5) * 4, cy + (Math.random() - 0.5) * 2, e.pos.z + (Math.random() - 0.5) * 4, 22, 0xffa030, { speed: 9, life: 0.7, size: 0.85, grav: 3 }),
        });
      }
      G.mission.onBossKilled(e);
    }
    G.mission.onKill(e);
  }

  exploderBoom(e) {
    const G = this.G;
    const d = e.def.dmg * e.dmgMul;
    G.weapons.explode(e.pos.x, e.pos.y + 0.5, e.pos.z, 4.4, d, { digR: 2.0, power: 3, selfMul: 0.95, color: 0xff9a2a });
  }

  addFreeze(e, amt) {
    if (e.frozen > 0) return;
    const k = e.boss ? 0.055 : e.type === 'praetorian' ? 0.32 : e.type === 'warden' ? 0.55 : 1;
    e.freeze += amt * k;
    if (e.freeze >= 1) {
      e.freeze = 0;
      e.frozen = e.boss ? 1.8 : 3.6;
      this.G.audio.play('freeze', { pos: e.pos, vol: 0.9 });
      this.G.fx.burst(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z, 12, 0xbfe8ff, { speed: 4, life: 0.5, size: 0.25, sharp: true });
    }
  }

  hurtPlayer(e, amount) {
    this.G.player.damage(amount * e.dmgMul, e.pos, 'melee');
    if (e.type === 'slasher') this.G.player.applySlow(0.7, 1.15, false);
  }

  // ---------- 更新 ----------
  update(dt) {
    const G = this.G;
    const w = G.world;
    const p = G.player;

    if (this.streakT > 0) {
      this.streakT -= dt;
      if (this.streakT <= 0) this.killStreak = 0;
    }

    this.flowT -= dt;
    if (this.flowT <= 0) {
      this.flowT = 0.35;
      w.flushNavDirty();
      w.updateFlow(p.pos.x, p.pos.y + 0.6, p.pos.z);
    }

    // 延时事件
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const ev = this.pending[i];
      ev.t -= dt;
      if (ev.t <= 0) {
        this.pending.splice(i, 1);
        ev.fn();
      }
    }

    // 敌方火焰地面
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const f = this.patches[i];
      f.life -= dt;
      f.tick -= dt;
      if (Math.random() < dt * 26) {
        const a = Math.random() * 6.28, r = Math.random() * f.r;
        G.fx.p(f.x + Math.cos(a) * r, f.y + 0.1, f.z + Math.sin(a) * r, 0, 1.6 + Math.random() * 1.8, 0, 0.42, 0.36, 0.08, Math.random() < 0.5 ? 0xff7a22 : 0xffc84a, 0.85, -1, 1);
      }
      if (f.tick <= 0) {
        f.tick = 0.45;
        if (!p.dead && !p.downed && Math.hypot(p.pos.x - f.x, p.pos.z - f.z) < f.r && Math.abs(p.pos.y - f.y) < 1.5) p.damage(9 * f.dmgMul, null, 'fire');
      }
      if (f.life <= 0) this.patches.splice(i, 1);
    }

    // 玩家粘性火海（钻机手 CRSPR 留下的地面火焰）
    for (let i = this.playerPatches.length - 1; i >= 0; i--) {
      const f = this.playerPatches[i];
      f.life -= dt;
      f.tick -= dt;
      if (Math.random() < dt * 20) {
        const a = Math.random() * 6.28, r = Math.random() * f.r;
        const core = Math.random() < 0.32;
        G.fx.p(f.x + Math.cos(a) * r, f.y + 0.08, f.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.4, 0.36, core ? 0.22 : 0.34, 0.06, core ? 0xffe484 : 0xe8621c, core ? 0.72 : 0.55, -0.8, 1.1, core, core);
      }
      if (f.tick <= 0) {
        f.tick = 0.28;
        this.forEachInRadius(f.x, f.y + 0.4, f.z, f.r, (e) => {
          if (e.def.flying) return;
          e.slowT = Math.max(e.slowT, 0.35);
          e.slowMul = Math.min(e.slowMul, 0.62);
          e.burn = Math.max(e.burn, 2.2);
          e.burnDps = Math.max(e.burnDps, f.dps * 0.7);
          const res = this.damageEnemy(e, f.dps * 0.28, { type: 'fire', silent: true });
          if (res && res.killed) G.hud.hitMarker(false, true);
        });
      }
      if (f.life <= 0) this.playerPatches.splice(i, 1);
    }

    const lure = G.weapons.lure;
    let alive = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.dead) {
        this.list.splice(i, 1);
        continue;
      }
      alive++;
      if (e.flash > 0) e.flash -= dt;
      e.hitT += dt;
      if (e.buffedT > 0) {
        e.buffedT -= dt;
        e.hp = Math.min(e.maxHp, e.hp + 4.5 * dt);
      }
      if (e.burn > 0) {
        e.burn -= dt;
        const res = this.damageEnemy(e, e.burnDps * dt, { type: 'fire', silent: true });
        if (Math.random() < dt * 13) G.fx.p(e.pos.x + (Math.random() - 0.5) * e.radius, e.pos.y + Math.random() * e.height, e.pos.z + (Math.random() - 0.5) * e.radius, 0, 1.5, 0, 0.35, 0.3, 0.06, 0xff8a2a, 0.85, -1, 1);
        if (res && res.killed) continue;
      }
      if (e.frozen > 0) {
        e.frozen -= dt;
        e.vel.multiplyScalar(0.8);
        if (e.frozen <= 0) e.freeze = 0;
        continue;
      }
      if (e.slowT > 0) e.slowT -= dt;
      if (e.vulnT > 0) e.vulnT -= dt;
      if (e.armorOff > 0) e.armorOff -= dt;
      e.cd -= dt;

      if (e.boss) this.updateBoss(e, dt);
      else if (e.def.flying) this.updateFlyer(e, dt, lure);
      else this.updateGround(e, dt, lure);
    }
    this.alive = alive;

    // 互相分离
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.dead || a.state === 'burrow' || a.def.flying) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.dead || b.state === 'burrow' || b.def.flying) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const rr = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6 && Math.abs(a.pos.y - b.pos.y) < 2) {
          const d = Math.sqrt(d2);
          const push = ((rr - d) / d) * 0.5;
          const wa = b.radius / rr, wb = a.radius / rr;
          a.pos.x -= dx * push * wa * 2;
          a.pos.z -= dz * push * wa * 2;
          b.pos.x += dx * push * wb * 2;
          b.pos.z += dz * push * wb * 2;
        }
      }
    }

    // 准星指向与近距离目击解锁图鉴
    this.aimT -= dt;
    if (this.aimT <= 0) {
      this.aimT = 0.09;
      p.forward(_p);
      const o = G.camera.position;
      const hit = this.raycast(o.x, o.y, o.z, _p.x, _p.y, _p.z, 65);
      this.aim = hit ? hit.enemy : null;
      if (this.aim) this.markSeen(this.aim.type);
    }
    this.seenT -= dt;
    if (this.seenT <= 0) {
      this.seenT = 0.9;
      for (const e of this.list) {
        if (e.dead || e.state === 'burrow' || G.save.seen[e.type]) continue;
        if (Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, e.pos.z - p.pos.z) < 20) this.markSeen(e.type);
      }
    }

    this.render(dt);
  }

  // ---------- 地面单位 ----------
  updateGround(e, dt, lure) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const def = e.def;
    let tx = p.pos.x, ty = p.pos.y, tz = p.pos.z;
    let lured = false;
    if (lure && Math.hypot(lure.x - e.pos.x, lure.z - e.pos.z) < 16) {
      tx = lure.x; ty = lure.y; tz = lure.z;
      lured = true;
    }
    const dx = tx - e.pos.x, dz = tz - e.pos.z;
    const distH = Math.hypot(dx, dz);
    const dist = Math.hypot(dx, ty - e.pos.y, dz);

    if (e.state === 'spawn') {
      e.stateT += dt;
      const t = clamp(e.stateT / 0.72, 0, 1);
      e.pos.y = e.spawnY - e.height * 0.9 * (1 - t);
      if (Math.random() < dt * 28) G.fx.dust(e.pos.x, e.spawnY + 0.1, e.pos.z, 1, G.world.biome.rockC, 0.5, 1.2);
      if (t >= 1) {
        e.state = 'chase';
        e.pos.y = e.spawnY;
      }
      return;
    }
    if (e.state === 'burrow') {
      e.stateT += dt;
      const d3 = Math.hypot(dx, ty + 0.6 - e.pos.y, dz) || 1;
      const sp = e.speed * 0.88;
      e.pos.x += (dx / d3) * sp * dt;
      e.pos.y += ((ty + 0.6 - e.pos.y) / d3) * sp * dt;
      e.pos.z += (dz / d3) * sp * dt;
      e.yaw = Math.atan2(dx, dz);
      if (w.sample(e.pos.x, e.pos.y + 0.6, e.pos.z) < -0.3) {
        const nd = w.findNode(e.pos.x, e.pos.y + 0.6, e.pos.z, 2, 2);
        if (nd >= 0 && w.navDist[nd] !== 32767) {
          const gy = w.groundBelow(e.pos.x, e.pos.y + 1.2, e.pos.z, 4);
          if (gy !== null) {
            e.state = 'spawn';
            e.stateT = 0;
            e.spawnY = gy;
            e.pos.y = gy - e.height * 0.9;
            e.vel.set(0, 0, 0);
            G.fx.dust(e.pos.x, gy + 0.1, e.pos.z, 6, w.biome.rockC, 0.7, 1.6);
            G.audio.play('dig', { pos: e.pos, vol: 0.5 });
          }
        }
      }
      if (e.stateT > 14) {
        e.state = 'spawn';
        e.stateT = 0;
        const gy = w.groundBelow(e.pos.x, e.pos.y + 1.5, e.pos.z, 6);
        e.spawnY = gy === null ? e.pos.y : gy;
        e.pos.y = e.spawnY - e.height * 0.9;
      }
      return;
    }

    // 虫群守卫（光环辅助：为周围 10.5m 友军提供减伤与回血）
    if (e.type === 'warden') {
      e.auraT -= dt;
      if (e.auraT <= 0) {
        e.auraT = 0.95;
        let buffed = 0;
        this.forEachInRadius(e.pos.x, e.pos.y + 1.0, e.pos.z, 10.5, (ally) => {
          if (ally === e || ally.type === 'warden') return;
          ally.buffedT = 1.25;
          buffed++;
        });
        if (buffed > 0) {
          G.fx.ring(e.pos.x, e.pos.y + 0.35, e.pos.z, 0xff6ad5, 0.8, 9.5, 0.65);
          G.fx.burst(e.pos.x, e.pos.y + 1.6, e.pos.z, 5, 0xff8ae2, { speed: 2.2, life: 0.45, size: 0.18, grav: -1, sharp: true });
        }
      }
      let mx = 0, mz = 0;
      if (distH > 15) {
        mx = dx / (distH || 1); mz = dz / (distH || 1);
      } else if (distH < 9) {
        mx = -dx / (distH || 1); mz = -dz / (distH || 1);
      } else {
        mx = (-dz / (distH || 1)) * e.orbitDir * 0.45;
        mz = (dx / (distH || 1)) * e.orbitDir * 0.45;
      }
      this.steer(e, dt, mx, mz, distH, lured, tx, tz);
      return;
    }

    // 自爆虫
    if (e.type === 'exploder') {
      if (e.fuse > 0) {
        e.fuse -= dt;
        e.flash = 0.05;
        if (Math.random() < dt * 36) G.fx.p(e.pos.x, e.pos.y + e.height * 0.8, e.pos.z, 0, 2, 0, 0.28, 0.38, 0.08, 0xffd24a, 1);
        if (e.fuse <= 0) this.kill(e, { type: 'explosive' });
        return;
      }
      if (!lured && dist < def.reach && e.cd <= 0 && !p.dead && !p.downed) {
        e.fuse = 0.46;
        G.audio.play('fuse', { pos: e.pos, vol: 1 });
        return;
      }
    }

    // 攻击状态
    if (e.state === 'attack') {
      e.stateT += dt;
      e.vel.x = damp(e.vel.x, 0, 10, dt);
      e.vel.z = damp(e.vel.z, 0, 10, dt);
      const t = e.stateT / e.atkDur;
      if (!e.atkDone && t >= 0.5) {
        e.atkDone = true;
        if (!lured && dist < def.reach + 0.9) {
          this.hurtPlayer(e, def.dmg);
          G.audio.play('hit', { pos: e.pos, vol: 0.8 });
        }
      }
      if (t >= 1) {
        e.state = 'chase';
        e.cd = 0.55 + Math.random() * 0.5;
      }
      this.applyMove(e, dt, 0, 0, 0);
      return;
    }

    // 近战触发
    if (!def.ranged && !lured && dist < def.reach + 0.35 && e.cd <= 0 && !p.dead && !p.downed) {
      e.state = 'attack';
      e.stateT = 0;
      e.atkDone = false;
      e.atkDur = 0.3 + 0.1 * e.scale;
      e.yaw = Math.atan2(dx, dz);
      return;
    }

    // 吐酸虫 / 织网喷射虫
    if (e.type === 'spitter' || e.type === 'webspitter') {
      const isWeb = e.type === 'webspitter';
      e.sprayCd -= dt;
      const maxR = isWeb ? 23 : 20;
      const los = dist < maxR && w.los(e.pos.x, e.pos.y + e.height * 0.9, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z);
      if (!lured && los && e.sprayCd <= 0 && !p.dead && !p.downed) {
        e.sprayCd = (isWeb ? 2.8 : 2.3) + Math.random() * 0.8;
        this.spit(e, e.pos.x, e.pos.y + e.height * 0.9, e.pos.z, p.pos.x, p.pos.y + 0.85, p.pos.z, isWeb ? 24 : 17, isWeb ? 5 : 11, isWeb ? 'web' : 'acid', def.dmg);
        G.audio.play('spit', { pos: e.pos, vol: 0.85, pitch: isWeb ? 1.45 : 1 });
      }
      let mx = 0, mz = 0;
      if (distH > (isWeb ? 16 : 14) || !los) {
        mx = dx / (distH || 1); mz = dz / (distH || 1);
      } else if (distH < 8.5) {
        mx = -dx / (distH || 1); mz = -dz / (distH || 1);
      } else {
        mx = (-dz / (distH || 1)) * e.orbitDir * 0.55;
        mz = (dx / (distH || 1)) * e.orbitDir * 0.55;
      }
      this.steer(e, dt, mx, mz, distH, lured, tx, tz);
      return;
    }

    // 禁卫异虫：酸雾 + 冲撞
    if (e.type === 'praetorian') {
      e.sprayCd -= dt;
      e.chargeCd -= dt;
      if (e.charge) {
        const c = e.charge;
        c.t += dt;
        if (c.t < 0.7) {
          e.vel.x = damp(e.vel.x, 0, 10, dt);
          e.vel.z = damp(e.vel.z, 0, 10, dt);
          e.yaw += angleDiff(e.yaw, Math.atan2(dx, dz)) * Math.min(1, 6 * dt);
          if (Math.random() < dt * 20) G.fx.dust(e.pos.x, e.pos.y + 0.1, e.pos.z, 1, w.biome.rockC, 0.6, 1.5);
        } else if (c.t < 2.0) {
          const sp = 13;
          e.vel.x = c.dx * sp;
          e.vel.z = c.dz * sp;
          if (Math.random() < dt * 36) G.fx.dust(e.pos.x, e.pos.y + 0.1, e.pos.z, 1, w.biome.rockC, 0.8, 2);
          if (!c.hit && !p.dead && !p.downed && distH < e.radius + 1.0 && Math.abs(p.pos.y - e.pos.y) < 2.2) {
            c.hit = true;
            this.hurtPlayer(e, def.dmg * 1.3);
            p.vel.x += c.dx * 9;
            p.vel.z += c.dz * 9;
            p.vel.y += 4;
            G.fx.addShake(0.6);
          }
        } else {
          e.charge = null;
          e.chargeCd = 6 + Math.random() * 4;
        }
        this.applyMove(e, dt, 0, 0, 1);
        return;
      }
      if (!lured && !p.dead && !p.downed && distH > 7 && distH < 17 && e.chargeCd <= 0 && Math.abs(p.pos.y - e.pos.y) < 3 && w.los(e.pos.x, e.pos.y + 1, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z)) {
        e.charge = { t: 0, dx: dx / distH, dz: dz / distH, hit: false };
        G.audio.play('screechBig', { pos: e.pos, vol: 1 });
        return;
      }
      if (!lured && !p.dead && !p.downed && dist < 7.5 && e.sprayCd <= 0 && w.los(e.pos.x, e.pos.y + 1, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z)) {
        e.sprayCd = 3.2;
        e.burst = 5;
        e.burstT = 0;
      }
      if (e.burst > 0) {
        e.burstT -= dt;
        if (e.burstT <= 0) {
          e.burstT = 0.09;
          e.burst--;
          const ax = dx / (distH || 1), az = dz / (distH || 1);
          for (let i = 0; i < 5; i++) {
            G.fx.p(e.pos.x + ax * 1.4, e.pos.y + 1.0, e.pos.z + az * 1.4, ax * 13 + (Math.random() - 0.5) * 6, 1 + Math.random() * 2, az * 13 + (Math.random() - 0.5) * 6, 0.5, 0.36, 0.95, 0x9dff4a, 0.68, 2, 1.2);
          }
          if (!p.dead && !p.downed && distH < 7.5 && Math.abs(p.pos.y - e.pos.y) < 2.5) this.hurtPlayer(e, 7);
          G.audio.play('spit', { pos: e.pos, vol: 0.6 });
        }
      }
    }

    this.steer(e, dt, 0, 0, distH, lured, tx, tz);
  }

  steer(e, dt, mx, mz, distH, lured, tx, tz) {
    const G = this.G;
    const w = G.world;
    if (mx === 0 && mz === 0) {
      e.nodeT -= dt;
      if (e.nodeT <= 0) {
        e.nodeT = 0.22 + Math.random() * 0.15;
        e.node = w.findNode(e.pos.x, e.pos.y + 0.5, e.pos.z, 1, 1);
      }
      let reachable = false;
      if (e.node >= 0 && w.navDist[e.node] !== 32767) {
        reachable = true;
        if (distH > 2.2) {
          const nx = w.nextNode(e.node);
          if (nx >= 0) {
            w.nodePos(nx, _np);
            const ddx = _np.x - e.pos.x, ddz = _np.z - e.pos.z;
            const l = Math.hypot(ddx, ddz) || 1;
            mx = ddx / l;
            mz = ddz / l;
          }
        }
      }
      if (mx === 0 && mz === 0) {
        const l = distH || 1;
        mx = (tx - e.pos.x) / l;
        mz = (tz - e.pos.z) / l;
      }
      if (!reachable && !lured) {
        e.noPathT += dt;
        if (e.noPathT > 1.2) {
          e.noPathT = 0;
          e.state = 'burrow';
          e.stateT = 0;
          G.fx.dust(e.pos.x, e.pos.y + 0.2, e.pos.z, 5, w.biome.rockC, 0.7, 1.5);
          return;
        }
      } else e.noPathT = 0;
    }
    const slow = e.slowT > 0 ? e.slowMul : 1;
    const sp = e.speed * slow;
    this.applyMove(e, dt, mx * sp, mz * sp, 0);
    e.progT += dt;
    if (e.progT > 1.4) {
      const moved = Math.hypot(e.pos.x - e.lastX, e.pos.z - e.lastZ);
      if (moved < 0.5 && distH > 5 && !lured) {
        e.stuckT++;
        if (e.stuckT >= 2) {
          e.stuckT = 0;
          e.state = 'burrow';
          e.stateT = 0;
          G.fx.dust(e.pos.x, e.pos.y + 0.2, e.pos.z, 5, w.biome.rockC, 0.7, 1.5);
        }
      } else e.stuckT = 0;
      e.lastX = e.pos.x;
      e.lastZ = e.pos.z;
      e.progT = 0;
    }
  }

  applyMove(e, dt, tvx, tvz, direct) {
    const w = this.G.world;
    if (!direct) {
      e.vel.x = damp(e.vel.x, tvx, 7, dt);
      e.vel.z = damp(e.vel.z, tvz, 7, dt);
    }
    const hy = e.pos.y + e.height * 0.55, hy2 = e.pos.y + e.height * 0.95;
    const nx = e.pos.x + e.vel.x * dt;
    if (w.sample(nx, hy, e.pos.z) < 0.05 && w.sample(nx, hy2, e.pos.z) < 0.05) e.pos.x = nx;
    else if (direct) e.vel.x = 0;
    const nz = e.pos.z + e.vel.z * dt;
    if (w.sample(e.pos.x, hy, nz) < 0.05 && w.sample(e.pos.x, hy2, nz) < 0.05) e.pos.z = nz;
    else if (direct) e.vel.z = 0;
    let top = e.pos.y + 1.5;
    if (w.sample(e.pos.x, top, e.pos.z) > -0.1) top = e.pos.y + 0.6;
    const gy = w.groundBelow(e.pos.x, top, e.pos.z, 5);
    if (gy !== null && e.vel.y <= 0.01) {
      e.pos.y = Math.abs(gy - e.pos.y) < 0.05 ? gy : damp(e.pos.y, gy, 16, dt);
      e.vel.y = 0;
    } else {
      e.vel.y -= 20 * dt;
      e.pos.y += e.vel.y * dt;
    }
    const hs = Math.hypot(e.vel.x, e.vel.z);
    if (hs > 0.4) e.yaw += angleDiff(e.yaw, Math.atan2(e.vel.x, e.vel.z)) * Math.min(1, 9 * dt);
    e.phase += (hs * dt * 3.4) / Math.max(0.5, e.scale);
  }

  spit(e, x, y, z, tx, ty, tz, speed, grav, kind, dmg, lead = true) {
    const G = this.G;
    const p = G.player;
    if (lead) {
      const d = Math.hypot(tx - x, tz - z);
      const t = d / speed;
      tx += p.vel.x * t * 0.6;
      tz += p.vel.z * t * 0.6;
    }
    const dx = tx - x, dz = tz - z;
    const dh = Math.hypot(dx, dz) || 1;
    const t = dh / speed;
    const vy = (ty - y) / t + 0.5 * grav * t;
    const vel = new THREE.Vector3((dx / dh) * speed, vy, (dz / dh) * speed);
    const mul = e.dmgMul;
    const col = kind === 'web' ? 0xc870ff : kind === 'acid' ? 0x9dff4a : 0xff8a2a;
    G.weapons.spawnProjectile(kind, new THREE.Vector3(x, y, z), vel, {
      owner: 'enemy', gravity: grav, life: 6, radius: 0.28,
      trail: { color: col, size: 0.24, life: 0.26 },
      onHit: (pr, h) => {
        G.fx.burst(h.x, h.y, h.z, 12, col, { speed: 4.8, life: 0.42, size: 0.3, grav: 6 });
        G.fx.flash(h.x, h.y, h.z, col, 28, 8, 0.14);
        G.audio.play(kind === 'web' ? 'webHit' : 'acidHit', { pos: h, vol: 0.8 });
        if (h.type === 'player') {
          p.damage(dmg * mul, pr.pos, kind);
          if (kind === 'web') p.applySlow(0.48, 2.3, true);
        } else if (h.type !== 'shield' && Math.hypot(p.pos.x - h.x, p.pos.y + 0.9 - h.y, p.pos.z - h.z) < 1.8) {
          p.damage(dmg * mul * 0.5, h, kind);
          if (kind === 'web') p.applySlow(0.62, 1.5, true);
        }
        if (kind === 'fire' && h.type === 'terrain') this.patches.push({ x: h.x, y: h.y, z: h.z, r: 2.3, life: 4, tick: 0.4, dmgMul: mul });
      },
    });
  }

  // ---------- 飞行单位 ----------
  updateFlyer(e, dt, lure) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const def = e.def;
    let tx = p.pos.x, ty = p.pos.y, tz = p.pos.z;
    if (lure && Math.hypot(lure.x - e.pos.x, lure.z - e.pos.z) < 18) {
      tx = lure.x; ty = lure.y + 3; tz = lure.z;
    }
    e.orbit += e.orbitDir * dt * 0.5;
    const R = 11 + Math.sin(e.orbit * 0.7) * 3;
    const gx = tx + Math.cos(e.orbit) * R, gz = tz + Math.sin(e.orbit) * R;
    const gy = ty + 3.5 + Math.sin(e.orbit * 1.3) * 1.2;
    const dg = Math.hypot(gx - e.pos.x, gy - e.pos.y, gz - e.pos.z) || 1;
    const slow = e.slowT > 0 ? e.slowMul : 1;
    const sp = e.speed * slow;
    let ax = ((gx - e.pos.x) / dg) * sp, ay = ((gy - e.pos.y) / dg) * sp, az = ((gz - e.pos.z) / dg) * sp;
    const la = 1.8;
    const ahead = w.sample(e.pos.x + e.vel.x * 0.25 + (ax / (sp || 1)) * la, e.pos.y + e.vel.y * 0.25 + (ay / (sp || 1)) * la, e.pos.z + e.vel.z * 0.25 + (az / (sp || 1)) * la);
    if (ahead > -0.9) {
      w.grad(e.pos.x, e.pos.y, e.pos.z, _g);
      const l = Math.hypot(_g.x, _g.y, _g.z) || 1;
      const k = (ahead + 0.9) * 14;
      ax -= (_g.x / l) * k;
      ay -= (_g.y / l) * k + 3;
      az -= (_g.z / l) * k;
    }
    if (w.sample(e.pos.x, e.pos.y - 0.9, e.pos.z) > -0.4) ay += 6;
    e.vel.x = damp(e.vel.x, ax, 3.2, dt);
    e.vel.y = damp(e.vel.y, ay, 3.2, dt);
    e.vel.z = damp(e.vel.z, az, 3.2, dt);
    e.pos.addScaledVector(e.vel, dt);
    const dx = tx - e.pos.x, dz = tz - e.pos.z;
    e.yaw += angleDiff(e.yaw, Math.atan2(dx, dz)) * Math.min(1, 6 * dt);
    e.phase += dt * 17;
    const dist = Math.hypot(dx, ty + 0.9 - e.pos.y, dz);
    if (e.burst > 0) {
      e.burstT -= dt;
      if (e.burstT <= 0) {
        e.burstT = 0.16;
        e.burst--;
        this.spit(e, e.pos.x, e.pos.y - 0.1, e.pos.z, p.pos.x, p.pos.y + 0.8, p.pos.z, 30, 2, 'acid', def.dmg, true);
        G.audio.play('spit', { pos: e.pos, vol: 0.7, pitch: 1.3 });
      }
    } else if (e.cd <= 0 && dist < def.reach && !p.dead && !p.downed && w.los(e.pos.x, e.pos.y, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z)) {
      e.cd = 2.6 + Math.random();
      e.burst = 3;
      e.burstT = 0.25;
    }
  }

  // ---------- 三阶段无畏巨虫 Boss ----------
  updateBoss(e, dt) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const def = e.def;
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
    const distH = Math.hypot(dx, dz) || 1;
    const dist = Math.hypot(dx, p.pos.y - e.pos.y, dz);
    e.atkCd -= dt;
    e.slamCd -= dt;
    e.spitCd -= dt;
    e.summonCd -= dt;
    e.stateT += dt;

    // 破甲窗口结束后重甲再生
    if (e.shell <= 0 && e.shellRegenT > 0) {
      e.shellRegenT -= dt;
      if (e.shellRegenT <= 0) {
        e.shell = Math.round(e.maxShell * 0.75);
        e.weakMul = 1;
        e.armorOff = 0;
        G.fx.ring(e.pos.x, e.pos.y + 1.2, e.pos.z, 0xb88b5a, 0.8, 7, 0.45);
        G.audio.play('screechBig', { pos: e.pos, vol: 0.9, pitch: 0.75 });
      }
    }

    if (e.state === 'attack') {
      const doSlam = () => {
        G.fx.ring(e.pos.x, e.pos.y + 0.3, e.pos.z, 0xffa030, 1, 10.8, 0.5);
        G.fx.ring(e.pos.x, e.pos.y + 0.3, e.pos.z, 0xffd27a, 0.5, 7.5, 0.4);
        G.fx.debris(e.pos.x, e.pos.y + 0.5, e.pos.z, 20, w.biome.rockB, 9, 1.5);
        G.fx.dust(e.pos.x, e.pos.y + 0.3, e.pos.z, 18, w.biome.rockC, 1.5, 4.5);
        G.fx.addShake(1.3);
        G.audio.play('slam', { pos: e.pos, vol: 1, ref: 15 });
        if (!p.dead && !p.downed && distH < 10 && Math.abs(p.pos.y - e.pos.y) < 3 && p.onGround) {
          this.hurtPlayer(e, def.dmg);
          p.vel.y += 6.2;
        }
      };
      if (!e.atkDone && e.stateT > 0.88) {
        e.atkDone = true;
        doSlam();
      }
      // 第 3 阶段：双连震地！
      if (e.phaseNum >= 3 && !e.doubleSlam && e.stateT > 1.52) {
        e.doubleSlam = true;
        doSlam();
      }
      const endT = e.phaseNum >= 3 ? 1.9 : 1.25;
      if (e.stateT > endT) {
        e.state = 'chase';
        e.armorOff = Math.max(e.armorOff, 2.8);
        e.weakMul = Math.max(e.weakMul, 1.45);
        e.weakT = 2.8;
        e.atkCd = 2.2;
      }
      this.applyMove(e, dt, 0, 0, 0);
      return;
    }

    if (e.weakT > 0) {
      e.weakT -= dt;
      if (e.weakT <= 0 && e.shell > 0) e.weakMul = 1;
    }

    if (e.charge) {
      const c = e.charge;
      c.t += dt;
      const windup = e.phaseNum >= 3 ? 0.65 : 0.85;
      if (c.t < windup) {
        e.vel.x = damp(e.vel.x, 0, 8, dt);
        e.vel.z = damp(e.vel.z, 0, 8, dt);
        e.yaw += angleDiff(e.yaw, Math.atan2(dx, dz)) * Math.min(1, 5 * dt);
        if (Math.random() < dt * 30) G.fx.dust(e.pos.x, e.pos.y + 0.2, e.pos.z, 1, w.biome.rockC, 1.0, 2);
        e.flash = 0.04;
      } else if (c.t < windup + 1.65) {
        const csp = e.phaseNum >= 3 ? 18 : e.phaseNum === 2 ? 16.5 : 15;
        e.vel.x = c.dx * csp;
        e.vel.z = c.dz * csp;
        e.yaw = Math.atan2(c.dx, c.dz);
        if (w.sample(e.pos.x + c.dx * 2.6, e.pos.y + 1.8, e.pos.z + c.dz * 2.6) > 0) {
          const res = w.digSphere(e.pos.x + c.dx * 2.6, e.pos.y + 1.8, e.pos.z + c.dz * 2.6, 3.3, 3);
          G.mission.onDig(res, e.pos.x + c.dx * 2.6, e.pos.y + 1.8, e.pos.z + c.dz * 2.6, false);
          G.fx.debris(e.pos.x + c.dx * 2, e.pos.y + 1.5, e.pos.z + c.dz * 2, 8, w.biome.rockB, 7, 1.5);
          G.audio.play('dig', { pos: e.pos, vol: 1 });
          G.fx.addShake(0.3);
        }
        if (Math.random() < dt * 48) G.fx.dust(e.pos.x, e.pos.y + 0.2, e.pos.z, 1, w.biome.rockC, 1.2, 3);
        if (!c.hit && !p.dead && !p.downed && distH < e.radius + 1.2 && Math.abs(p.pos.y - e.pos.y) < 3.5) {
          c.hit = true;
          this.hurtPlayer(e, def.dmg * 1.15);
          p.vel.x += c.dx * 13;
          p.vel.z += c.dz * 13;
          p.vel.y += 5.2;
          G.fx.addShake(0.8);
        }
      } else {
        e.charge = null;
        e.atkCd = e.phaseNum >= 3 ? 1.2 : 1.7;
        e.slamCd = Math.min(e.slamCd, 1.2);
      }
      this.applyMove(e, dt, 0, 0, 1);
      return;
    }

    if (!p.dead && !p.downed) {
      if (distH < 8.5 && e.slamCd <= 0) {
        e.state = 'attack';
        e.stateT = 0;
        e.atkDone = false;
        e.doubleSlam = false;
        e.slamCd = (e.phaseNum >= 3 ? 5.2 : 6.8) + Math.random() * 2.5;
        G.audio.play('roar', { pos: e.pos, vol: 1, ref: 15 });
        return;
      }
      if (distH > 9 && e.atkCd <= 0 && Math.abs(p.pos.y - e.pos.y) < 6) {
        e.charge = { t: 0, dx: dx / distH, dz: dz / distH, hit: false };
        G.audio.play('screechBig', { pos: e.pos, vol: 1, ref: 14, pitch: 0.7 });
        return;
      }
      if (e.spitCd <= 0 && w.los(e.pos.x, e.pos.y + 2.5, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z)) {
        e.spitCd = (e.phaseNum >= 2 ? 4.0 : 5.2) + Math.random() * 1.8;
        const count = e.phaseNum >= 2 ? 5 : 3;
        const baseAng = Math.atan2(dx, dz);
        for (let i = 0; i < count; i++) {
          const spread = (i - (count - 1) * 0.5) * 0.22;
          const a = baseAng + spread;
          const td = Math.min(distH, 18);
          this.spit(e, e.pos.x, e.pos.y + 2.2, e.pos.z, e.pos.x + Math.sin(a) * td, p.pos.y, e.pos.z + Math.cos(a) * td, 17 + (i % 2) * 2, 10, 'fire', 16, false);
        }
        G.audio.play('spit', { pos: e.pos, vol: 1, pitch: 0.6, ref: 12 });
      }
      if (e.phaseNum >= 2 && e.summonCd <= 0 && this.alive < 26) {
        e.summonCd = 16;
        for (let i = 0; i < 3; i++) this.spawnNear('swarmer', 5, 11);
      }
    }

    let mx = dx / distH, mz = dz / distH;
    if (distH > 4) {
      e.nodeT -= dt;
      if (e.nodeT <= 0) {
        e.nodeT = 0.4;
        e.node = w.findNode(e.pos.x, e.pos.y + 0.8, e.pos.z, 2, 2);
      }
      if (e.node >= 0 && w.navDist[e.node] !== 32767 && distH > 6) {
        const nx = w.nextNode(e.node);
        if (nx >= 0) {
          w.nodePos(nx, _np);
          const l = Math.hypot(_np.x - e.pos.x, _np.z - e.pos.z) || 1;
          mx = (_np.x - e.pos.x) / l;
          mz = (_np.z - e.pos.z) / l;
        }
      }
    } else {
      mx = 0; mz = 0;
    }
    const slow = e.slowT > 0 ? e.slowMul : 1;
    this.applyMove(e, dt, mx * e.speed * slow, mz * e.speed * slow, 0);
    if ((mx !== 0 || mz !== 0) && Math.hypot(e.vel.x, e.vel.z) < 0.5) {
      e.stuckT += dt;
      if (e.stuckT > 0.5) {
        e.stuckT = 0;
        const fx = e.pos.x + Math.sin(e.yaw) * 2.8, fz = e.pos.z + Math.cos(e.yaw) * 2.8;
        if (w.sample(fx, e.pos.y + 1.8, fz) > 0) {
          const res = w.digSphere(fx, e.pos.y + 1.8, fz, 3.1, 3);
          G.mission.onDig(res, fx, e.pos.y + 1.8, fz, false);
          G.fx.debris(fx, e.pos.y + 1.5, fz, 8, w.biome.rockB, 6, 1.4);
          G.audio.play('dig', { pos: e.pos, vol: 1 });
        }
      }
    } else e.stuckT = 0;

    if (!p.dead && !p.downed && dist < def.reach && e.cd <= 0) {
      e.cd = 1.2;
      this.hurtPlayer(e, def.dmg * 0.6);
      G.audio.play('hit', { pos: e.pos, vol: 1 });
    }
    e.phase += Math.hypot(e.vel.x, e.vel.z) * dt * 1.1;
  }

  // ---------- 渲染 ----------
  render() {
    const counts = {};
    for (const t in this.meshes) counts[t] = 0;
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow') continue;
      const ms = this.meshes[e.type];
      const cap = CAP[e.type] || 20;
      if (counts[e.type] >= cap) continue;
      const idx = counts[e.type]++;
      const sc = e.scale;
      let r = 1, g = 1, b = 1;
      if (e.elite) { r = 1.55; g = 0.72; b = 0.62; }
      if (e.buffedT > 0) { r *= 1.3; g *= 0.85; b *= 1.45; }
      if (e.boss && e.shell <= 0) { r *= 1.35; g *= 0.9; b *= 0.72; }
      if (e.burn > 0) { r *= 1.68; g *= 0.92; b *= 0.5; }
      if (e.frozen > 0) { r *= 0.52; g *= 0.95; b *= 1.95; }
      if (e.type === 'exploder') {
        const k = 0.82 + 0.45 * Math.sin(e.phase * 3 + e.stateT * 10);
        r *= k * 1.25; g *= k; b *= k;
      }
      if (e.flash > 0) { r = g = b = 3.0; }

      let pitch = 0;
      if (e.state === 'attack' && !e.boss) pitch = Math.sin(clamp(e.stateT / e.atkDur, 0, 1) * Math.PI) * 0.38;
      if (e.boss && e.state === 'attack') pitch = e.stateT < 0.88 ? -0.38 * Math.min(1, e.stateT / 0.55) : 0.26;
      if (e.charge) pitch = -0.14;
      const bobY = e.def.flying ? Math.sin(e.phase * 0.5) * 0.16 : Math.sin(e.phase * 2) * 0.032 * sc;
      _q.setFromEuler(_e.set(pitch, e.yaw, 0, 'YXZ'));
      _p.set(e.pos.x, e.pos.y + bobY, e.pos.z);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      ms.body.setMatrixAt(idx, _m);
      ms.body.instanceColor.setXYZ(idx, r, g, b);

      const py = e.model.pivotY;
      const ang = e.def.flying ? 0.15 + Math.sin(e.phase) * 0.62 : Math.sin(e.phase) * 0.3;
      _t1.makeTranslation(0, py, 0);
      _t2.makeTranslation(0, -py, 0);
      _mA.copy(_m).multiply(_t1).multiply(_t3.makeRotationZ(ang)).multiply(_t2);
      ms.legsA.setMatrixAt(idx, _mA);
      ms.legsA.instanceColor.setXYZ(idx, r, g, b);
      _mB.copy(_m).multiply(_t1).multiply(_t3.makeRotationZ(-ang)).multiply(_t2);
      ms.legsB.setMatrixAt(idx, _mB);
      ms.legsB.instanceColor.setXYZ(idx, r, g, b);
    }
    for (const t in this.meshes) {
      const ms = this.meshes[t];
      const n = counts[t];
      ms.body.count = ms.legsA.count = ms.legsB.count = n;
      if (n > 0) {
        ms.body.instanceMatrix.needsUpdate = true;
        ms.legsA.instanceMatrix.needsUpdate = true;
        ms.legsB.instanceMatrix.needsUpdate = true;
        ms.body.instanceColor.needsUpdate = true;
        ms.legsA.instanceColor.needsUpdate = true;
        ms.legsB.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose() {
    for (const t in this.meshes) {
      const ms = this.meshes[t];
      for (const k of ['body', 'legsA', 'legsB']) {
        this.G.scene.remove(ms[k]);
        ms[k].geometry.dispose();
      }
    }
  }
}
