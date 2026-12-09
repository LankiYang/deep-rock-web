// 虫潮导演：环境刷怪、周期性虫潮、定点采集递增压力、异常词缀、动态配乐
import { ENEMIES } from './data.js';

const WEIGHTS = {
  1: { grunt: 6, swarmer: 5, slasher: 1.2, webspitter: 0.8 },
  2: { grunt: 6, swarmer: 5, slasher: 2.2, spitter: 1.5, webspitter: 1.4, exploder: 1.5, mactera: 1.1, warden: 0.35, detonator: 0.08 },
  3: { grunt: 6, swarmer: 5, slasher: 3.0, spitter: 2.4, webspitter: 1.9, exploder: 2.0, mactera: 2.1, warden: 0.6, praetorian: 0.55, oppressor: 0.24, detonator: 0.14 },
  4: { grunt: 6, swarmer: 6, slasher: 3.6, spitter: 3.0, webspitter: 2.4, exploder: 2.5, mactera: 3.0, warden: 0.85, praetorian: 0.95, oppressor: 0.42, detonator: 0.22 },
  5: { grunt: 6, swarmer: 6, slasher: 4.2, spitter: 3.5, webspitter: 2.8, exploder: 3.0, mactera: 3.5, warden: 1.1, praetorian: 1.45, oppressor: 0.62, detonator: 0.30 },
};

export class Director {
  constructor(G, hazard, spec, mutator = 'none') {
    this.G = G;
    this.hz = hazard;
    this.spec = spec;
    this.mutator = mutator;
    this.weights = { ...(WEIGHTS[hazard.level] || WEIGHTS[2]) };
    if (mutator === 'swarm') {
      this.weights.swarmer = (this.weights.swarmer || 5) * 2.4;
    }
    this.queue = [];
    this.paused = false;
    this.ambientT = 13;
    const freqMul = mutator === 'swarm' ? 0.72 : 1;
    this.swarmT = (52 + Math.random() * 18) * spec.time * freqMul;
    this.swarmWarned = false;
    this.rumbleT = 0;
    this.swarmActive = 0;
    this.swarms = 0;
    this.continuous = false;
    this.contT = 0;
    this.grace = 9;
    this.maxAlive = (mutator === 'swarm' ? 56 : 46) + hazard.level * 5;
    this.visitedRooms = new Set([0]);
    this.roomCheckT = 1.0;
  }

  pickType() {
    const w = this.weights;
    let total = 0;
    for (const k in w) total += w[k];
    let r = Math.random() * total;
    for (const k in w) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return 'grunt';
  }

  enqueue(budget, spread) {
    let b = budget;
    let guard = 0;
    while (b > 0.4 && guard++ < 90) {
      const type = this.pickType();
      const cost = ENEMIES[type].cost;
      if (cost <= 0 || cost > b + 0.5) continue;
      b -= cost;
      const elite = this.hz.level >= 3 && !ENEMIES[type].boss && cost >= 2 && Math.random() < 0.03 + 0.015 * this.hz.level;
      this.queue.push({ t: Math.random() * spread, type, elite });
    }
  }

  triggerSwarm(scale = 1, announce = true) {
    const G = this.G;
    const mutMul = this.mutator === 'swarm' ? 1.28 : 1;
    const budget = 24 * this.hz.budget * this.spec.swarm * scale * mutMul;
    this.enqueue(budget, 14);
    this.swarmActive = 18;
    this.swarms++;
    if (announce) {
      G.mission.radio('swarm');
      G.audio.play('alarm');
      G.hud.banner('虫潮来袭', this.mutator === 'swarm' ? '致密虫群 · 做好清场准备' : '准备战斗');
    }
    const freqMul = this.mutator === 'swarm' ? 0.75 : 1;
    this.swarmT = (80 + Math.random() * 24) * this.hz.swarmEvery * this.spec.time * freqMul;
    this.swarmWarned = false;
  }

  setContinuous(on) {
    this.continuous = on;
    this.contT = 0;
  }

