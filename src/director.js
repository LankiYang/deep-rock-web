// 虫潮导演（四阶段张弛状态机）：
// 探索休整谷 (breathe) -> 战术遭遇小队 / 章节破门埋伏 (skirmish) -> 6 秒地壳震颤预警 (warning)
// -> 双波段虫潮高潮 (swarm) -> 肃清喘息窗口 (breathe) -> 全速撤离追击 (extract)
// 同时支持单人 / 四人 AI 小队 / 联机人数自适应缩放、Boss 战期间虫潮隔离、垂危怜悯缓冲与动态配乐联动
import { ENEMIES } from './data.js';
import { MAT } from './materials.js';

const WEIGHTS = {
  1: { grunt: 6.5, swarmer: 4.5, slasher: 1.0, webspitter: 0.7 },
  2: { grunt: 6.2, swarmer: 4.8, slasher: 2.0, spitter: 1.4, webspitter: 1.3, exploder: 1.4, mactera: 1.1, warden: 0.35, detonator: 0.06 },
  3: { grunt: 6.0, swarmer: 5.0, slasher: 2.9, spitter: 2.2, webspitter: 1.8, exploder: 1.9, mactera: 2.1, warden: 0.65, praetorian: 0.65, oppressor: 0.22, detonator: 0.13 },
  4: { grunt: 5.8, swarmer: 5.6, slasher: 3.6, spitter: 2.8, webspitter: 2.3, exploder: 2.4, mactera: 2.9, warden: 0.9, praetorian: 1.05, oppressor: 0.42, detonator: 0.20 },
  5: { grunt: 5.6, swarmer: 6.0, slasher: 4.2, spitter: 3.4, webspitter: 2.8, exploder: 2.9, mactera: 3.4, warden: 1.15, praetorian: 1.45, oppressor: 0.62, detonator: 0.28 },
};

// 仅在第二波重装侧翼/常规高潮中才优先投放的高威胁单位
const HEAVY_TYPES = new Set(['praetorian', 'oppressor', 'warden', 'detonator', 'mactera']);

export class Director {
  constructor(G, hazard, spec, mutator = 'none', teamScale = null) {
    this.G = G;
    this.hz = hazard;
    this.spec = spec;
    this.mutator = mutator;
    this.teamScale = teamScale || { budgetMul: 1, largeHpMul: 1, bossHpMul: 1 };
    this.weights = { ...(WEIGHTS[hazard.level] || WEIGHTS[2]) };
    if (mutator === 'swarm') {
      this.weights.swarmer = (this.weights.swarmer || 5) * 2.2;
    }

    this.queue = [];
    this.paused = false;

    // 四阶段状态机核心变量
    const calmMul = hazard.calmMul || 1;
    const freqMul = mutator === 'swarm' ? 0.78 : 1;
    this.phase = 'breathe'; // breathe | skirmish | warning | swarm | extract
    this.breatheT = 13 * calmMul; // 开场安心探索/采第一块矿的纯净窗口
    this.skirmishT = (20 + Math.random() * 9) * calmMul;
    // 修复旧版：虫潮周期不再乘 spec.time(1.6) 拉长死水期，而是维持清晰稳定的 50~86s 波次节奏并随波次递进！
    this.swarmT = (48 + Math.random() * 14) * hazard.swarmEvery * freqMul;
    this.swarmWarned = false;
    this.rumbleT = 0;

    // 虫潮进度追踪
    this.swarmActive = 0; // >0 表示当前处于虫潮高潮期（兼容外部读写）
    this.swarmElapsed = 0;
    this.swarmInitialUnits = 0;
    this.swarmSpawnedUnits = 0;
    this.swarms = 0;
    this.eggPulls = 0;

    // 撤离持续追击
    this.continuous = false;
    this.contT = 0;
    this.grace = 7;
    this.maxAlive = Math.round(((mutator === 'swarm' ? 46 : 36) + hazard.level * 4) * Math.min(1.35, 0.85 + 0.15 * (this.teamScale.budgetMul || 1)));

    // 洞穴推进与压实土破门联动
    this.visitedRooms = new Set([0]);
    this.breachedGates = new Set();
    this.roomCheckT = 1.0;
    this.lastSkirmishAt = -99;
    this.lastSwarmEndAt = -99;
    this._oppAnnounced = false;
  }

