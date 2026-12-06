// 武器与工具系统：四职业全部武器、手雷、照明弹、炮台、平台、护盾、滑索、投射物
import * as THREE from 'three';
import { WEAPONS, GRENADES } from './data.js';
import { MAT } from './materials.js';
import { clamp, damp, raySphere, distToSegment } from './util.js';

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _z = new THREE.Vector3(0, 0, 1);

export class WeaponSystem {
  constructor(G, clsId, stats, upgrades) {
    this.G = G;
    this.stats = stats;
    this.up = upgrades || {};
    this.clsId = clsId;
    this.root = new THREE.Group();
    this.root.position.set(0.15, -0.14, -0.33);
    this.root.scale.setScalar(0.44);
    G.camera.add(this.root);
    this.slots = [];
    this.cur = 1;
    this.last = 2;
    this.switchT = 0.3;
    this.raise = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.projectiles = [];
    this.flares = [];
    this.satchels = [];
    this.zones = [];
    this.sentries = [];
    this.ziplines = [];
    this.pendingAnchor = null;
    this.lure = null;
    this.grenadeDef = GRENADES[G.player.cls.grenade];
    this.ray = { type: null, enemy: null, weak: false, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 0, mat: 0 };
    this.flameSrc = { x: 0, y: 0, z: 0, color: new THREE.Color(0xff9a3a), intensity: 0, dist: 13, on: false, flicker: true };
    G.fx.sources.push(this.flameSrc);
    this.scanCd = 0;
    const defs = G.player.cls.slots;
    for (const id of defs) this.slots.push(this.makeWeapon(id));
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
    const w = { id, def, ammo: 0, mag: 0, cd: 0, reloadT: 0, heat: 0, over: 0, spin: 0, swing: -1, swingHit: false, kickT: 0, acc: 0, digAcc: 0 };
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
    if (vm.body) {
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
    for (const s of this.sentries) s.ammo = s.maxAmmo;
  }

  get current() {
    return this.slots[this.cur];
  }

  select(i) {
    if (i === this.cur || i < 0 || i >= this.slots.length) return;
    const old = this.current;
    old.group.visible = false;
    this.stopLoops(old);
    this.last = this.cur;
    this.cur = i;
    this.current.group.visible = true;
    this.switchT = 0.24;
    this.G.audio.play('ui', { vol: 0.4, pitch: 0.8 });
  }

  stopLoops(w) {
    if (w.id === 'flamethrower' || w.id === 'cryocannon' || w.id === 'drills' || w.id === 'minigun') this.G.audio.stopLoop('wloop');
    this.flameSrc.on = false;
  }

  reload() {
    const w = this.current;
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

  // ---------- 瞄准辅助 ----------
  origin(out) {
    return this.G.camera.getWorldPosition(out);
  }

  muzzle(out) {
    out.set(0.1, -0.075, -0.5);
    return this.G.camera.localToWorld(out);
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
    if (dist >= b) return 0.35;
    return 1 - 0.65 * ((dist - a) / (b - a));
  }

  // 发射一发子弹（hitscan）
  bullet(w, dmgMul = 1, extra = {}) {
    const G = this.G;
    const def = w.def;
    const spread = def.spread * (extra.spreadMul || 1);
    this.origin(_o);
    this.aim(spread, _d);
    const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, def.range || 60);
    this.muzzle(_m);
    let killed = false;
    if (r.type === 'enemy') {
      const e = r.enemy;
      const mul = (r.weak ? (def.weak || 1.5) + (extra.weakBonus || 0) : 1) * this.falloff(def, r.dist);
      const res = e.damage(dmgMul * mul, { weak: r.weak, armor: r.armor, type: 'bullet', x: r.x, y: r.y, z: r.z, dx: _d.x, dy: _d.y, dz: _d.z });
      killed = res && res.killed;
      G.fx.burst(r.x, r.y, r.z, r.weak ? 7 : 4, e.ichor, { speed: 3.5, life: 0.35, size: 0.22, grav: 6 });
      G.hud.hitMarker(r.weak, killed);
    } else if (r.type === 'terrain') {
      G.fx.burst(r.x, r.y, r.z, 3, 0xffd9a0, { speed: 4, life: 0.18, size: 0.1, grav: 9 });
      G.fx.dust(r.x + r.nx * 0.1, r.y + r.ny * 0.1, r.z + r.nz * 0.1, 1, G.world.biome.rockC, 0.35, 0.8);
    }
    G.fx.tracer(_m.x, _m.y, _m.z, r.x, r.y, r.z, extra.color || 0xffe2a0, extra.width || 0.035, 0.06);
    return killed;
  }

  muzzleFlash(color = 0xffc870, intensity = 26, size = 0.22) {
    const G = this.G;
    this.muzzle(_m);
    G.fx.flash(_m.x, _m.y, _m.z, color, intensity, 9, 0.06);
    this.G.player.forward(_d);
    G.fx.cone(_m.x, _m.y, _m.z, _d.x, _d.y, _d.z, 3, color, { speed: 7, spread: 0.35, life: 0.07, size, grow: 0.3 });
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
        e.damage(dmg * k, { type: 'explosive', x: e.pos.x, y: e.pos.y + e.height * 0.5, z: e.pos.z, dx: dx / l, dy: dy / l, dz: dz / l, knock: 7 * k });
      });
    }
    if (o.hurtPlayer !== false) {
      const p = G.player;
      const d = Math.hypot(p.pos.x - x, p.pos.y + 0.9 - y, p.pos.z - z);
      if (d < radius) p.damage(dmg * selfMul * clamp(1 - d / radius, 0, 1), _v.set(x, y, z), 'explosive');
    }
    if (o.digR) {
      const res = G.world.digSphere(x, y, z, o.digR, o.power || 3);
      G.mission.onDig(res, x, y, z);
    }
    const col = o.color || 0xffa040;
    G.fx.burst(x, y, z, 26, col, { speed: 9, life: 0.5, size: 0.9, grav: 2, drag: 2.5, up: 2 });
    G.fx.burst(x, y, z, 14, 0xfff0c0, { speed: 14, life: 0.25, size: 0.4, grav: 0, drag: 3 });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * 6.28;
      G.fx.p(x, y + 0.3, z, Math.cos(a) * 3, 1 + Math.random() * 2, Math.sin(a) * 3, 1.4, 1.2, 3.2, 0x30343c, 0.5, -0.5, 1.6, false);
    }
    G.fx.flash(x, y, z, col, 160, radius * 3.2, 0.28);
    G.fx.ring(x, Math.max(y - 0.6, G.world.groundBelow(x, y + 0.5, z, 4) ?? y - 0.6), z, col, 0.5, radius, 0.35);
    G.fx.debris(x, y, z, o.digR ? 14 : 6, G.world.biome.rockB, 7, 1.3);
    G.fx.addShake(clamp(1.3 - Math.hypot(G.player.pos.x - x, G.player.pos.z - z) * 0.05, 0.1, 1.2));
    G.audio.play('explosion', { pos: { x, y, z }, ref: 12, vol: 1 });
  }

  // ---------- 投射物 ----------
  spawnProjectile(kind, pos, vel, o = {}) {
    const G = this.G;
    const mesh = new THREE.Mesh(G.projModels[kind], G.propMat);
    mesh.position.copy(pos);
    G.scene.add(mesh);
    const p = {
      kind, mesh, pos: mesh.position, vel: vel.clone(), gravity: o.gravity || 0, life: o.life || 6, radius: o.radius || 0.15,
      onHit: o.onHit || null, owner: o.owner || 'player', stuck: false, spin: o.spin || 0, hitDone: false, trail: o.trail || null, t: 0,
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
            if (!pl.dead && Math.hypot(p.pos.x - pl.pos.x, p.pos.y - (pl.pos.y + 0.9), p.pos.z - pl.pos.z) < p.radius + 0.5) {
              hit = { type: 'player', x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: 0, ny: 1, nz: 0 };
            }
            // 护盾拦截
            for (const z of this.zones) {
              if (z.type === 'shield' && Math.hypot(p.pos.x - z.x, p.pos.y - z.y, p.pos.z - z.z) < z.r) {
                hit = { type: 'shield', x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: 0, ny: 1, nz: 0 };
              }
            }
          }
          if (!hit && w.sample(p.pos.x, p.pos.y, p.pos.z) > 0) {
            const n = w.normal(p.pos.x, p.pos.y, p.pos.z, _v);
            hit = { type: 'terrain', x: p.pos.x, y: p.pos.y, z: p.pos.z, nx: n.x, ny: n.y, nz: n.z };
          }
        }
        if (p.spin) {
          p.mesh.rotation.x += p.spin * dt;
          p.mesh.rotation.z += p.spin * 0.7 * dt;
        } else if (sp > 0.5) {
          _d.copy(p.vel).normalize();
          p.mesh.quaternion.setFromUnitVectors(_z, _d);
        }
        if (p.trail && Math.random() < dt * 60) {
          G.fx.p(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, p.trail.life, p.trail.size, p.trail.size * 0.2, p.trail.color, 0.9, 0, 1);
        }
      }
      let remove = p.life <= 0;
      if (hit && p.onHit) {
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
  addFlare(x, y, z, bright, life, radius) {
    const G = this.G;
    const mesh = new THREE.Mesh(G.projModels.flare, G.propMat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(bright > 1.3 ? 1.8 : 1.1);
    G.scene.add(mesh);
    const src = { x, y: y + 0.25, z, color: new THREE.Color(bright > 1.3 ? 0xcfe6ff : 0xffb070), intensity: 55 * bright, dist: radius, on: true, flicker: true };
    G.fx.sources.push(src);
    this.flares.push({ mesh, src, life, max: life, base: src.intensity });
    if (this.flares.length > 9) this.removeFlare(0);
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
    if (p.flares <= 0 || p.dead) {
      G.audio.play('empty');
      return;
    }
    p.flares--;
    this.origin(_o);
    this.aim(0, _d);
    _o.addScaledVector(_d, 0.5);
    _v.copy(_d).multiplyScalar(17);
    _v.y += 3;
    this.spawnProjectile('flare', _o, _v, {
      gravity: 13, life: 5, radius: 0.12, spin: 9,
      onHit: (pr, h) => {
        this.addFlare(h.x + h.nx * 0.15, h.y + h.ny * 0.15, h.z + h.nz * 0.15, 1, this.stats.flareLife, 13);
        G.audio.play('flare', { pos: h, vol: 0.8 });
        G.fx.burst(h.x, h.y, h.z, 10, 0xffc070, { speed: 4, life: 0.4, size: 0.3 });
      },
    });
    G.audio.play('ui', { vol: 0.5, pitch: 0.6 });
  }

  // ---------- 手雷 ----------
  throwGrenade() {
    const G = this.G;
    const p = G.player;
    const def = this.grenadeDef;
    if (p.grenades <= 0 || p.dead || p.carry) {
      G.audio.play('empty');
      return;
    }
    p.grenades--;
    this.origin(_o);
    this.aim(0, _d);
    _o.addScaledVector(_d, 0.5);
    _v.copy(_d).multiplyScalar(19);
    _v.y += 3.5;
    const kind = p.cls.grenade;
    this.spawnProjectile(kind === 'axe' ? 'axe' : kind, _o, _v, {
      gravity: 15, life: 6, radius: 0.2, spin: kind === 'axe' ? 16 : 6,
      trail: { color: kind === 'axe' ? 0xbfe8ff : 0xffb040, size: 0.14, life: 0.25 },
      onHit: (pr, h) => this.grenadeHit(kind, def, pr, h),
    });
    G.audio.play('jump', { vol: 0.9 });
  }

  grenadeHit(kind, def, pr, h) {
    const G = this.G;
    if (kind === 'axe') {
      if (h.type === 'enemy') {
        h.enemy.damage(def.dmg, { type: 'melee', x: h.x, y: h.y, z: h.z, dx: pr.vel.x, dy: pr.vel.y, dz: pr.vel.z, knock: 5 });
        G.hud.hitMarker(false, h.enemy.dead);
      }
      this.explode(h.x, h.y, h.z, def.radius, 60, { selfMul: 0.2, color: 0xbfe8ff });
    } else if (kind === 'cluster') {
      this.explode(h.x, h.y, h.z, def.radius, def.dmg, { digR: 1.6, power: 3 });
      for (let i = 0; i < def.bomblets; i++) {
        const a = Math.random() * 6.28;
        _v.set(Math.cos(a) * (4 + Math.random() * 4), 5 + Math.random() * 3, Math.sin(a) * (4 + Math.random() * 4));
        this.spawnProjectile('bomblet', _o.set(h.x, h.y + 0.3, h.z), _v, {
          gravity: 16, life: 3, radius: 0.15,
          onHit: (p2, h2) => this.explode(h2.x, h2.y, h2.z, 3.2, 65, { digR: 1.0, power: 3 }),
        });
      }
    } else if (kind === 'lure') {
      this.addZone('lure', h.x + h.nx * 0.3, h.y + h.ny * 0.3 + 0.4, h.z + h.nz * 0.3, 1.2, def.lure, def);
      G.audio.play('deploy', { pos: h });
      return 'stick';
    } else if (kind === 'ifg') {
      this.addZone('ifg', h.x + h.nx * 0.3, h.y + h.ny * 0.3 + 0.4, h.z + h.nz * 0.3, def.radius, def.duration, def);
      G.audio.play('shieldUp', { pos: h });
      return 'stick';
    }
    return null;
  }

  // ---------- 区域效果 ----------
  addZone(type, x, y, z, r, life, def) {
    const G = this.G;
    const col = type === 'shield' ? 0x7ddc6a : type === 'ifg' ? 0xffe066 : 0x58e6ff;
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: type === 'lure' ? 0.3 : 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(type === 'lure' ? 0.5 : r);
    G.scene.add(mesh);
    const src = { x, y: y + 0.5, z, color: new THREE.Color(col), intensity: type === 'lure' ? 40 : 30, dist: r * 2.2, on: true, flicker: type === 'lure' };
    G.fx.sources.push(src);
    this.zones.push({ type, x, y, z, r, life, max: life, mesh, src, def });
    if (type === 'lure') this.lure = this.zones[this.zones.length - 1];
    G.fx.ring(x, y - 0.3, z, col, 0.3, type === 'lure' ? 3 : r, 0.4);
  }

  removeZone(i) {
    const z = this.zones[i];
    this.G.scene.remove(z.mesh);
    z.mesh.geometry.dispose();
    z.mesh.material.dispose();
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
        z.mesh.rotation.y += dt * 3;
        z.mesh.scale.setScalar(0.5 + Math.sin(z.life * 8) * 0.12);
        if (z.life <= 0) {
          this.explode(z.x, z.y, z.z, z.def.radius, z.def.dmg, { digR: 1.5, power: 3, color: 0x58e6ff });
          this.removeZone(i);
          continue;
        }
      } else {
        z.mesh.material.opacity = 0.06 * Math.min(1, z.life * 2) * (0.8 + 0.2 * Math.sin(z.life * 6));
        z.mesh.rotation.y += dt * 0.4;
      }
      if (z.type === 'shield') {
        if (Math.hypot(p.pos.x - z.x, p.pos.y + 0.9 - z.y, p.pos.z - z.z) < z.r) inShield = true;
        G.enemies.forEachInRadius(z.x, z.y, z.z, z.r, (e) => {
          e.slowT = 0.2;
          e.slowMul = 0.45;
          e.damage(12 * dt, { type: 'electric', silent: true });
        });
      } else if (z.type === 'ifg') {
        G.enemies.forEachInRadius(z.x, z.y, z.z, z.r, (e) => {
          e.slowT = 0.2;
          e.slowMul = 0.3;
          e.vulnT = 0.2;
        });
      }
      if (z.life <= 0) this.removeZone(i);
    }
    G.mission.inShield = inShield;
  }

  // ---------- 炸药包 ----------
  detonateSatchels() {
    if (!this.satchels.length) return;
    for (const s of this.satchels) {
      const def = WEAPONS.satchel;
      const r = def.radius * (1 + 0.15 * this.tier('satchel'));
      this.explode(s.x, s.y, s.z, r, def.dmg, { digR: def.digR, power: 3, selfMul: 0.45 });
    }
    this.satchels.length = 0;
  }

  updateSatchels(dt) {
    for (let i = this.satchels.length - 1; i >= 0; i--) {
      const s = this.satchels[i];
      s.t += dt;
      if (s.t > 6) {
        this.detonateSatchels();
        return;
      }
      if (Math.random() < dt * 8) this.G.fx.p(s.x, s.y + 0.15, s.z, 0, 0.6, 0, 0.3, 0.25, 0.05, 0xff3a3a, 1);
      if (Math.floor(s.t * 4) !== Math.floor((s.t - dt) * 4)) this.G.audio.play('beep', { pos: s, vol: 0.5 });
    }
  }

  // ---------- 炮台 ----------
  deploySentry() {
    const G = this.G;
    const w = G.world;
    const max = 1 + this.tier('turret2');
    this.origin(_o);
    this.aim(0, _d);
    const h = w.raycast(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 4.5);
    let x, y, z;
    if (h.hit) {
      x = h.x + h.nx * 0.5; y = h.y + h.ny * 0.5; z = h.z + h.nz * 0.5;
    } else {
      x = _o.x + _d.x * 3; z = _o.z + _d.z * 3;
      y = w.groundBelow(x, _o.y, z, 5);
      if (y === null) {
        G.hud.toast('无法在这里部署炮台');
        return;
      }
    }
    if (this.sentries.length >= max) {
      this.recallSentry(0);
    }
    const base = new THREE.Mesh(G.sentryModel.base, G.propMat);
    const head = new THREE.Mesh(G.sentryModel.head, G.propMat);
    base.position.set(x, y, z);
    head.position.set(x, y + 1.05, z);
    G.scene.add(base, head);
    this.sentries.push({ x, y: y + 1.05, z, base, head, yaw: G.player.yaw, cd: 0, target: null, scan: 0, ammo: 0, maxAmmo: 260 + 60 * this.tier('turretdmg'), pitch: 0 });
    this.sentries[this.sentries.length - 1].ammo = this.sentries[this.sentries.length - 1].maxAmmo;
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

  updateSentries(dt) {
    const G = this.G;
    const w = G.world;
    for (const s of this.sentries) {
      s.cd -= dt;
      s.scan -= dt;
      if (s.scan <= 0) {
        s.scan = 0.15;
        s.target = G.enemies.nearestWithLos(s.x, s.y, s.z, 24, w);
      }
      const t = s.target;
      if (t && !t.dead && s.ammo > 0) {
        const tx = t.pos.x - s.x, ty = t.pos.y + t.height * 0.5 - s.y, tz = t.pos.z - s.z;
        const want = Math.atan2(tx, tz);
        let d = want - s.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        s.yaw += clamp(d, -7 * dt, 7 * dt);
        s.pitch = damp(s.pitch, Math.atan2(ty, Math.hypot(tx, tz)), 10, dt);
        if (Math.abs(d) < 0.2 && s.cd <= 0) {
          s.cd = 0.11;
          s.ammo--;
          const sp = 0.03;
          _d.set(tx + (Math.random() - 0.5) * sp * 20, ty + (Math.random() - 0.5) * sp * 20, tz + (Math.random() - 0.5) * sp * 20).normalize();
          const r = this.castRay(s.x, s.y, s.z, _d.x, _d.y, _d.z, 26);
          if (r.type === 'enemy') {
            const res = r.enemy.damage(7 * (1 + 0.3 * this.tier('turretdmg')) * (r.weak ? 1.5 : 1), { type: 'bullet', x: r.x, y: r.y, z: r.z, dx: _d.x, dy: _d.y, dz: _d.z });
            G.fx.burst(r.x, r.y, r.z, 3, r.enemy.ichor, { speed: 3, life: 0.3, size: 0.2, grav: 6 });
            if (res && res.killed) G.hud.hitMarker(r.weak, true);
          } else if (r.type === 'terrain') {
            G.fx.burst(r.x, r.y, r.z, 2, 0xffd9a0, { speed: 3, life: 0.15, size: 0.1, grav: 9 });
          }
          G.fx.tracer(s.x + _d.x * 0.7, s.y + _d.y * 0.7, s.z + _d.z * 0.7, r.x, r.y, r.z, 0x9fe8ff, 0.03, 0.05);
          G.fx.flash(s.x + _d.x * 0.8, s.y, s.z + _d.z * 0.8, 0x9fe8ff, 14, 6, 0.05);
          G.audio.play('sentry', { pos: s, vol: 0.6 });
        }
      } else {
        s.yaw += dt * 0.6;
        s.pitch = damp(s.pitch, 0, 5, dt);
      }
      s.head.rotation.order = 'YXZ';
      s.head.rotation.y = s.yaw;
      s.head.rotation.x = -s.pitch;
    }
  }

  // ---------- 滑索 ----------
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
    const geo = new THREE.CylinderGeometry(0.035, 0.035, len, 5);
    const mat = new THREE.MeshBasicMaterial({ color: 0xb6ff8a });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    _d.set(dx / len, dy / len, dz / len);
    mesh.quaternion.setFromUnitVectors(_up, _d);
    G.scene.add(mesh);
    const line = { ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, len, dir: _d.clone(), mesh, a, b };
    this.ziplines.push(line);
    if (this.ziplines.length > 4) this.removeZipline(0);
    G.audio.play('platform', { pos: b });
    return line;
  }

  removeZipline(i) {
    const l = this.ziplines[i];
    this.G.scene.remove(l.mesh, l.a.mesh, l.b.mesh);
    this.ziplines.splice(i, 1);
  }

  tryRideZip() {
    const G = this.G;
    const p = G.player;
    if (p.zip || p.grapple) return false;
    let best = null, bd = 1.9;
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

  // ---------- 地形扫描 ----------
  scan() {
    const G = this.G;
    if (this.scanCd > 0) return;
    this.scanCd = 9;
    G.audio.play('scan');
    const p = G.player;
    G.fx.ring(p.pos.x, p.pos.y + 0.2, p.pos.z, 0x58e6ff, 1, 46, 1.2);
    G.fx.flash(p.pos.x, p.pos.y + 1.5, p.pos.z, 0x58e6ff, 60, 30, 0.5);
    G.mission.reveal(46, 9);
  }

  // ---------- 主更新 ----------
  update(dt) {
    const G = this.G;
    const inp = G.input;
    const p = G.player;
    const blocked = p.dead || G.mission.inPod || G.mission.over || G.mission.state === 'dropping';
    if (!blocked) {
      for (let i = 0; i < this.slots.length; i++) if (inp.hit('Digit' + (i + 1))) this.select(i);
      if (inp.mouse.wheel) this.select((this.cur + (inp.mouse.wheel > 0 ? 1 : -1) + this.slots.length) % this.slots.length);
      if (inp.hit('KeyQ')) this.select(this.last);
      if (inp.hit('KeyG')) this.throwGrenade();
      if (inp.hit('KeyF')) this.throwFlare();
      if (inp.hit('KeyR')) this.reload();
      if (inp.hit('Tab')) this.scan();
      if (inp.hit('KeyV')) this.select(0);
    }
    if (this.scanCd > 0) this.scanCd -= dt;
    this.switchT -= dt;
    this.raise = damp(this.raise, this.switchT > 0 ? 0 : 1, 16, dt);
    const w = this.current;
    const canAct = this.switchT <= 0 && !blocked && !p.grapple && !p.zip;
    const carryBlock = !!p.carry && w.id !== 'pickaxe';
    const fire = canAct && !carryBlock && inp.mouse.down[0];
    const firePressed = canAct && !carryBlock && inp.mouse.pressed[0];
    const alt = canAct && inp.mouse.down[2];
    const altPressed = canAct && inp.mouse.pressed[2];

    for (const s of this.slots) {
      s.cd -= dt;
      s.kickT = damp(s.kickT, 0, 13, dt);
      if (s.reloadT > 0) {
        s.reloadT -= dt;
        if (s.reloadT <= 0) this.finishReload(s);
      }
    }
    if (canAct && w.swing < 0) this.fire(w, fire, firePressed, alt, altPressed, dt);
    else if (!fire) this.stopLoops(w);
    if (w.swing >= 0) this.updateSwing(w, dt);

    this.updateView(dt, w);
    this.updateProjectiles(dt);
    this.updateSatchels(dt);
    this.updateZones(dt);
    this.updateSentries(dt);
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      f.src.intensity = f.base * (f.life < 2 ? 0.4 + 0.6 * (f.life / 2) : 1);
      if (Math.random() < dt * 9) G.fx.p(f.mesh.position.x, f.mesh.position.y, f.mesh.position.z, (Math.random() - 0.5) * 1.5, Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 0.5, 0.14, 0.02, 0xffd9a0, 1, 3, 1);
      if (f.life <= 0) this.removeFlare(i);
    }
  }

  // 十字镐挥击
  updateSwing(w, dt) {
    const G = this.G;
    w.swing += dt / 0.34;
    if (!w.swingHit && w.swing > 0.42) {
      w.swingHit = true;
      this.origin(_o);
      this.aim(0, _d);
      const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 3.1);
      if (r.type === 'enemy') {
        const res = r.enemy.damage(38 * this.stats.meleeMul * (r.weak ? 1.6 : 1), { weak: r.weak, armor: r.armor, type: 'melee', x: r.x, y: r.y, z: r.z, dx: _d.x, dy: _d.y, dz: _d.z, knock: 6 });
        G.fx.burst(r.x, r.y, r.z, 8, r.enemy.ichor, { speed: 4, life: 0.35, size: 0.25, grav: 6 });
        G.audio.play('hit', { vol: 1 });
        G.hud.hitMarker(r.weak, res && res.killed);
      } else if (r.type === 'terrain') {
        const rad = 1.25 * this.stats.digMul;
        const res = G.world.digSphere(r.x - r.nx * 0.35, r.y - r.ny * 0.35, r.z - r.nz * 0.35, rad, 1);
        G.mission.onDig(res, r.x, r.y, r.z, true);
        G.fx.debris(r.x + r.nx * 0.2, r.y + r.ny * 0.2, r.z + r.nz * 0.2, 7, G.world.biome.rockB, 4.5, 1);
        G.fx.dust(r.x + r.nx * 0.3, r.y + r.ny * 0.3, r.z + r.nz * 0.3, 5, G.world.biome.rockC, 0.7, 1.4);
        G.audio.play('pick', { vol: 0.9 });
        G.audio.play('dig', { vol: 0.7 });
        G.fx.addShake(0.12);
        p_kick(G, 0.012);
      }
    }
    if (w.swing >= 1) w.swing = -1;
  }

  fire(w, fire, firePressed, alt, altPressed, dt) {
    const G = this.G;
    const p = G.player;
    const def = w.def;
    const kind = def.kind;
    const world = G.world;
    switch (kind) {
      case 'melee': {
        if (firePressed && w.cd <= 0 && w.swing < 0) {
          w.swing = 0;
          w.swingHit = false;
          w.cd = 0.44;
          G.audio.play('jump', { vol: 0.5, pitch: 1.3 });
        }
        break;
      }
      case 'hitscan': {
        if (w.reloadT > 0) break;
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
          let spreadMul = 1;
          if (w.id === 'shotgun') dmgMul *= 1 + 0.2 * this.tier('shotgun');
          if (w.id === 'rifle') dmgMul *= 1 + 0.18 * this.tier('rifle');
          if (w.id === 'boomstick') pellets += 3 * this.tier('boomstick');
          if (w.id === 'rifle') weakBonus = 0.5 * this.tier('weak');
          if (p.onGround === false) spreadMul = 1.6;
          for (let i = 0; i < pellets; i++) {
            this.bullet(w, dmgMul, { weakBonus, spreadMul, width: w.id === 'rifle' ? 0.03 : 0.028 });
          }
          this.muzzleFlash(0xffc870, w.id === 'rifle' ? 18 : 34, w.id === 'rifle' ? 0.16 : 0.3);
          w.kickT = w.id === 'rifle' ? 0.5 : 1.0;
          p.kick += w.id === 'rifle' ? 0.012 : w.id === 'shotgun' ? 0.04 : 0.07;
          G.audio.play(w.id === 'rifle' ? 'rifle' : 'shotgun', { vol: 0.9 });
          G.fx.addShake(w.id === 'rifle' ? 0.04 : 0.18);
          if (w.mag <= 0 && w.ammo > 0) this.reload();
        }
        break;
      }
      case 'minigun': {
        const spinUp = def.spinUp * (1 - 0.3 * this.tier('spin'));
        const rpm = def.rpm * (1 + 0.12 * this.tier('spin'));
        if (fire && w.ammo > 0) w.spin = Math.min(1, w.spin + dt / spinUp);
        else {
          w.spin = Math.max(0, w.spin - dt / 0.8);
          if (firePressed && w.ammo <= 0) G.audio.play('empty');
        }
        p.speedMul = 1 - 0.45 * w.spin;
        if (w.spin > 0.05) {
          const lp = G.audio.loop('wloop', { type: 'bandpass', f: 300 + w.spin * 900, q: 2, vol: 0 });
          if (lp) lp.set(0.1 * w.spin);
        } else G.audio.stopLoop('wloop');
        if (w.spin >= 1 && fire && w.ammo > 0) {
          w.acc += dt;
          const iv = 60 / rpm;
          let n = 0;
          while (w.acc >= iv && w.ammo > 0 && n < 4) {
            w.acc -= iv;
            w.ammo--;
            n++;
            this.bullet(w, 1, { width: 0.032, color: 0xffe9a0 });
          }
          if (n > 0) {
            this.muzzleFlash(0xffd27a, 30, 0.26);
            w.kickT = 0.6;
            p.kick += 0.006;
            G.audio.play('minigun', { vol: 0.85 });
            G.fx.addShake(0.05);
          }
        }
        break;
      }
      case 'projectile': {
        if (w.reloadT > 0) break;
        if (fire && w.cd <= 0) {
          if (w.mag <= 0) {
            if (w.ammo > 0) this.reload();
            else if (firePressed) G.audio.play('empty');
            break;
          }
          w.mag--;
          w.cd = 60 / def.rpm;
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m);
          _v.copy(_d).multiplyScalar(def.speed);
          const dmg = def.dmg * (w.id === 'cannon' ? 1 + 0.25 * this.tier('cannon') : 1);
          const rad = def.radius * (w.id === 'launcher' ? 1 + 0.2 * this.tier('launcher') : 1);
          const pk = w.id === 'cannon' ? 'rocket' : 'grenade';
          this.spawnProjectile(pk, _m, _v, {
            gravity: def.gravity, life: 5, radius: 0.2,
            trail: { color: w.id === 'cannon' ? 0xffb040 : 0xffd9a0, size: 0.22, life: 0.35 },
            onHit: (pr, h) => this.explode(h.x, h.y, h.z, rad, dmg, { digR: w.id === 'cannon' ? 2.6 : 2.0, power: 3, selfMul: 0.3 }),
          });
          this.muzzleFlash(0xffc870, 40, 0.34);
          w.kickT = 1.2;
          p.kick += 0.05;
          G.audio.play(w.id === 'cannon' ? 'cannon' : 'launcher', { vol: 0.9 });
          G.fx.addShake(0.15);
          if (w.mag <= 0 && w.ammo > 0) this.reload();
        }
        break;
      }
      case 'flame':
      case 'cryo': {
        const isFlame = kind === 'flame';
        if (fire && w.ammo > 0) {
          w.ammo -= dt * 34;
          w.acc += dt;
          const lp = G.audio.loop('wloop', { type: isFlame ? 'bandpass' : 'highpass', f: isFlame ? 520 : 4200, q: 0.6, vol: 0 });
          if (lp) lp.set(0.2);
          this.muzzle(_m);
          this.flameSrc.on = true;
          this.flameSrc.x = _m.x; this.flameSrc.y = _m.y; this.flameSrc.z = _m.z;
          this.flameSrc.color.set(isFlame ? 0xff9a3a : 0x9fd8ff);
          this.flameSrc.intensity = 44;
          this.aim(0, _d);
          while (w.acc >= 0.035) {
            w.acc -= 0.035;
            const mul = isFlame ? 1 + 0.25 * this.tier('burn') : 1;
            // 粒子
            // 主体用普通混合（叠加不会烧成白色），每批留一个加色亮芯
            for (let i = 0; i < 6; i++) {
              const sp = (isFlame ? 19 : 18) * (0.5 + Math.random() * 0.5);
              const col = isFlame ? (Math.random() < 0.5 ? 0xd9823a : 0xc2552a) : Math.random() < 0.5 ? 0xa9cfe0 : 0x7fb0cc;
              const core = i === 0;
              const jx = (Math.random() - 0.5) * 4.4, jy = (Math.random() - 0.5) * 4.4, jz = (Math.random() - 0.5) * 4.4;
              G.fx.p(_m.x, _m.y, _m.z, _d.x * sp + jx, _d.y * sp + jy + 0.5, _d.z * sp + jz, 0.45 + Math.random() * 0.2,
                core ? 0.24 : 0.4, core ? 0.55 : 0.95, core ? (isFlame ? 0xf2c890 : 0xdff0f8) : col, core ? 0.42 : 0.62, -1.2, 0.7, core);
            }
            if (isFlame && Math.random() < 0.35) G.fx.p(_m.x + _d.x * 6, _m.y + _d.y * 6, _m.z + _d.z * 6, 0, 1.5, 0, 0.9, 0.8, 2.2, 0x2a2c33, 0.3, -0.6, 1, false);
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
                const res = e.damage(def.dmg * 0.5 * mul, { type: 'fire', silent: true, x: e.pos.x, y: e.pos.y + e.height * 0.5, z: e.pos.z });
                e.burn = Math.max(e.burn, def.burnTime);
                e.burnDps = Math.max(e.burnDps, def.burn * mul);
                if (res && res.killed) G.hud.hitMarker(false, true);
              } else {
                e.damage(0.8, { type: 'cryo', silent: true });
                e.addFreeze(def.freeze * (1 + 0.35 * this.tier('cryo')));
              }
            });
            G.audio.play(isFlame ? 'flameTick' : 'cryoTick', { vol: 0.6 });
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
          w.over -= dt;
          w.heat = Math.max(0, w.heat - dt * maxHeat * 0.4);
          if (Math.random() < dt * 20) this.muzzleSmoke();
          if (w.over <= 0) w.heat = 0;
          G.audio.stopLoop('wloop');
        } else if (fire) {
          w.heat += dt;
          if (w.heat >= maxHeat) {
            w.over = 2.4;
            G.audio.play('shieldBreak', { vol: 0.6 });
            G.hud.toast('钻机过热！');
          }
          const lp = G.audio.loop('wloop', { type: 'bandpass', f: 900 + w.heat * 60, q: 1.2, vol: 0 });
          if (lp) lp.set(0.22);
          this.origin(_o);
          this.aim(0, _d);
          const r = this.castRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, def.range);
          w.digAcc += dt;
          if (r.type === 'terrain' && w.digAcc >= 0.045) {
            w.digAcc = 0;
            const rad = def.digR * (1 + 0.2 * this.tier('drill')) * this.stats.digMul;
            const res = world.digSphere(r.x - r.nx * 0.7, r.y - r.ny * 0.7, r.z - r.nz * 0.7, rad, 3);
            G.mission.onDig(res, r.x, r.y, r.z, false);
            G.fx.debris(r.x + r.nx * 0.2, r.y + r.ny * 0.2, r.z + r.nz * 0.2, 4, G.world.biome.rockB, 5, 0.9);
            G.fx.dust(r.x + r.nx * 0.3, r.y + r.ny * 0.3, r.z + r.nz * 0.3, 2, G.world.biome.rockC, 0.6, 1.6);
            G.fx.addShake(0.05);
            G.audio.play('drill', { vol: 0.5 });
          }
          if (r.type === 'enemy') {
            const res = r.enemy.damage(def.dps * dt, { type: 'melee', silent: true, dx: _d.x, dy: _d.y, dz: _d.z });
            if (Math.random() < dt * 20) G.fx.burst(r.x, r.y, r.z, 3, r.enemy.ichor, { speed: 4, life: 0.3, size: 0.22, grav: 6 });
            if (res && res.killed) G.hud.hitMarker(false, true);
          }
          w.kickT = 0.25 + Math.random() * 0.15;
        } else {
          w.heat = Math.max(0, w.heat - dt * maxHeat * 0.35);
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
          this.spawnProjectile('satchel', _o, _v, {
            gravity: 17, life: 8, radius: 0.2, spin: 5,
            onHit: (pr, h) => {
              const pos = { x: h.x + h.nx * 0.12, y: h.y + h.ny * 0.12, z: h.z + h.nz * 0.12, t: 0 };
              this.satchels.push(pos);
              G.audio.play('pick', { pos, vol: 0.6 });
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
        if (firePressed && w.ammo > 0) {
          w.ammo--;
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m);
          _v.copy(_d).multiplyScalar(def.speed);
          this.spawnProjectile('platform', _m, _v, {
            gravity: def.gravity, life: 4, radius: 0.15,
            trail: { color: 0x4fc3ff, size: 0.2, life: 0.25 },
            onHit: (pr, h) => {
              const n = h.nx !== undefined ? h : { nx: 0, ny: 1, nz: 0 };
              const rad = def.radius;
              const cx = h.x + n.nx * rad * 0.55, cy = h.y + n.ny * 0.2, cz = h.z + n.nz * rad * 0.55;
              world.addPlatform(cx, cy, cz, rad, 0.5);
              G.audio.play('platform', { pos: h });
              G.fx.burst(cx, cy, cz, 14, 0x4fc3ff, { speed: 4, life: 0.4, size: 0.3 });
              G.fx.ring(cx, cy, cz, 0x4fc3ff, 0.4, rad, 0.3);
            },
          });
          G.audio.play('launcher', { vol: 0.7, pitch: 1.4 });
          w.kickT = 0.8;
        } else if (firePressed) G.audio.play('empty');
        break;
      }
      case 'shield': {
        w.cd -= 0;
        if (firePressed && w.ammo > 0 && (!w.shieldCd || w.shieldCd <= 0)) {
          w.ammo--;
          w.shieldCd = def.cooldown;
          this.origin(_o);
          this.aim(0, _d);
          _o.addScaledVector(_d, 0.5);
          _v.copy(_d).multiplyScalar(16);
          _v.y += 2.5;
          const rad = def.radius * (1 + 0.1 * this.tier('shield'));
          const dur = def.duration + 3 * this.tier('shield');
          this.spawnProjectile('shield', _o, _v, {
            gravity: 12, life: 5, radius: 0.2,
            onHit: (pr, h) => {
              this.addZone('shield', h.x, h.y + 0.8, h.z, rad, dur, def);
              G.audio.play('shieldUp', { pos: h, vol: 1 });
            },
          });
          G.audio.play('jump', { vol: 0.9 });
        } else if (firePressed) G.audio.play('empty');
        if (w.shieldCd > 0) w.shieldCd -= dt;
        break;
      }
      case 'zipline': {
        if (firePressed) {
          if (w.ammo <= 0) {
            G.audio.play('empty');
            break;
          }
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m);
          _v.copy(_d).multiplyScalar(60);
          const ws = this;
          this.spawnProjectile('zipanchor', _m, _v, {
            gravity: 2, life: 2.5, radius: 0.15,
            onHit: (pr, h) => {
              const a = ws.addAnchor(h.x + h.nx * 0.1, h.y + h.ny * 0.1, h.z + h.nz * 0.1);
              if (ws.pendingAnchor) {
                const b0 = ws.pendingAnchor;
                const d = Math.hypot(a.x - b0.x, a.y - b0.y, a.z - b0.z);
                if (d < 3) {
                  G.scene.remove(a.mesh);
                  G.hud.toast('滑索太短');
                } else {
                  ws.makeZipline(b0, a);
                  ws.pendingAnchor = null;
                  w.ammo = Math.max(0, w.ammo - 2);
                }
              } else {
                ws.pendingAnchor = a;
                G.hud.toast('已钉入锚点 —— 右键钉入另一端');
              }
              G.audio.play('pick', { pos: h, vol: 0.7 });
              return 'stick';
            },
          });
          G.audio.play('shotgun', { vol: 0.5, pitch: 1.5 });
          w.kickT = 0.8;
        }
        if (altPressed && this.pendingAnchor) {
          G.scene.remove(this.pendingAnchor.mesh);
          this.pendingAnchor = null;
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
            G.hud.toast('抓钩没有命中');
            break;
          }
          p.grappleCd = def.cooldown * (1 - 0.25 * this.tier('grapple'));
          p.startGrapple(h.x - _d.x * 0.4, h.y - _d.y * 0.4, h.z - _d.z * 0.4);
          G.fx.burst(h.x, h.y, h.z, 6, 0xffe9a0, { speed: 3, life: 0.3, size: 0.2 });
        }
        break;
      }
      case 'flaregun': {
        if (firePressed) {
          this.origin(_o);
          this.aim(0, _d);
          this.muzzle(_m);
          _v.copy(_d).multiplyScalar(34);
          _v.y += 2;
          const bright = 1.6 + 0.3 * this.tier('flaregun');
          const life = 20 + 5 * this.tier('flaregun');
          this.spawnProjectile('flare', _m, _v, {
            gravity: 7, life: 5, radius: 0.12,
            trail: { color: 0xcfe6ff, size: 0.25, life: 0.4 },
            onHit: (pr, h) => {
              this.addFlare(h.x + h.nx * 0.15, h.y + h.ny * 0.15, h.z + h.nz * 0.15, bright, life, 20);
              G.audio.play('flare', { pos: h });
              G.fx.burst(h.x, h.y, h.z, 14, 0xcfe6ff, { speed: 5, life: 0.5, size: 0.35 });
            },
          });
          this.muzzleFlash(0xcfe6ff, 40, 0.3);
          w.kickT = 0.9;
          G.audio.play('launcher', { vol: 0.7, pitch: 1.6 });
        }
        break;
      }
    }
  }

  muzzleSmoke() {
    const G = this.G;
    this.muzzle(_m);
    G.fx.p(_m.x, _m.y, _m.z, (Math.random() - 0.5) * 0.6, 1 + Math.random(), (Math.random() - 0.5) * 0.6, 0.9, 0.2, 0.9, 0x555a66, 0.4, -0.5, 1, false);
  }

  updateView(dt, w) {
    const G = this.G;
    const inp = G.input;
    const p = G.player;
    const g = w.group;
    this.swayX = damp(this.swayX, clamp(-inp.mouse.dx * 0.0009, -0.06, 0.06), 9, dt);
    this.swayY = damp(this.swayY, clamp(inp.mouse.dy * 0.0009, -0.05, 0.05), 9, dt);
    let px = this.swayX * 0.5 + Math.cos(p.bob) * 0.012 * p.bobAmp;
    let py = -this.swayY * 0.4 - Math.abs(Math.sin(p.bob)) * 0.014 * p.bobAmp - (1 - this.raise) * 0.36;
    let pz = w.kickT * 0.09;
    let rx = -(1 - this.raise) * 0.7 + w.kickT * 0.22 - this.swayY * 0.6;
    let ry = this.swayX * 0.9;
    let rz = 0;
    if (w.swing >= 0) {
      const s = w.swing;
      if (s < 0.35) rx += (s / 0.35) * 0.75;
      else if (s < 0.62) rx += 0.75 - ((s - 0.35) / 0.27) * 1.75;
      else rx += -1.0 * (1 - (s - 0.62) / 0.38);
      pz -= Math.sin(Math.min(1, s * 1.6) * Math.PI) * 0.14;
      px -= Math.sin(s * Math.PI) * 0.06;
    }
    if (w.id === 'drills' && inp.mouse.down[0] && w.over <= 0) {
      rx += (Math.random() - 0.5) * 0.05;
      rz += (Math.random() - 0.5) * 0.05;
    }
    if (w.id === 'minigun') {
      rz += (1 - w.spin) * 0.25;
      py -= 0.02;
      if (w.spinMesh) w.spinMesh.rotation.z += w.spin * 34 * dt;
    }
    if (p.carry) py -= 0.5;
    g.position.set(px, py, pz);
    g.rotation.set(rx, ry, rz);
    this.root.visible = !p.dead && !G.mission.inPod && !G.mission.over;
  }

  // HUD 所需信息
  hud() {
    const w = this.current;
    const def = w.def;
    let main = '';
    let sub = '';
    if (def.kind === 'melee') {
      main = '∞';
    } else if (def.ammo === -1) {
      main = '∞';
    } else if (def.mag) {
      main = `${Math.max(0, Math.ceil(w.mag))} / ${Math.max(0, Math.ceil(w.ammo))}`;
      if (w.reloadT > 0) sub = '换弹中…';
    } else if (def.ammo) {
      main = `${Math.max(0, Math.ceil(w.ammo))}`;
    } else {
      main = '—';
    }
    if (w.id === 'drills') sub = w.over > 0 ? '过热' : `热量 ${Math.round((w.heat / (def.heat * (1 + 0.25 * this.tier('drill')))) * 100)}%`;
    if (w.id === 'grapple') sub = this.G.player.grappleCd > 0 ? `冷却 ${this.G.player.grappleCd.toFixed(1)}s` : '就绪';
    if (w.id === 'shieldgen') sub = w.shieldCd > 0 ? `冷却 ${w.shieldCd.toFixed(0)}s` : '就绪';
    if (w.id === 'sentry') sub = `已部署 ${this.sentries.length}/${1 + this.tier('turret2')}`;
    if (w.id === 'zipline') sub = `滑索 ${this.ziplines.length}`;
    if (w.id === 'satchel') sub = this.satchels.length ? `已安放 ${this.satchels.length} · 右键引爆` : '';
    return { name: def.name, icon: def.icon, main, sub, reloading: w.reloadT > 0, reloadFrac: w.reloadT > 0 ? 1 - w.reloadT / def.reload : 0 };
  }

  dispose() {
    const G = this.G;
    G.camera.remove(this.root);
    for (const p of this.projectiles) G.scene.remove(p.mesh);
    for (let i = this.flares.length - 1; i >= 0; i--) this.removeFlare(i);
    for (let i = this.zones.length - 1; i >= 0; i--) this.removeZone(i);
    for (const s of this.sentries) G.scene.remove(s.base, s.head);
    for (let i = this.ziplines.length - 1; i >= 0; i--) this.removeZipline(i);
    if (this.pendingAnchor) G.scene.remove(this.pendingAnchor.mesh);
    for (const s of this.satchels) {
      /* 粘住的炸药包随投射物一起移除 */
    }
    const k = G.fx.sources.indexOf(this.flameSrc);
    if (k >= 0) G.fx.sources.splice(k, 1);
    G.audio.stopLoop('wloop');
    this.projectiles.length = 0;
  }
}

function p_kick(G, v) {
  G.player.kick += v;
}
