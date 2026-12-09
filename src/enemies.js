// 敌人系统：14 种异虫（含熔岩/黄金巨爆虫、铁甲压迫虫、洞顶捕食触手与三阶段无畏巨虫）、温度冲击、分层破甲
import * as THREE from 'three';
import { ENEMIES } from './data.js';
import { MAT } from './materials.js';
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
const _down = new THREE.Vector3(0, -1, 0);
const _vdir = new THREE.Vector3();
const _np = { x: 0, y: 0, z: 0 };
const _g = { x: 0, y: 0, z: 0 };

const CAP = {
  swarmer: 110, grunt: 72, slasher: 42, exploder: 40, spitter: 30,
  webspitter: 30, warden: 12, praetorian: 14, mactera: 32, dreadnought: 4,
  oppressor: 8, detonator: 4, gold_detonator: 2, leech: 10,
};
const ICHOR = {
  swarmer: 0xd8a04a, grunt: 0xb8e04a, slasher: 0xe05a4a, exploder: 0xff9a2a, spitter: 0x9dff4a,
  webspitter: 0xc870ff, warden: 0xff6ad5, praetorian: 0xd8ff5a, mactera: 0x7ab8ff, dreadnought: 0xffa030,
  oppressor: 0x82ff4a, detonator: 0xff8a24, gold_detonator: 0xffe066, leech: 0xff3b52,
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
    this.teamScale = { budgetMul: 1, largeHpMul: 1, bossHpMul: 1 };
    this.killStreak = 0;
    this.streakT = 0;
    this._tentGeo = new THREE.CylinderGeometry(0.065, 0.048, 1, 7);
    this._tentMat = new THREE.MeshBasicMaterial({ color: 0xff3850 });
    this._clawGeo = new THREE.OctahedronGeometry(0.24, 0);
    this._clawMat = new THREE.MeshBasicMaterial({ color: 0xff7080 });
  }

  centerY(e) {
    return e.def.ceiling ? e.pos.y - 0.55 : e.def.flying ? e.pos.y : e.pos.y + e.height * 0.5;
  }

  _cleanupEnemyExtras(e) {
    const G = this.G;
    if (e.glowSrc) {
      const k = G.fx.sources.indexOf(e.glowSrc);
      if (k >= 0) G.fx.sources.splice(k, 1);
      e.glowSrc = null;
    }
    if (e.tentMesh) {
      G.scene.remove(e.tentMesh);
      e.tentMesh = null;
    }
    if (e.clawMesh) {
      G.scene.remove(e.clawMesh);
      e.clawMesh = null;
    }
  }

  setHazard(h, mutator = 'none', teamScale = null) {
    this.hazard = h;
    this.mutator = mutator;
    this.teamScale = teamScale || { budgetMul: 1, largeHpMul: 1, bossHpMul: 1 };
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
    for (const e of this.list) this._cleanupEnemyExtras(e);
    if (this.G.player) this.G.player.grabbedBy = null;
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
    const ts = this.teamScale || { largeHpMul: 1, bossHpMul: 1 };
    const sizeHpMul = def.boss ? (ts.bossHpMul || 1) : (def.cost >= 10 || def.detonator) ? (ts.largeHpMul || 1) : 1;
    const e = {
      type, def, model: md, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw: Math.random() * 6.28,
      maxHp: def.hp * hz.hp * sizeHpMul * (elite ? 2.15 : 1) * (o.hpMul || 1),
      speed: def.speed * hz.speed * (0.93 + Math.random() * 0.14) * (elite ? 1.12 : 1),
      dmgMul: hz.dmg * lethalMul * (elite ? 1.38 : 1),
      radius: def.radius * (elite ? 1.22 : 1),
      height: def.height * (elite ? 1.22 : 1),
      scale: md.scale * (elite ? 1.22 : 1),
      state: o.state || 'spawn', stateT: 0, cd: (0.45 + Math.random() * 0.55) * (hz.atkCdMul || 1), phase: Math.random() * 6,
      flash: 0, burn: 0, burnDps: 0, freeze: 0, frozen: 0, slowT: 0, slowMul: 1, vulnT: 0, buffedT: 0,
      auraT: 0.5, elite, dead: false, ichor: ICHOR[type], node: -1, nodeT: Math.random() * 0.3,
      stuckT: 0, noPathT: 0, lastX: x, lastZ: z, progT: 0,
      fuse: 0, orbit: Math.random() * 6.28, orbitDir: Math.random() < 0.5 ? 1 : -1, burst: 0,
      sprayCd: 1.8 * (hz.atkCdMul || 1), chargeCd: (4 + Math.random() * 3) * (hz.atkCdMul || 1), charge: null,
      boss: !!def.boss, weakMul: 1, armorOff: 0, atkDur: 0.32 * (0.78 + 0.22 * (hz.atkCdMul || 1)), spawnY: y, hitT: 99, name: def.name,
      armorType: def.armorType || null,
      maxArmorHp: def.armorHp ? Math.round(def.armorHp * hz.hp * sizeHpMul * (elite ? 1.38 : 1)) : 0,
      armorHp: def.armorHp ? Math.round(def.armorHp * hz.hp * sizeHpMul * (elite ? 1.38 : 1)) : 0,
      armorBroken: false, thermalCd: 0,
      shell: 0, maxShell: 0, phaseNum: 1, shellRegenT: 0, doubleSlam: false, dmgNumAcc: 0, dmgNumT: 0,
      slamCd: (3.4 + Math.random() * 1.8) * (hz.atkCdMul || 1), meltT: 0, meltMax: 1.85, glowSrc: null,
      leechState: 'idle', leechT: 0, tentLen: 0, tentMesh: null, clawMesh: null, biteCd: 0,
      swarmTag: !!o.swarmTag,
    };
    e.hp = e.maxHp;
    e.damage = (amount, info) => this.damageEnemy(e, amount, info);
    e.addFreeze = (amt) => this.addFreeze(e, amt);
    if (def.detonator) {
      e.glowSrc = {
        x, y: y + 2.6, z,
        color: new THREE.Color(def.golden ? 0xffe066 : 0xff7a1a),
        intensity: def.golden ? 52 : 46,
        dist: 18,
        on: true,
        flicker: true,
        priority: -65,
        haloSize: 3.8,
        haloAlpha: 0.28,
      };
      G.fx.sources.push(e.glowSrc);
    } else if (def.ceiling) {
      e.state = 'chase';
      e.glowSrc = {
        x, y: y - 0.7, z,
        color: new THREE.Color(0xff2e44),
        intensity: 14,
        dist: 9,
        on: true,
        flicker: true,
        priority: -30,
        haloSize: 1.5,
        haloAlpha: 0.2,
      };
      G.fx.sources.push(e.glowSrc);
      e.tentMesh = new THREE.Mesh(this._tentGeo, this._tentMat);
      e.clawMesh = new THREE.Mesh(this._clawGeo, this._clawMat);
      e.tentMesh.visible = false;
      e.clawMesh.visible = false;
      G.scene.add(e.tentMesh, e.clawMesh);
    }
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

  spawnNear(type, minD = 14, maxD = 28, o = {}) {
    const G = this.G;
    const w = G.world;
    const p = G.player.pos;
    const anchor = o.around || p;
    const safePlayerDist = o.around ? 8.5 : Math.max(9.5, minD * 0.72);
    for (let t = 0; t < 24; t++) {
      const a = o.dirAngle !== undefined
        ? o.dirAngle + (Math.random() - 0.5) * (o.dirArc || 1.25)
        : Math.random() * 6.28;
      const d = minD + Math.random() * (maxD - minD);
      const x = anchor.x + Math.cos(a) * d, z = anchor.z + Math.sin(a) * d;
      const y = anchor.y + (Math.random() - 0.4) * 7;
      const nd = w.findNode(x, y, z, 3, 3);
      if (nd < 0) continue;
      if (w.navDist[nd] === 32767) continue;
      w.nodePos(nd, _np);
      const gy = w.groundBelow(_np.x, _np.y + 0.3, _np.z, 3);
      if (gy === null) continue;
      if (Math.hypot(_np.x - p.x, _np.z - p.z) < safePlayerDist) continue;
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
      if (e.dead || e.state === 'burrow' || e.state === 'meltdown') continue;
      const cy = this.centerY(e);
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
      if (e.dead || e.state === 'burrow' || e.state === 'meltdown') continue;
      const cy = this.centerY(e);
      const rr = e.radius + r + 0.35;
      if ((e.pos.x - x) ** 2 + (cy - y) ** 2 + (e.pos.z - z) ** 2 < rr * rr) return e;
    }
    return null;
  }

  forEachInRadius(x, y, z, r, fn) {
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow' || e.state === 'meltdown') continue;
      const cy = this.centerY(e);
      const d = Math.hypot(e.pos.x - x, cy - y, e.pos.z - z) - e.radius;
      if (d < r) fn(e, Math.max(0, d));
    }
  }

  nearestWithLos(x, y, z, range, world) {
    const cand = [];
    for (const e of this.list) {
      if (e.dead || e.state === 'burrow' || e.state === 'meltdown') continue;
      const cy = this.centerY(e);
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
    if (e.dead || e.state === 'meltdown') return null;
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

    // 温度冲击：火焰命中冻结目标 或 冰矛命中燃烧目标 -> 200 无视护甲剧烈温差爆发！
    if (info.type === 'fire' && e.frozen > 0 && e.thermalCd <= 0) {
      return this.triggerThermalShock(e, true, info);
    }
    if (info.type === 'icespear' && e.burn > 0 && e.thermalCd <= 0) {
      return this.triggerThermalShock(e, false, info);
    }

    const hx = info.x ?? e.pos.x;
    const hy = info.y ?? e.pos.y + e.height * 0.75;
    const hz = info.z ?? e.pos.z;

    // 分层护甲系统（不可破坏正面重盾弹开子弹；轻/中/重甲承伤削减并可被彻底击碎！）
    let mul = info.armor || 1;
    let hitCarapace = false;
    const isDirect = info.type === 'bullet' || info.type === 'melee' || info.type === 'explosive';
    if (e.armorType && !e.armorBroken && !info.weak && e.frozen <= 0 && info.type !== 'thermal' && isDirect) {
      if (e.armorType === 'unbreakable') {
        // 铁甲压迫虫正面盾甲：子弹与普通挥击完全弹开！
        let frontal = (info.armor !== undefined && info.armor < 0.7);
        if (!frontal && info.dx !== undefined) {
          const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
          const dot = info.dx * fx + info.dz * fz;
          frontal = dot < 0.22; // 子弹从正面或侧面打来
        }
        if (frontal && info.type === 'bullet') {
          G.fx.burst(hx, hy, hz, 7, 0xffe9a8, { speed: 6.5, life: 0.24, size: 0.13, grav: 8, sharp: true });
          G.audio.play('ricochet', { pos: e.pos, vol: 0.65, pitch: 0.9 + Math.random() * 0.25 });
          if (G.hud && G.hud.dmgNum) G.hud.dmgNum(hx, hy + 0.25, hz, '弹开', 'ricochet');
          e.flash = 0.04;
          return { killed: false, dmg: 0, deflected: true };
        }
      } else if (e.armorHp > 0) {
        hitCarapace = true;
        const abMul = info.armorBreak || (info.type === 'explosive' ? 2.6 : info.type === 'melee' ? 2.0 : 1.0);
        if (info.type !== 'explosive') {
          mul = Math.min(mul, e.def.armorMul || 0.75);
        }
        e.armorHp -= amount * abMul;
        if (e.armorType === 'heavy' && info.type === 'bullet' && Math.random() < 0.45) {
          G.fx.burst(hx, hy, hz, 4, 0xffd990, { speed: 5.5, life: 0.2, size: 0.11, grav: 9, sharp: true });
        }
        if (e.armorHp <= 0) {
          e.armorHp = 0;
          e.armorBroken = true;
          e.armorOff = 9999;
          const isHeavy = e.armorType === 'heavy';
          G.audio.play('armorBreak', { pos: e.pos, vol: isHeavy ? 0.95 : 0.62, pitch: isHeavy ? 0.85 : 1.22 });
          G.fx.debris(hx, hy, hz, isHeavy ? 10 : 5, isHeavy ? 0xcbb894 : 0x5c4654, isHeavy ? 6.2 : 4.4, isHeavy ? 1.15 : 0.82);
          G.fx.burst(hx, hy, hz, isHeavy ? 14 : 7, 0xffd98a, { speed: 5.5, life: 0.34, size: 0.2, grav: 7, sharp: true });
          if ((isHeavy || e.armorType === 'medium') && G.hud && G.hud.dmgNum) {
            G.hud.dmgNum(hx, hy + 0.45, hz, '破甲!', 'armorBreak');
          }
          if (isHeavy) G.fx.addShake(0.22);
        }
      }
    }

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
      const shellDmg = amount * (info.type === 'thermal' ? 1.6 : info.type === 'explosive' ? 1.35 : info.weak ? 1.45 : 0.9);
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
    if (dealt >= 1 && G.hud && G.hud.dmgNum && info.type !== 'thermal') {
      if (info.silent) {
        e.dmgNumAcc += dealt;
        if (e.dmgNumAcc >= 12) {
          G.hud.dmgNum(hx, hy, hz, Math.round(e.dmgNumAcc), info.type === 'fire' ? 'fire' : info.type === 'cryo' ? 'cryo' : 'norm');
          e.dmgNumAcc = 0;
        }
      } else {
        const style = hitShell || (hitCarapace && e.armorType === 'heavy' && !e.armorBroken)
          ? 'armor'
          : info.weak ? 'weak' : e.frozen > 0 ? 'cryo' : info.type === 'explosive' ? 'fire' : 'norm';
        G.hud.dmgNum(hx, hy, hz, Math.round(dealt), style);
      }
    }

    if (info.knock && info.dx !== undefined && !e.def.ceiling) {
      const k = info.knock / (e.boss || e.def.detonator ? 12 : e.def.cost > 5 ? 4 : e.def.cost > 1.5 ? 1.6 : 1);
      e.vel.x += info.dx * k;
      e.vel.z += info.dz * k;
      if (e.def.flying) e.vel.y += info.dy * k;
    }
    if (!info.silent) {
      if (info.weak) G.audio.play('weak', { vol: 0.62 });
      else G.audio.play('hit', { vol: 0.36, pitch: hitShell || (hitCarapace && e.armorType === 'heavy') ? 0.68 : 1 });
    }
    if (e.hp <= 0) {
      this.kill(e, info);
      return { killed: true, dmg: dealt };
    }
    return { killed: false, dmg: dealt };
  }

  // ---------- 温度冲击（冰火冷热骤变：200 破甲剧爆！） ----------
  triggerThermalShock(e, fromFire, info = {}) {
    const G = this.G;
    e.thermalCd = 0.32;
    e.burn = 0;
    e.burnDps = 0;
    e.frozen = 0;
    e.freeze = 0;
    const burstDmg = e.boss ? 180 : 200;
    const cx = e.pos.x, cy = e.pos.y + e.height * 0.55, cz = e.pos.z;

    G.audio.play('thermalShock', { pos: e.pos, vol: 1, ref: 15 });
    G.fx.ring(cx, e.pos.y + 0.3, cz, 0x7ef4ff, 0.4, 4.6, 0.36);
    G.fx.ring(cx, e.pos.y + 0.35, cz, 0xff8c2e, 0.3, 3.8, 0.3);
    G.fx.burst(cx, cy, cz, 20, 0xc8f4ff, { speed: 7.5, life: 0.5, size: 0.28, grav: 7, sharp: true });
    G.fx.burst(cx, cy, cz, 18, 0xffa63a, { speed: 6.5, life: 0.45, size: 0.34, grav: 2, drag: 2.2 });
    G.fx.debris(cx, cy, cz, 8, 0x9ef4ff, 6.2, 0.85, true);
    G.fx.flash(cx, cy, cz, fromFire ? 0xffb858 : 0x8ef4ff, 95, 11, 0.18);
    if (Math.hypot(G.player.pos.x - cx, G.player.pos.z - cz) < 14) G.fx.addShake(0.32);

    if (G.hud && G.hud.dmgNum) {
      G.hud.dmgNum(cx, e.pos.y + e.height + 0.4, cz, `温度冲击 ${burstDmg}`, 'thermal');
    }

    const res = this.damageEnemy(e, burstDmg, { ...info, type: 'thermal', weak: false, armor: 1, silent: true });
    if (G.hud) G.hud.hitMarker(true, !!(res && res.killed));
    return { ...(res || { killed: false, dmg: burstDmg }), thermal: true };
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

    // 熔岩/黄金巨爆虫死亡进入 1.85s 临界熔毁倒计时（冻结击杀直接哑火碎裂！）
    if (e.def.detonator && info.type !== 'test' && e.frozen <= 0 && e.state !== 'meltdown') {
      e.hp = 1;
      e.state = 'meltdown';
      e.meltT = e.meltMax;
      e.vel.set(0, 0, 0);
      G.audio.play('detoCharge', { pos: e.pos, vol: 1, ref: 24 });
      G.fx.ring(e.pos.x, e.pos.y + 0.5, e.pos.z, e.def.golden ? 0xffe066 : 0xff7a1a, 1.0, 9.0, 0.7);
      G.hud.toast(e.def.golden ? '黄金巨爆虫临界熔毁！立刻后撤准备淘金！' : '警告！熔岩巨爆虫即将引爆！迅速拉开 9 米！');
      return;
    }

    e.dead = true;
    if (G.player && G.player.grabbedBy === e) {
      G.player.grabbedBy = null;
      G.player.leechDropGrace = 2.0;
      G.hud.toast('已挣脱洞顶捕食触手！');
    }
    this._cleanupEnemyExtras(e);
    const cy = this.centerY(e);
    const big = e.scale;
    G.fx.burst(e.pos.x, cy, e.pos.z, Math.round(10 + 8 * big), e.ichor, { speed: 4.2 + big, life: 0.55, size: 0.28 + 0.1 * big, grav: 9, drag: 1 });
    G.fx.burst(e.pos.x, cy, e.pos.z, Math.round(4 + 3 * big), 0xfff0c0, { speed: 3.5, life: 0.24, size: 0.18, sharp: true });
    G.fx.debris(e.pos.x, cy, e.pos.z, Math.round(3 + 3 * big), e.type === 'praetorian' || e.type === 'dreadnought' ? 0xcbb894 : 0x52394a, 4.2 + big, 0.78 + big * 0.45);
    if (e.frozen > 0) {
      G.fx.burst(e.pos.x, cy, e.pos.z, 22, 0xbfe8ff, { speed: 7.2, life: 0.58, size: 0.28, grav: 10, sharp: true });
      G.fx.debris(e.pos.x, cy, e.pos.z, Math.round(6 + 4 * big), 0x8ef0ff, 5.8 + big, 0.95);
      G.audio.play('freeze', { pos: e.pos, vol: 0.78, pitch: 1.35 });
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
    if (e.def.detonator && e.frozen > 0) {
      // 冻结击杀使巨爆虫哑火：无弹坑，仅强劲冰霜冲击波震飞周围异虫！
      G.fx.ring(e.pos.x, e.pos.y + 0.5, e.pos.z, 0x8ef4ff, 1.0, 9.5, 0.55);
      G.hud.toast(`${e.name}被冻结哑火！避免了剧烈爆破`);
    }
    G.mission.onKill(e);
  }

  detonatorBoom(e) {
    const G = this.G;
    const gold = !!e.def.golden;
    const cx = e.pos.x, cy = e.pos.y + 1.9, cz = e.pos.z;
    e.dead = true;
    this._cleanupEnemyExtras(e);
    G.stats.kills++;

    // 惊天动地的 6.5m 球形弹坑（黄金巨爆虫直接将整座球形岩壁涂装为 24K 纯金！）
    const digR = gold ? 6.2 : 6.8;
    G.weapons.explode(cx, cy, cz, 8.8, 185, {
      digR,
      power: 4,
      selfMul: 0.45,
      color: gold ? 0xffe066 : 0xff7a1a,
      scorchMat: gold ? MAT.GOLD : MAT.SCORCH,
      scorchThick: gold ? 1.85 : 1.5,
    });
    G.fx.ring(cx, e.pos.y + 0.35, cz, gold ? 0xffe066 : 0xff5a1a, 1.2, 13.5, 0.72);
    G.fx.burst(cx, cy, cz, 42, gold ? 0xffe878 : 0xff9a28, { speed: 13, life: 0.85, size: 0.75, grav: 4, drag: 2 });
    G.fx.addShake(1.45);
    G.audio.play('roar', { pos: e.pos, vol: 1, ref: 24, pitch: 0.55 });

    if (gold) {
      // 黄金巨爆虫额外喷洒 14 块弹跳 24K 纯金块！
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
        const sp = 4.2 + Math.random() * 4.5;
        G.mission.spawnNugget(cx, cy, cz, 'gold', 8, 0xf7c948, Math.cos(a) * sp, 4.5 + Math.random() * 3.8, Math.sin(a) * sp);
      }
      G.hud.banner('24K 纯金矿坑已生成！', '整座球形弹坑岩壁已化为可开采纯金！');
    } else {
      // 熔岩巨爆虫额外向四周抛射 6 颗二次落地爆燃火球！
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.random() * 0.35;
        const vel = new THREE.Vector3(Math.cos(a) * (7.5 + Math.random() * 3.5), 6.2 + Math.random() * 2.5, Math.sin(a) * (7.5 + Math.random() * 3.5));
        G.weapons.spawnProjectile('fire', new THREE.Vector3(cx, cy, cz), vel, {
          owner: 'enemy', gravity: 16, life: 3.5, radius: 0.28,
          trail: { color: 0xff8a24, size: 0.24, life: 0.25 },
          onHit: (pr, h) => {
            G.weapons.explode(h.x, h.y, h.z, 3.4, 58, { digR: 1.4, power: 3, selfMul: 0.38, color: 0xff7a1a });
          },
        });
      }
    }
    G.mission.onKill(e);
  }

  exploderBoom(e) {
    const G = this.G;
    const d = e.def.dmg * e.dmgMul;
    G.weapons.explode(e.pos.x, e.pos.y + 0.5, e.pos.z, 4.4, d, { digR: 2.0, power: 3, selfMul: 0.95, color: 0xff9a2a });
  }

  addFreeze(e, amt) {
    if (e.dead) return;
    // 急冻射流命中正在燃烧的异虫 -> 迅速触发温度冲击！
    if (e.burn > 0 && e.thermalCd <= 0) {
      e.freeze += amt * 2.4;
      if (e.freeze >= 0.22) {
        this.triggerThermalShock(e, false);
        return;
      }
    }
    if (e.frozen > 0) return;
    const k = e.boss ? 0.055 : e.type === 'praetorian' || e.type === 'oppressor' ? 0.32 : e.type === 'warden' ? 0.55 : 1;
    e.freeze += amt * k;
    if (e.freeze >= 1) {
      e.freeze = 0;
      e.frozen = e.boss ? 1.8 : 3.8;
      this.G.audio.play('freeze', { pos: e.pos, vol: 0.9 });
      this.G.fx.burst(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z, 16, 0xbfe8ff, { speed: 4.5, life: 0.52, size: 0.28, sharp: true });
      this.G.fx.ring(e.pos.x, e.pos.y + 0.2, e.pos.z, 0x9ef4ff, 0.2, e.radius * 2.1, 0.32);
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

    // 玩家粘性火海（钻机手炙岩喷火器留下的地面火焰）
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
      if (e.thermalCd > 0) e.thermalCd -= dt;
      e.hitT += dt;
      if (e.buffedT > 0) {
        e.buffedT -= dt;
        e.hp = Math.min(e.maxHp, e.hp + 4.5 * dt);
      }
      if (e.burn > 0) {
        e.burn -= dt;
        const res = this.damageEnemy(e, e.burnDps * dt, { type: 'fire', silent: true });
        if (Math.random() < dt * 14) G.fx.p(e.pos.x + (Math.random() - 0.5) * e.radius, e.pos.y + Math.random() * e.height, e.pos.z + (Math.random() - 0.5) * e.radius, 0, 1.7, 0, 0.36, 0.3, 0.06, Math.random() < 0.35 ? 0xffe070 : 0xff7a22, 0.88, -1, 1);
        if (Math.random() < dt * 5) G.fx.p(e.pos.x + (Math.random() - 0.5) * e.radius, e.pos.y + e.height * 0.7, e.pos.z + (Math.random() - 0.5) * e.radius, 0, 1.2, 0, 0.55, 0.26, 0.62, 0x221b18, 0.38, -0.5, 1.5, false);
        if (res && res.killed) continue;
      }
      if (e.frozen > 0) {
        e.frozen -= dt;
        e.vel.multiplyScalar(0.8);
        if (Math.random() < dt * 11) {
          G.fx.p(e.pos.x + (Math.random() - 0.5) * e.radius * 1.4, e.pos.y + Math.random() * e.height, e.pos.z + (Math.random() - 0.5) * e.radius * 1.4, (Math.random() - 0.5) * 0.4, 0.35, (Math.random() - 0.5) * 0.4, 0.45, 0.22, 0.05, 0xc8f4ff, 0.72, 0.5, 1, true, true);
        }
        if (e.frozen <= 0) e.freeze = 0;
        continue;
      }
      if (e.slowT > 0) e.slowT -= dt;
      if (e.vulnT > 0) e.vulnT -= dt;
      if (e.armorOff > 0) e.armorOff -= dt;
      e.cd -= dt;

      if (e.state === 'meltdown') {
        e.meltT -= dt;
        const frac = 1 - clamp(e.meltT / e.meltMax, 0, 1);
        if (e.glowSrc) {
          e.glowSrc.intensity = 65 + frac * 140;
          e.glowSrc.x = e.pos.x; e.glowSrc.y = e.pos.y + 2.4; e.glowSrc.z = e.pos.z;
        }
        if (Math.random() < dt * (24 + frac * 45)) {
          const a = Math.random() * 6.28;
          G.fx.p(e.pos.x + Math.cos(a) * 1.4, e.pos.y + 1.2 + Math.random() * 2.0, e.pos.z + Math.sin(a) * 1.4, Math.cos(a) * 4, 2.5 + Math.random() * 3, Math.sin(a) * 4, 0.36, 0.32, 0.05, e.def.golden ? 0xffe878 : 0xff9a28, 0.95, 1, 1.5, true, true);
        }
        if (Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) < 16) G.fx.addShake(0.12 + frac * 0.28);
        if (e.meltT <= 0) this.detonatorBoom(e);
        continue;
      }

      if (e.boss) this.updateBoss(e, dt);
      else if (e.def.ceiling) this.updateLeech(e, dt);
      else if (e.def.detonator) this.updateDetonator(e, dt, lure);
      else if (e.def.oppressor) this.updateOppressor(e, dt, lure);
      else if (e.def.flying) this.updateFlyer(e, dt, lure);
      else this.updateGround(e, dt, lure);
    }
    this.alive = alive;

    // 互相分离
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.dead || a.state === 'burrow' || a.state === 'meltdown' || a.def.flying || a.def.ceiling) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.dead || b.state === 'burrow' || b.state === 'meltdown' || b.def.flying || b.def.ceiling) continue;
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
        e.cd = (0.58 + Math.random() * 0.45) * (this.hazard?.atkCdMul || 1);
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
      const cdMul = this.hazard?.atkCdMul || 1;
      const pMul = this.hazard?.projSpd || 1;
      e.sprayCd -= dt;
      const maxR = isWeb ? 23 : 20;
      const los = dist < maxR && w.los(e.pos.x, e.pos.y + e.height * 0.9, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z);
      if (!lured && los && e.sprayCd <= 0 && !p.dead && !p.downed) {
        e.sprayCd = ((isWeb ? 2.9 : 2.4) + Math.random() * 0.8) * cdMul;
        this.spit(e, e.pos.x, e.pos.y + e.height * 0.9, e.pos.z, p.pos.x, p.pos.y + 0.85, p.pos.z, (isWeb ? 23 : 17) * pMul, isWeb ? 5 : 11, isWeb ? 'web' : 'acid', def.dmg);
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
        e.sprayCd = 3.5 * (this.hazard?.atkCdMul || 1);
        e.burst = 5;
        e.burstT = 0;
        e.sprayYaw = Math.atan2(dx, dz);
      }
      if (e.burst > 0) {
        e.burstT -= dt;
        if (e.burstT <= 0) {
          e.burstT = 0.095;
          e.burst--;
          const ax = Math.sin(e.sprayYaw ?? e.yaw), az = Math.cos(e.sprayYaw ?? e.yaw);
          for (let i = 0; i < 5; i++) {
            G.fx.p(e.pos.x + ax * 1.4, e.pos.y + 1.0, e.pos.z + az * 1.4, ax * 13 + (Math.random() - 0.5) * 6, 1 + Math.random() * 2, az * 13 + (Math.random() - 0.5) * 6, 0.5, 0.36, 0.95, 0x9dff4a, 0.68, 2, 1.2);
          }
          // 真实锥形判定：绕到禁卫背后可完全规避正面酸雾吐息！
          const toDot = (dx * ax + dz * az) / (distH || 1);
          if (!p.dead && !p.downed && distH < 7.5 && toDot > 0.54 && Math.abs(p.pos.y - e.pos.y) < 2.5) this.hurtPlayer(e, 6.5);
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
        e.burstT = 0.17;
        e.burst--;
        const pMul = this.hazard?.projSpd || 1;
        this.spit(e, e.pos.x, e.pos.y - 0.1, e.pos.z, p.pos.x, p.pos.y + 0.8, p.pos.z, 28 * pMul, 2, 'acid', def.dmg, true);
        G.audio.play('spit', { pos: e.pos, vol: 0.7, pitch: 1.3 });
      }
    } else if (e.cd <= 0 && dist < def.reach && !p.dead && !p.downed && w.los(e.pos.x, e.pos.y, e.pos.z, p.pos.x, p.pos.y + 0.9, p.pos.z)) {
      e.cd = (2.7 + Math.random()) * (this.hazard?.atkCdMul || 1);
      e.burst = 3;
      e.burstT = 0.32;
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

  // ---------- 洞顶捕食触手（黑暗穹顶伏击 + 嘶鸣预警 + 伸缩抓捕） ----------
  updateLeech(e, dt) {
    const G = this.G;
    const p = G.player;
    const w = G.world;
    e.phase += dt * 3.0;
    if (e.glowSrc) {
      e.glowSrc.x = e.pos.x; e.glowSrc.y = e.pos.y - 0.7; e.glowSrc.z = e.pos.z;
    }

    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
    const horiz = Math.hypot(dx, dz);
    const drop = e.pos.y - (p.pos.y + 1.35);
    const canSee = !p.dead && !p.downed && !G.mission.inPod && !G.mission.invuln && drop > 1.8 && drop < 15.5 && horiz < 5.0 && (!p.grabbedBy || p.grabbedBy === e);

    if (e.leechState === 'idle') {
      e.tentLen = damp(e.tentLen, 0, 8, dt);
      if (e.glowSrc) e.glowSrc.intensity = 12 + Math.sin(e.phase * 2) * 3;
      if (canSee && horiz < 4.5 && w.los(e.pos.x, e.pos.y - 0.8, e.pos.z, p.pos.x, p.pos.y + 1.2, p.pos.z)) {
        e.leechState = 'telegraph';
        e.leechT = 0.88;
        this.markSeen('leech');
        G.audio.play('leechHiss', { pos: e.pos, vol: 1, ref: 20 });
        G.hud.toast('小心洞顶！捕食触手正在垂下！');
      }
    } else if (e.leechState === 'telegraph') {
      e.leechT -= dt;
      const prog = clamp(1 - e.leechT / 0.88, 0, 1);
      e.tentLen = Math.max(0.5, drop * prog);
      if (e.glowSrc) e.glowSrc.intensity = 46;
      if (!canSee || horiz > 5.8 || p.dead || p.downed) {
        e.leechState = 'idle';
      } else if (e.leechT <= 0) {
        e.leechState = 'grab';
        e.biteCd = 0.45;
        p.grabbedBy = e;
        p.grapple = null;
        p.zip = null;
        p.vel.set(0, 0, 0);
        G.mission.dropCarry();
        G.mission.radio('leechGrab');
        G.hud.banner('被洞顶捕食触手抓住了！', '队友与岩蜂 X-17 正在紧急火力营救！');
      }
    } else if (e.leechState === 'grab') {
      if (p.dead || p.downed || p.grabbedBy !== e) {
        if (p.grabbedBy === e) p.grabbedBy = null;
        e.leechState = 'idle';
      } else {
        // 将玩家缓缓拉向穹顶口囊并持续吸血
        const targetY = Math.max(p.pos.y, e.pos.y - 2.65);
        p.pos.x = damp(p.pos.x, e.pos.x, 6, dt);
        p.pos.z = damp(p.pos.z, e.pos.z, 6, dt);
        p.pos.y = damp(p.pos.y, targetY, 2.2, dt);
        e.tentLen = Math.max(0.6, e.pos.y - (p.pos.y + 1.1));
        if (e.glowSrc) e.glowSrc.intensity = 58;
        e.biteCd -= dt;
        if (e.biteCd <= 0) {
          e.biteCd = 0.52;
          p.damage(e.def.dmg * 0.45 * e.dmgMul, e.pos, 'melee');
          G.fx.burst(p.pos.x, p.pos.y + 1.35, p.pos.z, 6, 0xff3b52, { speed: 3, life: 0.3, size: 0.16, grav: 4 });
        }
      }
    }

    // 渲染垂挂伸缩猩红触手 + 发光利爪
    if (e.tentMesh && e.clawMesh) {
      const show = e.tentLen > 0.25;
      e.tentMesh.visible = show;
      e.clawMesh.visible = show;
      if (show) {
        const tx = e.leechState === 'idle' ? e.pos.x : damp(e.clawMesh.position.x || e.pos.x, p.pos.x, 12, dt);
        const tz = e.leechState === 'idle' ? e.pos.z : damp(e.clawMesh.position.z || e.pos.z, p.pos.z, 12, dt);
        const topY = e.pos.y - 0.65;
        const botY = topY - e.tentLen;
        const midX = (e.pos.x + tx) * 0.5, midY = (topY + botY) * 0.5, midZ = (e.pos.z + tz) * 0.5;
        const vdx = tx - e.pos.x, vdy = botY - topY, vdz = tz - e.pos.z;
        const segLen = Math.hypot(vdx, vdy, vdz) || 0.5;
        e.tentMesh.position.set(midX, midY, midZ);
        e.tentMesh.scale.set(1, segLen, 1);
        _vdir.set(vdx / segLen, vdy / segLen, vdz / segLen);
        e.tentMesh.quaternion.setFromUnitVectors(_down, _vdir);
        e.clawMesh.position.set(tx, botY, tz);
        e.clawMesh.rotation.y += dt * 5;
      }
    }
  }

  // ---------- 熔岩巨爆虫 / 24K 黄金巨爆虫（掘岩穿墙 + 炽热震地 + 死后临界熔毁！） ----------
  updateDetonator(e, dt, lure) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const def = e.def;
    const gold = !!def.golden;
    let tx = p.pos.x, ty = p.pos.y, tz = p.pos.z;
    let lured = false;
    if (lure && Math.hypot(lure.x - e.pos.x, lure.z - e.pos.z) < 20) {
      tx = lure.x; ty = lure.y; tz = lure.z;
      lured = true;
    }
    const dx = tx - e.pos.x, dz = tz - e.pos.z;
    const distH = Math.hypot(dx, dz) || 1;
    const dist = Math.hypot(dx, ty - e.pos.y, dz);

    if (e.glowSrc) {
      e.glowSrc.x = e.pos.x; e.glowSrc.y = e.pos.y + 2.65; e.glowSrc.z = e.pos.z;
      e.glowSrc.intensity = (gold ? 54 : 46) + Math.sin(e.phase * 3) * 10;
    }
    if (Math.random() < dt * 16) {
      G.fx.p(e.pos.x + (Math.random() - 0.5) * 2.2, e.pos.y + 1.8 + Math.random() * 1.4, e.pos.z + (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.2, 2.2 + Math.random() * 1.8, (Math.random() - 0.5) * 1.2, 0.5, 0.24, 0.04, gold ? 0xffe466 : 0xff7a1a, 0.9, -0.8, 1.4, true, true);
    }

    if (e.state === 'spawn') {
      e.stateT += dt;
      const k = clamp(e.stateT / 1.1, 0, 1);
      e.pos.y = e.spawnY - e.height * 0.85 * (1 - k);
      if (k >= 1) { e.pos.y = e.spawnY; e.state = 'chase'; e.stateT = 0; }
      return;
    }

    // 炽热震地冲击波攻击
    e.slamCd -= dt;
    if (e.state === 'attack') {
      e.stateT += dt;
      if (!e.atkDone && e.stateT > 0.72) {
        e.atkDone = true;
        G.fx.ring(e.pos.x, e.pos.y + 0.35, e.pos.z, gold ? 0xffe066 : 0xff7a1a, 0.8, 6.8, 0.45);
        G.fx.burst(e.pos.x, e.pos.y + 1.2, e.pos.z, 26, gold ? 0xffe466 : 0xff8a24, { speed: 9, life: 0.5, size: 0.42, grav: 5 });
        G.audio.play('slam', { pos: e.pos, vol: 1, ref: 18 });
        G.fx.addShake(clamp(0.95 - distH * 0.04, 0.12, 0.95));
        if (!lured && !p.dead && !p.downed && dist < 6.4) {
          this.hurtPlayer(e, def.dmg * 0.85);
          p.vel.x += (dx / distH) * 11;
          p.vel.z += (dz / distH) * 11;
          p.vel.y += 5.0;
        }
      }
      if (e.stateT > 1.15) { e.state = 'chase'; e.stateT = 0; }
      this.applyMove(e, dt, 0, 0, 0);
      return;
    }

    if (!lured && !p.dead && !p.downed && dist < def.reach + 0.8 && e.slamCd <= 0) {
      e.state = 'attack';
      e.stateT = 0;
      e.atkDone = false;
      e.slamCd = 3.6 + Math.random() * 1.4;
      G.audio.play('screechBig', { pos: e.pos, vol: 1, ref: 18, pitch: 0.65 });
      return;
    }

    // 掘岩穿墙直线逼近！
    const slow = e.slowT > 0 ? e.slowMul : 1;
    const mx = dx / distH, mz = dz / distH;
    this.applyMove(e, dt, mx * e.speed * slow, mz * e.speed * slow, 0);
    if (Math.hypot(e.vel.x, e.vel.z) < 0.55 && distH > 3.2) {
      e.stuckT += dt;
      if (e.stuckT > 0.42) {
        e.stuckT = 0;
        const fx = e.pos.x + mx * 2.4, fy = e.pos.y + 1.7, fz = e.pos.z + mz * 2.4;
        if (w.sample(fx, fy, fz) > -0.1) {
          const res = w.digSphere(fx, fy, fz, 2.75, 3);
          w.scorchSphere(fx, fy, fz, 2.75, gold ? MAT.GOLD : MAT.SCORCH, 0.95);
          G.mission.onDig(res, fx, fy, fz);
          G.fx.debris(fx, fy, fz, 10, w.biome.rockB, 6.5, 1.3);
          G.audio.play('dig', { pos: e.pos, vol: 0.95 });
          G.fx.addShake(clamp(0.42 - distH * 0.015, 0.05, 0.42));
        }
      }
    } else e.stuckT = 0;
  }

  // ---------- 铁甲压迫虫（不可破坏正面重盾 + 掘岩压迫 + 强击退震地！） ----------
  updateOppressor(e, dt, lure) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const def = e.def;
    let tx = p.pos.x, ty = p.pos.y, tz = p.pos.z;
    let lured = false;
    if (lure && Math.hypot(lure.x - e.pos.x, lure.z - e.pos.z) < 18) {
      tx = lure.x; ty = lure.y; tz = lure.z;
      lured = true;
    }
    const dx = tx - e.pos.x, dz = tz - e.pos.z;
    const distH = Math.hypot(dx, dz) || 1;
    const dist = Math.hypot(dx, ty - e.pos.y, dz);

    if (e.state === 'spawn') {
      e.stateT += dt;
      const k = clamp(e.stateT / 0.9, 0, 1);
      e.pos.y = e.spawnY - e.height * 0.85 * (1 - k);
      if (k >= 1) { e.pos.y = e.spawnY; e.state = 'chase'; e.stateT = 0; }
      return;
    }

    e.slamCd -= dt;
    if (e.state === 'attack') {
      e.stateT += dt;
      if (!e.atkDone && e.stateT > 0.58) {
        e.atkDone = true;
        G.fx.ring(e.pos.x, e.pos.y + 0.3, e.pos.z, 0x82ff4a, 0.6, 6.5, 0.42);
        G.fx.debris(e.pos.x, e.pos.y + 0.4, e.pos.z, 14, w.biome.rockB, 7, 1.2);
        G.audio.play('slam', { pos: e.pos, vol: 0.95, ref: 15, pitch: 0.88 });
        G.fx.addShake(0.68);
        if (!lured && !p.dead && !p.downed && dist < 6.2) {
          this.hurtPlayer(e, def.dmg);
          p.vel.x += (dx / distH) * 14.5;
          p.vel.z += (dz / distH) * 14.5;
          p.vel.y += 5.8;
        }
      }
      if (e.stateT > 0.96) { e.state = 'chase'; e.stateT = 0; }
      this.applyMove(e, dt, 0, 0, 0);
      return;
    }

    if (!lured && !p.dead && !p.downed && dist < 5.0 && e.slamCd <= 0) {
      e.state = 'attack';
      e.stateT = 0;
      e.atkDone = false;
      e.slamCd = 4.4 + Math.random() * 1.4;
      G.audio.play('screechBig', { pos: e.pos, vol: 0.92, pitch: 0.78 });
      return;
    }

    this.steer(e, dt, 0, 0, distH, lured, tx, tz);
    // 铁甲压迫虫拒绝绕路卡死：遇到窄岩直接掘穿推进！
    if (Math.hypot(e.vel.x, e.vel.z) < 0.45 && distH > 3.2) {
      e.stuckT += dt;
      if (e.stuckT > 0.55) {
        e.stuckT = 0;
        const fx = e.pos.x + Math.sin(e.yaw) * 2.0, fy = e.pos.y + 1.2, fz = e.pos.z + Math.cos(e.yaw) * 2.0;
        if (w.sample(fx, fy, fz) > -0.1) {
          const res = w.digSphere(fx, fy, fz, 2.2, 3);
          G.mission.onDig(res, fx, fy, fz);
          G.fx.debris(fx, fy, fz, 7, w.biome.rockB, 5.5, 1.0);
          G.audio.play('dig', { pos: e.pos, vol: 0.85 });
        }
      }
    }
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
      if (e.armorBroken) { r *= 1.12; g *= 1.03; b *= 0.92; }
      if (e.boss && e.shell <= 0) { r *= 1.35; g *= 0.9; b *= 0.72; }
      if (e.burn > 0) {
        const bk = 0.88 + 0.24 * Math.sin(e.phase * 4 + e.burn * 14);
        r *= 1.75 * bk; g *= 0.78 * bk; b *= 0.36;
      }
      if (e.frozen > 0) { r *= 0.62; g *= 1.28; b *= 2.32; }
      if (e.type === 'exploder' || e.def.detonator) {
        const k = 0.85 + 0.42 * Math.sin(e.phase * 3 + e.stateT * 10);
        r *= k * 1.22; g *= k; b *= k * 0.92;
      }
      let extraScale = 1;
      if (e.state === 'meltdown') {
        const mf = 1 - clamp(e.meltT / e.meltMax, 0, 1);
        extraScale = 1 + mf * 0.36;
        const pulse = Math.sin(e.meltT * 28) > 0 ? 2.6 : 1.35;
        r = (e.def.golden ? 1.5 : 1.8) * pulse;
        g = (e.def.golden ? 1.3 : 0.85) * pulse;
        b = 0.45 * pulse;
      }
      if (e.flash > 0) { r = g = b = 3.0; }

      let pitch = 0;
      if (e.state === 'attack' && !e.boss) pitch = Math.sin(clamp(e.stateT / e.atkDur, 0, 1) * Math.PI) * 0.38;
      if ((e.boss || e.def.detonator || e.def.oppressor) && e.state === 'attack') pitch = e.stateT < 0.7 ? -0.36 * Math.min(1, e.stateT / 0.45) : 0.24;
      if (e.charge) pitch = -0.14;
      const bobY = e.frozen > 0 || e.def.ceiling ? 0 : e.def.flying ? Math.sin(e.phase * 0.5) * 0.16 : Math.sin(e.phase * 2) * 0.032 * sc;
      _q.setFromEuler(_e.set(pitch, e.yaw, 0, 'YXZ'));
      _p.set(e.pos.x, e.pos.y + bobY, e.pos.z);
      _s.set(sc * extraScale, sc * extraScale, sc * extraScale);
      _m.compose(_p, _q, _s);
      ms.body.setMatrixAt(idx, _m);
      ms.body.instanceColor.setXYZ(idx, r, g, b);

      const py = e.model.pivotY;
      const ang = e.frozen > 0 ? 0 : e.def.flying ? 0.15 + Math.sin(e.phase) * 0.62 : Math.sin(e.phase) * 0.3;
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
    for (const e of this.list) this._cleanupEnemyExtras(e);
    if (this._tentGeo) { this._tentGeo.dispose(); this._tentMat.dispose(); this._clawGeo.dispose(); this._clawMat.dispose(); }
    for (const t in this.meshes) {
      const ms = this.meshes[t];
      for (const k of ['body', 'legsA', 'legsB']) {
        this.G.scene.remove(ms[k]);
        ms[k].geometry.dispose();
      }
    }
  }
}