  pickType(opts = {}) {
    const w = this.weights;
    const heavyOnly = !!opts.heavyBias;
    const lightOnly = !!opts.lightOnly;
    let total = 0;
    for (const k in w) {
      if (lightOnly && HEAVY_TYPES.has(k)) continue;
      let wt = w[k];
      if (heavyOnly && HEAVY_TYPES.has(k)) wt *= 1.85;
      total += wt;
    }
    if (total <= 0) return 'grunt';
    let r = Math.random() * total;
    for (const k in w) {
      if (lightOnly && HEAVY_TYPES.has(k)) continue;
      let wt = w[k];
      if (heavyOnly && HEAVY_TYPES.has(k)) wt *= 1.85;
      r -= wt;
      if (r <= 0) return k;
    }
    return 'grunt';
  }

  enqueue(budget, spread, opts = {}) {
    let b = budget;
    let guard = 0;
    let added = 0;
    const delay = opts.delay || 0;
    const eliteChance = opts.noElite ? 0 : (this.hz.eliteRate ?? Math.max(0, 0.02 * (this.hz.level - 2)));
    const allowDeto = !opts.noDetonator && this.swarms >= 1;
    let detoCount = 0;
    while (b > 0.4 && guard++ < 96) {
      let type = this.pickType(opts);
      if (type === 'detonator' && (!allowDeto || detoCount >= 1)) type = 'praetorian';
      if (!ENEMIES[type]) type = 'grunt';
      const cost = ENEMIES[type].cost;
      if (cost <= 0 || cost > b + 0.5) {
        if (b >= ENEMIES.grunt.cost) type = 'grunt';
        else if (b >= ENEMIES.swarmer.cost) type = 'swarmer';
        else break;
      }
      const finalCost = ENEMIES[type].cost;
      if (finalCost > b + 0.5) break;
      b -= finalCost;
      if (type === 'detonator') detoCount++;
      const elite = eliteChance > 0 && !ENEMIES[type].boss && !ENEMIES[type].detonator && finalCost >= 2 && Math.random() < eliteChance;
      this.queue.push({
        t: delay + Math.random() * spread,
        type,
        elite,
        swarmTag: !!opts.swarmTag,
        around: opts.around || null,
        dirAngle: opts.dirAngle,
        dirArc: opts.dirArc,
        avoidPod: !!opts.avoidPod,
      });
      added++;
    }
    return added;
  }

  // 触发结构化双波段虫潮（主波正侧压境 + 7.5 秒后反侧重装包抄）
  triggerSwarm(scale = 1, announce = true) {
    const G = this.G;
    const mutMul = this.mutator === 'swarm' ? 1.24 : 1;
    const teamMul = this.teamScale.budgetMul || 1;
    const waveEscalation = 1 + Math.min(0.42, this.swarms * 0.11);
    const baseBudget = 22 * this.hz.budget * teamMul * (0.9 + 0.12 * this.spec.swarm) * waveEscalation * scale * mutMul;

    const primaryAngle = Math.random() * Math.PI * 2;
    let totalUnits = 0;
    if (scale >= 0.7) {
      // 标准大虫潮：两波段节奏（前锋 58% 立即压上 + 后援重装 42% 7.5 秒后换向包抄）
      totalUnits += this.enqueue(baseBudget * 0.58, 6.5, {
        swarmTag: true,
        dirAngle: primaryAngle,
        dirArc: 1.35,
      });
      totalUnits += this.enqueue(baseBudget * 0.42, 6.0, {
        delay: 7.5,
        swarmTag: true,
        heavyBias: true,
        dirAngle: primaryAngle + Math.PI * 0.85,
        dirArc: 1.45,
      });
    } else {
      // 战术骚扰/小型反扑（单波紧密成群）
      totalUnits += this.enqueue(baseBudget, 4.5, {
        swarmTag: announce,
        noDetonator: true,
        dirAngle: primaryAngle,
        dirArc: 1.25,
      });
    }

    if (announce || scale >= 0.7) {
      this.phase = 'swarm';
      this.swarmActive = 1;
      this.swarmElapsed = 0;
      this.swarmInitialUnits = Math.max(1, totalUnits + this._countSwarmAlive());
      this.swarmSpawnedUnits = 0;
      this.swarms++;
      this.swarmWarned = false;
      const freqMul = this.mutator === 'swarm' ? 0.76 : 1;
      this.swarmT = (68 + Math.random() * 18) * this.hz.swarmEvery * freqMul;
      if (announce) {
        G.mission.radio('swarm');
        G.audio.play('alarm');
        const sub = this.mutator === 'swarm'
          ? `第 ${this.swarms} 波 · 致密虫群双波包抄`
          : `第 ${this.swarms} 波 · 稳住阵型，清理重甲与远程`;
        G.hud.banner('虫潮来袭', sub);
      }
    } else {
      // 小股反扑不冲掉正式虫潮计时器，只推进到遭遇战态
      if (this.phase === 'breathe') this.phase = 'skirmish';
      this.lastSkirmishAt = G.time;
    }
  }

