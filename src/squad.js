// 四人合作小队系统：统一管理 AI 职业队友（离线/缺位补位）与在线真联机玩家角色
// 真正落实 DRG 四职业协同：钻机手钻穿压实土+火墙控场、工程师高矿打平台+架炮台、枪手开护盾救人+火力压制、侦察兵射穹顶照明弹+高机动采矿救援
import * as THREE from 'three';
import { CLASSES } from './data.js';
import { MAT, MAT_INFO } from './materials.js';
import { buildDwarf } from './models.js';
import { clamp, damp, angleDiff } from './util.js';

const ALL_CLASSES = ['driller', 'engineer', 'gunner', 'scout'];
const BOT_NAMES = {
  driller: '铁锤 · 钻机手',
  engineer: '齿轮 · 工程师',
  gunner: '雷霆 · 枪手',
  scout: '飞鹰 · 侦察兵',
};
const SALUTES = [
  '岩神启动！',
  '破岩开道，兄弟们！',
  '四矮齐心，其利断岩！',
  '不丢下任何一个战友！',
  '干得漂亮，伙计！',
];

const _v = new THREE.Vector3();

export class SquadSystem {
  constructor(G, opts = {}) {
    this.G = G;
    this.mode = opts.mode || 'squad'; // 'solo' | 'squad' | 'coop'
    this.members = []; // 除本地玩家之外的队友（AI 或 真人远程玩家）
    this.models = {};
    this._t = 0;
    this._wipeTimer = 0;

    if (this.mode === 'squad') {
      // 补齐其余 3 个不同职业的 AI 矮人队友，组成完整 4 职业协作小队
      const myCls = G.player.clsId;
      const others = ALL_CLASSES.filter((c) => c !== myCls);
      others.forEach((clsId, idx) => {
        this.addMember({
          id: `bot-${clsId}`,
          name: BOT_NAMES[clsId],
          clsId,
          isBot: true,
          slotIdx: idx,
        });
      });
    } else if (this.mode === 'coop' && Array.isArray(opts.roster)) {
      let slotIdx = 0;
      for (const r of opts.roster) {
        if (r.isLocal) continue;
        this.addMember({
          id: r.id,
          name: r.name || BOT_NAMES[r.clsId] || '矮人矿工',
          clsId: r.clsId || 'driller',
          isBot: !!r.isBot,
          slotIdx: slotIdx++,
        });
      }
    }
  }

  _getModel(clsId) {
    if (!this.models[clsId]) this.models[clsId] = buildDwarf(clsId);
    return this.models[clsId];
  }

  addMember({ id, name, clsId, isBot = true, slotIdx = 0 }) {
    if (this.members.find((m) => m.id === id)) return null;
    const G = this.G;
    const def = CLASSES[clsId] || CLASSES.driller;
    const md = this._getModel(clsId);

    const group = new THREE.Group();
    const body = new THREE.Mesh(md.body, G.propMat);
    const legL = new THREE.Mesh(md.legL, G.propMat);
    const legR = new THREE.Mesh(md.legR, G.propMat);
    const armR = new THREE.Mesh(md.armR, G.propMat);
    const supportArm = new THREE.Mesh(md.supportArm, G.propMat);
    const relaxedArm = new THREE.Mesh(md.relaxedArm, G.propMat);
    const saluteArm = new THREE.Mesh(md.saluteArm, G.propMat);
    body.castShadow = body.receiveShadow = true;
    legL.receiveShadow = legR.receiveShadow = armR.receiveShadow = true;
    supportArm.receiveShadow = relaxedArm.receiveShadow = saluteArm.receiveShadow = true;
    legL.position.set(0, 0.56, 0);
    legR.position.set(0, 0.56, 0);
    armR.position.set(0.34, 0.92, 0);
    saluteArm.position.set(0.34, 0.92, 0);
    saluteArm.visible = relaxedArm.visible = false;
    group.add(body, legL, legR, armR, supportArm, relaxedArm, saluteArm);
    G.scene.add(group);

    // 围绕出生点后侧扇形站位（绝不挡住玩家出舱第一眼黄金视线！）
    const sp = G.player.pos;
    const rearAng = (G.player.yaw || 0) + (slotIdx - 1) * 0.85;
    let sx = sp.x + Math.sin(rearAng) * 2.8;
    let sz = sp.z + Math.cos(rearAng) * 2.8;
    const gy = G.world.groundBelow(sx, sp.y + 3, sz, 7);
    const sy = gy !== null ? gy : sp.y;
    group.position.set(sx, sy, sz);

    // 队友头灯光源（柔和优先级，既照亮队友身形又绝不挤占主火光）
    const lampSrc = {
      x: sx, y: sy + 1.45, z: sz,
      color: new THREE.Color(md.visor),
      intensity: 14,
      dist: 10,
      on: true,
      priority: 15,
      haloSize: 0.95,
      haloAlpha: 0.16,
    };
    G.fx.sources.push(lampSrc);

    const member = {
      id,
      name,
      clsId,
      cls: def,
      color: def.color,
      isBot,
      slotIdx,
      group,
      body,
      legL,
      legR,
      armR,
      supportArm,
      relaxedArm,
      saluteArm,
      lampSrc,
      pos: new THREE.Vector3(sx, sy, sz),
      targetPos: new THREE.Vector3(sx, sy, sz),
      vel: new THREE.Vector3(),
      yaw: G.player.yaw,
      targetYaw: G.player.yaw,
      pitch: 0,
      maxHp: def.hp + 15,
      hp: def.hp + 15,
      maxShield: def.shield,
      shield: def.shield,
      shieldTimer: 0,
      downed: false,
      reviveProg: 0,
      reviving: null, // 目标对象（'player' 或 member）
      inPod: false,
      walkPhase: slotIdx * 1.7,
      saluteT: 0,
      roleText: '就绪',
      // AI 冷却与拟真点射换弹节奏
      fireCd: 0.4 + slotIdx * 0.2,
      burstLeft: 6,
      utilCd: 4 + slotIdx * 2,
      mineCd: 0,
      order: null,
      orderT: 0,
      targetEnemy: null,
      scanT: 0.2 * slotIdx,
      hurtCd: 0,
    };
    this.members.push(member);
    return member;
  }

