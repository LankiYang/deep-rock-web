// 任务：流程状态机、目标、矿骡、空降舱/补给仓、矿物结算
import * as THREE from 'three';
import { MAT, MAT_INFO, RES } from './materials.js';
import { MISSIONS, RADIO, HAZARDS, TIPS } from './data.js';
import { buildDropPod, buildMule, buildResupply, buildEgg, buildFossil, buildDeco } from './models.js';
import { lengthSpec } from './worldgen.js';
import { clamp, damp } from './util.js';

const _np = { x: 0, y: 0, z: 0 };
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Mission {
  constructor(G, cfg) {
    this.G = G;
    this.cfg = cfg;
    this.type = cfg.mission;
    this.spec = lengthSpec(cfg.length);
    this.hazard = HAZARDS[cfg.hazard - 1] || HAZARDS[1];
    this.state = 'dropping';
    this.t = 0;
    this.over = false;
    this.invuln = true;
    this.inPod = false;
    this.inShield = false;
    this.nitra = 0;
    this.banked = { morkite: 0, gold: 0, croppa: 0, enor: 0, jadiz: 0, magnite: 0, bitter: 0 };
    this.eggsDeposited = 0;
    this.bossesKilled = 0;
    this.fossils = 0;
    this.fossilTotal = G.gen.fossils.length;
    this.primaryDone = false;
    this.countdown = 0;
    this.boarding = 0;
    this.podLanded = false;
    this.pod = { x: G.gen.pod.x, y: G.gen.pod.y, z: G.gen.pod.z };
    this.resupplies = [];
    this.eggItems = [];
    this.carryMesh = null;
    this.podSolid = false;
    this.markers = [];
    this.objMarkers = [];
    this.tipT = 4;
    this.tipI = 0;
    this.endT = 0;
    this.settleT = 0;
    this.result = null;
    this.lowNitraWarned = false;
    this.buildProps();
    this.updateObjectives();
  }

  // ---------- 场景道具 ----------
  buildProps() {
    const G = this.G;
    const gen = G.gen;
    const biome = G.world.biome;
    const scene = G.scene;
    this.propMeshes = [];
    // 装饰
    const geo = buildDeco(biome.deco);
    const all = gen.decos.map((d) => ({ ...d, floor: true })).concat(gen.wallDecos);
    if (all.length) {
      const im = new THREE.InstancedMesh(geo, G.propMat, all.length);
      const col = new THREE.Color();
      for (let i = 0; i < all.length; i++) {
        const d = all[i];
        if (d.floor) {
          _q.setFromAxisAngle(UP, d.rot);
          _p.set(d.x, d.y - 0.05, d.z);
        } else {
          _v.set(d.nx, d.ny, d.nz);
          _q.setFromUnitVectors(UP, _v);
          _p.set(d.x, d.y, d.z);
        }
        _m.compose(_p, _q, _s.setScalar(d.s * (d.floor ? 1.0 : 0.85)));
        im.setMatrixAt(i, _m);
        col.setRGB(...(d.kind === 0 ? biome.decoColorA : biome.decoColorB));
        im.setColorAt(i, col);
        if (d.glow) G.fx.sources.push({ x: d.x + (d.nx || 0) * 0.4, y: d.y + 0.7 * d.s, z: d.z + (d.nz || 0) * 0.4, color: col.clone(), intensity: 12, dist: 9, on: true });
      }
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      scene.add(im);
      this.propMeshes.push(im);
    }
    // 化石
    const fgeo = buildFossil();
    this.fossilItems = [];
    for (const f of gen.fossils) {
      const mesh = new THREE.Mesh(fgeo, G.propMat);
      mesh.position.set(f.x, f.y, f.z);
      _v.set(f.nx, f.ny, f.nz);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v);
      mesh.scale.setScalar(0.9);
      scene.add(mesh);
      this.propMeshes.push(mesh);
      this.fossilItems.push({ mesh, x: f.x, y: f.y, z: f.z, taken: false });
      G.fx.sources.push({ x: f.x + f.nx * 0.5, y: f.y, z: f.z + f.nz * 0.5, color: new THREE.Color(0xffe9b0), intensity: 6, dist: 5, on: true });
    }
    // 空降舱
    this.podMesh = new THREE.Mesh(buildDropPod(), G.propMat);
    this.podMesh.position.set(this.pod.x, this.pod.y + 34, this.pod.z);
    scene.add(this.podMesh);
    this.propMeshes.push(this.podMesh);
    this.podSrc = { x: this.pod.x, y: this.pod.y + 4, z: this.pod.z, color: new THREE.Color(0xffd27a), intensity: 0, dist: 16, on: false };
    G.fx.sources.push(this.podSrc);
    // 矿骡
    const mm = buildMule();
    this.mule = {
      x: G.gen.spawn.x - 2.2, y: G.gen.spawn.y, z: G.gen.spawn.z + 1.5, yaw: 0, node: -1, nodeT: 0, phase: 0, hover: false, calling: false, arrived: true,
      group: new THREE.Group(), body: new THREE.Mesh(mm.body, G.propMat), legs: new THREE.Mesh(mm.legs, G.propMat), src: null,
    };
    const gy = G.world.groundBelow(this.mule.x, this.mule.y + 2, this.mule.z, 6);
    if (gy !== null) this.mule.y = gy;
    this.mule.group.add(this.mule.body, this.mule.legs);
    scene.add(this.mule.group);
    this.propMeshes.push(this.mule.group);
    this.mule.src = { x: 0, y: 0, z: 0, color: new THREE.Color(0x58e6ff), intensity: 14, dist: 9, on: true };
    G.fx.sources.push(this.mule.src);
    // 任务目标光源
    for (const o of gen.objectives) {
      if (o.type === 'egg') {
        G.fx.sources.push({ x: o.x + o.nx * 1.5, y: o.y + o.ny * 1.5, z: o.z + o.nz * 1.5, color: new THREE.Color(0xff5aa0), intensity: 20, dist: 10, on: true, flicker: true });
      } else {
        G.fx.sources.push({ x: o.x, y: o.y + 1.5, z: o.z, color: new THREE.Color(0xc060ff), intensity: 26, dist: 13, on: true, flicker: true });
        o.hp = 34;
      }
    }
  }

  radio(key) {
    const lines = RADIO[key];
    if (!lines) return;
    const G = this.G;
    const line = lines[Math.floor(Math.random() * lines.length)];
    G.hud.radio(line);
    G.audio.play('radio');
  }

  // ---------- 挖掘产出 ----------
  onDig(res, x, y, z, byPick) {
    const G = this.G;
    const p = G.player;
    for (const k in res) {
      const matId = Number(k);
      const count = res[k];
      if (matId === MAT.AIR || matId === MAT.ROCK || matId === MAT.BEDROCK || matId === MAT.HARD || matId === MAT.DIRT || matId === MAT.PLATFORM || matId === MAT.POD) continue;
      const info = MAT_INFO[matId];
      if (matId === MAT.EGG) {
        this.onEggDug(count, x, y, z);
        continue;
      }
      if (matId === MAT.COCOON) {
        this.onCocoonDug(count, x, y, z);
        continue;
      }
      if (matId === MAT.ORGANIC) {
        G.fx.burst(x, y, z, 4, 0xff5aa0, { speed: 3, life: 0.4, size: 0.3, grav: 5 });
        continue;
      }
      if (!info || !info.res) continue;
      if (info.res === 'redsugar') {
        p.heal(count * 4.5);
        G.audio.play('heal', { vol: 0.7 });
        G.fx.burst(x, y, z, 8, 0xff3b6b, { speed: 3.5, life: 0.5, size: 0.3, grav: 2 });
        G.hud.pickup(`红糖晶 +${count} 生命`, '#ff6b8e');
        continue;
      }
      if (info.res === 'nitra') {
        this.nitra += count;
        G.hud.pickup(`硝晶 +${count}`, RES.nitra.color);
      } else {
        p.backpack[info.res] = (p.backpack[info.res] || 0) + count;
        G.hud.pickup(`${info.name} +${count}`, '#' + new THREE.Color(...info.color).getHexString());
      }
      G.stats.mined += count;
      G.fx.burst(x, y, z, Math.min(10, 3 + count), info.color, { speed: 4, life: 0.45, size: 0.28, grav: 6 });
      G.audio.play('mineral', { vol: 0.5, pitch: 0.8 + Math.random() * 0.5 });
    }
  }

  onEggDug(count, x, y, z) {
    const G = this.G;
    let best = null, bd = 5;
    for (const o of G.gen.objectives) {
      if (o.type !== 'egg' || o.spawned) continue;
      const d = Math.hypot(o.x - x, o.y - y, o.z - z);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    G.fx.burst(x, y, z, 8, 0xf2d24a, { speed: 4, life: 0.5, size: 0.35, grav: 4 });
    if (!best) return;
    best.eggCount = (best.eggCount || 0) + count;
    if (best.eggCount >= 3) {
      best.spawned = true;
      best.done = true;
      const mesh = new THREE.Mesh(G.eggModel, G.propMat);
      const px = best.x + best.nx * 1.4, pz = best.z + best.nz * 1.4;
      let py = G.world.groundBelow(px, best.y + 1.5, pz, 8);
      if (py === null) py = best.y - 0.5;
      mesh.position.set(px, py + 0.55, pz);
      G.scene.add(mesh);
      const src = { x: px, y: py + 1, z: pz, color: new THREE.Color(0xffe066), intensity: 30, dist: 11, on: true };
      G.fx.sources.push(src);
      this.eggItems.push({ mesh, x: px, y: py + 0.55, z: pz, obj: best, src });
      G.audio.play('levelup', { vol: 0.5 });
      this.radio('egg');
      G.director.triggerSwarm(0.55, true);
    }
  }

  onCocoonDug(count, x, y, z) {
    const G = this.G;
    let best = null, bd = 6;
    for (const o of G.gen.objectives) {
      if (o.type !== 'cocoon' || o.done) continue;
      const d = Math.hypot(o.x - x, o.y - y, o.z - z);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    G.fx.burst(x, y, z, 6, 0xc060ff, { speed: 4, life: 0.5, size: 0.4, grav: 4 });
    if (!best) return;
    best.hp -= count;
    if (best.hp <= 0) {
      best.done = true;
      G.world.digSphere(best.x, best.y, best.z, 3.6, 99);
      const gy = G.world.groundBelow(best.x, best.y + 2, best.z, 8);
      G.enemies.spawn('dreadnought', best.x, gy === null ? best.y - 2.6 : gy, best.z, { state: 'chase' });
      G.fx.burst(best.x, best.y, best.z, 40, 0xc060ff, { speed: 10, life: 0.8, size: 0.7, grav: 5 });
      G.fx.addShake(1.0);
      G.audio.play('roar', { vol: 1, ref: 20 });
      this.radio('cocoon');
      G.hud.banner('无畏巨虫', '绕到背后攻击发光弱点');
      G.director.triggerSwarm(0.4, false);
    }
  }

  onBossKilled() {
    this.bossesKilled++;
    this.radio('bossDead');
    this.checkPrimary();
  }

  onKill() {
    /* 统计已在敌人系统内完成 */
  }

  // ---------- 目标 ----------
  primaryProgress() {
    if (this.type === 'mining') return [this.banked.morkite, this.spec.morkite];
    if (this.type === 'egg') return [this.eggsDeposited, this.spec.eggs];
    return [this.bossesKilled, this.spec.bosses];
  }

  checkPrimary() {
    const [a, b] = this.primaryProgress();
    if (a >= b && !this.primaryDone) {
      this.primaryDone = true;
      if (this.state === 'active') {
        this.state = 'extract_ready';
        this.radio('primaryDone');
        G_banner(this.G, '主要目标完成', '前往矿骡，按 E 呼叫撤离');
        this.G.audio.play('levelup');
      }
    }
    this.updateObjectives();
  }

  updateObjectives() {
    const G = this.G;
    const def = MISSIONS[this.type];
    const [a, b] = this.primaryProgress();
    const lines = [{ text: `${def.primary(this.spec)}：${Math.min(a, b)} / ${b}`, done: a >= b, primary: true }];
    if (this.fossilTotal > 0) lines.push({ text: `收集化石：${this.fossils} / ${this.fossilTotal}`, done: this.fossils >= this.fossilTotal });
    if (this.state === 'extract_ready') lines.push({ text: '在矿骡旁按 E 呼叫撤离', done: false, warn: true });
    if (this.state === 'extract') lines.push({ text: '撤离舱正在钻下来 —— 坚守！', done: false, warn: true });
    if (this.state === 'pod') lines.push({ text: '进入撤离舱！', done: false, warn: true });
    G.hud.setObjectives(lines);
  }

  // ---------- 交互 ----------
  interact() {
    const G = this.G;
    const p = G.player;
    const w = G.world;
    // 滑索
    if (G.weapons.tryRideZip()) return;
    // 补给仓
    for (const r of this.resupplies) {
      if (r.uses > 0 && Math.hypot(r.x - p.pos.x, r.z - p.pos.z) < 3.2 && Math.abs(r.y - p.pos.y) < 3) {
        r.uses--;
        G.weapons.refillAll();
        p.heal(p.maxHp * 0.5);
        G.audio.play('reload');
        G.audio.play('heal');
        G.hud.pickup(`补给已领取（剩余 ${r.uses}）`, '#7dffb0');
        G.fx.burst(r.x, r.y + 1.6, r.z, 14, 0x7dffb0, { speed: 4, life: 0.5, size: 0.3 });
        return;
      }
    }
    // 矿骡
    const m = this.mule;
    if (Math.hypot(m.x - p.pos.x, m.z - p.pos.z) < 4.8 && Math.abs(m.y - p.pos.y) < 4) {
      this.deposit();
      if (this.state === 'extract_ready') this.callExtraction();
      return;
    }
    // 虫卵
    if (!p.carry) {
      for (let i = 0; i < this.eggItems.length; i++) {
        const it = this.eggItems[i];
        if (Math.hypot(it.x - p.pos.x, it.y - p.pos.y - 0.8, it.z - p.pos.z) < 2.6) {
          this.pickEgg(i);
          return;
        }
      }
    }
    // 化石
    for (const f of this.fossilItems) {
      if (f.taken) continue;
      if (Math.hypot(f.x - p.pos.x, f.y - p.pos.y - 1, f.z - p.pos.z) < 2.6) {
        f.taken = true;
        f.mesh.visible = false;
        this.fossils++;
        G.audio.play('mineral', { vol: 0.9, pitch: 0.6 });
        G.hud.pickup(`化石 ${this.fossils}/${this.fossilTotal}`, '#e8dcc0');
        this.updateObjectives();
        return;
      }
    }
  }

  pickEgg(i) {
    const G = this.G;
    const p = G.player;
    const it = this.eggItems[i];
    this.eggItems.splice(i, 1);
    p.carry = { kind: 'egg' };
    G.scene.remove(it.mesh);
    const k = G.fx.sources.indexOf(it.src);
    if (k >= 0) G.fx.sources.splice(k, 1);
    const mesh = new THREE.Mesh(G.eggModel, G.propMat);
    mesh.position.set(0.0, -0.42, -0.75);
    mesh.scale.setScalar(0.75);
    G.camera.add(mesh);
    this.carryMesh = mesh;
    G.audio.play('pickup');
    G.hud.toast('携带异虫卵 —— 运回矿骡');
  }

  dropEgg() {
    const G = this.G;
    const p = G.player;
    if (!p.carry) return;
    if (this.carryMesh) {
      G.camera.remove(this.carryMesh);
      this.carryMesh = null;
    }
    const mesh = new THREE.Mesh(G.eggModel, G.propMat);
    const gy = G.world.groundBelow(p.pos.x, p.pos.y + 1, p.pos.z, 6);
    mesh.position.set(p.pos.x, (gy === null ? p.pos.y : gy) + 0.55, p.pos.z);
    G.scene.add(mesh);
    const src = { x: p.pos.x, y: mesh.position.y + 0.5, z: p.pos.z, color: new THREE.Color(0xffe066), intensity: 30, dist: 11, on: true };
    G.fx.sources.push(src);
    this.eggItems.push({ mesh, x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, obj: null, src });
    p.carry = null;
  }

  deposit() {
    const G = this.G;
    const p = G.player;
    let any = false;
    const parts = [];
    for (const k in p.backpack) {
      if (p.backpack[k] > 0) {
        this.banked[k] += p.backpack[k];
        parts.push(`${RES[k].name} ${p.backpack[k]}`);
        p.backpack[k] = 0;
        any = true;
      }
    }
    if (p.carry && p.carry.kind === 'egg') {
      this.eggsDeposited++;
      if (this.carryMesh) {
        G.camera.remove(this.carryMesh);
        this.carryMesh = null;
      }
      p.carry = null;
      any = true;
      parts.push('异虫卵 1');
    }
    if (!any) return;
    G.audio.play('deposit');
    const m = this.mule;
    G.fx.burst(m.x, m.y + 1.8, m.z, 16, 0x58e6ff, { speed: 4, life: 0.6, size: 0.3, grav: -2 });
    G.hud.pickup('已存入矿骡：' + parts.join(' · '), '#58e6ff');
    this.checkPrimary();
  }

  callExtraction() {
    const G = this.G;
    this.state = 'extract';
    this.countdown = 55 + 15 * this.cfg.length;
    this.radio('extraction');
    G.audio.play('alarm');
    G.audio.play('podDrill', { vol: 1 });
    G.hud.banner('撤离舱呼叫成功', '坚守到撤离舱着陆');
    G.director.setContinuous(true);
    this.podMesh.position.y = this.pod.y + 36;
    this.podMesh.visible = true;
    this.podDesc = 0;
    this.updateObjectives();
  }

  callResupply() {
    const G = this.G;
    const p = G.player;
    if (this.nitra < 80) {
      if (!this.lowNitraWarned) {
        this.radio('noNitra');
        this.lowNitraWarned = true;
      } else G.hud.toast('硝晶不足 80');
      G.audio.play('empty');
      return;
    }
    p.forward(_v);
    const x = p.pos.x + _v.x * 3, z = p.pos.z + _v.z * 3;
    const y = G.world.groundBelow(x, p.pos.y + 2, p.pos.z + _v.z * 3, 8);
    if (y === null || G.world.sample(x, y + 1.5, z) > -0.6) {
      G.hud.toast('这里空间不足，无法投放补给仓');
      G.audio.play('empty');
      return;
    }
    this.nitra -= 80;
    const mesh = new THREE.Mesh(G.resupplyModel, G.propMat);
    mesh.position.set(x, y - 2.6, z);
    G.scene.add(mesh);
    G.world.addSolid(Math.floor(x - 2), Math.floor(y - 1), Math.floor(z - 2), Math.ceil(x + 2), Math.ceil(y + 4), Math.ceil(z + 2), (i, j, k) => {
      const rr = Math.hypot(i - x, k - z) - 1.3;
      return Math.max(rr, y - 0.2 - j, j - (y + 3.3));
    }, MAT.POD);
    const src = { x, y: y + 3.4, z, color: new THREE.Color(0x7dffb0), intensity: 20, dist: 12, on: true };
    G.fx.sources.push(src);
    this.resupplies.push({ mesh, x, y, z, uses: 4, src, rise: 0 });
    G.fx.dust(x, y + 0.2, z, 14, G.world.biome.rockC, 1.2, 3);
    G.fx.addShake(0.5);
    G.audio.play('dig', { vol: 1 });
    G.audio.play('podDrill', { vol: 0.6, pitch: 1.4 });
    this.radio('resupply');
  }

  // ---------- 扫描标记 ----------
  reveal(radius, dur) {
    const G = this.G;
    const p = G.player.pos;
    const now = G.time;
    let n = 0;
    for (const v of G.gen.veins) {
      if (Math.hypot(v.x - p.x, v.y - p.y, v.z - p.z) > radius) continue;
      const info = MAT_INFO[v.mat];
      if (!info.res) continue;
      this.markers.push({ x: v.x, y: v.y, z: v.z, color: '#' + new THREE.Color(...info.color).getHexString(), label: info.name, until: now + dur, kind: 'ore' });
      n++;
    }
    for (const o of G.gen.objectives) {
      if (o.done) continue;
      if (Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) > radius * 1.6) continue;
      if (!this.objMarkers.find((m) => m.obj === o)) {
        this.objMarkers.push({ x: o.x, y: o.y, z: o.z, color: o.type === 'egg' ? '#ffe066' : '#ff5aa0', label: o.type === 'egg' ? '异虫卵' : '虫茧', until: 1e9, kind: 'obj', obj: o });
        n++;
      }
    }
    for (const f of this.fossilItems) {
      if (f.taken || Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z) > radius) continue;
      this.markers.push({ x: f.x, y: f.y, z: f.z, color: '#e8dcc0', label: '化石', until: now + dur, kind: 'ore' });
      n++;
    }
    if (n === 0) G.hud.toast('扫描范围内没有发现矿物');
    else this.radio('scan');
  }

  fail(reason) {
    if (this.over) return;
    this.over = true;
    this.failReason = reason;
    this.endT = 2.4;
    this.G.audio.play('fail');
    this.G.audio.setIntensity(0);
    this.G.hud.banner(reason === 'death' ? '你倒下了' : '任务失败', reason === 'death' ? '生命信号丢失' : '撤离舱已离开');
    if (reason === 'death') this.radio('death');
    this.dropEgg();
  }

  finish() {
    const G = this.G;
    this.over = true;
    this.state = 'launch';
    this.inPod = true;
    this.launchT = 0;
    this.radio('victory');
    G.audio.play('launch');
    G.audio.setIntensity(0);
  }

  computeResults(success) {
    const G = this.G;
    const save = G.save;
    const hz = this.hazard;
    const banked = this.banked;
    const time = G.time;
    let credits = 0;
    const minerals = {};
    const lines = [];
    if (success) {
      credits += banked.gold;
      if (banked.gold) lines.push(['黄金', banked.gold, '#f2c14e']);
      for (const k of ['croppa', 'enor', 'jadiz', 'magnite']) {
        if (banked[k]) {
          minerals[k] = banked[k];
          lines.push([RES[k].name, banked[k], RES[k].color]);
        }
      }
      if (banked.bitter) {
        credits += banked.bitter * 60;
        lines.push(['苦晶', banked.bitter, RES.bitter.color]);
      }
      const bonus = Math.round(160 * this.cfg.length * hz.xp);
      credits += bonus;
      lines.push(['任务奖金', bonus, '#ffffff']);
      if (this.fossils >= this.fossilTotal && this.fossilTotal > 0) {
        const fb = 120 * this.cfg.length;
        credits += fb;
        lines.push(['副目标奖金', fb, '#e8dcc0']);
      }
    } else {
      // 失败：矿骡里的矿物保留一半
      credits += Math.floor(banked.gold * 0.5);
      for (const k of ['croppa', 'enor', 'jadiz', 'magnite']) if (banked[k]) minerals[k] = Math.floor(banked[k] * 0.5);
    }
    const xpBase = success ? (320 + 130 * this.cfg.length) * hz.xp : (90 + 30 * this.cfg.length) * hz.xp * 0.5;
    const xp = Math.round(xpBase + G.stats.kills * 2 + G.stats.mined * 0.4 + (success ? this.fossils * 25 : 0));
    return { success, reason: this.failReason, credits, minerals, lines, xp, kills: G.stats.kills, mined: G.stats.mined, time, fossils: this.fossils, fossilTotal: this.fossilTotal, hazard: hz, length: this.cfg.length, type: this.type, biome: this.cfg.biome, cls: G.player.clsId };
  }

  // ---------- 每帧 ----------
  update(dt) {
    const G = this.G;
    const p = G.player;
    const inp = G.input;
    const w = G.world;
    this.t += dt;

    // 开场：空降舱钻下
    if (this.state === 'dropping') {
      const T = 2.6;
      const k = clamp(this.t / T, 0, 1);
      const e = k * k;
      this.podMesh.position.y = this.pod.y + 34 * (1 - e);
      if (k < 1) {
        if (Math.random() < dt * 60) G.fx.dust(this.pod.x + (Math.random() - 0.5) * 3, this.pod.y + 0.2, this.pod.z + (Math.random() - 0.5) * 3, 1, w.biome.rockC, 1.2, 3);
        G.fx.addShake(0.12 + 0.2 * k);
        // 抬头看
        if (p.pitch < 0.2) p.pitch = damp(p.pitch, 0.75 * (1 - k * 0.6), 4, dt);
      } else {
        if (!this.podLanded) {
          this.podLanded = true;
          this.landPod();
        }
        this.state = 'active';
        this.invuln = false;
        this.settleT = 1.2;
        this.radio('drop');
        G.audio.play('land', { vol: 1 });
        G.hud.banner(MISSIONS[this.type].name, `${w.biome.name} · 危险等级 ${this.hazard.level} ${this.hazard.name}`);
        this.updateObjectives();
      }
    }

    // 空降结束后把视线缓缓放平
    if (this.settleT > 0) {
      this.settleT -= dt;
      if (p.pitch > 0) p.pitch = damp(p.pitch, 0, 5, dt);
    }

    if (!this.over && this.state !== 'dropping') {
      if (inp.hit('KeyE')) this.interact();
      if (inp.hit('KeyX')) this.callResupply();
      if (inp.hit('KeyC')) {
        this.mule.calling = true;
        this.radio('mule');
        G.audio.play('beep');
      }
    }

    // 撤离倒计时
    if (this.state === 'extract' || this.state === 'pod') {
      this.countdown -= dt;
      const sec = Math.ceil(this.countdown);
      if (sec !== this.lastSec && sec <= 10 && sec > 0) G.audio.play('countdown', { pitch: sec <= 3 ? 1.5 : 1 });
      this.lastSec = sec;
      if (this.state === 'extract') {
        this.podDesc += dt / 5.0;
        const k = clamp(this.podDesc, 0, 1);
        this.podMesh.position.y = this.pod.y + 36 * (1 - k * k);
        if (Math.random() < dt * 50) G.fx.dust(this.pod.x + (Math.random() - 0.5) * 3, this.pod.y + 0.2, this.pod.z + (Math.random() - 0.5) * 3, 1, w.biome.rockC, 1.3, 3);
        G.fx.addShake(0.1 + 0.25 * k);
        if (k >= 1) {
          this.state = 'pod';
          this.podMesh.position.y = this.pod.y;
          if (!this.podSolid) this.landPod();
          this.radio('podLanded');
          G.audio.play('land', { vol: 1 });
          G.audio.play('uiBig');
          G.hud.banner('撤离舱已着陆', '进入撤离舱！');
          this.updateObjectives();
        }
      } else {
        const d = Math.hypot(p.pos.x - this.pod.x, p.pos.z - this.pod.z);
        if (d < 4.8 && !p.dead) {
          this.boarding += dt / 3.0;
          if (this.boarding >= 1) this.finish();
        } else this.boarding = Math.max(0, this.boarding - dt * 0.8);
      }
      if (this.countdown <= 0 && !this.over) this.fail('timeout');
    }

    // 升空
    if (this.state === 'launch') {
      this.launchT += dt;
      const k = clamp(this.launchT / 2.6, 0, 1);
      this.podMesh.position.y = this.pod.y + k * k * 40;
      G.fx.addShake(0.3);
      if (Math.random() < dt * 80) G.fx.dust(this.pod.x + (Math.random() - 0.5) * 4, this.pod.y + 0.2, this.pod.z + (Math.random() - 0.5) * 4, 1, w.biome.rockC, 1.6, 4);
      p.pos.x = damp(p.pos.x, this.pod.x, 3, dt);
      p.pos.z = damp(p.pos.z, this.pod.z, 3, dt);
      p.pos.y = this.podMesh.position.y + 0.3;
      if (this.launchT > 2.6 && !this.result) {
        this.result = this.computeResults(true);
        G.endMission(this.result);
      }
    }
    if (this.over && !this.result && this.state !== 'launch') {
      this.endT -= dt;
      if (this.endT <= 0) {
        this.result = this.computeResults(false);
        G.endMission(this.result);
      }
    }

    this.updateMule(dt);
    // 补给仓升起
    for (const r of this.resupplies) {
      if (r.rise < 1) {
        r.rise = Math.min(1, r.rise + dt / 1.0);
        r.mesh.position.y = r.y - 2.6 * (1 - r.rise);
        if (Math.random() < dt * 40) G.fx.dust(r.x + (Math.random() - 0.5) * 2, r.y + 0.1, r.z + (Math.random() - 0.5) * 2, 1, w.biome.rockC, 0.8, 2);
      }
    }
    // 虫卵浮动
    for (const it of this.eggItems) {
      it.mesh.rotation.y += dt * 1.5;
      it.mesh.position.y = it.y + Math.sin(this.t * 2.5) * 0.08;
    }
    // 提示
    if (this.state === 'active' && this.tipI < 4) {
      this.tipT -= dt;
      if (this.tipT <= 0) {
        this.tipT = 9;
        G.hud.tip(TIPS[(this.tipI + G.save.stats.missions * 3) % TIPS.length]);
        this.tipI++;
      }
    }
    // 标记清理
    const now = G.time;
    for (let i = this.markers.length - 1; i >= 0; i--) if (this.markers[i].until < now) this.markers.splice(i, 1);
    for (let i = this.objMarkers.length - 1; i >= 0; i--) if (this.objMarkers[i].obj.done) this.objMarkers.splice(i, 1);
  }

  landPod() {
    const G = this.G;
    const w = G.world;
    const pod = this.pod;
    this.podMesh.position.y = pod.y;
    if (!this.podSolid) {
      this.podSolid = true;
      w.addSolid(Math.floor(pod.x - 3), Math.floor(pod.y - 1), Math.floor(pod.z - 3), Math.ceil(pod.x + 3), Math.ceil(pod.y + 6), Math.ceil(pod.z + 3), (i, j, k) => {
        const rr = Math.hypot(i - pod.x, k - pod.z) - 2.4;
        return Math.max(rr, pod.y - 0.3 - j, j - (pod.y + 5.4));
      }, MAT.POD);
    }
    this.podSrc.on = true;
    this.podSrc.intensity = 40;
    G.fx.dust(pod.x, pod.y + 0.3, pod.z, 30, w.biome.rockC, 1.8, 5);
    G.fx.debris(pod.x, pod.y + 0.5, pod.z, 16, w.biome.rockB, 6, 1.4);
    G.fx.addShake(1.2);
    G.fx.ring(pod.x, pod.y + 0.2, pod.z, 0xffd27a, 1, 9, 0.6);
  }

  updateMule(dt) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const m = this.mule;
    if (!m || this.state === 'launch') return;
    const dx = p.pos.x - m.x, dz = p.pos.z - m.z;
    const dist = Math.hypot(dx, dz);
    const dy = p.pos.y - m.y;
    let mx = 0, mz = 0;
    const want = m.calling ? 1.6 : 2.6;
    const speed = m.calling ? 11 : 7.2;
    m.nodeT -= dt;
    if (m.nodeT <= 0) {
      m.nodeT = 0.3;
      m.node = w.findNode(m.x, m.y + 0.5, m.z, 2, 2);
    }
    const reachable = m.node >= 0 && w.navDist[m.node] !== 32767;
    if (dist > 55 || (!reachable && dist > 8) || Math.abs(dy) > 14) m.hover = true;
    if (dist < 5 && Math.abs(dy) < 4) {
      m.hover = false;
      m.calling = false;
    }
    if (m.hover) {
      // 悬浮飞越地形
      const d3 = Math.hypot(dx, dy + 1.2, dz) || 1;
      const sp = 13;
      m.x += (dx / d3) * sp * dt;
      m.z += (dz / d3) * sp * dt;
      m.y += ((p.pos.y + 1.6 - m.y) / d3) * sp * dt;
      m.yaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - m.yaw), Math.cos(Math.atan2(dx, dz) - m.yaw)) * Math.min(1, 6 * dt);
      m.phase += dt * 14;
      if (Math.random() < dt * 20) G.fx.p(m.x, m.y - 0.1, m.z, 0, -2, 0, 0.3, 0.4, 0.1, 0x58e6ff, 0.8);
    } else {
      if (dist > want) {
        if (reachable) {
          const nx = w.nextNode(m.node);
          if (nx >= 0) {
            w.nodePos(nx, _np);
            const l = Math.hypot(_np.x - m.x, _np.z - m.z) || 1;
            mx = (_np.x - m.x) / l;
            mz = (_np.z - m.z) / l;
          }
        }
        if (mx === 0 && mz === 0) {
          mx = dx / (dist || 1);
          mz = dz / (dist || 1);
        }
        const nx = m.x + mx * speed * dt, nz = m.z + mz * speed * dt;
        if (w.sample(nx, m.y + 1.0, nz) < 0.05) {
          m.x = nx;
          m.z = nz;
        }
        m.yaw += Math.atan2(Math.sin(Math.atan2(mx, mz) - m.yaw), Math.cos(Math.atan2(mx, mz) - m.yaw)) * Math.min(1, 8 * dt);
        m.phase += speed * dt * 2.2;
      }
      const gy = w.groundBelow(m.x, m.y + 1.2, m.z, 6);
      if (gy !== null) m.y = Math.abs(gy - m.y) < 0.03 ? gy : damp(m.y, gy, 12, dt);
      else {
        m.y -= 9 * dt;
        if (w.sample(m.x, m.y, m.z) > 0) m.hover = true;
      }
    }
    m.group.position.set(m.x, m.y + (m.hover ? Math.sin(this.t * 3) * 0.1 : 0), m.z);
    m.group.rotation.y = m.yaw;
    m.legs.position.y = m.hover ? 0.25 : Math.abs(Math.sin(m.phase)) * 0.07;
    m.src.x = m.x;
    m.src.y = m.y + 1.4;
    m.src.z = m.z;
  }

  // HUD 需要的罗盘目标
  compass() {
    const G = this.G;
    const p = G.player.pos;
    const list = [];
    const m = this.mule;
    if (this.state !== 'launch') list.push({ x: m.x, z: m.z, icon: '矿', color: '#58e6ff', label: '矿骡' });
    for (const o of this.objMarkers) list.push({ x: o.x, z: o.z, icon: o.obj.type === 'egg' ? '卵' : '茧', color: o.color, label: o.label });
    for (const it of this.eggItems) list.push({ x: it.x, z: it.z, icon: '卵', color: '#ffe066', label: '异虫卵' });
    if (this.state === 'extract' || this.state === 'pod') list.push({ x: this.pod.x, z: this.pod.z, icon: '舱', color: '#ffd27a', label: '撤离舱' });
    if (G.enemies.boss) list.push({ x: G.enemies.boss.pos.x, z: G.enemies.boss.pos.z, icon: '☠', color: '#ff5a3a', label: '无畏巨虫' });
    for (const r of this.resupplies) if (r.uses > 0) list.push({ x: r.x, z: r.z, icon: '补', color: '#7dffb0', label: '补给仓' });
    return list;
  }

  // 交互提示
  prompt() {
    const G = this.G;
    const p = G.player;
    const m = this.mule;
    if (this.over) return null;
    for (const r of this.resupplies) if (r.uses > 0 && Math.hypot(r.x - p.pos.x, r.z - p.pos.z) < 3.2 && Math.abs(r.y - p.pos.y) < 3) return `[E] 领取补给（剩余 ${r.uses}）`;
    if (Math.hypot(m.x - p.pos.x, m.z - p.pos.z) < 4.8 && Math.abs(m.y - p.pos.y) < 4) {
      let has = !!p.carry;
      for (const k in p.backpack) if (p.backpack[k] > 0) has = true;
      if (this.state === 'extract_ready') return '[E] 呼叫撤离舱';
      if (has) return '[E] 存入矿物';
    }
    if (!p.carry) for (const it of this.eggItems) if (Math.hypot(it.x - p.pos.x, it.y - p.pos.y - 0.8, it.z - p.pos.z) < 2.6) return '[E] 拾取异虫卵';
    for (const f of this.fossilItems) if (!f.taken && Math.hypot(f.x - p.pos.x, f.y - p.pos.y - 1, f.z - p.pos.z) < 2.6) return '[E] 采集化石';
    if (p.carry) return '把异虫卵运回矿骡';
    if (this.state === 'pod' && Math.hypot(p.pos.x - this.pod.x, p.pos.z - this.pod.z) < 4.8) return '正在登舱…';
    return null;
  }

  dispose() {
    const G = this.G;
    for (const m of this.propMeshes) G.scene.remove(m);
    for (const it of this.eggItems) G.scene.remove(it.mesh);
    for (const r of this.resupplies) G.scene.remove(r.mesh);
    if (this.carryMesh) G.camera.remove(this.carryMesh);
    G.fx.sources.length = 0;
    this.propMeshes.length = 0;
  }
}

function G_banner(G, a, b) {
  G.hud.banner(a, b);
}