  // 虫蛋任务专属节奏（贴合官方 DRG：短/中/长分别触发 1/2/3 次正式大虫潮，其余为紧凑护巢伏击，杜绝连拔两蛋无限叠潮卡死）
  onEggPulled(totalPulled, totalEggs) {
    this.eggPulls = totalPulled;
    const wantSwarms = totalEggs <= 3 ? 1 : totalEggs <= 5 ? 2 : 3;
    const stride = Math.max(1, Math.floor(totalEggs / wantSwarms));
    const isMajor = (totalPulled === totalEggs) || (totalPulled % stride === 0 && this.swarms < wantSwarms);
    if (isMajor && this.phase !== 'swarm') {
      this.triggerSwarm(0.92, true);
    } else {
      // 紧凑护巢小队反扑（不弹满屏横幅、不覆盖大潮状态）
      this.triggerSwarm(0.44, false);
      this.G.hud.toast('护巢异虫被惊动！小股虫群正在合围');
    }
  }

  setContinuous(on) {
    this.continuous = on;
    this.contT = 0;
    if (on) {
      this.phase = 'extract';
      this.swarmActive = 0;
      this.swarmWarned = false;
      // 撤离鸣笛瞬间立刻放出一波追兵，营造紧张起跑感
      const teamMul = this.teamScale.budgetMul || 1;
      this.enqueue(9.5 * this.hz.budget * teamMul, 3.5, { avoidPod: true, noDetonator: true });
      this.contT = Math.max(4.5, 7.6 - this.hz.level * 0.55);
    }
  }