  removeMember(id) {
    const idx = this.members.findIndex((m) => m.id === id);
    if (idx < 0) return;
    const m = this.members[idx];
    this.G.scene.remove(m.group);
    const lk = this.G.fx.sources.indexOf(m.lampSrc);
    if (lk >= 0) this.G.fx.sources.splice(lk, 1);
    this.members.splice(idx, 1);
  }

  hasAliveAlly() {
    return this.members.some((m) => !m.downed);
  }

  allDowned() {
    return this.G.player.downed && !this.hasAliveAlly();
  }

  // 全队响应 V 岩铁敬礼
  saluteAll(fromRemote = false) {
    const G = this.G;
    let delay = 0;
    for (const m of this.members) {
      if (m.downed || !m.isBot) continue;
      m.saluteT = 1.45;
      G.fx.burst(m.pos.x, m.pos.y + 1.5, m.pos.z, 6, m.cls.color, { speed: 2.5, life: 0.4, size: 0.18, grav: -1, sharp: true });
      delay++;
    }
    if (delay > 0 && !fromRemote) {
      const speaker = this.members.find((m) => m.isBot && !m.downed);
      if (speaker) {
        const line = SALUTES[Math.floor(Math.random() * SALUTES.length)];
        G.hud.toast(`${speaker.name}：「${line}」`);
      }
    }
  }

  // 响应 T / 中键激光标记指令，触发四职业专属联动！
  command(info) {
    const G = this.G;
    const bots = this.members.filter((m) => m.isBot && !m.downed);
    if (!bots.length) return false;

    if (info.kind === 'enemy' && info.enemy && !info.enemy.dead) {
      for (const b of bots) {
        b.targetEnemy = info.enemy;
        b.order = { type: 'attack', x: info.x, y: info.y, z: info.z, enemy: info.enemy };
        b.orderT = 16;
        b.roleText = '集火目标';
      }
      G.hud.toast(`小队全员：集火 ${info.enemy.name}！`);
      return true;
    }

    // 标记压实土 -> 钻机手冲锋钻穿！
    if (info.mat === MAT.DIRT) {
      const driller = bots.find((b) => b.clsId === 'driller') || bots[0];
      driller.order = { type: 'drill', x: info.x, y: info.y, z: info.z };
      driller.orderT = 18;
      driller.roleText = '钻穿压实土';
      G.hud.toast(`${driller.name}：交给我，动力钻机开路！`);
      return true;
    }

    // 标记矿脉 -> 若高墙矿则触发 工程师打平台 + 侦察兵采矿 经典连招！
    if (info.kind === 'mine') {
      const isHigh = info.y > G.player.pos.y + 2.3;
      const eng = bots.find((b) => b.clsId === 'engineer');
      const scout = bots.find((b) => b.clsId === 'scout');
      const miner = scout || bots[0];
      if (isHigh && eng) {
        eng.order = { type: 'platform', x: info.x, y: info.y, z: info.z, nx: info.nx || 0, ny: info.ny || 0, nz: info.nz || 0 };
        eng.orderT = 12;
        eng.roleText = '架设平台';
      }
      if (miner) {
        miner.order = { type: 'mine', x: info.x, y: info.y, z: info.z, mat: info.mat, label: info.label };
        miner.orderT = 16;
        miner.roleText = '开采矿脉';
      }
      G.hud.toast(isHigh && eng ? `${eng.name}打平台 + ${miner.name}上高墙采矿！` : `${miner.name}：前去开采${info.label || '矿脉'}！`);
      return true;
    }

    // 标记黑暗穹顶 -> 侦察兵射高能照明弹！
    if (info.kind === 'light') {
      const scout = bots.find((b) => b.clsId === 'scout');
      if (scout) {
        scout.order = { type: 'flare', x: info.x, y: info.y, z: info.z };
        scout.orderT = 8;
        scout.roleText = '照明弹发射';
        G.hud.toast(`${scout.name}：高能照明弹上膛！`);
        return true;
      }
    }
    return false;
  }

