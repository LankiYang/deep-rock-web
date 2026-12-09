// 任务系统：4 种任务、3 种副目标、矿骡、天降补给仓、撤离绿色导航信标、战利品甲虫、群系互动灾害、可抛投重物
import * as THREE from 'three';
import { MAT, MAT_INFO, RES } from './materials.js';
import { MISSIONS, SECONDARIES, MUTATORS, RADIO, HAZARDS, TIPS } from './data.js';
import { buildDropPod, buildMule, buildSecondary, buildDeco, buildCeilDeco, buildHazard, buildFlora, buildLootbug, buildOreOutcrop, splitCrystalGeo, makeCrystalMesh } from './models.js';
import { lengthSpec } from './worldgen.js';
import { clamp, damp, raySphere, angleDiff } from './util.js';

const _np = { x: 0, y: 0, z: 0 };
const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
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
    this.mutator = MUTATORS[cfg.mutator] || MUTATORS.none;
    this.spec = lengthSpec(cfg.length);
    this.hazard = HAZARDS[cfg.hazard - 1] || HAZARDS[1];
    this.secondaryDef = SECONDARIES[G.gen.secondaryType] || SECONDARIES.fossil;
    this.state = 'dropping';
    this.t = 0;
    this.over = false;
    this.invuln = true;
    this.inPod = false;
    this.inShield = false;
    this.nitra = 0;
    this.banked = { morkite: 0, gold: 0, croppa: 0, enor: 0, jadiz: 0, magnite: 0, bitter: 0 };
    this.eggsDeposited = 0;
    this.eggsPulled = 0;
    this.aquarqsDeposited = 0;
    this.bossesKilled = 0;
    this.fossils = 0;
    this.fossilTotal = G.gen.secondaryGoal || G.gen.fossils.length;
    this.primaryDone = false;
    this.countdown = 0;
    this.extractStartDist = 0;
    this.boarding = 0;
    this.podLanded = false;
    this.pod = { x: G.gen.pod.x, y: G.gen.pod.y, z: G.gen.pod.z };
    this.resupplies = [];
    this.eggItems = [];
    this.nuggets = [];
    this._nuggetGeo = null;
    this._nuggetMats = new Map();
    this.lootbugs = [];
    this.hazardItems = [];
    this.beacons = [];
    this.podRing = null;
    this.carryMesh = null;
    this.markers = [];
    this.objMarkers = [];
    this.tipT = 4;
    this.tipI = 0;
    this.endT = 0;
    this.settleT = 0;
    this.result = null;
    this.lowNitraWarned = false;
    this.lootbugWarned = false;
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

    // 地面 + 墙面双变体地貌装饰（晶簇/冰/盐拆分半透明折射水晶层；菌沼蘑菇启用专属 floraMat SSS + 活体微摆并保留多色天然顶点色！）
    const isCrysDeco = biome.deco === 'crystal' || biome.deco === 'ice' || biome.deco === 'salt';
    const isFloraDeco = biome.deco === 'mushroom';
    const all = gen.decos.map((d) => ({ ...d, floor: true })).concat(gen.wallDecos);
    for (const variant of [0, 1]) {
      const batch = all.filter((d) => (d.kind ? 1 : 0) === variant);
      if (!batch.length) continue;
      const geo = buildDeco(biome.deco, variant);
      const parts = isCrysDeco ? splitCrystalGeo(geo) : { opaque: geo, crystal: null };
      const baseMat = isFloraDeco ? G.floraMat : G.propMat;
      const im = parts.opaque ? new THREE.InstancedMesh(parts.opaque, baseMat, batch.length) : null;
      const cm = parts.crystal ? new THREE.InstancedMesh(parts.crystal, G.crystalMat, batch.length) : null;
      const col = new THREE.Color();
      for (let i = 0; i < batch.length; i++) {
        const d = batch[i];
        if (d.floor) {
          _q.setFromAxisAngle(UP, d.rot);
          _p.set(d.x, d.y - 0.05, d.z);
        } else {
          _v.set(d.nx, d.ny, d.nz);
          _q.setFromUnitVectors(UP, _v);
          _p.set(d.x, d.y, d.z);
        }
        _m.compose(_p, _q, _s.setScalar(d.s * (d.floor ? 1.0 : 0.85)));
        if (isFloraDeco) {
          const tv = 0.90 + ((i * 37) % 19) * 0.01;
          col.setRGB(tv, 0.94 + ((i * 17) % 13) * 0.008, tv);
        } else {
          col.setRGB(...(variant === 0 ? biome.decoColorA : biome.decoColorB));
        }
        if (im) { im.setMatrixAt(i, _m); im.setColorAt(i, col); }
        if (cm) { cm.setMatrixAt(i, _m); cm.setColorAt(i, col); }
        if (d.glow) {
          const lCol = isFloraDeco ? new THREE.Color(...(variant === 0 ? biome.decoColorA : biome.decoColorB)) : col.clone();
          G.fx.sources.push({ x: d.x + (d.nx || 0) * 0.4, y: d.y + 0.7 * d.s, z: d.z + (d.nz || 0) * 0.4, color: lCol, intensity: 13, dist: 10, on: true });
        }
      }
      if (im) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.castShadow = !isFloraDeco;
        im.receiveShadow = true;
        im.frustumCulled = false;
        scene.add(im);
        this.propMeshes.push(im);
      }
      if (cm) {
        cm.instanceMatrix.needsUpdate = true;
        if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
        cm.castShadow = false;
        cm.receiveShadow = true;
        cm.renderOrder = 2;
        cm.frustumCulled = false;
        scene.add(cm);
        this.propMeshes.push(cm);
      }
    }

    // 活体生态地表植被层（五大群系专属蕨丛/灵芝架菌/电须草/余烬珊瑚菌/红盐龙舌兰/极地冰铃花）
    if (gen.flora && gen.flora.length) {
      for (const variant of [0, 1]) {
        const batch = gen.flora.filter((d) => (d.kind ? 1 : 0) === variant);
        if (!batch.length) continue;
        const fGeo = buildFlora(biome.id, variant);
        const fParts = splitCrystalGeo(fGeo);
        const fim = fParts.opaque ? new THREE.InstancedMesh(fParts.opaque, G.floraMat, batch.length) : null;
        const fcm = fParts.crystal ? new THREE.InstancedMesh(fParts.crystal, G.crystalMat, batch.length) : null;
        const col = new THREE.Color();
        for (let i = 0; i < batch.length; i++) {
          const d = batch[i];
          _q.setFromAxisAngle(UP, d.rot);
          _m.compose(_p.set(d.x, d.y - 0.04, d.z), _q, _s.setScalar(d.s));
          const tv = d.tint || 1.0;
          col.setRGB(tv, tv * (0.97 + (i % 5) * 0.012), tv);
          if (fim) { fim.setMatrixAt(i, _m); fim.setColorAt(i, col); }
          if (fcm) { fcm.setMatrixAt(i, _m); fcm.setColorAt(i, col); }
        }
        if (fim) {
          fim.instanceMatrix.needsUpdate = true;
          if (fim.instanceColor) fim.instanceColor.needsUpdate = true;
          fim.castShadow = false;
          fim.receiveShadow = true;
          fim.frustumCulled = false;
          scene.add(fim);
          this.propMeshes.push(fim);
        }
        if (fcm) {
          fcm.instanceMatrix.needsUpdate = true;
          if (fcm.instanceColor) fcm.instanceColor.needsUpdate = true;
          fcm.castShadow = false;
          fcm.receiveShadow = true;
          fcm.renderOrder = 2;
          fcm.frustumCulled = false;
          scene.add(fcm);
          this.propMeshes.push(fcm);
        }
      }
    }

    // 穹顶双变体钟乳石 / 悬吊晶柱 / 冰锥 / 灯笼藤（菌沼悬藤拆分藤蔓 floraMat + 半透明荧光花灯笼 crystalMat！）
    if (gen.ceilDecos && gen.ceilDecos.length) {
      for (const variant of [0, 1]) {
        const batch = gen.ceilDecos.filter((d) => (d.kind ? 1 : 0) === variant);
        if (!batch.length) continue;
        const cGeo = buildCeilDeco(biome.deco, variant);
        const parts = (isCrysDeco || isFloraDeco) ? splitCrystalGeo(cGeo) : { opaque: cGeo, crystal: null };
        const baseMat = isFloraDeco ? G.floraMat : G.propMat;
        const cim = parts.opaque ? new THREE.InstancedMesh(parts.opaque, baseMat, batch.length) : null;
        const ccm = parts.crystal ? new THREE.InstancedMesh(parts.crystal, G.crystalMat, batch.length) : null;
        const col = new THREE.Color();
        for (let i = 0; i < batch.length; i++) {
          const d = batch[i];
          _q.setFromAxisAngle(UP, d.rot);
          _m.compose(_p.set(d.x, d.y + 0.12, d.z), _q, _s.setScalar(d.s));
          if (isFloraDeco) {
            const tv = 0.92 + ((i * 23) % 15) * 0.01;
            col.setRGB(tv, tv, tv);
          } else {
            col.setRGB(...(variant === 0 ? biome.decoColorA : biome.decoColorB));
          }
          if (cim) { cim.setMatrixAt(i, _m); cim.setColorAt(i, col); }
          if (ccm) { ccm.setMatrixAt(i, _m); ccm.setColorAt(i, col); }
        }
        if (cim) {
          cim.instanceMatrix.needsUpdate = true;
          if (cim.instanceColor) cim.instanceColor.needsUpdate = true;
          cim.castShadow = false;
          cim.receiveShadow = true;
          cim.frustumCulled = false;
          scene.add(cim);
          this.propMeshes.push(cim);
        }
        if (ccm) {
          ccm.instanceMatrix.needsUpdate = true;
          if (ccm.instanceColor) ccm.instanceColor.needsUpdate = true;
          ccm.castShadow = false;
          ccm.receiveShadow = true;
          ccm.renderOrder = 2;
          ccm.frustumCulled = false;
          scene.add(ccm);
          this.propMeshes.push(ccm);
        }
      }
    }

    // 矿脉实体 3D 凸出晶簇 / 金属棱块（每矿种独立 InstancedMesh，随挖矿/爆破自动碎裂消失！）
    this.outcropBatches = [];
    if (gen.oreOutcrops && gen.oreOutcrops.length) {
      const byMat = new Map();
      for (const o of gen.oreOutcrops) {
        if (!byMat.has(o.mat)) byMat.set(o.mat, []);
        byMat.get(o.mat).push(o);
      }
      const qAlign = new THREE.Quaternion();
      const qSpin = new THREE.Quaternion();
      for (const [matId, list] of byMat.entries()) {
        const geo = buildOreOutcrop(matId);
        const parts = splitCrystalGeo(geo);
        const im = parts.opaque ? new THREE.InstancedMesh(parts.opaque, G.propMat, list.length) : null;
        const cm = parts.crystal ? new THREE.InstancedMesh(parts.crystal, G.crystalMat, list.length) : null;
        const items = [];
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          _v.set(o.nx, o.ny, o.nz).normalize();
          qAlign.setFromUnitVectors(UP, _v);
          qSpin.setFromAxisAngle(UP, o.rot);
          _q.copy(qAlign).multiply(qSpin);
          _m.compose(_p.set(o.x, o.y, o.z), _q, _s.setScalar(o.s));
          if (im) im.setMatrixAt(i, _m);
          if (cm) cm.setMatrixAt(i, _m);
          items.push({ ...o, idx: i, alive: true });
        }
        if (im) {
          im.instanceMatrix.needsUpdate = true;
          im.castShadow = true;
          im.receiveShadow = true;
          im.frustumCulled = false;
          scene.add(im);
          this.propMeshes.push(im);
        }
        if (cm) {
          cm.instanceMatrix.needsUpdate = true;
          cm.castShadow = false;
          cm.receiveShadow = true;
          cm.renderOrder = 2;
          cm.frustumCulled = false;
          scene.add(cm);
          this.propMeshes.push(cm);
        }
        this.outcropBatches.push({ matId, im, cm, items });
      }
    }

    // 副目标（化石 / 幽光菌盖 / 岩壁圣花：植物类启用专属 floraMat 平滑曲面 + SSS 透光 + 菌盖半透明晶体层）
    const fgeo = buildSecondary(this.secondaryDef.id);
    const fIsBotanical = this.secondaryDef.id === 'boolo' || this.secondaryDef.id === 'bloom';
    this.fossilItems = [];
    const fLightCol = new THREE.Color(this.secondaryDef.color);
    for (const f of gen.fossils) {
      const mesh = fIsBotanical
        ? makeCrystalMesh(fgeo, G.floraMat, G.crystalMat)
        : new THREE.Mesh(fgeo, G.propMat);
      mesh.position.set(f.x, f.y, f.z);
      if (!f.floor) {
        _v.set(f.nx, f.ny, f.nz);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v);
      } else {
        mesh.rotation.y = Math.random() * 6.28;
      }
      mesh.scale.setScalar(0.95);
      if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
      scene.add(mesh);
      this.propMeshes.push(mesh);
      const src = { x: f.x + f.nx * 0.45, y: f.y + (f.floor ? 0.65 : 0), z: f.z + f.nz * 0.45, color: fLightCol.clone(), intensity: 11, dist: 8, on: true, haloSize: 1.5, haloAlpha: 0.18 };
      G.fx.sources.push(src);
      this.fossilItems.push({ mesh, src, x: f.x, y: f.y, z: f.z, taken: false });
    }

    // 群系互动灾害（可射击引爆；寒霜/电弧/盐棘/毒雾孢囊启用半透明晶体/生物膜层，毒雾孢囊主体用 floraMat SSS）
    this.hazardItems = [];
    if (gen.hazards && gen.hazards.length) {
      const hKind = gen.hazards[0].kind;
      const hGeo = buildHazard(hKind);
      const hUseCrys = hKind === 'cryo' || hKind === 'shock' || hKind === 'salt' || hKind === 'spore';
      const hBaseMat = hKind === 'spore' ? G.floraMat : G.propMat;
      const hCol = hKind === 'lava' ? 0xff6a1a : hKind === 'cryo' ? 0x7fe8ff : hKind === 'spore' ? 0x99e048 : hKind === 'shock' ? 0x4fc3ff : 0xffc088;
      for (const h of gen.hazards) {
        const mesh = hUseCrys ? makeCrystalMesh(hGeo, hBaseMat, G.crystalMat) : new THREE.Mesh(hGeo, hBaseMat);
        mesh.position.set(h.x, h.y - 0.04, h.z);
        mesh.rotation.y = h.phase;
        if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
        scene.add(mesh);
        this.propMeshes.push(mesh);
        const src = { x: h.x, y: h.y + 0.9, z: h.z, color: new THREE.Color(hCol), intensity: 20, dist: 11, on: true, flicker: hKind === 'lava' || hKind === 'shock', haloSize: 2.2, haloAlpha: 0.24 };
        G.fx.sources.push(src);
        this.hazardItems.push({ mesh, src, x: h.x, y: h.y, z: h.z, kind: h.kind, hp: 18, dead: false, eruptCd: 4 + (h.phase % 6) });
      }
    }

    // 战利品甲虫（可按 E 抚摸或击杀爆矿）
    this.lootbugs = [];
    if (gen.lootbugs && gen.lootbugs.length) {
      const geoNorm = buildLootbug(false);
      const geoGold = buildLootbug(true);
      for (const lb of gen.lootbugs) {
        const mesh = new THREE.Mesh(lb.golden ? geoGold : geoNorm, G.propMat);
        mesh.position.set(lb.x, lb.y, lb.z);
        mesh.rotation.y = lb.rot;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        this.propMeshes.push(mesh);
        const src = lb.golden
          ? { x: lb.x, y: lb.y + 0.6, z: lb.z, color: new THREE.Color(0xffe066), intensity: 16, dist: 9, on: true, haloSize: 1.7, haloAlpha: 0.2 }
          : null;
        if (src) G.fx.sources.push(src);
        this.lootbugs.push({
          mesh, src, x: lb.x, y: lb.y, z: lb.z, yaw: lb.rot, golden: lb.golden,
          hp: lb.golden ? 55 : 40, dead: false, petCd: 0, petsLeft: 2, turnT: 1 + Math.random() * 3, hopT: 0, phase: Math.random() * 6,
          eatenGold: 0, eatenNitra: 0,
        });
      }
    }

    // 空降舱（朝向出生点，方便玩家落地后看到正面的开放斜坡）
    this.podMesh = new THREE.Mesh(buildDropPod(), G.propMat);
    this.podMesh.castShadow = true;
    this.podMesh.receiveShadow = true;
    this.podYaw = Math.atan2(G.gen.spawn.x - this.pod.x, G.gen.spawn.z - this.pod.z);
    this.podMesh.rotation.y = this.podYaw;
    this.podMesh.position.set(this.pod.x, this.pod.y + 34, this.pod.z);
    scene.add(this.podMesh);
    this.propMeshes.push(this.podMesh);
    this.podSrc = { x: this.pod.x, y: this.pod.y + 3.6, z: this.pod.z, color: new THREE.Color(0xffd27a), intensity: 0, dist: 20, on: false, priority: -55, haloSize: 3.6, haloAlpha: 0.25 };
    G.fx.sources.push(this.podSrc);

    // 矿骡 M.U.L.E.（双组蜘蛛腿交替步态）
    const mm = buildMule();
    this.mule = {
      x: G.gen.spawn.x - 2.3, y: G.gen.spawn.y, z: G.gen.spawn.z + 1.6, yaw: 0, node: -1, nodeT: 0, phase: 0,
      hover: false, calling: false, arrived: true,
      group: new THREE.Group(),
      body: new THREE.Mesh(mm.body, G.propMat),
      legsA: new THREE.Mesh(mm.legsA, G.propMat),
      legsB: new THREE.Mesh(mm.legsB, G.propMat),
      src: null,
    };
    this.mule.body.castShadow = this.mule.body.receiveShadow = true;
    this.mule.legsA.castShadow = this.mule.legsA.receiveShadow = true;
    this.mule.legsB.castShadow = this.mule.legsB.receiveShadow = true;
    const gy = G.world.groundBelow(this.mule.x, this.mule.y + 2, this.mule.z, 6);
    if (gy !== null) this.mule.y = gy;
    this.mule.group.add(this.mule.body, this.mule.legsA, this.mule.legsB);
    scene.add(this.mule.group);
    this.propMeshes.push(this.mule.group);
    this.mule.src = { x: this.mule.x, y: this.mule.y + 1.6, z: this.mule.z, color: new THREE.Color(0x58e6ff), intensity: 20, dist: 12, on: true, priority: -35, haloSize: 2.0, haloAlpha: 0.2 };
    G.fx.sources.push(this.mule.src);

    // 任务目标发光点
    for (const o of gen.objectives) {
      if (o.type === 'egg') {
        G.fx.sources.push({ x: o.x + o.nx * 1.4, y: o.y + o.ny * 1.4, z: o.z + o.nz * 1.4, color: new THREE.Color(0xff5aa0), intensity: 22, dist: 11, on: true, flicker: true });
      } else if (o.type === 'aquarq') {
        G.fx.sources.push({ x: o.x + o.nx * 1.4, y: o.y + o.ny * 1.4, z: o.z + o.nz * 1.4, color: new THREE.Color(0x42f0ff), intensity: 26, dist: 13, on: true, flicker: true });
      } else if (o.type === 'cocoon') {
        G.fx.sources.push({ x: o.x, y: o.y + 1.5, z: o.z, color: new THREE.Color(0xc060ff), intensity: 28, dist: 14, on: true, flicker: true });
        o.hp = 34;
        o.maxHp = 34;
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

  addPing(x, y, z, label, color = '#58e6ff', dur = 9) {
    // 保留最多 3 个激光标记
    const pings = this.markers.filter((m) => m.kind === 'ping');
    if (pings.length >= 3) {
      const idx = this.markers.indexOf(pings[0]);
      if (idx >= 0) this.markers.splice(idx, 1);
    }
    this.markers.push({ x, y, z, color, label, until: this.G.time + dur, kind: 'ping' });
  }

  // ---------- 可射击道具（战利品甲虫 / 群系灾害） ----------
  raycastProps(ox, oy, oz, dx, dy, dz, maxT) {
    let best = null, bt = maxT;
    for (const lb of this.lootbugs) {
      if (lb.dead) continue;
      const t = raySphere(ox, oy, oz, dx, dy, dz, lb.x, lb.y + 0.36, lb.z, 0.62);
      if (t >= 0 && t < bt) {
        bt = t;
        best = { kind: 'lootbug', item: lb, t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, killed: false };
      }
    }
    for (const h of this.hazardItems) {
      if (h.dead) continue;
      const t = raySphere(ox, oy, oz, dx, dy, dz, h.x, h.y + 0.65, h.z, 0.72);
      if (t >= 0 && t < bt) {
        bt = t;
        best = { kind: 'hazard', item: h, t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, killed: false };
      }
    }
    return best;
  }

  damageProp(hit, dmg) {
    const G = this.G;
    if (hit.kind === 'lootbug') {
      const lb = hit.item;
      if (lb.dead) return;
      lb.hp -= dmg;
      lb.hopT = 0.25;
      G.fx.burst(lb.x, lb.y + 0.4, lb.z, 5, lb.golden ? 0xffe066 : 0xb8c0d0, { speed: 3, life: 0.3, size: 0.16, grav: 6 });
      G.audio.play('hit', { pos: lb, vol: 0.45, pitch: 1.3 });
      if (lb.hp <= 0) {
        hit.killed = true;
        this.popLootbug(lb);
      }
    } else if (hit.kind === 'hazard') {
      const h = hit.item;
      if (h.dead) return;
      h.hp -= dmg;
      G.fx.burst(hit.x, hit.y, hit.z, 5, 0xffe0a0, { speed: 4, life: 0.25, size: 0.15, grav: 5, sharp: true });
      if (h.hp <= 0) {
        hit.killed = true;
        this.triggerHazard(h);
      }
    }
  }

  explodeProps(x, y, z, r, dmg) {
    for (const lb of this.lootbugs) {
      if (!lb.dead && Math.hypot(lb.x - x, lb.y - y, lb.z - z) < r + 0.6) {
        lb.hp -= dmg * 0.8;
        if (lb.hp <= 0) this.popLootbug(lb);
      }
    }
    for (const h of this.hazardItems) {
      if (!h.dead && Math.hypot(h.x - x, h.y - y, h.z - z) < r + 0.6) {
        h.hp -= dmg;
        if (h.hp <= 0) this.triggerHazard(h);
      }
    }
  }

  popLootbug(lb) {
    const G = this.G;
    lb.dead = true;
    lb.mesh.visible = false;
    if (lb.src) lb.src.on = false;
    const bonusG = Math.round((lb.eatenGold || 0) * 1.5);
    const bonusN = Math.round((lb.eatenNitra || 0) * 1.5);
    const goldGain = (lb.golden ? 48 + ((Math.random() * 22) | 0) : 14 + ((Math.random() * 10) | 0)) + bonusG;
    const nitraGain = (lb.golden ? 16 : 12 + ((Math.random() * 10) | 0)) + bonusN;
    // 喷出肉眼可见的弹跳 3D 矿石块（磁吸拾取 + 附近其他甲虫也会跑来偷吃！）
    const gChunks = lb.golden ? 5 : 3;
    const nChunks = 2;
    for (let i = 0; i < gChunks; i++) {
      const a = (i / gChunks) * 6.28 + Math.random() * 0.5;
      const sp = 2.6 + Math.random() * 2.4;
      const amt = i === 0 ? goldGain - Math.floor(goldGain / gChunks) * (gChunks - 1) : Math.floor(goldGain / gChunks);
      this.spawnNugget(lb.x, lb.y + 0.55, lb.z, 'gold', Math.max(1, amt), 0xf7c948, Math.cos(a) * sp, 3.6 + Math.random() * 2.2, Math.sin(a) * sp);
    }
    for (let i = 0; i < nChunks; i++) {
      const a = (i / nChunks) * 6.28 + 0.9 + Math.random() * 0.5;
      const sp = 2.4 + Math.random() * 2.1;
      const amt = i === 0 ? nitraGain - Math.floor(nitraGain / nChunks) * (nChunks - 1) : Math.floor(nitraGain / nChunks);
      this.spawnNugget(lb.x, lb.y + 0.55, lb.z, 'nitra', Math.max(1, amt), 0xe04b43, Math.cos(a) * sp, 3.2 + Math.random() * 2.0, Math.sin(a) * sp);
    }
    G.audio.play('lootbugPop', { pos: lb, vol: 0.9 });
    G.fx.debris(lb.x, lb.y + 0.45, lb.z, 8, 0xf7c948, 5.2, 0.85, true);
    G.fx.debris(lb.x, lb.y + 0.45, lb.z, 6, 0xe04b43, 4.8, 0.8, true);
    G.fx.burst(lb.x, lb.y + 0.4, lb.z, 18, lb.golden ? 0xffe066 : 0xf7c948, { speed: 5.5, life: 0.55, size: 0.25, grav: 7, sharp: true });
    const bellyTxt = bonusG + bonusN > 0 ? '（吞矿 1.5× 增产！）' : '';
    G.hud.pickup(`${lb.golden ? '黄金' : ''}战利品甲虫爆矿：黄金 ${goldGain} · 硝晶 ${nitraGain}${bellyTxt}`, '#f7c948');
  }

  triggerHazard(h) {
    const G = this.G;
    h.dead = true;
    h.mesh.visible = false;
    if (h.src) h.src.on = false;
    const { x, y, z, kind } = h;
    if (kind === 'cryo') {
      // 冰爆球：冻结周围 7m 所有异虫！
      G.audio.play('freeze', { pos: h, vol: 1 });
      G.fx.ring(x, y + 0.35, z, 0x8de8ff, 0.6, 7.5, 0.5);
      G.fx.burst(x, y + 0.6, z, 32, 0xbfe8ff, { speed: 8.5, life: 0.6, size: 0.32, grav: 4, sharp: true });
      G.enemies.forEachInRadius(x, y + 0.6, z, 7.5, (e) => {
        e.damage(45, { type: 'cryo' });
        e.addFreeze(1.3);
      });
      G.hud.toast('冰爆囊破裂！冻结周围异虫');
    } else if (kind === 'shock') {
      G.audio.play('shieldBreak', { pos: h, vol: 1 });
      G.fx.ring(x, y + 0.4, z, 0x4fc3ff, 0.5, 7.2, 0.45);
      G.fx.burst(x, y + 0.8, z, 28, 0x7fe8ff, { speed: 9, life: 0.45, size: 0.26, grav: 1, sharp: true });
      G.enemies.forEachInRadius(x, y + 0.6, z, 7.2, (e) => {
        e.damage(75, { type: 'electric' });
        e.slowT = 3.2;
        e.slowMul = 0.28;
      });
    } else if (kind === 'spore') {
      G.audio.play('acidHit', { pos: h, vol: 1 });
      G.fx.ring(x, y + 0.35, z, 0x99e048, 0.5, 6.8, 0.55);
      G.fx.burst(x, y + 0.6, z, 28, 0xa8e84a, { speed: 6, life: 0.8, size: 0.5, grav: -0.4 });
      G.enemies.forEachInRadius(x, y + 0.6, z, 6.8, (e) => {
        e.damage(55, { type: 'acid' });
        e.slowT = 3.0;
        e.slowMul = 0.45;
      });
    } else if (kind === 'lava') {
      G.weapons.explode(x, y + 0.5, z, 5.8, 125, { digR: 1.6, selfMul: 0.32, color: 0xff6a1a });
      G.enemies.addPlayerFlame(x, y, z, 3.0, 6.0, 26);
    } else {
      G.weapons.explode(x, y + 0.5, z, 4.8, 95, { digR: 1.2, selfMul: 0.25, color: 0xffc89a });
    }
  }

  // ---------- 射击也可打破虫茧 ----------
  hitCocoon(x, y, z, dmg) {
    this.onCocoonDug(dmg, x, y, z);
  }

  // ---------- 挖掘/爆破时同步碎裂并隐藏失去岩壁支撑的 3D 矿脉凸起块 ----------
  destroyOutcropsNear(x, y, z, radius = 2.4) {
    if (!this.outcropBatches || !this.outcropBatches.length) return;
    const G = this.G;
    const w = G.world;
    const r2 = (radius + 2.0) ** 2;
    const zeroM = _m.makeScale(0, 0, 0);
    for (const batch of this.outcropBatches) {
      let dirty = false;
      const info = MAT_INFO[batch.matId];
      const hex = info ? new THREE.Color(...info.color).getHex() : 0xffe066;
      for (const it of batch.items) {
        if (!it.alive) continue;
        const dx = it.x - x, dy = it.y - y, dz = it.z - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r2) continue;
        // 直接落在挖掘球内，或底部支撑体素已被挖穿 -> 立刻碎裂并隐藏！
        if (d2 < (radius + 0.62) ** 2 || w.sample(it.ax, it.ay, it.az) <= 0.16) {
          it.alive = false;
          if (batch.im) batch.im.setMatrixAt(it.idx, zeroM);
          if (batch.cm) batch.cm.setMatrixAt(it.idx, zeroM);
          dirty = true;
          G.fx.burst(it.x, it.y, it.z, 4, hex, { speed: 4.0, life: 0.32, size: 0.16, grav: 7, sharp: true });
        }
      }
      if (dirty) {
        if (batch.im) batch.im.instanceMatrix.needsUpdate = true;
        if (batch.cm) batch.cm.instanceMatrix.needsUpdate = true;
      }
    }
  }

  // ---------- 挖掘产出 ----------
  onDig(res, x, y, z, radius = 2.2) {
    const G = this.G;
    this.destroyOutcropsNear(x, y, z, typeof radius === 'number' ? radius : 2.2);
    const p = G.player;
    const mineMul = p.stats.mineMul || 1;
    for (const k in res) {
      const matId = Number(k);
      const rawCount = res[k];
      if (
        matId === MAT.AIR || matId === MAT.ROCK || matId === MAT.BEDROCK ||
        matId === MAT.HARD || matId === MAT.DIRT || matId === MAT.PLATFORM || matId === MAT.POD || matId === MAT.SCORCH
      ) continue;
      const info = MAT_INFO[matId];
      if (matId === MAT.EGG) {
        this.onEggDug(rawCount, x, y, z);
        continue;
      }
      if (matId === MAT.AQUARQ) {
        this.onAquarqDug(rawCount, x, y, z);
        continue;
      }
      if (matId === MAT.AQUARQ_ROCK) {
        G.fx.burst(x, y, z, 5, 0x42f0ff, { speed: 3.6, life: 0.4, size: 0.24, grav: 4, sharp: true });
        continue;
      }
      if (matId === MAT.COCOON) {
        this.onCocoonDug(rawCount, x, y, z);
        continue;
      }
      if (matId === MAT.ORGANIC) {
        G.fx.burst(x, y, z, 4, 0xff5aa0, { speed: 3, life: 0.4, size: 0.26, grav: 5 });
        continue;
      }
      if (!info || !info.res) continue;
      if (info.res === 'redsugar') {
        const healAmt = Math.round(rawCount * 4.5);
        p.heal(healAmt);
        G.audio.play('heal', { vol: 0.72 });
        G.fx.burst(x, y, z, 9, 0xff3b6b, { speed: 3.5, life: 0.48, size: 0.24, grav: 1, sharp: true });
        G.fx.debris(x, y, z, Math.min(5, rawCount), 0xff3b6b, 3.2, 0.7, true);
        G.hud.pickup(`红糖晶 +${healAmt} 生命`, '#ff6b8e');
        continue;
      }
      const count = Math.max(1, Math.round(rawCount * mineMul));
      const hex = new THREE.Color(...info.color).getHex();
      if (info.res === 'nitra') {
        this.nitra += count;
        G.hud.pickup(`硝晶 +${count}`, RES.nitra.color);
      } else {
        p.backpack[info.res] = (p.backpack[info.res] || 0) + count;
        G.hud.pickup(`${info.name} +${count}`, '#' + new THREE.Color(...info.color).getHexString());
      }
      G.stats.mined += count;
      G.fx.burst(x, y, z, Math.min(10, 3 + count), hex, { speed: 4, life: 0.42, size: 0.22, grav: 5, sharp: true });
      // 矿物碎块真空吸附飞入背包！
      G.fx.debris(x, y, z, Math.min(5, Math.max(1, Math.ceil(count * 0.45))), hex, 3.8, 0.72, true);
      G.audio.play('mineral', { vol: 0.5, pitch: 0.85 + Math.random() * 0.45 });
    }
  }

  // ---------- 3D 散落矿块（悬空矿脉崩解 / 战利品甲虫爆出 / 抚摸掉落） ----------
  spawnNugget(x, y, z, resKey, amount, hex, vx = 0, vy = 2.8, vz = 0) {
    const G = this.G;
    if (!this._nuggetGeo) {
      this._nuggetGeo = new THREE.DodecahedronGeometry(0.175, 0);
    }
    let mat = this._nuggetMats.get(hex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.46,
        roughness: resKey === 'gold' ? 0.22 : 0.32,
        metalness: resKey === 'gold' ? 0.92 : 0.28,
        flatShading: true,
      });
      this._nuggetMats.set(hex, mat);
    }
    if (this.nuggets.length >= 68) {
      this._collectNugget(this.nuggets.shift(), true);
    }
    const mesh = new THREE.Mesh(this._nuggetGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    mesh.scale.set(0.85 + Math.random() * 0.45, 0.75 + Math.random() * 0.45, 0.85 + Math.random() * 0.45);
    G.scene.add(mesh);
    const n = { mesh, x, y, z, vx, vy, vz, resKey, amount, hex, age: 0, grounded: false, spin: (Math.random() - 0.5) * 6.5 };
    this.nuggets.push(n);
    return n;
  }

  _collectNugget(n, silent = false) {
    const G = this.G;
    const p = G.player;
    G.scene.remove(n.mesh);
    if (n.resKey === 'redsugar') {
      const healAmt = Math.max(4, Math.round(n.amount * 4.5));
      p.heal(healAmt);
      if (!silent) {
        G.audio.play('heal', { vol: 0.65 });
        G.hud.pickup(`红糖晶 +${healAmt} 生命`, '#ff6b8e');
      }
      return;
    }
    if (n.resKey === 'nitra') {
      this.nitra += n.amount;
      if (!silent) G.hud.pickup(`硝晶 +${n.amount}`, RES.nitra.color);
    } else if (RES[n.resKey]) {
      p.backpack[n.resKey] = (p.backpack[n.resKey] || 0) + n.amount;
      if (!silent) G.hud.pickup(`${RES[n.resKey].name} +${n.amount}`, RES[n.resKey].color);
    }
    G.stats.mined += n.amount;
    if (!silent) {
      G.audio.play('mineral', { vol: 0.52, pitch: 0.95 + Math.random() * 0.4 });
      G.fx.burst(n.x, n.y, n.z, 4, n.hex, { speed: 2.6, life: 0.28, size: 0.14, grav: 2, sharp: true });
    }
  }

  onAutoShatter(sh) {
    if (!sh || sh.total <= 0) return;
    const G = this.G;
    const mineMul = G.player.stats.mineMul || 1;
    let cx = 0, cy = 0, cz = 0;
    const pts = sh.points;
    if (pts.length > 0) {
      for (const pt of pts) { cx += pt.x; cy += pt.y; cz += pt.z; }
      cx /= pts.length; cy /= pts.length; cz /= pts.length;
    } else {
      cx = G.player.pos.x; cy = G.player.pos.y + 1.2; cz = G.player.pos.z;
    }

    let spawnedAny = false;
    for (const k in sh.counts) {
      const matId = Number(k);
      const raw = sh.counts[k];
      const info = MAT_INFO[matId];
      if (!info || !info.res) continue;
      const totalAmt = Math.max(1, Math.round(raw * mineMul));
      const hex = new THREE.Color(...info.color).getHex();
      const chunks = Math.min(6, Math.max(1, Math.ceil(raw / 2)));
      const matPts = pts.filter((pt) => pt.mat === matId);
      for (let i = 0; i < chunks; i++) {
        const pt = matPts[i % matPts.length] || { x: cx, y: cy, z: cz };
        const amt = i === 0 ? totalAmt - Math.floor(totalAmt / chunks) * (chunks - 1) : Math.floor(totalAmt / chunks);
        const a = Math.random() * 6.28;
        const sp = 1.6 + Math.random() * 2.2;
        this.spawnNugget(pt.x, pt.y, pt.z, info.res, Math.max(1, amt), hex, Math.cos(a) * sp, 1.8 + Math.random() * 2.4, Math.sin(a) * sp);
      }
      G.fx.burst(cx, cy, cz, Math.min(16, 4 + raw), hex, { speed: 5.2, life: 0.5, size: 0.24, grav: 6, sharp: true });
      spawnedAny = true;
    }
    if (spawnedAny) {
      this.destroyOutcropsNear(cx, cy, cz, 4.5);
      G.audio.play('oreShatter', { pos: { x: cx, y: cy, z: cz }, vol: 0.9 });
      G.hud.toast(`悬空矿脉崩解！掉落 ${sh.total} 份矿块`);
    }
  }

  updateNuggets(dt) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const px = p.pos.x, py = p.pos.y + 0.95, pz = p.pos.z;
    const canPick = !p.dead && !p.downed;
    for (let i = this.nuggets.length - 1; i >= 0; i--) {
      const n = this.nuggets[i];
      n.age += dt;
      if (n.age > 85) {
        this._collectNugget(n, true);
        this.nuggets.splice(i, 1);
        continue;
      }
      const dx = px - n.x, dy = py - n.y, dz = pz - n.z;
      const dist = Math.hypot(dx, dy, dz);
      // 短暂展示弹跳轨迹（0.32s）后磁吸飞入玩家背包！
      if (canPick && n.age > 0.32 && dist < 3.2) {
        if (dist < 0.85) {
          this._collectNugget(n, false);
          this.nuggets.splice(i, 1);
          continue;
        }
        const pull = 12 + (3.2 - dist) * 5.5;
        n.vx = (dx / dist) * pull;
        n.vy = (dy / dist) * pull;
        n.vz = (dz / dist) * pull;
        n.grounded = false;
      }
      if (!n.grounded) {
        n.vy -= 18 * dt;
        const nx = n.x + n.vx * dt, ny = n.y + n.vy * dt, nz = n.z + n.vz * dt;
        if (w.sample(nx, ny - 0.16, nz) > 0) {
          if (Math.abs(n.vy) < 1.8) {
            n.grounded = true;
            n.vx = n.vy = n.vz = 0;
            const gy = w.groundBelow(n.x, n.y + 0.45, n.z, 2.5);
            if (gy !== null) n.y = gy + 0.16;
          } else {
            n.vy = -n.vy * 0.42;
            n.vx *= 0.52;
            n.vz *= 0.52;
          }
        } else {
          n.x = nx; n.y = ny; n.z = nz;
        }
        n.mesh.position.set(n.x, n.y, n.z);
        n.mesh.rotation.x += n.spin * dt;
        n.mesh.rotation.y += n.spin * 0.8 * dt;
      } else {
        n.mesh.position.set(n.x, n.y + Math.sin(this.t * 3.2 + i) * 0.03, n.z);
        n.mesh.rotation.y += dt * 1.4;
      }
      if (Math.random() < dt * 2.2) {
        G.fx.p(n.x, n.y + 0.12, n.z, 0, 0.5, 0, 0.35, 0.08, 0.02, n.hex, 0.85, 0, 0.5, true, true);
      }
    }
  }

  _spawnCarryItem(kind, x, y, z, vx = 0, vy = 0, vz = 0, obj = null) {
    const G = this.G;
    const isAq = kind === 'aquarq';
    const mesh = makeCrystalMesh(isAq ? G.aquarqModel : G.eggModel, G.propMat, G.crystalMat);
    mesh.position.set(x, y, z);
    G.scene.add(mesh);
    const col = isAq ? 0x42f0ff : 0xffe066;
    const src = { x, y: y + 0.4, z, color: new THREE.Color(col), intensity: 34, dist: 14, on: true, haloSize: 2.5, haloAlpha: 0.28 };
    G.fx.sources.push(src);
    const it = { kind, mesh, x, y, z, vx, vy, vz, grounded: vx === 0 && vy === 0 && vz === 0, obj, src };
    this.eggItems.push(it);
    return it;
  }

  onEggDug(count, x, y, z) {
    const G = this.G;
    let best = null, bd = 5.5;
    for (const o of G.gen.objectives) {
      if (o.type !== 'egg' || o.spawned) continue;
      const d = Math.hypot(o.x - x, o.y - y, o.z - z);
      if (d < bd) { bd = d; best = o; }
    }
    G.fx.burst(x, y, z, 8, 0xf2d24a, { speed: 4, life: 0.5, size: 0.3, grav: 4 });
    if (!best) return;
    best.eggCount = (best.eggCount || 0) + count;
    if (best.eggCount >= 3) {
      best.spawned = true;
      best.done = true;
      const px = best.x + best.nx * 1.4, pz = best.z + best.nz * 1.4;
      let py = G.world.groundBelow(px, best.y + 1.5, pz, 8);
      if (py === null) py = best.y - 0.5;
      this._spawnCarryItem('egg', px, py + 0.55, pz, 0, 0, 0, best);
      G.audio.play('levelup', { vol: 0.5 });
      this.radio('egg');
      this.eggsPulled++;
      if (G.director.onEggPulled) G.director.onEggPulled(this.eggsPulled, this.spec.eggs);
      else G.director.triggerSwarm(0.55, true);
    }
  }

  onAquarqDug(count, x, y, z) {
    const G = this.G;
    let best = null, bd = 5.5;
    for (const o of G.gen.objectives) {
      if (o.type !== 'aquarq' || o.spawned) continue;
      const d = Math.hypot(o.x - x, o.y - y, o.z - z);
      if (d < bd) { bd = d; best = o; }
    }
    G.fx.burst(x, y, z, 10, 0x42f0ff, { speed: 4.5, life: 0.5, size: 0.28, grav: 4, sharp: true });
    if (!best) return;
    best.eggCount = (best.eggCount || 0) + count;
    if (best.eggCount >= 3) {
      best.spawned = true;
      best.done = true;
      const px = best.x + best.nx * 1.4, pz = best.z + best.nz * 1.4;
      let py = G.world.groundBelow(px, best.y + 1.5, pz, 8);
      if (py === null) py = best.y - 0.5;
      this._spawnCarryItem('aquarq', px, py + 0.55, pz, 0, 0, 0, best);
      G.audio.play('levelup', { vol: 0.55, pitch: 1.15 });
      this.radio('aquarq');
      G.director.triggerSwarm(0.32, false);
    }
  }

  onCocoonDug(count, x, y, z) {
    const G = this.G;
    let best = null, bd = 6.5;
    for (const o of G.gen.objectives) {
      if (o.type !== 'cocoon' || o.done) continue;
      const d = Math.hypot(o.x - x, o.y - y, o.z - z);
      if (d < bd) { bd = d; best = o; }
    }
    G.fx.burst(x, y, z, 6, 0xc060ff, { speed: 4, life: 0.46, size: 0.3, grav: 4, sharp: true });
    if (!best) return;
    best.hp -= count;
    if (best.hp > 0 && best.maxHp) {
      const pct = Math.max(1, Math.ceil((best.hp / best.maxHp) * 100));
      G.hud.toast(`虫茧完整度 ${pct}%`);
    }
    if (best.hp <= 0) {
      best.done = true;
      G.world.digSphere(best.x, best.y, best.z, 3.6, 99);
      const gy = G.world.groundBelow(best.x, best.y + 2, best.z, 8);
      G.enemies.spawn('dreadnought', best.x, gy === null ? best.y - 2.6 : gy, best.z, { state: 'chase' });
      G.fx.burst(best.x, best.y, best.z, 40, 0xc060ff, { speed: 10, life: 0.8, size: 0.65, grav: 5 });
      G.fx.addShake(1.0);
      G.audio.play('roar', { vol: 1, ref: 20 });
      this.radio('cocoon');
      G.hud.banner('无畏巨虫 · 第 1 阶段', '先击碎黄色重甲壳，再集火背部囊泡');
      // Boss 战聚焦三阶段对决：高危难度仅附带极少量幼虫护卫，不再额外叠大虫潮
      if (this.hazard.level >= 3) G.director.triggerSwarm(0.22, false);
    }
  }

  onBossKilled() {
    this.bossesKilled++;
    this.radio('bossDead');
    this.checkPrimary();
  }

  onKill() {}

  // ---------- 目标 ----------
  primaryProgress() {
    if (this.type === 'mining') return [this.banked.morkite, this.spec.morkite];
    if (this.type === 'egg') return [this.eggsDeposited, this.spec.eggs];
    if (this.type === 'aquarq') return [this.aquarqsDeposited, this.spec.aquarqs];
    return [this.bossesKilled, this.spec.bosses];
  }

  checkPrimary() {
    const [a, b] = this.primaryProgress();
    if (a >= b && !this.primaryDone) {
      this.primaryDone = true;
      if (this.state === 'active') {
        this.state = 'extract_ready';
        this.radio('primaryDone');
        this.G.hud.banner('主要目标完成', '前往矿骡，按 E 呼叫撤离舱');
        this.G.audio.play('levelup');
      }
    }
    this.updateObjectives();
  }

  updateObjectives() {
    const G = this.G;
    const def = MISSIONS[this.type];
    const [a, b] = this.primaryProgress();
    const lines = [{ text: def.objective, current: Math.min(a, b), target: b, done: a >= b, primary: true }];
    if (this.fossilTotal > 0) {
      lines.push({
        text: `${this.secondaryDef.verb}${this.secondaryDef.name}`,
        current: Math.min(this.fossils, this.fossilTotal),
        target: this.fossilTotal,
        done: this.fossils >= this.fossilTotal,
      });
    }
    if (this.state === 'extract_ready') lines.push({ text: '在矿骡旁按 E 呼叫撤离', done: false, warn: true });
    if (this.state === 'extract') lines.push({ text: '顺着绿色信标前往撤离点！', done: false, warn: true });
    if (this.state === 'pod') lines.push({ text: '进入撤离舱登舱区！', done: false, warn: true });
    G.hud.setObjectives(lines);
  }

  // ---------- 交互（E 键） ----------
  interact() {
    const G = this.G;
    const p = G.player;
    const downedAlly = G.squad && G.squad.findDownedNear(p.pos, 3.0);
    if (downedAlly) {
      G.squad.reviveMember(downedAlly);
      return;
    }
    if (G.weapons.tryRideZip()) return;
    if (G.weapons.tryReloadSentry()) return;

    // 补给仓
    for (const r of this.resupplies) {
      if (r.landed && r.uses > 0 && Math.hypot(r.x - p.pos.x, r.z - p.pos.z) < 3.4 && Math.abs(r.y - p.pos.y) < 3.2) {
        r.uses--;
        if (r.racks && r.racks[r.uses]) r.racks[r.uses].visible = false;
        G.weapons.refillAll();
        p.heal(p.maxHp * 0.55);
        p.shield = p.maxShield;
        G.audio.play('reload');
        G.audio.play('heal');
        G.hud.pickup(`补给已领取（剩余 ${r.uses} 格）`, '#7dffb0');
        G.fx.burst(r.x, r.y + 1.6, r.z, 14, 0x7dffb0, { speed: 4, life: 0.45, size: 0.24, sharp: true });
        if (r.uses === 0 && r.src) r.src.intensity = 4;
        return;
      }
    }

    // 矿骡（仅在有可存入物品或已可呼叫撤离时消耗 E，避免空背包时挡住拾取虫卵/耀晶核/副目标/抚摸甲虫）
    const m = this.mule;
    if (Math.hypot(m.x - p.pos.x, m.z - p.pos.z) < 4.8 && Math.abs(m.y - p.pos.y) < 4) {
      const wasReady = this.state === 'extract_ready';
      const deposited = this.deposit();
      if (wasReady) {
        this.callExtraction();
        return;
      }
      if (deposited) return;
    }

    // 虫卵 / 耀晶核
    if (!p.carry) {
      for (let i = 0; i < this.eggItems.length; i++) {
        const it = this.eggItems[i];
        if (Math.hypot(it.x - p.pos.x, it.y - p.pos.y - 0.8, it.z - p.pos.z) < 2.8) {
          this.pickCarry(i);
          return;
        }
      }
    }

    // 副目标（化石 / 幽光菌盖 / 岩壁圣花）
    for (const f of this.fossilItems) {
      if (f.taken) continue;
      if (Math.hypot(f.x - p.pos.x, f.y - p.pos.y - 0.9, f.z - p.pos.z) < 2.7) {
        f.taken = true;
        f.mesh.visible = false;
        if (f.src) f.src.on = false;
        this.fossils++;
        G.audio.play('mineral', { vol: 0.9, pitch: 0.7 });
        G.hud.pickup(`${this.secondaryDef.name} ${this.fossils}/${this.fossilTotal}`, this.secondaryDef.color);
        this.updateObjectives();
        return;
      }
    }

    // 抚摸战利品甲虫！
    for (const lb of this.lootbugs) {
      if (lb.dead || lb.petCd > 0) continue;
      if (Math.hypot(lb.x - p.pos.x, lb.y - p.pos.y, lb.z - p.pos.z) < 2.5) {
        lb.petCd = 3.0;
        lb.hopT = 0.45;
        G.audio.play('lootbugPet', { pos: lb, vol: 0.85 });
        G.fx.burst(lb.x, lb.y + 0.65, lb.z, 8, 0xffe066, { speed: 2.6, life: 0.5, size: 0.16, grav: -1, sharp: true });
        if (lb.petsLeft > 0) {
          lb.petsLeft--;
          const g = lb.golden ? 10 : 4;
          const n = 3;
          const a = Math.random() * 6.28;
          this.spawnNugget(lb.x, lb.y + 0.6, lb.z, 'gold', g, 0xf7c948, Math.cos(a) * 2.1, 3.2, Math.sin(a) * 2.1);
          this.spawnNugget(lb.x, lb.y + 0.6, lb.z, 'nitra', n, 0xe04b43, -Math.cos(a) * 2.1, 3.0, -Math.sin(a) * 2.1);
          G.hud.pickup(`摸了摸战利品甲虫！抖出黄金 ${g} · 硝晶 ${n}`, '#ffe066');
        } else {
          G.hud.toast('战利品甲虫开心地发出了咕噜声~');
        }
        return;
      }
    }
  }

  pickCarry(i) {
    const G = this.G;
    const p = G.player;
    const it = this.eggItems[i];
    this.eggItems.splice(i, 1);
    const kind = it.kind || 'egg';
    p.carry = { kind };
    G.scene.remove(it.mesh);
    const k = G.fx.sources.indexOf(it.src);
    if (k >= 0) G.fx.sources.splice(k, 1);
    const mesh = makeCrystalMesh(kind === 'aquarq' ? G.aquarqModel : G.eggModel, G.propMat, G.crystalMat);
    mesh.position.set(0.0, -0.52, -0.82);
    mesh.scale.setScalar(0.56);
    G.camera.add(mesh);
    this.carryMesh = mesh;
    G.audio.play('pickup');
    G.hud.pickup(`拾取${kind === 'aquarq' ? '耀晶核' : '异虫卵'}`, kind === 'aquarq' ? '#42f0ff' : '#ffe066');
  }

  pickEgg(i) {
    this.pickCarry(i);
  }

  throwCarry() {
    const G = this.G;
    const p = G.player;
    if (!p.carry) return;
    const kind = p.carry.kind;
    if (this.carryMesh) {
      G.camera.remove(this.carryMesh);
      this.carryMesh = null;
    }
    p.forward(_d);
    const sx = p.pos.x + _d.x * 0.9, sy = p.pos.y + p.eyeH - 0.15 + _d.y * 0.6, sz = p.pos.z + _d.z * 0.9;
    this._spawnCarryItem(kind, sx, sy, sz, _d.x * 13.5 + p.vel.x * 0.35, _d.y * 11 + 4.8, _d.z * 13.5 + p.vel.z * 0.35);
    p.carry = null;
    G.audio.play('jump', { vol: 0.85, pitch: 0.8 });
    p.kick += 0.03;
  }

  dropCarry() {
    const G = this.G;
    const p = G.player;
    if (!p.carry) return;
    const kind = p.carry.kind;
    if (this.carryMesh) {
      G.camera.remove(this.carryMesh);
      this.carryMesh = null;
    }
    const gy = G.world.groundBelow(p.pos.x, p.pos.y + 1, p.pos.z, 6);
    this._spawnCarryItem(kind, p.pos.x, (gy === null ? p.pos.y : gy) + 0.55, p.pos.z);
    p.carry = null;
  }

  dropEgg() {
    this.dropCarry();
  }

  deposit() {
    const G = this.G;
    const p = G.player;
    let any = false;
    const parts = [];
    const depositedBank = {};
    let depositedEggs = 0, depositedAquarqs = 0;
    for (const k in p.backpack) {
      if (p.backpack[k] > 0) {
        this.banked[k] += p.backpack[k];
        depositedBank[k] = p.backpack[k];
        parts.push(`${RES[k].name} ${p.backpack[k]}`);
        p.backpack[k] = 0;
        any = true;
      }
    }
    if (p.carry) {
      const kind = p.carry.kind;
      if (kind === 'aquarq') {
        this.aquarqsDeposited++;
        depositedAquarqs = 1;
        parts.push('耀晶核 1');
      } else {
        this.eggsDeposited++;
        depositedEggs = 1;
        parts.push('异虫卵 1');
      }
      if (this.carryMesh) {
        G.camera.remove(this.carryMesh);
        this.carryMesh = null;
      }
      p.carry = null;
      any = true;
    }
    if (!any) return false;
    if (G.coop && G.coop.connected && G.coop.room) {
      G.coop.sendEvent('deposit', { banked: depositedBank, eggs: depositedEggs, aquarqs: depositedAquarqs });
    }
    G.audio.play('deposit');
    const m = this.mule;
    G.fx.burst(m.x, m.y + 1.8, m.z, 18, 0x58e6ff, { speed: 4, life: 0.55, size: 0.25, grav: -2, sharp: true });
    G.hud.pickup('已存入矿骡：' + parts.join(' · '), '#58e6ff');
    this.checkPrimary();
    return true;
  }

  // ---------- 撤离绿色导航信标（从玩家沿洞穴流场一路标回撤离舱，自动兼容未挖开的压实土通道！） ----------
  buildExtractTrail() {
    this.clearBeacons();
    const G = this.G;
    const w = G.world;
    const p = G.player.pos;
    // 使用严格对称可步行 BFS（|Δy| <= 1 且兼容压实土），杜绝撤离信标把玩家引向爬不上去的 4m 陡崖！
    w.flushNavDirty();
    w.computeWalkableBFS(this.pod.x, this.pod.y + 1.0, this.pod.z, { maxSteps: 460, treatDirtAsOpen: true });
    let cur = w.findNode(p.x, p.y + 0.8, p.z, 4, 3);
    const usedDirtBfs = true;
    const pathMeters = (cur >= 0 && w.navDist[cur] !== 32767)
      ? w.navDist[cur]
      : Math.round(Math.hypot(this.pod.x - p.x, this.pod.y - p.y, this.pod.z - p.z));
    const pts = [];
    let guard = 0;
    const sx = w.sx, sz = w.sz, sy = w.syStride;
    const stepNext = (node) => {
      if (!usedDirtBfs) return w.nextNode(node);
      const i = node % sx, t = (node - i) / sx, k = t % sz, j = (t - k) / sz;
      let best = -1, bd = w.navDist[node];
      for (let dj = -1; dj <= 1; dj++) {
        const nj = j + dj;
        if (nj < 2 || nj > w.H - 2) continue;
        for (let dk = -1; dk <= 1; dk++) {
          const nk = k + dk;
          if (nk < 2 || nk > w.D - 2) continue;
          for (let di = -1; di <= 1; di++) {
            if (di === 0 && dk === 0 && dj === 0) continue;
            const ni = i + di;
            if (ni < 2 || ni > w.W - 2) continue;
            const nb = ni + sx * (nk + sz * nj);
            if (w.navDist[nb] < bd) { bd = w.navDist[nb]; best = nb; }
          }
        }
      }
      return best;
    };
    while (cur >= 0 && w.navDist[cur] > 2 && guard++ < 280) {
      const nx = stepNext(cur);
      if (nx < 0 || nx === cur) break;
      cur = nx;
      if (guard % 6 === 0) {
        w.nodePos(cur, _np);
        const gy = w.groundBelow(_np.x, _np.y + 1.0, _np.z, 4);
        pts.push({ x: _np.x, y: gy === null ? _np.y : gy, z: _np.z });
      }
    }
    // 立刻恢复以玩家为中心的敌人寻路流场
    w.updateFlow(p.x, p.y + 0.6, p.z);

    const poleGeo = new THREE.CylinderGeometry(0.04, 0.06, 1.35, 6);
    const poleMat = new THREE.MeshBasicMaterial({ color: 0x385240 });
    const orbGeo = new THREE.OctahedronGeometry(0.18, 0);
    const orbMat = new THREE.MeshBasicMaterial({ color: 0x7dffb0 });
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      const g = new THREE.Group();
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 0.68;
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.y = 1.48;
      g.add(pole, orb);
      g.position.set(pt.x, pt.y, pt.z);
      G.scene.add(g);
      this.beacons.push({ group: g, orb, phase: i * 0.55, x: pt.x, y: pt.y, z: pt.z });
    }
    this._beaconGeos = [poleGeo, poleMat, orbGeo, orbMat];

    // 撤离舱地面绿色登舱区光环
    const rGeo = new THREE.RingGeometry(4.2, 4.85, 48);
    const rMat = new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.podRing = new THREE.Mesh(rGeo, rMat);
    this.podRing.rotation.x = -Math.PI / 2;
    this.podRing.position.set(this.pod.x, this.pod.y + 0.14, this.pod.z);
    G.scene.add(this.podRing);
    return pathMeters;
  }

  clearBeacons() {
    for (const b of this.beacons) this.G.scene.remove(b.group);
    this.beacons.length = 0;
    if (this._beaconGeos) {
      for (const d of this._beaconGeos) d.dispose();
      this._beaconGeos = null;
    }
    if (this.podRing) {
      this.G.scene.remove(this.podRing);
      this.podRing.geometry.dispose();
      this.podRing.material.dispose();
      this.podRing = null;
    }
  }

  callExtraction() {
    const G = this.G;
    const w = G.world;
    const p = G.player.pos;
    // 智能撤离选点与实际步行路程动态校准：
    // 1) 若原空降点被炸毁、距玩家太近(<36m，如定点采集坑底或蛋狩中枢)或偏离黄金冲刺区间，自动择优挑选可达撤离厅；
    // 2) 依据实际步行流场距离 pathMeters 精准计算倒计时，保证既紧迫刺激又 100% 公平可逃出！
    w.flushNavDirty();
    // 使用 treatDirtAsOpen 双向步流准确评估每个洞厅的真实可步行撤离距离（即使中途有未挖压实土也可 2 秒凿穿！）
    w.computeWalkableBFS(p.x, p.y + 0.8, p.z, { maxSteps: 440, treatDirtAsOpen: true });
    const len = clamp(this.cfg.length || 2, 1, 3);
    const targetSprint = [58, 78, 98][len - 1];
    const curPodNode = w.findNode(this.pod.x, this.pod.y + 1.0, this.pod.z, 4, 4);
    const curPodWalk = curPodNode >= 0 && w.navDist[curPodNode] !== 32767 ? w.navDist[curPodNode] : -1;
    const needRepick = curPodWalk < 0 || curPodWalk < 38 || this.type === 'aquarq';
    if (needRepick && G.gen && G.gen.rooms) {
      let bestRoom = null, bestErr = 1e9;
      for (const r of G.gen.rooms) {
        if (this.type === 'aquarq' && r.role === 'start') continue;
        const nd = w.findNode(r.x, r.floor + 1.0, r.z, 5, 4);
        if (nd < 0 || w.navDist[nd] === 32767) continue;
        const wd = w.navDist[nd];
        if (wd < 32) continue;
        const err = Math.abs(wd - targetSprint) + (r.role === 'pocket' ? 18 : 0);
        if (err < bestErr) { bestErr = err; bestRoom = r; }
      }
      if (bestRoom) {
        const gy = w.groundBelow(bestRoom.x, bestRoom.floor + 3.2, bestRoom.z, 6);
        this.pod.x = bestRoom.x;
        this.pod.y = gy !== null ? gy : bestRoom.floor;
        this.pod.z = bestRoom.z;
        this.podYaw = Math.atan2(p.x - this.pod.x, p.z - this.pod.z);
        this.podMesh.rotation.y = this.podYaw;
        this.podMesh.position.set(this.pod.x, this.pod.y + 36, this.pod.z);
        this.podSrc.x = this.pod.x; this.podSrc.y = this.pod.y + 3.6; this.podSrc.z = this.pod.z;
        // 在新撤离点上方钻出真实撤离竖井，保证视觉连贯
        for (let hy = this.pod.y + 5; hy < Math.min(w.H - 5, this.pod.y + 26); hy += 3.2) {
          w.digSphere(this.pod.x, hy, this.pod.z, 2.5, 4);
        }
      }
    }
    this.state = 'extract';
    this.podMesh.position.y = this.pod.y + 36;
    this.podMesh.visible = true;
    this.podDesc = 0;
    const pathMeters = this.buildExtractTrail();
    const walkDist = Math.max(pathMeters || 0, Math.hypot(p.x - this.pod.x, p.z - this.pod.z));
    this.extractStartDist = Math.round(walkDist);
    // 动态路程倒计时：以实战边打边跑速度 2.2m/s + 30s 缓冲 + 长度微调，锁定 58~145s 黄金张力窗口
    this.countdown = clamp(Math.round(walkDist / 2.2 + 30 + 6 * len), 58, 145);
    this.radio('extraction');
    G.audio.play('alarm');
    G.audio.play('podDrill', { vol: 1 });
    G.hud.banner('撤离舱呼叫成功', `距撤离点约 ${this.extractStartDist} 米 · 顺着绿色信标全速突围`);
    G.director.setContinuous(true);
    this.updateObjectives();
    if (G.coop && G.coop.connected && G.coop.room) G.coop.sendEvent('extract', {});
  }

  // ---------- 天降补给仓（从岩顶钻孔落下 + 激光信标 + 4 格可独立消耗弹药架！） ----------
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
    const x = p.pos.x + _v.x * 3.4, z = p.pos.z + _v.z * 3.4;
    const y = G.world.groundBelow(x, p.pos.y + 2, z, 8);
    if (y === null || G.world.sample(x, y + 1.5, z) > -0.5) {
      G.hud.toast('这里空间不足，无法投放补给仓');
      G.audio.play('empty');
      return;
    }
    this.nitra -= 80;
    const rm = G.resupplyModel;
    const group = new THREE.Group();
    const rBody = new THREE.Mesh(rm.body, G.propMat);
    rBody.castShadow = rBody.receiveShadow = true;
    group.add(rBody);
    const racks = rm.racks.map((rg) => {
      const m = new THREE.Mesh(rg, G.propMat);
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      return m;
    });
    group.position.set(x, y + 26, z);
    G.scene.add(group);

    // 落点警示激光柱
    const bGeo = new THREE.CylinderGeometry(0.95, 0.95, 22, 12, 1, true);
    const bMat = new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beacon = new THREE.Mesh(bGeo, bMat);
    beacon.position.set(x, y + 11, z);
    G.scene.add(beacon);

    const src = { x, y: y + 3.4, z, color: new THREE.Color(0x7dffb0), intensity: 22, dist: 12, on: true, priority: -45 };
    G.fx.sources.push(src);
    this.resupplies.push({ mesh: group, racks, beacon, x, y, z, uses: 4, src, drop: 0, landed: false });
    G.audio.play('podDrill', { pos: { x, y, z }, vol: 0.85, pitch: 1.35 });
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
      // 已被挖空的矿脉跳过
      if (G.world.matAt(v.x, v.y, v.z) === MAT.AIR) continue;
      const info = MAT_INFO[v.mat];
      if (!info || !info.res) continue;
      this.markers.push({ x: v.x, y: v.y, z: v.z, color: '#' + new THREE.Color(...info.color).getHexString(), label: info.name, until: now + dur, kind: 'ore' });
      n++;
    }
    for (const o of G.gen.objectives) {
      if (o.done) continue;
      if (Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) > radius * 1.8) continue;
      if (!this.objMarkers.find((m) => m.obj === o)) {
        const label = o.type === 'egg' ? '异虫卵' : o.type === 'aquarq' ? '耀晶核' : '虫茧';
        const color = o.type === 'egg' ? '#ffe066' : o.type === 'aquarq' ? '#42f0ff' : '#ff5aa0';
        this.objMarkers.push({ x: o.x, y: o.y, z: o.z, color, label, until: 1e9, kind: 'obj', obj: o });
        n++;
      }
    }
    for (const f of this.fossilItems) {
      if (f.taken || Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z) > radius) continue;
      this.markers.push({ x: f.x, y: f.y, z: f.z, color: this.secondaryDef.color, label: this.secondaryDef.name, until: now + dur, kind: 'ore' });
      n++;
    }
    if (n === 0) G.hud.toast('声呐范围内没有新矿脉');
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
    this.dropCarry();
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
    const hz = this.hazard;
    const mut = this.mutator;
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
        credits += banked.bitter * 65;
        lines.push(['苦晶', banked.bitter * 65, RES.bitter.color]);
      }
      const bonus = Math.round(180 * this.cfg.length * hz.xp);
      credits += bonus;
      lines.push(['任务奖金', bonus, '#ffffff']);
      if (this.fossils >= this.fossilTotal && this.fossilTotal > 0) {
        const fb = 140 * this.cfg.length;
        credits += fb;
        lines.push([`${this.secondaryDef.name}奖金`, fb, this.secondaryDef.color]);
      }
      const targetMin = this.spec.targetMin || [6, 9];
      const fastSec = ((targetMin[0] + targetMin[1]) * 0.5) * 60;
      const parSec = targetMin[1] * 60;
      if (time <= parSec) {
        const pb = Math.round(bonus * (time <= fastSec ? 0.16 : 0.08));
        credits += pb;
        lines.push([time <= fastSec ? '速通效率奖金（S 级节奏）' : '准时达标奖金（A 级节奏）', pb, '#7ab843']);
      }
      if (mut && mut.bonus > 0) {
        const mb = Math.round(credits * mut.bonus);
        credits += mb;
        lines.push([`词缀加成（${mut.name} +${Math.round(mut.bonus * 100)}%）`, mb, mut.color]);
      }
    } else {
      credits += Math.floor(banked.gold * 0.5);
      for (const k of ['croppa', 'enor', 'jadiz', 'magnite']) if (banked[k]) minerals[k] = Math.floor(banked[k] * 0.5);
    }
    const targetMin = this.spec.targetMin || [6, 9];
    const fastSec = ((targetMin[0] + targetMin[1]) * 0.5) * 60;
    const parSec = targetMin[1] * 60;
    const paceGrade = !success ? '—' : time <= fastSec ? 'S' : time <= parSec ? 'A' : time <= parSec * 1.35 ? 'B' : 'C';
    const xpBase = success ? (340 + 140 * this.cfg.length) * hz.xp : (90 + 30 * this.cfg.length) * hz.xp * 0.5;
    const xpMult = (1 + (mut?.bonus || 0)) * (mut?.xpMul || 1);
    const xp = Math.round((xpBase + G.stats.kills * 2.5 + G.stats.mined * 0.45 + (success ? this.fossils * 30 : 0)) * xpMult);
    return {
      success, reason: this.failReason, credits, minerals, lines, xp,
      kills: G.stats.kills, mined: G.stats.mined, time, targetMin, paceGrade,
      swarmsCleared: G.director?.swarms || 0,
      roomsVisited: G.director?.visitedRooms?.size || 1,
      roomsTotal: G.gen?.rooms?.length || 1,
      fossils: this.fossils, fossilTotal: this.fossilTotal, secondaryName: this.secondaryDef.name,
      hazard: hz, length: this.cfg.length, type: this.type, biome: this.cfg.biome, cls: G.player.clsId,
      mutator: mut,
    };
  }

  // ---------- 每帧 ----------
  update(dt) {
    const G = this.G;
    const p = G.player;
    const inp = G.input;
    const w = G.world;
    this.t += dt;

    // 探索雷达迷雾
    w.markExplored(p.pos.x, p.pos.z, 16);

    // 开场：空降舱钻下
    if (this.state === 'dropping') {
      const T = 2.4;
      const k = clamp(this.t / T, 0, 1);
      const e = k * k;
      this.podMesh.position.y = this.pod.y + 34 * (1 - e);
      if (k < 1) {
        if (Math.random() < dt * 55) G.fx.dust(this.pod.x + (Math.random() - 0.5) * 3, this.pod.y + 0.2, this.pod.z + (Math.random() - 0.5) * 3, 1, w.biome.rockC, 1.2, 3);
        G.fx.addShake(0.11 + 0.18 * k);
        if (p.pitch < 0.2) p.pitch = damp(p.pitch, 0.68 * (1 - k * 0.6), 4, dt);
      } else {
        if (!this.podLanded) {
          this.podLanded = true;
          this.landPod();
        }
        this.state = 'active';
        this.invuln = false;
        this.settleT = 1.1;
        this.radio('drop');
        G.audio.play('land', { vol: 1 });
        const mutSub = this.mutator.id !== 'none' ? ` · ${this.mutator.name}` : '';
        G.hud.banner(MISSIONS[this.type].name, `${w.biome.name} · 危险 ${this.hazard.level} ${this.hazard.name}${mutSub}`);
        this.updateObjectives();
      }
    }

    if (this.settleT > 0) {
      this.settleT -= dt;
      if (p.pitch > 0) p.pitch = damp(p.pitch, 0, 5, dt);
    }

    if (!this.over && !p.dead && !p.downed && this.state !== 'dropping') {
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
      for (const b of this.beacons) {
        b.orb.rotation.y += dt * 3;
        const sc = 0.85 + 0.35 * Math.sin(this.t * 5 - b.phase);
        b.orb.scale.setScalar(sc);
      }
      if (this.podRing) {
        this.podRing.material.opacity = 0.32 + 0.24 * Math.sin(this.t * 6);
      }
      if (this.state === 'extract') {
        this.podDesc += dt / 4.5;
        const k = clamp(this.podDesc, 0, 1);
        this.podMesh.position.y = this.pod.y + 36 * (1 - k * k);
        if (Math.random() < dt * 45) G.fx.dust(this.pod.x + (Math.random() - 0.5) * 3, this.pod.y + 0.2, this.pod.z + (Math.random() - 0.5) * 3, 1, w.biome.rockC, 1.3, 3);
        G.fx.addShake(0.08 + 0.22 * k);
        if (k >= 1) {
          this.state = 'pod';
          this.podMesh.position.y = this.pod.y;
          this.landPod();
          this.radio('podLanded');
          G.audio.play('land', { vol: 1 });
          G.audio.play('uiBig');
          G.hud.banner('撤离舱已着陆', '进入绿色登舱区！');
          this.updateObjectives();
        }
      } else {
        const d = Math.hypot(p.pos.x - this.pod.x, p.pos.z - this.pod.z);
        if (d < 5.0 && Math.abs(p.pos.y - this.pod.y) < 4.5 && !p.dead && !p.downed) {
          this.boarding += dt / 2.8;
          if (this.boarding >= 1) this.finish();
        } else this.boarding = Math.max(0, this.boarding - dt * 0.75);
      }
      if (this.countdown <= 0 && !this.over) this.fail('timeout');
    }

    // 升空
    if (this.state === 'launch') {
      this.launchT += dt;
      const k = clamp(this.launchT / 2.4, 0, 1);
      this.podMesh.position.y = this.pod.y + k * k * 42;
      G.fx.addShake(0.28);
      if (Math.random() < dt * 70) {
        G.fx.dust(this.pod.x + (Math.random() - 0.5) * 4, this.pod.y + 0.2, this.pod.z + (Math.random() - 0.5) * 4, 1, w.biome.rockC, 1.6, 4);
        G.fx.p(this.pod.x + (Math.random() - 0.5) * 2, this.podMesh.position.y - 0.5, this.pod.z + (Math.random() - 0.5) * 2, 0, -9, 0, 0.4, 0.5, 0.15, 0xffaa30, 0.9);
      }
      p.pos.x = damp(p.pos.x, this.pod.x, 3, dt);
      p.pos.z = damp(p.pos.z, this.pod.z, 3, dt);
      p.pos.y = this.podMesh.position.y + 0.4;
      if (this.launchT > 2.4 && !this.result) {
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
    this.updateNuggets(dt);
    this.updateLootbugs(dt);
    this.updateHazards(dt);

    // 补给仓从天花板钻孔着陆
    for (const r of this.resupplies) {
      if (!r.landed) {
        r.drop = Math.min(1, r.drop + dt / 1.35);
        const e = r.drop * r.drop;
        r.mesh.position.y = r.y + 26 * (1 - e);
        if (r.beacon) r.beacon.material.opacity = 0.12 + 0.16 * Math.sin(this.t * 18);
        if (Math.random() < dt * 36) {
          G.fx.dust(r.x + (Math.random() - 0.5) * 1.8, r.y + 0.2, r.z + (Math.random() - 0.5) * 1.8, 1, w.biome.rockC, 0.85, 2.4);
        }
        if (r.drop >= 1) {
          r.landed = true;
          r.mesh.position.y = r.y;
          if (r.beacon) {
            G.scene.remove(r.beacon);
            r.beacon.geometry.dispose();
            r.beacon.material.dispose();
            r.beacon = null;
          }
          // 在正上方钻出真实竖井小孔 + 砸死下方异虫！
          for (let hy = r.y + 5; hy < Math.min(w.H - 6, r.y + 22); hy += 3) {
            w.digSphere(r.x, hy, r.z, 1.45, 4);
          }
          G.enemies.forEachInRadius(r.x, r.y + 1, r.z, 3.2, (en) => {
            en.damage(450, { type: 'explosive' });
          });
          G.fx.dust(r.x, r.y + 0.3, r.z, 18, w.biome.rockC, 1.3, 3.6);
          G.fx.debris(r.x, r.y + 0.4, r.z, 12, w.biome.rockB, 6, 1.1);
          G.fx.ring(r.x, r.y + 0.2, r.z, 0x7dffb0, 0.6, 5.2, 0.45);
          G.fx.addShake(0.65);
          G.audio.play('land', { pos: r, vol: 1 });
          G.audio.play('dig', { pos: r, vol: 0.9 });
        }
      }
    }

    // 虫卵 / 耀晶核物理抛投 + 浮动
    for (const it of this.eggItems) {
      if (!it.grounded) {
        it.vy -= 18 * dt;
        const nx = it.x + it.vx * dt, ny = it.y + it.vy * dt, nz = it.z + it.vz * dt;
        if (w.sample(nx, ny - 0.35, nz) > 0) {
          if (Math.abs(it.vy) < 2.2) {
            it.grounded = true;
            it.vx = it.vy = it.vz = 0;
            const gy = w.groundBelow(it.x, it.y + 0.6, it.z, 3);
            if (gy !== null) it.y = gy + 0.55;
          } else {
            it.vy = -it.vy * 0.35;
            it.vx *= 0.48;
            it.vz *= 0.48;
            G.audio.play('land', { pos: it, vol: 0.35, pitch: 1.4 });
          }
        } else {
          it.x = nx; it.y = ny; it.z = nz;
        }
        it.mesh.position.set(it.x, it.y, it.z);
        it.src.x = it.x; it.src.y = it.y + 0.4; it.src.z = it.z;
      } else {
        it.mesh.position.set(it.x, it.y + Math.sin(this.t * 2.5) * 0.08, it.z);
      }
      it.mesh.rotation.y += dt * (it.kind === 'aquarq' ? 1.8 : 1.3);
    }

    // 副目标轻微闪烁浮动
    for (const f of this.fossilItems) {
      if (!f.taken && f.mesh.rotation) {
        if (this.secondaryDef.id === 'bloom') f.mesh.rotation.z = Math.sin(this.t * 1.4 + f.x) * 0.08;
      }
    }

    // 提示轮播
    if (this.state === 'active' && this.tipI < 5) {
      this.tipT -= dt;
      if (this.tipT <= 0) {
        this.tipT = 10;
        G.hud.tip(TIPS[(this.tipI + G.save.stats.missions * 3) % TIPS.length]);
        this.tipI++;
      }
    }

    // 标记清理
    const now = G.time;
    for (let i = this.markers.length - 1; i >= 0; i--) if (this.markers[i].until < now) this.markers.splice(i, 1);
    for (let i = this.objMarkers.length - 1; i >= 0; i--) if (this.objMarkers[i].obj.done) this.objMarkers.splice(i, 1);
  }

  updateLootbugs(dt) {
    const G = this.G;
    const w = G.world;
    const p = G.player.pos;
    for (const lb of this.lootbugs) {
      if (lb.dead) continue;
      if (lb.petCd > 0) lb.petCd -= dt;
      if (lb.hopT > 0) lb.hopT = Math.max(0, lb.hopT - dt);
      lb.turnT -= dt;
      // 战利品甲虫会被附近散落的黄金/硝晶矿块吸引，啃食后腹中增产 1.5 倍！
      let targetNugget = null, targetIdx = -1, bestNd = 8.5;
      for (let ni = 0; ni < this.nuggets.length; ni++) {
        const ng = this.nuggets[ni];
        if (ng.age < 0.8 || (ng.resKey !== 'gold' && ng.resKey !== 'nitra')) continue;
        const nd = Math.hypot(ng.x - lb.x, ng.y - lb.y, ng.z - lb.z);
        if (nd < bestNd) { bestNd = nd; targetNugget = ng; targetIdx = ni; }
      }
      if (targetNugget) {
        const wantYaw = Math.atan2(targetNugget.x - lb.x, targetNugget.z - lb.z);
        lb.yaw += angleDiff(lb.yaw, wantYaw) * Math.min(1, 5 * dt);
        if (bestNd < 0.95) {
          if (targetNugget.resKey === 'gold') lb.eatenGold = (lb.eatenGold || 0) + targetNugget.amount;
          else lb.eatenNitra = (lb.eatenNitra || 0) + targetNugget.amount;
          G.scene.remove(targetNugget.mesh);
          this.nuggets.splice(targetIdx, 1);
          lb.hopT = 0.36;
          G.audio.play('lootbugPet', { pos: lb, vol: 0.52, pitch: 0.8 });
          G.fx.burst(lb.x, lb.y + 0.5, lb.z, 5, targetNugget.hex, { speed: 2.2, life: 0.3, size: 0.14, grav: 4, sharp: true });
        }
      } else if (lb.turnT <= 0) {
        lb.turnT = 2.5 + Math.random() * 4;
        lb.yaw += (Math.random() - 0.5) * 2.2;
      }
      const sp = targetNugget ? 1.15 : 0.65;
      const nx = lb.x + Math.sin(lb.yaw) * sp * dt;
      const nz = lb.z + Math.cos(lb.yaw) * sp * dt;
      if (w.sample(nx, lb.y + 0.45, nz) < -0.1) {
        const gy = w.groundBelow(nx, lb.y + 0.9, nz, 1.8);
        if (gy !== null) {
          lb.x = nx; lb.z = nz;
          lb.y = damp(lb.y, gy, 10, dt);
        } else lb.yaw += 1.6;
      } else lb.yaw += 1.8;
      lb.phase += dt * 3.2;
      const hop = lb.hopT > 0 ? Math.sin((lb.hopT / 0.45) * Math.PI) * 0.36 : 0;
      lb.mesh.position.set(lb.x, lb.y + hop, lb.z);
      lb.mesh.rotation.y = lb.yaw;
      lb.mesh.scale.set(1 + Math.sin(lb.phase) * 0.04, 1 - Math.sin(lb.phase) * 0.04, 1);
      if (lb.src) { lb.src.x = lb.x; lb.src.y = lb.y + 0.6; lb.src.z = lb.z; }
      if (!this.lootbugWarned && Math.hypot(lb.x - p.x, lb.y - p.y, lb.z - p.z) < 6) {
        this.lootbugWarned = true;
        this.radio('lootbug');
      }
    }
  }

  updateHazards(dt) {
    const G = this.G;
    const p = G.player;
    for (const h of this.hazardItems) {
      if (h.dead) continue;
      if (h.kind === 'lava') {
        h.eruptCd -= dt;
        if (h.eruptCd <= 0) {
          h.eruptCd = 6.5 + Math.random() * 4;
          if (Math.hypot(h.x - p.pos.x, h.z - p.pos.z) < 28) {
            G.fx.cone(h.x, h.y + 0.7, h.z, 0, 1, 0, 14, 0xff7a1a, { speed: 7, spread: 0.32, life: 0.7, size: 0.28, grav: 8, sharp: true });
            G.audio.play('geyser', { pos: h, vol: 0.6 });
            if (!p.dead && !p.downed && Math.hypot(p.pos.x - h.x, p.pos.z - h.z) < 2.3 && Math.abs(p.pos.y - h.y) < 3.5) {
              p.damage(16, h, 'fire');
              p.vel.y += 5;
            }
            G.enemies.forEachInRadius(h.x, h.y + 0.8, h.z, 2.8, (e) => {
              e.damage(36, { type: 'fire', silent: true });
              e.burn = Math.max(e.burn, 2.5);
              e.burnDps = Math.max(e.burnDps, 14);
            });
          }
        }
      } else if (h.kind === 'shock' && Math.random() < dt * 2.4 && Math.hypot(h.x - p.pos.x, h.z - p.pos.z) < 24) {
        G.fx.p(h.x + (Math.random() - 0.5) * 0.8, h.y + 0.5 + Math.random() * 1.1, h.z + (Math.random() - 0.5) * 0.8, 0, 1, 0, 0.25, 0.14, 0.03, 0x7fe8ff, 0.9, 0, 1, true, true);
      }
    }
  }

  landPod() {
    const G = this.G;
    const w = G.world;
    const pod = this.pod;
    this.podMesh.position.y = pod.y;
    this.podSrc.on = true;
    this.podSrc.intensity = 44;
    G.fx.dust(pod.x, pod.y + 0.3, pod.z, 28, w.biome.rockC, 1.7, 5);
    G.fx.debris(pod.x, pod.y + 0.5, pod.z, 16, w.biome.rockB, 6, 1.3);
    G.fx.addShake(1.1);
    G.fx.ring(pod.x, pod.y + 0.2, pod.z, 0xffd27a, 1, 9.5, 0.6);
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
    const want = m.calling ? 1.8 : 3.2;
    const speed = m.calling ? 11 : 7.0;
    m.nodeT -= dt;
    if (m.nodeT <= 0) {
      m.nodeT = 0.3;
      m.node = w.findNode(m.x, m.y + 0.5, m.z, 2, 2);
    }
    const reachable = m.node >= 0 && w.navDist[m.node] !== 32767;
    if (dist > 55 || (!reachable && dist > 9) || Math.abs(dy) > 14) m.hover = true;
    if (dist < 5 && Math.abs(dy) < 4) {
      m.hover = false;
      m.calling = false;
    }
    let walking = false;
    if (m.hover) {
      const d3 = Math.hypot(dx, dy + 1.2, dz) || 1;
      const sp = 13;
      m.x += (dx / d3) * sp * dt;
      m.z += (dz / d3) * sp * dt;
      m.y += ((p.pos.y + 1.6 - m.y) / d3) * sp * dt;
      m.yaw += angleDiff(m.yaw, Math.atan2(dx, dz)) * Math.min(1, 6 * dt);
      m.phase += dt * 14;
      if (Math.random() < dt * 20) G.fx.p(m.x, m.y - 0.1, m.z, 0, -2, 0, 0.28, 0.32, 0.08, 0x58e6ff, 0.78);
    } else {
      if (dist > want) {
        walking = true;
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
          m.x = nx; m.z = nz;
        }
        m.yaw += angleDiff(m.yaw, Math.atan2(mx, mz)) * Math.min(1, 8 * dt);
        m.phase += speed * dt * 2.4;
      }
      const gy = w.groundBelow(m.x, m.y + 1.2, m.z, 6);
      if (gy !== null) m.y = Math.abs(gy - m.y) < 0.03 ? gy : damp(m.y, gy, 12, dt);
      else {
        m.y -= 9 * dt;
        if (w.sample(m.x, m.y, m.z) > 0) m.hover = true;
      }
    }
    m.group.position.set(m.x, m.y + (m.hover ? Math.sin(this.t * 3) * 0.1 : walking ? Math.abs(Math.sin(m.phase)) * 0.04 : 0), m.z);
    m.group.rotation.y = m.yaw;
    if (m.hover) {
      m.legsA.position.y = m.legsB.position.y = 0.22;
    } else if (walking) {
      m.legsA.position.y = Math.max(0, Math.sin(m.phase)) * 0.14;
      m.legsB.position.y = Math.max(0, -Math.sin(m.phase)) * 0.14;
    } else {
      m.legsA.position.y = damp(m.legsA.position.y, 0, 12, dt);
      m.legsB.position.y = damp(m.legsB.position.y, 0, 12, dt);
    }
    m.src.x = m.x; m.src.y = m.y + 1.5; m.src.z = m.z;
  }

  compass() {
    const G = this.G;
    const list = [];
    const m = this.mule;
    if (this.state !== 'launch') list.push({ x: m.x, z: m.z, icon: '矿', color: '#58e6ff', label: '矿骡' });
    for (const o of this.objMarkers) {
      list.push({ x: o.x, z: o.z, icon: o.obj.type === 'egg' ? '卵' : o.obj.type === 'aquarq' ? '晶' : '茧', color: o.color, label: o.label });
    }
    for (const it of this.eggItems) {
      list.push({ x: it.x, z: it.z, icon: it.kind === 'aquarq' ? '晶' : '卵', color: it.kind === 'aquarq' ? '#42f0ff' : '#ffe066', label: it.kind === 'aquarq' ? '耀晶核' : '异虫卵' });
    }
    if (this.state === 'extract' || this.state === 'pod') list.push({ x: this.pod.x, z: this.pod.z, icon: '舱', color: '#7dffb0', label: '撤离舱' });
    if (G.enemies.boss) list.push({ x: G.enemies.boss.pos.x, z: G.enemies.boss.pos.z, icon: '王', color: '#ff5a3a', label: '无畏巨虫' });
    for (const e of G.enemies.list) {
      if (!e.dead && e.def.detonator) {
        list.push({ x: e.pos.x, z: e.pos.z, icon: e.def.golden ? '金' : '爆', color: e.def.golden ? '#ffe066' : '#ff7a1a', label: e.name });
      }
    }
    for (const r of this.resupplies) if (r.uses > 0) list.push({ x: r.x, z: r.z, icon: '补', color: '#7dffb0', label: '补给仓' });
    if (G.squad) {
      for (const sm of G.squad.members) {
        list.push({ x: sm.pos.x, z: sm.pos.z, icon: sm.downed ? '救' : '队', color: sm.downed ? '#ff4a3a' : sm.color, label: sm.name });
      }
    }
    return list;
  }

  prompt() {
    const G = this.G;
    const p = G.player;
    const m = this.mule;
    if (this.over || p.dead || p.downed) return null;
    if (p.grabbedBy) return '被洞顶捕食触手缠住！队友与岩蜂正在紧急集火营救…';
    const downedAlly = G.squad && G.squad.findDownedNear(p.pos, 3.0);
    if (downedAlly) return `[E] 救援倒地队友 · ${downedAlly.name}`;
    if (p.zip) return '[空格] 跳离滑索 · [E] 反向 · [Shift] 加速';
    for (const s of G.weapons.sentries) {
      if (s.ammo < s.maxAmmo && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < 2.8 && Math.abs(s.baseY - p.pos.y) < 2.5) {
        return `[E] 补充炮台弹药（${s.ammo}/${s.maxAmmo}）`;
      }
    }
    for (const r of this.resupplies) {
      if (r.landed && r.uses > 0 && Math.hypot(r.x - p.pos.x, r.z - p.pos.z) < 3.4 && Math.abs(r.y - p.pos.y) < 3.2) {
        return `[E] 领取补给（剩余 ${r.uses} 格）`;
      }
    }
    if (Math.hypot(m.x - p.pos.x, m.z - p.pos.z) < 4.8 && Math.abs(m.y - p.pos.y) < 4) {
      let has = !!p.carry;
      for (const k in p.backpack) if (p.backpack[k] > 0) has = true;
      if (this.state === 'extract_ready') return '[E] 呼叫撤离舱';
      if (has) return '[E] 存入矿物';
    }
    if (!p.carry) {
      for (const it of this.eggItems) {
        if (Math.hypot(it.x - p.pos.x, it.y - p.pos.y - 0.8, it.z - p.pos.z) < 2.8) {
          return `[E] 拾取${it.kind === 'aquarq' ? '耀晶核' : '异虫卵'}`;
        }
      }
    }
    for (const f of this.fossilItems) {
      if (!f.taken && Math.hypot(f.x - p.pos.x, f.y - p.pos.y - 0.9, f.z - p.pos.z) < 2.7) {
        return `[E] ${this.secondaryDef.verb}${this.secondaryDef.name}`;
      }
    }
    for (const lb of this.lootbugs) {
      if (!lb.dead && lb.petCd <= 0 && Math.hypot(lb.x - p.pos.x, lb.y - p.pos.y, lb.z - p.pos.z) < 2.5) {
        return `[E] 抚摸${lb.golden ? '黄金' : ''}战利品甲虫`;
      }
    }
    // 搬运提示由 .carry 专用条显示，登舱进度条已在 HUD 显示，避免重复叠字
    return null;
  }

  dispose() {
    const G = this.G;
    this.clearBeacons();
    for (const m of this.propMeshes) G.scene.remove(m);
    if (this.outcropBatches) {
      for (const b of this.outcropBatches) {
        if (b.im) b.im.geometry.dispose();
        if (b.cm) b.cm.geometry.dispose();
      }
      this.outcropBatches.length = 0;
    }
    for (const it of this.eggItems) G.scene.remove(it.mesh);
    for (const n of this.nuggets) G.scene.remove(n.mesh);
    this.nuggets.length = 0;
    if (this._nuggetGeo) { this._nuggetGeo.dispose(); this._nuggetGeo = null; }
    for (const mat of this._nuggetMats.values()) mat.dispose();
    this._nuggetMats.clear();
    for (const r of this.resupplies) {
      G.scene.remove(r.mesh);
      if (r.beacon) {
        G.scene.remove(r.beacon);
        r.beacon.geometry.dispose();
        r.beacon.material.dispose();
      }
    }
    if (this.carryMesh) G.camera.remove(this.carryMesh);
    G.fx.sources.length = 0;
    this.propMeshes.length = 0;
  }
}