  update(dt) {
    const G = this.G;
    const m = G.mission;
    if (this.paused) return;
    if (m.state === 'dropping' || m.over || m.inPod) {
      G.audio.bossMode = false;
      G.audio.setIntensity(0.05);
      return;
    }
    if (this.grace > 0) this.grace -= dt;
    const alive = G.enemies.alive;

    // 房间章节探索节奏联动：首次踏入终末宝库或隐秘宝藏窟时，生成小股守卫虫群制造探索高潮
    this.roomCheckT -= dt;
    if (this.roomCheckT <= 0 && this.grace <= 0 && G.gen && G.gen.rooms && m.state === 'active') {
      this.roomCheckT = 1.2;
      const pp = G.player.pos;
      for (const r of G.gen.rooms) {
        if (this.visitedRooms.has(r.id)) continue;
        if (Math.hypot(pp.x - r.x, pp.z - r.z) < Math.min(r.rx, r.rz) * 0.85 && Math.abs(pp.y - r.floor) < r.ry + 3) {
          this.visitedRooms.add(r.id);
          if (r.role === 'vault') {
            this.enqueue(6.5 * this.hz.budget, 5);
            G.hud.toast('已抵达终末大教堂宝库！发现高浓度主矿带');
          } else if (r.role === 'pocket') {
            this.enqueue(4.0 * this.hz.budget, 3.5);
            G.hud.toast('发现隐秘宝藏窟！留意守卫异虫与环境灾害');
          }
          break;
        }
      }
    }

    // 定点采集任务：随任务耗时逐步加大虫群压力
    const aquarqScale = m.type === 'aquarq' ? 1 + Math.min(1.2, G.time / 360) : 1;

    // 出队
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.t -= dt;
      if (q.t > 0) continue;
      if (alive + 1 > this.maxAlive) {
        q.t = 1.5;
        continue;
      }
      const e = ENEMIES[q.type].flying
        ? G.enemies.spawnAir(q.type, { elite: q.elite })
        : G.enemies.spawnNear(q.type, 11, 27, { elite: q.elite });
      if (!e) {
        q.t = 1.0;
        continue;
      }
      if (q.type === 'detonator' || q.type === 'gold_detonator') {
        m.radio(q.type === 'gold_detonator' ? 'goldDetonator' : 'detonator');
        G.audio.play('roar', { pos: e.pos, vol: 1, ref: 24, pitch: 0.62 });
        G.hud.banner(q.type === 'gold_detonator' ? '稀有目标 · 黄金巨爆虫' : '高危目标 · 熔岩巨爆虫', q.type === 'gold_detonator' ? '引入岩洞引爆可生成 24K 纯金矿坑！' : '正在掘穿岩壁逼近 · 远距离点射囊泡！');
      } else if (q.type === 'oppressor' && !this._oppAnnounced) {
        this._oppAnnounced = true;
        m.radio('oppressor');
      }
      this.queue.splice(i, 1);
    }

    // 环境刷怪
    this.ambientT -= dt;
    if (this.ambientT <= 0 && this.grace <= 0) {
      this.ambientT = (3.4 + Math.random() * 2.5) / (this.hz.budget * aquarqScale);
      if (alive < Math.round((8 + this.hz.level * 3) * aquarqScale)) {
        const n = 1 + (Math.random() < 0.42 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const type = Math.random() < 0.5 ? 'grunt' : Math.random() < 0.48 ? 'swarmer' : this.pickType();
          this.queue.push({ t: Math.random() * 1.5, type, elite: false });
        }
      }
    }

    // 周期虫潮（6 秒前兆：地壳隆隆低频震颤 + 洞顶簌簌落石掉灰！）
    if (m.state === 'active' || m.state === 'extract_ready') {
      this.swarmT -= dt * aquarqScale;
      if (this.swarmT < 6 && this.swarmT > 0) {
        if (!this.swarmWarned) {
          this.swarmWarned = true;
          this.rumbleT = 0.15;
          G.audio.play('alarm');
          G.audio.play('swarmRumble', { vol: 0.92 });
          G.hud.banner('虫群逼近', '洞壁剧烈震颤 · 6 秒后抵达');
        }
        this.rumbleT -= dt;
        if (this.rumbleT <= 0) {
          this.rumbleT = 0.58 + Math.random() * 0.28;
          const intensity = 1 - this.swarmT / 6;
          G.fx.addShake(0.08 + intensity * 0.16);
          const pp = G.player.pos;
          for (let k = 0; k < 2; k++) {
            const rx = pp.x + (Math.random() - 0.5) * 11;
            const rz = pp.z + (Math.random() - 0.5) * 11;
            const ry = pp.y + 4.8 + Math.random() * 2.4;
            G.fx.debris(rx, ry, rz, 3, G.world.biome.rockB, 1.3, 0.72);
            G.fx.dust(rx, ry - 0.5, rz, 2, G.world.biome.rockC, 0.7, 1.4);
          }
        }
      }
      if (this.swarmT <= 0) this.triggerSwarm(1, true);
    }

    // 撤离期间持续压力
    if (this.continuous) {
      this.contT -= dt;
      if (this.contT <= 0) {
        this.contT = 2.6;
        this.enqueue(5.5 * this.hz.budget, 2.5);
      }
    }

    if (this.swarmActive > 0) {
      this.swarmActive -= dt;
      if (this.swarmActive <= 0 && this.queue.length === 0) m.radio('swarmEnd');
    }

    // 配乐强度与 Boss/撤离模式
    const bossUp = !!G.enemies.boss;
    G.audio.bossMode = bossUp || this.continuous;
    const threat = alive + this.queue.length;
    const I = bossUp || this.swarmActive > 0 || this.continuous ? 1 : threat > 6 ? 0.58 : threat > 1 ? 0.26 : 0.04;
    G.audio.setIntensity(I);
  }
}