  // 本地玩家靠近按 E 救援倒地队友（AI 或真人均适用）
  findDownedNear(pos, maxDist = 2.8) {
    let best = null, bd = maxDist;
    for (const m of this.members) {
      if (!m.downed) continue;
      const d = m.pos.distanceTo(pos);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  reviveMember(m, fromNetwork = false) {
    if (!m || !m.downed) return false;
    const G = this.G;
    m.downed = false;
    m.reviveProg = 0;
    m.hp = Math.round(m.maxHp * 0.65);
    m.shield = m.maxShield;
    m.roleText = '重返战斗';
    m.saluteT = 1.0;
    G.audio.play('revive', { pos: m.pos, vol: 0.9 });
    G.fx.burst(m.pos.x, m.pos.y + 1.0, m.pos.z, 16, 0x7dffb0, { speed: 4, life: 0.55, size: 0.22, grav: -2, sharp: true });
    G.hud.pickup(`已扶起 ${m.name}！不丢下任何兄弟！`, '#7dffb0');
    if (!fromNetwork && G.coop && G.coop.connected) {
      G.coop.sendEvent('revive', { targetId: m.id });
    }
    return true;
  }

  // 敌人攻击时也会波及就近的矮人队友（真实四人抗压！）
  damageMember(m, dmg) {
    if (!m || m.downed || !m.isBot || this.G.mission.invuln) return;
    if (m.hurtCd > 0) return;
    m.hurtCd = 0.28;
    // 在护盾罩内享受 60% 减伤
    for (const z of this.G.weapons.zones) {
      if (z.type === 'shield' && Math.hypot(m.pos.x - z.x, m.pos.z - z.z) < z.r) {
        dmg *= 0.35;
        break;
      }
    }
    m.shieldTimer = 4.0;
    if (m.shield > 0) {
      const ab = Math.min(m.shield, dmg);
      m.shield -= ab;
      dmg -= ab;
    }
    if (dmg > 0) m.hp -= dmg;
    if (m.hp <= 0) {
      m.hp = 0;
      m.downed = true;
      m.reviveProg = 0;
      m.roleText = '倒地求救';
      this.G.hud.toast(`警告：${m.name} 倒下了！快去救援（靠近按 E）`);
      this.G.audio.play('hurt', { pos: m.pos, vol: 0.7 });
    }
  }

  // 远程联机状态帧更新
  applyRemoteState(id, st) {
    let m = this.members.find((x) => x.id === id);
    if (!m) {
      m = this.addMember({ id, name: st.name || '联机矿工', clsId: st.clsId || 'driller', isBot: false, slotIdx: this.members.length });
    }
    if (!m) return;
    m.isBot = false;
    m.targetPos.set(st.x, st.y, st.z);
    m.targetYaw = st.yaw || 0;
    m.pitch = st.pitch || 0;
    m.hp = st.hp ?? m.hp;
    m.maxHp = st.maxHp ?? m.maxHp;
    m.shield = st.shield ?? m.shield;
    m.maxShield = st.maxShield ?? m.maxShield;
    m.downed = !!st.downed;
    m.inPod = !!st.inPod;
    if (st.salute) m.saluteT = 1.4;
    m.roleText = m.downed ? '倒地求救' : m.inPod ? '已登舱' : '在线协同';
  }

  // ---------- 辅助：采矿直接存入团队共享矿骡/背包 ----------
  _botCollectOre(m, x, y, z, r = 1.8) {
    const G = this.G;
    const mined = G.world.digSphere(x, y, z, r, 2);
    G.mission.destroyOutcropsNear(x, y, z, r);
    let gotAny = false;
    for (const k in mined) {
      const mid = Number(k);
      const info = MAT_INFO[mid];
      if (!info || !info.res) continue;
      const amt = Math.max(1, Math.round(mined[k] * 0.95));
      if (info.res === 'nitra') G.mission.nitra += amt;
      else if (info.res === 'redsugar') m.hp = Math.min(m.maxHp, m.hp + amt * 2);
      else if (G.mission.banked[info.res] !== undefined) G.mission.banked[info.res] += amt;
      gotAny = true;
    }
    if (gotAny) {
      G.mission.checkPrimary();
      G.mission.updateObjectives();
      G.audio.play('mine', { pos: { x, y, z }, vol: 0.65 });
      G.fx.burst(x, y, z, 10, 0x7dffb0, { speed: 4, life: 0.45, size: 0.18, grav: 6, sharp: true });
    }
    return gotAny;
  }

  // ---------- 每帧更新 ----------
  update(dt) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    this._t += dt;

    // 检查是否全员倒地
    if (this.mode !== 'solo' && p.downed && !p.dead && !G.mission.over) {
      if (!this.hasAliveAlly()) {
        this._wipeTimer += dt;
        if (this._wipeTimer > 1.8) {
          p.dead = true;
          G.mission.fail('death');
        }
      } else {
        this._wipeTimer = 0;
      }
    }

    for (const m of this.members) {
      if (m.hurtCd > 0) m.hurtCd -= dt;
      if (m.saluteT > 0) m.saluteT = Math.max(0, m.saluteT - dt);

      if (!m.isBot) {
        // 联机真人平滑插值
        const moved = m.pos.distanceTo(m.targetPos);
        m.pos.lerp(m.targetPos, clamp(dt * 12, 0, 1));
        m.yaw += angleDiff(m.yaw, m.targetYaw) * clamp(dt * 14, 0, 1);
        this._applyVisual(m, moved > 0.04 ? 4.5 : 0, dt);
        continue;
      }

      // AI 护盾自动回复
      if (!m.downed) {
        if (m.shieldTimer > 0) m.shieldTimer -= dt;
        else if (m.shield < m.maxShield) m.shield = Math.min(m.maxShield, m.shield + 12 * dt);
      }

      if (m.downed) {
        m.roleText = '倒地求救';
        this._applyVisual(m, 0, dt);
        continue;
      }

      // 受到附近敌虫碰撞伤害（随危险等级真实缩放：低危稳健护航，HAZ 4-5 同样会被虫群压倒，触发真实救人协作！）
      if (G.mission.state !== 'dropping' && !G.mission.invuln) {
        for (const e of G.enemies.list) {
          if (e.dead || e.state !== 'chase') continue;
          const dd = Math.hypot(e.pos.x - m.pos.x, e.pos.z - m.pos.z);
          if (dd < 1.35 && Math.abs(e.pos.y - m.pos.y) < 1.8) {
            this.damageMember(m, e.def.dmg * 0.44 * (e.dmgMul || 1));
            break;
          }
        }
      }

      if (m.fireCd > 0) m.fireCd -= dt;
      if (m.utilCd > 0) m.utilCd -= dt;
      if (m.orderT > 0) {
        m.orderT -= dt;
        if (m.orderT <= 0) m.order = null;
      }

      // ---------- AI 决策优先级 ----------
      // 0. 玩家被洞顶捕食触手抓起：全队立即紧急抬头集火营救！
      if (p.grabbedBy && !p.grabbedBy.dead) {
        const lc = p.grabbedBy;
        m.targetEnemy = lc;
        m.roleText = '营救触手！';
        const dLc = Math.hypot(lc.pos.x - m.pos.x, lc.pos.z - m.pos.z);
        if (dLc > 11) this._moveBotToward(m, lc.pos.x, p.pos.y, lc.pos.z, 7.2, dt);
        this._botShootNearest(m, 34, dt, lc);
        this._applyVisual(m, dLc > 11 ? 6.5 : 0, dt);
        continue;
      }

      // 1. 救援倒地玩家或倒地队友（最高优先级！枪手先丢护盾罩！）
      let rescueTarget = null;
      if (p.downed && !p.dead) rescueTarget = { isPlayer: true, pos: p.pos, name: '你' };
      else {
        const downedAlly = this.members.find((o) => o !== m && o.downed);
        if (downedAlly) rescueTarget = { isPlayer: false, member: downedAlly, pos: downedAlly.pos, name: downedAlly.name };
      }

      if (rescueTarget) {
        // 只派最近的一名存活 AI 去贴身扶人（若是枪手则顺手给盾）
        const myDist = m.pos.distanceTo(rescueTarget.pos);
        const closer = this.members.some((o) => o !== m && o.isBot && !o.downed && o.pos.distanceTo(rescueTarget.pos) + 0.5 < myDist);
        if (!closer || m.clsId === 'gunner') {
          m.roleText = `救援${rescueTarget.name}`;
          if (m.clsId === 'gunner' && m.utilCd <= 0 && myDist < 6.5) {
            m.utilCd = 18;
            G.weapons.addZone('shield', rescueTarget.pos.x, rescueTarget.pos.y + 0.3, rescueTarget.pos.z, 3.8, 9.0, {});
            G.audio.play('shieldUp', { pos: rescueTarget.pos, vol: 0.85 });
            G.hud.toast(`${m.name}：战术护盾展开，顶住！`);
          }
          const hDist = Math.hypot(m.pos.x - rescueTarget.pos.x, m.pos.z - rescueTarget.pos.z);
          if (hDist > 2.4 || Math.abs(m.pos.y - rescueTarget.pos.y) > 2.4) {
            this._moveBotToward(m, rescueTarget.pos.x, rescueTarget.pos.y, rescueTarget.pos.z, 6.8, dt);
          } else {
            m.reviveProg += dt;
            if (m.reviveProg >= 2.2) {
              m.reviveProg = 0;
              if (rescueTarget.isPlayer) {
                p.finishRevive();
                G.hud.toast(`${m.name} 扶起了你！岩神启动！`);
              } else {
                this.reviveMember(rescueTarget.member);
              }
            }
          }
          this._botShootNearest(m, 16, dt);
          this._applyVisual(m, myDist > 2.2 ? 6.2 : 0, dt);
          continue;
        }
      }

      // 2. 撤离阶段全速奔赴撤离舱
      if (G.mission.state === 'extract' || G.mission.state === 'pod') {
        const pod = G.mission.pod;
        const dp = Math.hypot(pod.x - m.pos.x, pod.z - m.pos.z);
        m.inPod = dp < 4.5 && Math.abs(pod.y - m.pos.y) < 4;
        m.roleText = m.inPod ? '已登舱掩护' : '冲刺撤离';
        const gx = pod.x + Math.cos(m.slotIdx * 2.1) * 2.2;
        const gz = pod.z + Math.sin(m.slotIdx * 2.1) * 2.2;
        const sp = dp > 2.8 ? 6.4 : 0;
        if (sp > 0) this._moveBotToward(m, gx, pod.y, gz, sp, dt);
        this._botShootNearest(m, 22, dt);
        this._applyVisual(m, sp, dt);
        continue;
      }

      // 3. 执行玩家的激光标记指令
      if (m.order) {
        const ord = m.order;
        const dOrd = Math.hypot(ord.x - m.pos.x, ord.y - m.pos.y, ord.z - m.pos.z);
        if (ord.type === 'drill') {
          if (dOrd > 2.8) {
            this._moveBotToward(m, ord.x, ord.y, ord.z, 6.2, dt);
          } else {
            // 钻机手轰鸣钻穿压实土或薄岩捷径！
            if (ord.shortcut) {
              const sc = ord.shortcut;
              const steps = Math.max(4, Math.ceil(Math.hypot(sc.bx - sc.ax, sc.by - sc.ay, sc.bz - sc.az) / 1.8));
              for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                const sx = sc.ax + (sc.bx - sc.ax) * t;
                const sy = sc.ay + (sc.by - sc.ay) * t;
                const sz = sc.az + (sc.bz - sc.az) * t;
                w.digSphere(sx, sy, sz, 2.25, 3);
                w.digSphere(sx, sy + 0.9, sz, 2.0, 3);
              }
              sc.used = true;
              G.audio.play('drill', { pos: m.pos, vol: 0.78 });
              G.fx.dust(ord.x, ord.y, ord.z, 16, [0.58, 0.44, 0.32], 1.3);
              G.hud.toast(`${m.name}：薄岩捷径已直穿！快走近路！`);
            } else {
              w.digSphere(ord.x, ord.y, ord.z, 2.6, 3);
              w.digSphere(ord.x, ord.y + 0.8, ord.z, 2.2, 3);
              G.audio.play('drill', { pos: m.pos, vol: 0.7 });
              G.fx.dust(ord.x, ord.y, ord.z, 12, [0.52, 0.36, 0.24], 1.1);
              G.hud.toast(`${m.name}：压实土通道已钻通！`);
            }
            m.order = null;
          }
          this._applyVisual(m, dOrd > 2.8 ? 5.8 : 0, dt);
          continue;
        }
        if (ord.type === 'platform') {
          const px = ord.x + (ord.nx || 0) * 0.9;
          const py = ord.y - 1.15;
          const pz = ord.z + (ord.nz || 0) * 0.9;
          w.addPlatform(px, py, pz, 2.35, 0.52);
          G.audio.play('platform', { pos: { x: px, y: py, z: pz }, vol: 0.8 });
          G.fx.tracer(m.pos.x, m.pos.y + 1.1, m.pos.z, px, py, pz, 0xffe066, 0.06, 0.22);
          G.fx.ring(px, py + 0.3, pz, 0xffe066, 0.4, 2.4, 0.4);
          m.order = null;
          m.utilCd = 8;
          this._applyVisual(m, 0, dt);
          continue;
        }
        if (ord.type === 'flare') {
          G.weapons.addFlare(ord.x, ord.y, ord.z, 1.8, 42, 36, false);
          G.fx.tracer(m.pos.x, m.pos.y + 1.2, m.pos.z, ord.x, ord.y, ord.z, 0xcfeaff, 0.05, 0.22);
          G.audio.play('flareGun', { pos: m.pos, vol: 0.75 });
          m.order = null;
          m.utilCd = 14;
          this._applyVisual(m, 0, dt);
          continue;
        }
        if (ord.type === 'mine') {
          if (dOrd > 3.6) {
            this._moveBotToward(m, ord.x, ord.y, ord.z, 6.2, dt);
          } else {
            this._botCollectOre(m, ord.x, ord.y, ord.z, 2.0);
            G.fx.tracer(m.pos.x, m.pos.y + 1.1, m.pos.z, ord.x, ord.y, ord.z, 0x7ae8ff, 0.04, 0.16);
            m.order = null;
          }
          this._applyVisual(m, dOrd > 3.6 ? 5.8 : 0, dt);
          continue;
        }
      }

      // 4. 四职业自主协同技能（无需玩家手动点指令也会默契配合！）
      this._runClassAutonomy(m, dt);

      // 5. 自动索敌开火 + 跟随小队阵型
      const engaged = this._botShootNearest(m, m.clsId === 'scout' ? 28 : 22, dt);
      const formAng = p.yaw + (m.slotIdx - 1) * 0.95;
      const fx = p.pos.x + Math.sin(formAng) * 4.2;
      const fz = p.pos.z + Math.cos(formAng) * 4.2;
      const distP = Math.hypot(fx - m.pos.x, p.pos.y - m.pos.y, fz - m.pos.z);

      let moveSp = 0;
      if (distP > 30) {
        // 掉队过远直接跟进到玩家附近安全落脚点（杜绝卡在深坑）
        const gy = w.groundBelow(fx, p.pos.y + 3, fz, 7);
        m.pos.set(fx, gy !== null ? gy : p.pos.y, fz);
      } else if (distP > 3.6) {
        moveSp = distP > 10 ? 6.5 : 4.8;
        this._moveBotToward(m, fx, p.pos.y, fz, moveSp, dt);
        if (!engaged) m.roleText = '伴随护航';
      } else if (!engaged) {
        m.roleText = '警戒掩护';
      }
      this._applyVisual(m, moveSp, dt);
    }
  }

