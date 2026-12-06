// 虫潮导演：环境刷怪、周期性虫潮、事件触发
import { ENEMIES } from './data.js';

const WEIGHTS = {
  1: { grunt: 6, swarmer: 5, slasher: 1 },
  2: { grunt: 6, swarmer: 5, slasher: 2, spitter: 1.5, exploder: 1.5, mactera: 1 },
  3: { grunt: 6, swarmer: 5, slasher: 3, spitter: 2.5, exploder: 2, mactera: 2, praetorian: 0.4 },
  4: { grunt: 6, swarmer: 6, slasher: 3.5, spitter: 3, exploder: 2.5, mactera: 3, praetorian: 0.8 },
  5: { grunt: 6, swarmer: 6, slasher: 4, spitter: 3.5, exploder: 3, mactera: 3.5, praetorian: 1.3 },
};

export class Director {
  constructor(G, hazard, spec) {
    this.G = G;
    this.hz = hazard;
    this.spec = spec;
    this.weights = WEIGHTS[hazard.level] || WEIGHTS[2];
    this.queue = [];
    this.ambientT = 14;
    this.swarmT = (55 + Math.random() * 20) * spec.time;
    this.swarmWarned = false;
    this.swarmActive = 0;
    this.swarms = 0;
    this.continuous = false;
    this.contT = 0;
    this.grace = 10;
    this.maxAlive = 46 + hazard.level * 5;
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

  // 排入一批敌人
  enqueue(budget, spread, o = {}) {
    let b = budget;
    let guard = 0;
    while (b > 0.4 && guard++ < 80) {
      const type = this.pickType();
      const cost = ENEMIES[type].cost;
      if (cost > b + 0.5) continue;
      b -= cost;
      const elite = this.hz.level >= 3 && !ENEMIES[type].boss && cost >= 2 && Math.random() < 0.03 + 0.015 * this.hz.level;
      this.queue.push({ t: Math.random() * spread, type, elite });
    }
  }

  triggerSwarm(scale = 1, announce = true) {
    const G = this.G;
    const budget = 24 * this.hz.budget * this.spec.swarm * scale;
    this.enqueue(budget, 14);
    this.swarmActive = 18;
    this.swarms++;
    if (announce) {
      G.mission.radio('swarm');
      G.audio.play('alarm');
      G.hud.banner('虫潮来袭', '准备战斗');
    }
    this.swarmT = (85 + Math.random() * 25) * this.hz.swarmEvery * this.spec.time;
    this.swarmWarned = false;
  }

  setContinuous(on) {
    this.continuous = on;
    this.contT = 0;
  }

  update(dt) {
    const G = this.G;
    const m = G.mission;
    if (m.state === 'dropping' || m.over || m.inPod) {
      G.audio.setIntensity(0.05);
      return;
    }
    if (this.grace > 0) this.grace -= dt;
    const alive = G.enemies.alive;

    // 出队
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.t -= dt;
      if (q.t > 0) continue;
      if (alive + 1 > this.maxAlive) {
        q.t = 1.5;
        continue;
      }
      const e = ENEMIES[q.type].flying ? G.enemies.spawnAir(q.type, { elite: q.elite }) : G.enemies.spawnNear(q.type, 11, 27, { elite: q.elite });
      if (!e) {
        q.t = 1.0;
        continue;
      }
      this.queue.splice(i, 1);
    }

    // 环境刷怪
    this.ambientT -= dt;
    if (this.ambientT <= 0 && this.grace <= 0) {
      this.ambientT = (3.2 + Math.random() * 2.5) / this.hz.budget;
      if (alive < 8 + this.hz.level * 3) {
        const n = 1 + (Math.random() < 0.4 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const type = Math.random() < 0.55 ? 'grunt' : Math.random() < 0.5 ? 'swarmer' : this.pickType();
          this.queue.push({ t: Math.random() * 1.5, type, elite: false });
        }
      }
    }

    // 周期虫潮
    if (m.state === 'active' || m.state === 'extract_ready') {
      this.swarmT -= dt;
      if (this.swarmT < 6 && !this.swarmWarned) {
        this.swarmWarned = true;
        G.audio.play('alarm');
        G.hud.banner('虫群逼近', '6 秒后抵达');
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
    // 配乐强度
    const threat = alive + this.queue.length;
    const I = this.swarmActive > 0 || this.continuous ? 1 : threat > 6 ? 0.55 : threat > 1 ? 0.25 : 0.04;
    G.audio.setIntensity(I);
  }
}