  _countSwarmAlive() {
    let n = 0;
    const list = this.G.enemies?.list || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.dead && !e.boss && !e.def.ceiling) {
        if (e.swarmTag || this.phase === 'swarm') n++;
      }
    }
    return n;
  }

  _finishSwarm() {
    const G = this.G;
    const calmMul = this.hz.calmMul || 1;
    this.swarmActive = 0;
    this.swarmElapsed = 0;
    this.lastSwarmEndAt = G.time;
    this.phase = 'breathe';
    // 肃清虫潮后给予 18~28s 纯净喘息窗口（随危险等级缩放），让玩家痛快挖矿、存矿、叫补给！
    this.breatheT = (20 + Math.random() * 7) * calmMul;
    this.skirmishT = (16 + Math.random() * 8) * calmMul;
    G.mission.radio('swarmEnd');
    G.hud.toast(`第 ${this.swarms} 波虫潮已肃清 · 休整补给窗口`);
  }

  // 提供给 HUD 的实时节奏遥测
  getTelemetry() {
    const G = this.G;
    const m = G.mission;
    const roomsTotal = G.gen?.rooms?.length || 1;
    const roomsVisited = this.visitedRooms.size;
    if (m.state === 'extract' || m.state === 'pod') {
      const dist = Math.round(Math.hypot(G.player.pos.x - m.pod.x, G.player.pos.z - m.pod.z));
      return {
        phase: 'extract',
        label: '全速撤离',
        detail: `距撤离舱 ${dist}m`,
        tone: 'extract',
        progress: -1,
        roomsVisited,
        roomsTotal,
      };
    }
    if (G.enemies?.boss && !G.enemies.boss.dead) {
      return {
        phase: 'boss',
        label: '高危头目战',
        detail: `已探 ${roomsVisited}/${roomsTotal} 厅`,
        tone: 'warn',
        progress: -1,
        roomsVisited,
        roomsTotal,
      };
    }
    if (this.phase === 'warning') {
      return {
        phase: 'warning',
        label: '虫潮预警',
        detail: `${Math.max(1, Math.ceil(this.swarmT))} 秒后压境`,
        tone: 'warn',
        progress: Math.min(1, Math.max(0, (6 - this.swarmT) / 6)),
        roomsVisited,
        roomsTotal,
      };
    }
    if (this.phase === 'swarm') {
      const queuedSwarm = this.queue.filter((q) => q.swarmTag).length;
      const aliveSwarm = this._countSwarmAlive();
      const rem = queuedSwarm + aliveSwarm;
      const denom = Math.max(1, this.swarmInitialUnits);
      const cleared = Math.min(1, Math.max(0, 1 - rem / denom));
      return {
        phase: 'swarm',
        label: `虫潮压境 · 第 ${this.swarms} 波`,
        detail: `剩余威胁 ${rem}`,
        tone: 'danger',
        progress: cleared,
        roomsVisited,
        roomsTotal,
      };
    }
    if (this.phase === 'breathe') {
      const isPostSwarm = this.swarms > 0 && (G.time - this.lastSwarmEndAt) < 34;
      return {
        phase: 'breathe',
        label: isPostSwarm ? '战后休整' : '探索推进',
        detail: isPostSwarm ? `安全采矿 ${Math.max(1, Math.ceil(this.breatheT))}s` : `已探 ${roomsVisited}/${roomsTotal} 厅`,
        tone: isPostSwarm ? 'calm' : 'explore',
        progress: -1,
        roomsVisited,
        roomsTotal,
      };
    }
    return {
      phase: 'skirmish',
      label: (G.enemies?.alive || 0) >= 3 ? '前线交火' : '警戒推进',
      detail: `已探 ${roomsVisited}/${roomsTotal} 厅`,
      tone: (G.enemies?.alive || 0) >= 3 ? 'combat' : 'explore',
      progress: -1,
      roomsVisited,
      roomsTotal,
    };
  }

  update(dt) {
    const G = this.G;
    const m = G.mission;
    const p = G.player;
    if (this.paused) return;
    if (m.state === 'dropping' || m.over || m.inPod) {
      G.audio.bossMode = false;
      G.audio.setIntensity(0.05);
      return;
    }
    if (this.grace > 0) this.grace -= dt;
    const alive = G.enemies.alive;
    const bossUp = !!(G.enemies.boss && !G.enemies.boss.dead);
    // 动态怜悯调节：玩家倒地或极度濒危（<25% 血且破盾）时暂缓散兵刷出，保证救援/回血操作有喘息空间
    const playerInCrisis = p.downed || (p.hp / Math.max(1, p.maxHp) < 0.25 && p.shield <= 0.5);
    const teamMul = this.teamScale.budgetMul || 1;
    const calmMul = this.hz.calmMul || 1;

    // 1. 洞穴房间推进 + 压实土门控破门遭遇（将战斗与探索强绑定，告别凭空背后刷散虫）
    this.roomCheckT -= dt;
    if (this.roomCheckT <= 0 && this.grace <= 0 && G.gen && (m.state === 'active' || m.state === 'extract_ready')) {
      this.roomCheckT = 1.0;
      const pp = p.pos;
      // 检测章节压实土是否刚被挖穿
      if (G.gen.dirtPlugs && !bossUp && !playerInCrisis) {
        for (let di = 0; di < G.gen.dirtPlugs.length; di++) {
          if (this.breachedGates.has(di)) continue;
          const dp = G.gen.dirtPlugs[di];
          const w = G.world;
          const solidDirt = w.matAt(dp.x, dp.y, dp.z) === MAT.DIRT || w.matAt(dp.x, dp.y + 0.6, dp.z) === MAT.DIRT;
          if (!solidDirt && Math.hypot(pp.x - dp.x, pp.z - dp.z) < 16) {
            this.breachedGates.add(di);
            dp.cleared = true;
            const targetRoom = G.gen.rooms[dp.toRoom];
            if (targetRoom && !dp.isBossGate && alive < Math.round(this.maxAlive * 0.55)) {
              const gBudget = (dp.isVaultGate ? 7.0 : 4.8) * this.hz.budget * teamMul;
              this.enqueue(gBudget, 3.2, { around: targetRoom, lightOnly: this.hz.level <= 2, noDetonator: true });
              if (this.phase === 'breathe') this.phase = 'skirmish';
              G.hud.toast(dp.isVaultGate ? '已凿通终末宝库大门！前方发现守卫虫群' : '压实土已打通 · 前方洞厅发现异虫警戒');
            }
          }
        }
      }
      // 首次踏入新房间
      if (G.gen.rooms) {
        for (const r of G.gen.rooms) {
          if (this.visitedRooms.has(r.id)) continue;
          if (Math.hypot(pp.x - r.x, pp.z - r.z) < Math.min(r.rx, r.rz) * 0.88 && Math.abs(pp.y - r.floor) < r.ry + 3.5) {
            this.visitedRooms.add(r.id);
            if (!bossUp && !playerInCrisis && this.phase !== 'swarm') {
              if (r.role === 'vault') {
                this.enqueue(7.5 * this.hz.budget * teamMul, 4.2, { around: r, noDetonator: true });
                this.phase = 'skirmish';
                G.hud.toast('已抵达终末大教堂宝库！发现高浓度主矿带');
              } else if (r.role === 'pocket') {
                this.enqueue(4.5 * this.hz.budget * teamMul, 3.0, { around: r, lightOnly: true, noDetonator: true });
                G.hud.toast('发现隐秘宝藏窟！留意守卫异虫与环境灾害');
              } else if (r.depth >= 1 && r.role !== 'arena' && alive < 5 && (G.time - this.lastSkirmishAt) > 14 && Math.random() < 0.55) {
                // 探索中深层新洞厅时概率遭遇成建制前哨小队（而非背后滴水刷怪）
                this.enqueue(4.2 * this.hz.budget * teamMul, 2.8, { around: r, lightOnly: this.hz.level <= 2, noDetonator: true });
                this.lastSkirmishAt = G.time;
                if (this.phase === 'breathe' && this.breatheT < 6) this.phase = 'skirmish';
              }
            }
            break;
          }
        }
      }
    }

    // 定点采集任务：随任务耗时平滑递增虫群压力（上限 1.85×，避免后期彻底失控）
    const aquarqScale = m.type === 'aquarq' ? 1 + Math.min(0.85, G.time / 420) : 1;

    // 2. 出队刷怪（濒危时放缓非虫潮散兵出队）
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.t -= dt * (playerInCrisis && !q.swarmTag ? 0.45 : 1);
      if (q.t > 0) continue;
      if (alive + 1 > this.maxAlive) {
        q.t = 1.4;
        continue;
      }
      if (playerInCrisis && !q.swarmTag && alive >= 5) {
        q.t = 1.2;
        continue;
      }
      const spawnOpts = {
        elite: q.elite,
        swarmTag: q.swarmTag,
        around: q.around,
        dirAngle: q.dirAngle,
        dirArc: q.dirArc,
        avoidPod: q.avoidPod,
      };
      const e = ENEMIES[q.type].flying
        ? G.enemies.spawnAir(q.type, spawnOpts)
        : G.enemies.spawnNear(q.type, 14, 28, spawnOpts);
      if (!e) {
        q.t = 0.9;
        continue;
      }
      if (q.swarmTag) this.swarmSpawnedUnits++;
      if (q.type === 'detonator' || q.type === 'gold_detonator') {
        m.radio(q.type === 'gold_detonator' ? 'goldDetonator' : 'detonator');
        G.audio.play('roar', { pos: e.pos, vol: 1, ref: 24, pitch: 0.62 });
        G.hud.banner(
          q.type === 'gold_detonator' ? '稀有目标 · 黄金巨爆虫' : '高危目标 · 熔岩巨爆虫',
          q.type === 'gold_detonator' ? '引入岩洞引爆可生成 24K 纯金矿坑！' : '正在掘穿岩壁逼近 · 远距离点射囊泡！'
        );
      } else if (q.type === 'oppressor' && !this._oppAnnounced) {
        this._oppAnnounced = true;
        m.radio('oppressor');
      }
      this.queue.splice(i, 1);
    }

    // 3. 四阶段主驱动（非撤离阶段）
    if (!this.continuous && (m.state === 'active' || m.state === 'extract_ready')) {
      if (this.phase === 'swarm') {
        this.swarmElapsed += dt;
        const queuedSwarm = this.queue.some((q) => q.swarmTag);
        const remSwarm = this._countSwarmAlive();
        const clearThresh = Math.max(1, Math.floor(this.hz.level * 0.6));
        // 只有真正清理完本波虫潮（或到达 52 秒上限防卡怪）才宣告虫潮结束并进入纯净休整谷！
        if (!queuedSwarm && (remSwarm <= clearThresh || this.swarmElapsed >= 52)) {
          this._finishSwarm();
        }
      } else {
        // 非 Boss 战时推进虫潮计时（Boss 战期间彻底暂停常规虫潮倒计时，防止被无辜夹击！）
        if (!bossUp && this.grace <= 0) {
          this.swarmT -= dt * aquarqScale;
        }

        // 休整谷 -> 警戒遭遇阶段
        if (this.phase === 'breathe') {
          this.breatheT -= dt * aquarqScale;
          if (this.breatheT <= 0) {
            this.phase = 'skirmish';
            this.skirmishT = (12 + Math.random() * 8) * calmMul;
          }
        } else if (this.phase === 'skirmish' && !bossUp && !playerInCrisis && this.grace <= 0) {
          // 成建制战术遭遇小队（4~7 只成群突袭，而非旧版每 3 秒滴水 1 只！）
          this.skirmishT -= dt * aquarqScale;
          if (this.skirmishT <= 0 && this.swarmT > 10) {
            this.skirmishT = (23 + Math.random() * 11) * calmMul / aquarqScale;
            const skirmishCap = Math.round((4 + this.hz.level * 1.4) * aquarqScale);
            if (alive < skirmishCap && this.queue.length < 4) {
              const packBudget = (5.2 + this.hz.level * 1.1) * this.hz.budget * teamMul * (0.9 + Math.random() * 0.25);
              const flankA = Math.random() * Math.PI * 2;
              this.enqueue(packBudget, 2.8, {
                dirAngle: flankA,
                dirArc: 1.0,
                noDetonator: true,
                lightOnly: this.hz.level <= 2 && this.swarms === 0,
              });
              this.lastSkirmishAt = G.time;
            }
          }
        }

        // 6 秒地壳震颤预警 -> 正式虫潮高潮
        if (!bossUp && this.swarmT < 6 && this.swarmT > 0) {
          this.phase = 'warning';
          if (!this.swarmWarned) {
            this.swarmWarned = true;
            this.rumbleT = 0.15;
            G.audio.play('alarm');
            G.audio.play('swarmRumble', { vol: 0.92 });
            G.hud.banner('虫群逼近', '洞壁剧烈震颤 · 6 秒后抵达 · 做好战斗准备');
          }
          this.rumbleT -= dt;
          if (this.rumbleT <= 0) {
            this.rumbleT = 0.56 + Math.random() * 0.24;
            const intensity = 1 - this.swarmT / 6;
            G.fx.addShake(0.08 + intensity * 0.16);
            const pp = p.pos;
            for (let k = 0; k < 2; k++) {
              const rx = pp.x + (Math.random() - 0.5) * 11;
              const rz = pp.z + (Math.random() - 0.5) * 11;
              const ry = pp.y + 4.8 + Math.random() * 2.4;
              G.fx.debris(rx, ry, rz, 3, G.world.biome.rockB, 1.3, 0.72);
              G.fx.dust(rx, ry - 0.5, rz, 2, G.world.biome.rockC, 0.7, 1.4);
            }
          }
        }
        if (!bossUp && this.swarmT <= 0) {
          this.triggerSwarm(1, true);
        }
      }
    }

    // 4. 撤离期间持续追击波（按危险等级节拍出兵 + 濒危节流）
    if (this.continuous) {
      this.phase = 'extract';
      this.contT -= dt * (playerInCrisis ? 0.55 : 1);
      if (this.contT <= 0) {
        this.contT = Math.max(4.6, (7.8 - this.hz.level * 0.55) * (this.mutator === 'swarm' ? 0.85 : 1));
        if (alive < Math.round(this.maxAlive * 0.78)) {
          this.enqueue(8.5 * this.hz.budget * teamMul, 3.2, { avoidPod: true, noDetonator: true });
        }
      }
    }

    // 5. 动态配乐强度（清晰反映休整谷 vs 交火 vs 预警/高潮）
    G.audio.bossMode = bossUp || this.continuous;
    const threat = alive + this.queue.length;
    const I = bossUp || this.phase === 'swarm' || this.continuous
      ? 1.0
      : this.phase === 'warning'
        ? 0.74
        : threat >= 5
          ? 0.55
          : threat >= 2
            ? 0.28
            : 0.04;
    G.audio.setIntensity(I);
  }
}