  _runClassAutonomy(m, dt) {
    if (m.utilCd > 0) return;
    const G = this.G;
    const w = G.world;
    const p = G.player;

    if (m.clsId === 'scout') {
      // 侦察兵：自动瞄准当前大厅高穹顶/地标正上方发射高能照明弹，让整个立体洞窟豁然开朗！
      const nearFlare = G.weapons.flares.some((f) => Math.hypot(f.src.x - p.pos.x, f.src.z - p.pos.z) < 18);
      if (!nearFlare) {
        const curRoom = (G.gen.rooms || []).find((r) => Math.hypot(r.x - p.pos.x, r.z - p.pos.z) < Math.max(r.rx, r.rz) * 1.05);
        const tx = curRoom && curRoom.landmark ? (curRoom.landmark.x + p.pos.x) * 0.5 : p.pos.x + (Math.random() - 0.5) * 4;
        const tz = curRoom && curRoom.landmark ? (curRoom.landmark.z + p.pos.z) * 0.5 : p.pos.z + (Math.random() - 0.5) * 4;
        const h = w.raycast(tx, p.pos.y + 1.8, tz, 0, 1, 0, 20);
        const fx = h.hit ? h.x : tx;
        const fy = h.hit ? h.y - 0.45 : p.pos.y + 8;
        const fz = h.hit ? h.z : tz;
        G.weapons.addFlare(fx, fy, fz, 1.85, 42, 36, false);
        G.fx.tracer(m.pos.x, m.pos.y + 1.2, m.pos.z, fx, fy, fz, 0xcfeaff, 0.05, 0.24);
        G.audio.play('flareGun', { pos: m.pos, vol: 0.65 });
        m.roleText = '照明穹顶';
        m.utilCd = 19;
      } else {
        m.utilCd = 4;
      }
    } else if (m.clsId === 'driller') {
      // 钻机手：靠近章节压实土堵点自动冲上去钻开；撤离或贴近薄岩捷径时直穿近路！
      const plug = (G.gen.dirtPlugs || []).find((dp) => !dp.cleared && Math.hypot(dp.x - p.pos.x, dp.y - p.pos.y, dp.z - p.pos.z) < 14);
      if (plug) {
        plug.cleared = true;
        m.order = { type: 'drill', x: plug.x, y: plug.y, z: plug.z };
        m.orderT = 14;
        m.roleText = '钻穿压实土';
        m.utilCd = 12;
        G.hud.toast(`${m.name}：发现压实土墙，我来打通！`);
        return;
      }
      const shortcuts = (G.gen.affordanceSlots && G.gen.affordanceSlots.drillerShortcuts) || [];
      const nearSc = (G.mission.state === 'extract_ready' || G.mission.state === 'extract')
        ? shortcuts.find((sc) => !sc.used && (Math.hypot(sc.ax - p.pos.x, sc.az - p.pos.z) < 15 || Math.hypot(sc.bx - p.pos.x, sc.bz - p.pos.z) < 15))
        : null;
      if (nearSc) {
        const useA = Math.hypot(nearSc.ax - p.pos.x, nearSc.az - p.pos.z) <= Math.hypot(nearSc.bx - p.pos.x, nearSc.bz - p.pos.z);
        m.order = { type: 'drill', x: useA ? nearSc.ax : nearSc.bx, y: useA ? nearSc.ay : nearSc.by, z: useA ? nearSc.az : nearSc.bz, shortcut: nearSc };
        m.orderT = 16;
        m.roleText = '钻通撤离捷径';
        m.utilCd = 18;
        G.hud.toast(`${m.name}：前方薄岩可直穿近路，掩护我开钻！`);
      } else {
        m.utilCd = 3;
      }
    } else if (m.clsId === 'engineer') {
      // 工程师：战斗时优先在揭示台/双拱门等 defense_choke 高点架设炮台；平时见高墙矿脉自动垫塑钢平台！
      const aliveEnemies = G.enemies.list.filter((e) => !e.dead && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 26).length;
      if (aliveEnemies >= 3 && G.weapons.sentries.length < 2) {
        const chokes = (G.gen.affordanceSlots && G.gen.affordanceSlots.defenseChokes) || [];
        const choke = chokes.find((c) => !c.used && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 15 && Math.abs(c.y - p.pos.y) < 6);
        let sx = m.pos.x + Math.sin(m.yaw) * 1.4;
        let sz = m.pos.z + Math.cos(m.yaw) * 1.4;
        let syaw = m.yaw;
        let gy = w.groundBelow(sx, m.pos.y + 2, sz, 5);
        if (choke) {
          choke.used = true;
          sx = choke.x; sz = choke.z; gy = choke.y;
          syaw = Math.atan2(-(choke.lookX - sx), -(choke.lookZ - sz));
        }
        if (gy !== null) {
          G.weapons.deploySentryAt(sx, gy, sz, syaw, 200, 2);
          m.roleText = choke ? '高地架炮' : '炮台就位';
          m.utilCd = 24;
          G.hud.toast(choke ? `${m.name}：已在战术高点架设 LMG 哨戒炮台！` : `${m.name}：LMG 哨戒炮台已就位！`);
          return;
        }
      }
      const highVein = (G.gen.veins || []).find((v) => v.high && !v._platPlaced && Math.hypot(v.x - p.pos.x, v.z - p.pos.z) < 16 && Math.abs(v.y - p.pos.y) < 9);
      if (highVein) {
        highVein._platPlaced = true;
        const px = highVein.x + (highVein.nx || 0) * 0.9;
        const py = highVein.y - 1.15;
        const pz = highVein.z + (highVein.nz || 0) * 0.9;
        w.addPlatform(px, py, pz, 2.35, 0.52);
        G.fx.tracer(m.pos.x, m.pos.y + 1.1, m.pos.z, px, py, pz, 0xffe066, 0.06, 0.24);
        G.audio.play('platform', { pos: { x: px, y: py, z: pz }, vol: 0.7 });
        m.roleText = '高矿架台';
        m.utilCd = 14;
      } else {
        m.utilCd = 4;
      }
    } else if (m.clsId === 'gunner') {
      // 枪手：危急时刻扔战术护盾罩保命；探索跨谷/裂谷/观景台时自动架设跨谷滑索！
      const nearThreat = G.enemies.list.some((e) => !e.dead && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 12);
      if (nearThreat && p.hp / p.maxHp < 0.48 && !G.mission.inShield) {
        G.weapons.addZone('shield', p.pos.x, p.pos.y + 0.35, p.pos.z, 3.8, 9.0, {});
        G.audio.play('shieldUp', { pos: p.pos, vol: 0.85 });
        G.hud.toast(`${m.name}：护盾发生器展开，快进来回盾！`);
        m.roleText = '展开护盾';
        m.utilCd = 22;
        return;
      }
      const zipSlots = (G.gen.affordanceSlots && G.gen.affordanceSlots.ziplines) || [];
      const zSlot = G.weapons.ziplines.length < 4
        ? zipSlots.find((zs) => !zs.used && (Math.hypot(zs.ax - p.pos.x, zs.az - p.pos.z) < 14 || Math.hypot(zs.bx - p.pos.x, zs.bz - p.pos.z) < 14))
        : null;
      if (zSlot) {
        zSlot.used = true;
        const a = G.weapons.addAnchor(zSlot.ax, zSlot.ay, zSlot.az);
        const b = G.weapons.addAnchor(zSlot.bx, zSlot.by, zSlot.bz);
        G.weapons.makeZipline(a, b);
        G.fx.tracer(m.pos.x, m.pos.y + 1.1, m.pos.z, zSlot.bx, zSlot.by, zSlot.bz, 0xb6ff8a, 0.05, 0.25);
        G.hud.toast(`${m.name}：跨谷滑索已架设，按 E 飞跃峡谷！`);
        m.roleText = '架设滑索';
        m.utilCd = 20;
      } else {
        m.utilCd = 3;
      }
    }
  }

  _botShootNearest(m, range, dt, forcedTarget = null) {
    const G = this.G;
    if (forcedTarget && !forcedTarget.dead) {
      m.targetEnemy = forcedTarget;
    } else {
      m.scanT -= dt;
      if (m.scanT <= 0) {
        m.scanT = 0.22;
        if (!m.targetEnemy || m.targetEnemy.dead || m.targetEnemy.pos.distanceTo(m.pos) > range + 4) {
          m.targetEnemy = G.enemies.nearestWithLos(m.pos.x, m.pos.y + 1.1, m.pos.z, range, G.world);
        }
      }
    }
    const e = m.targetEnemy;
    if (!e || e.dead) return false;

    const ty = G.enemies.centerY(e);
    const ex = e.pos.x - m.pos.x;
    const ey = ty - (m.pos.y + 1.0);
    const ez = e.pos.z - m.pos.z;
    const dist = Math.hypot(ex, ey, ez);
    if (dist > range + 2) return false;

    // 面向敌人（模型朝向 -Z，因此 yaw = atan2(-ex, -ez)）
    const wantYaw = Math.atan2(-ex, -ez);
    m.yaw += angleDiff(m.yaw, wantYaw) * clamp(dt * 11, 0, 1);
    const rescue = !!(forcedTarget && forcedTarget === G.player.grabbedBy);
    m.roleText = rescue ? '营救触手！' : `交火 · ${e.name}`;

    if (m.fireCd <= 0) {
      const mx = m.pos.x - Math.sin(m.yaw) * 0.65;
      const my = m.pos.y + 0.92;
      const mz = m.pos.z - Math.cos(m.yaw) * 0.65;
      const rMul = rescue ? 2.6 : 1;
      // 拟真点射与换弹停顿：让 AI 队友提供可靠掩护火力（单人 ~26-34 DPS，三人合计约玩家 0.85x），绝不抢光玩家风头！
      if (!rescue) {
        m.burstLeft = (m.burstLeft ?? 6) - 1;
      }

      if (m.clsId === 'driller' && dist < 11 && !rescue) {
        m.fireCd = 0.24;
        const dx = ex / dist, dy = ey / dist, dz = ez / dist;
        G.fx.cone(mx, my, mz, dx, dy, dz, 7, 0xff7e24, { speed: 12, spread: 0.24, life: 0.34, size: 0.28, grow: 2.2, grav: -1.4, drag: 1.6, additive: true });
        G.fx.cone(mx, my, mz, dx, dy, dz, 3, 0xfff0a0, { speed: 13, spread: 0.14, life: 0.22, size: 0.16, grow: 1.4, grav: -1.2, drag: 1.4, additive: true });
        G.fx.flash(mx, my, mz, 0xff8a2a, 3.2, 8, 0.12);
        G.audio.play('flameTick', { pos: m.pos, vol: 0.24 });
        e.damage(5.0, { type: 'fire', x: e.pos.x, y: ty, z: e.pos.z });
        e.burn = Math.max(e.burn, 1.8);
        e.burnDps = Math.max(e.burnDps, 8);
      } else if (m.clsId === 'gunner') {
        m.fireCd = rescue ? 0.13 : 0.20;
        G.fx.tracer(mx, my, mz, e.pos.x, ty, e.pos.z, 0xffe066, 0.036, 0.07);
        e.damage(6.8 * rMul, { type: 'bullet', weak: rescue, x: e.pos.x, y: ty, z: e.pos.z });
        G.audio.play('minigun', { pos: m.pos, vol: 0.20, pitch: 1.08 });
      } else if (m.clsId === 'engineer') {
        m.fireCd = rescue ? 0.38 : 0.72;
        G.fx.tracer(mx, my, mz, e.pos.x, ty, e.pos.z, 0xffaa55, 0.045, 0.09);
        e.damage(18 * rMul, { type: 'bullet', weak: rescue, x: e.pos.x, y: ty, z: e.pos.z });
        G.audio.play('shotgun', { pos: m.pos, vol: 0.22, pitch: 1.1 });
      } else {
        m.fireCd = rescue ? 0.20 : 0.38;
        G.fx.tracer(mx, my, mz, e.pos.x, ty, e.pos.z, 0x8ef2ff, 0.032, 0.08);
        e.damage(11 * rMul, { type: 'bullet', weak: rescue, x: e.pos.x, y: ty, z: e.pos.z });
        G.audio.play('rifle', { pos: m.pos, vol: 0.20, pitch: 1.05 });
      }
      if (!rescue && m.burstLeft <= 0) {
        m.burstLeft = m.clsId === 'gunner' ? 10 : m.clsId === 'engineer' ? 4 : 6;
        m.fireCd += 1.05 + Math.random() * 0.45;
      }
      G.fx.burst(e.pos.x, ty, e.pos.z, 3, e.ichor, { speed: 3, life: 0.26, size: 0.16, grav: 6 });
    }
    return true;
  }

  _moveBotToward(m, gx, gy, gz, speed, dt) {
    const w = this.G.world;
    const dx = gx - m.pos.x, dz = gz - m.pos.z;
    const hdist = Math.hypot(dx, dz);
    if (hdist < 0.2) return;
    const nx = dx / hdist, nz = dz / hdist;
    const step = Math.min(hdist, speed * dt);
    const tx = m.pos.x + nx * step, tz = m.pos.z + nz * step;
    const ground = w.groundBelow(tx, m.pos.y + 2.2, tz, 6);
    if (ground !== null && w.sample(tx, ground + 0.9, tz) < -0.1) {
      m.pos.x = tx;
      m.pos.z = tz;
      m.pos.y = damp(m.pos.y, ground, 12, dt);
    } else {
      // 遇悬崖/台阶轻滑跨跃，防止 AI 队友卡角
      m.pos.x = damp(m.pos.x, gx, 2.2, dt);
      m.pos.z = damp(m.pos.z, gz, 2.2, dt);
      m.pos.y = damp(m.pos.y, gy, 4.0, dt);
    }
    const wantYaw = Math.atan2(-nx, -nz);
    m.yaw += angleDiff(m.yaw, wantYaw) * clamp(dt * 8, 0, 1);
  }

  _applyVisual(m, speed, dt) {
    m.group.position.copy(m.pos);
    m.group.rotation.y = m.yaw;
    if (m.downed) {
      m.group.rotation.z = damp(m.group.rotation.z, 1.32, 8, dt);
      m.group.position.y = m.pos.y + 0.25;
      m.armR.visible = m.supportArm.visible = true;
      m.saluteArm.visible = m.relaxedArm.visible = false;
      m.lampSrc.color.setHex(0xff4a3a);
      m.lampSrc.intensity = 16 + Math.sin(this._t * 9) * 8;
    } else {
      m.group.rotation.z = damp(m.group.rotation.z, 0, 10, dt);
      if (speed > 0.3) {
        m.walkPhase += dt * speed * 2.0;
        const sw = Math.sin(m.walkPhase) * 0.52;
        m.legL.rotation.x = sw;
        m.legR.rotation.x = -sw;
        m.group.position.y = m.pos.y + Math.abs(Math.cos(m.walkPhase)) * 0.06;
      } else {
        m.legL.rotation.x = damp(m.legL.rotation.x, 0, 10, dt);
        m.legR.rotation.x = damp(m.legR.rotation.x, 0, 10, dt);
      }
      const saluting = m.saluteT > 0;
      m.armR.visible = m.supportArm.visible = !saluting;
      m.saluteArm.visible = m.relaxedArm.visible = saluting;
      if (saluting) {
        m.saluteArm.rotation.x = Math.sin(this._t * 14) * 0.14;
      }
      m.lampSrc.color.setHex(this._getModel(m.clsId).visor);
      m.lampSrc.intensity = 14;
    }
    m.lampSrc.x = m.pos.x - Math.sin(m.yaw) * 0.4;
    m.lampSrc.y = m.pos.y + (m.downed ? 0.55 : 1.45);
    m.lampSrc.z = m.pos.z - Math.cos(m.yaw) * 0.4;
  }

  dispose() {
    for (const m of this.members) {
      this.G.scene.remove(m.group);
      const lk = this.G.fx.sources.indexOf(m.lampSrc);
      if (lk >= 0) this.G.fx.sources.splice(lk, 1);
    }
    this.members.length = 0;
    for (const model of Object.values(this.models)) {
      for (const geometry of Object.values(model)) {
        if (geometry.isBufferGeometry) geometry.dispose();
      }
    }
    this.models = {};
  }
}
