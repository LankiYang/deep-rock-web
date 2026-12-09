// BOSCO（APD-B317）单人多用途无人机：自动护航点射 / 激光标记采矿 / 火箭集火 / 高亮照明 / 倒地救援 / 敬礼回应
import * as THREE from 'three';
import { buildBosco } from './models.js';
import { MAT, MAT_INFO } from './materials.js';
import { clamp, damp, angleDiff } from './util.js';

const _d = new THREE.Vector3();
const _g = { x: 0, y: 0, z: 0 };
const pGrabFocus = (G, e) => !!(G.player && G.player.grabbedBy === e);

export class Bosco {
  constructor(G, upgrades = {}) {
    this.G = G;
    this.dmgTier = upgrades.bosco_dmg || 0;
    this.mineTier = upgrades.bosco_mine || 0;
    this.revives = 2 + (upgrades.bosco_revive || 0);
    this.maxRevives = this.revives;

    const md = buildBosco();
    this.group = new THREE.Group();
    this.body = new THREE.Mesh(md.body, G.propMat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.rotorL = new THREE.Mesh(md.rotorL, G.propMat);
    this.rotorR = new THREE.Mesh(md.rotorR, G.propMat);
    this.rotorL.position.set(-0.48, 0.2, 0);
    this.rotorR.position.set(0.48, 0.2, 0);
    this.group.add(this.body, this.rotorL, this.rotorR);
    this.group.scale.setScalar(0.88);
    G.scene.add(this.group);

    const sp = G.player.pos;
    this.pos = new THREE.Vector3(sp.x + 1.8, sp.y + 2.3, sp.z - 1.5);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.t = 0;

    this.mode = 'follow'; // follow | mine | attack | light | revive | salute
    this.order = null;
    this.orderT = 0;
    this.target = null;
    this.scanT = 0;
    this.fireCd = 0;
    this.mineAcc = 0;
    this.rocketCd = 0;
    this.saluteT = 0;
    this.reviveT = 0;
    this.gunSide = 1;

    this.lightSrc = {
      x: this.pos.x, y: this.pos.y, z: this.pos.z,
      color: new THREE.Color(0xc2ebff),
      intensity: 26 + this.mineTier * 8,
      dist: 15 + this.mineTier * 3,
      on: true,
      priority: -40,
      haloSize: 2.2,
      haloAlpha: 0.22,
    };
    G.fx.sources.push(this.lightSrc);
  }

  get statusText() {
    if (this.mode === 'mine') return '采矿中';
    if (this.mode === 'attack') return '集火中';
    if (this.mode === 'light') return '照明中';
    if (this.mode === 'revive') return '救援中';
    if (this.mode === 'salute') return '岩神启动！';
    return '护航';
  }

  command(info) {
    if (this.mode === 'revive') return;
    const G = this.G;
    if (info.kind === 'enemy' && info.enemy && !info.enemy.dead) {
      this.mode = 'attack';
      this.target = info.enemy;
      this.order = { x: info.x, y: info.y, z: info.z };
      this.orderT = 18;
      // 若火箭就绪，立刻齐射一枚微型高爆火箭！
      if (this.rocketCd <= 0) {
        this.rocketCd = 11;
        this.fireRocket(info.enemy);
      }
      G.audio.play('boscoChirp', { pos: this.pos, pitch: 1.15, vol: 0.85 });
      G.hud.toast(`岩蜂 X-17：集火 ${info.enemy.name}`);
    } else if (info.kind === 'mine') {
      this.mode = 'mine';
      this.order = { x: info.x, y: info.y, z: info.z, nx: info.nx || 0, ny: info.ny || 1, nz: info.nz || 0, mat: info.mat, ticks: 0 };
      this.orderT = 16;
      this.mineAcc = 0;
      G.audio.play('boscoChirp', { pos: this.pos, pitch: 1.0, vol: 0.85 });
      const label = info.label || (MAT_INFO[info.mat]?.name ?? '矿脉');
      G.hud.toast(`岩蜂 X-17：前往开采 ${label}`);
    } else if (info.kind === 'light') {
      this.mode = 'light';
      this.order = { x: info.x + (info.nx || 0) * 1.8, y: info.y + (info.ny || 0) * 1.8, z: info.z + (info.nz || 0) * 1.8 };
      this.orderT = 20;
      G.audio.play('boscoChirp', { pos: this.pos, pitch: 0.92, vol: 0.8 });
      G.hud.toast('岩蜂 X-17：高能照明');
    } else {
      this.recall(true);
    }
  }

  recall(silent = false) {
    if (this.mode === 'revive') return;
    this.mode = 'follow';
    this.order = null;
    this.target = null;
    if (!silent) {
      this.G.audio.play('boscoChirp', { pos: this.pos, pitch: 1.25, vol: 0.7 });
    }
  }

  salute() {
    if (this.mode === 'revive') return;
    this.saluteT = 1.05;
    this.G.audio.play('boscoChirp', { pos: this.pos, pitch: 1.38, vol: 0.9 });
    this.G.fx.burst(this.pos.x, this.pos.y + 0.4, this.pos.z, 8, 0x62f0ff, { speed: 2.8, life: 0.4, size: 0.2, grav: -1, sharp: true });
  }

  startRevive() {
    if (this.revives <= 0 || this.mode === 'revive') return false;
    this.revives--;
    this.mode = 'revive';
    this.reviveT = 2.15;
    this.order = null;
    this.G.mission.radio('revive');
    this.G.audio.play('boscoChirp', { pos: this.pos, pitch: 0.8, vol: 1 });
    return true;
  }

  fireRocket(enemy) {
    const G = this.G;
    const tx = enemy.pos.x, ty = enemy.pos.y + (enemy.def.flying ? 0 : enemy.height * 0.5), tz = enemy.pos.z;
    _d.set(tx - this.pos.x, ty - this.pos.y, tz - this.pos.z).normalize();
    const dmg = 95 * (1 + 0.35 * this.dmgTier);
    G.weapons.spawnProjectile('rocket', this.pos.clone().addScaledVector(_d, 0.55), _d.clone().multiplyScalar(34), {
      gravity: 0, life: 3, radius: 0.2,
      trail: { color: 0x62f0ff, size: 0.18, life: 0.25 },
      onHit: (pr, h) => {
        G.weapons.explode(h.x, h.y, h.z, 3.8, dmg, { hurtPlayer: false, digR: 0, color: 0x62f0ff });
        G.enemies.forEachInRadius(h.x, h.y, h.z, 4.0, (e) => e.addFreeze(0.55));
      },
    });
    G.audio.play('launcher', { pos: this.pos, vol: 0.7, pitch: 1.45 });
  }

  _flyToward(gx, gy, gz, maxSp, dt) {
    const w = this.G.world;
    const dx = gx - this.pos.x, dy = gy - this.pos.y, dz = gz - this.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    let tx = 0, ty = 0, tz = 0;
    if (dist > 0.25) {
      const sp = Math.min(maxSp, dist * 3.2);
      tx = (dx / dist) * sp;
      ty = (dy / dist) * sp;
      tz = (dz / dist) * sp;
    }
    // 若距离太远允许穿岩瞬移抄近路，避免无人机掉队卡死
    if (dist < 28 && w) {
      const s = w.sample(this.pos.x, this.pos.y, this.pos.z);
      if (s > -0.55) {
        w.grad(this.pos.x, this.pos.y, this.pos.z, _g);
        const l = Math.hypot(_g.x, _g.y, _g.z) || 1;
        const push = (s + 0.55) * 14;
        tx -= (_g.x / l) * push;
        ty -= (_g.y / l) * push;
        tz -= (_g.z / l) * push;
      }
    }
    this.vel.x = damp(this.vel.x, tx, 5.5, dt);
    this.vel.y = damp(this.vel.y, ty, 5.5, dt);
    this.vel.z = damp(this.vel.z, tz, 5.5, dt);
    this.pos.addScaledVector(this.vel, dt);
    return dist;
  }

  _autoShoot(dt, focus = null) {
    const G = this.G;
    const w = G.world;
    this.scanT -= dt;
    if (focus && !focus.dead && focus.state !== 'burrow') {
      this.target = focus;
    } else if (this.scanT <= 0) {
      this.scanT = 0.28;
      this.target = G.enemies.nearestWithLos(this.pos.x, this.pos.y, this.pos.z, 22, w);
    }
    const e = this.target;
    if (!e || e.dead || e.state === 'burrow') return false;
    const ty = G.enemies.centerY(e);
    const dx = e.pos.x - this.pos.x, dy = ty - this.pos.y, dz = e.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    if (dist > 26 || (!focus && !w.los(this.pos.x, this.pos.y, this.pos.z, e.pos.x, ty, e.pos.z))) {
      if (!focus) this.target = null;
      return false;
    }
    this.yaw += angleDiff(this.yaw, Math.atan2(dx, dz)) * Math.min(1, 10 * dt);
    this.pitch = damp(this.pitch, clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.9, 0.9), 9, dt);
    if (this.fireCd <= 0) {
      const rescue = pGrabFocus(G, e);
      this.fireCd = rescue ? 0.12 : 0.22;
      this.gunSide *= -1;
      const sx = this.pos.x + Math.cos(this.yaw) * 0.22 * this.gunSide;
      const sy = this.pos.y - 0.18;
      const sz = this.pos.z - Math.sin(this.yaw) * 0.22 * this.gunSide;
      const dmg = (rescue ? 26 : focus ? 8.5 : 6.2) * (1 + 0.35 * this.dmgTier);
      const res = e.damage(dmg, { type: 'bullet', weak: rescue, silent: true, x: e.pos.x, y: ty, z: e.pos.z, dx: dx / dist, dy: dy / dist, dz: dz / dist });
      G.fx.tracer(sx, sy, sz, e.pos.x, ty, e.pos.z, 0x62f0ff, 0.026, 0.055);
      G.fx.burst(e.pos.x, ty, e.pos.z, 2, e.ichor, { speed: 2.5, life: 0.25, size: 0.16, grav: 5 });
      G.audio.play('boscoShot', { pos: this.pos, vol: 0.42 });
      if (res && res.killed) {
        G.hud.hitMarker(false, true);
        this.target = null;
      }
    }
    return true;
  }

  update(dt) {
    const G = this.G;
    const p = G.player;
    const w = G.world;
    if (!p || !w || G.mission.state === 'launch') {
      this.group.visible = false;
      this.lightSrc.on = false;
      return;
    }
    this.group.visible = true;
    this.lightSrc.on = true;
    this.t += dt;
    if (this.fireCd > 0) this.fireCd -= dt;
    if (this.rocketCd > 0) this.rocketCd -= dt;

    // 旋翼旋转
    this.rotorL.rotation.y += dt * 36;
    this.rotorR.rotation.y -= dt * 36;

    // 敬礼欢呼动画
    if (this.saluteT > 0) {
      this.saluteT -= dt;
      const side = Math.cos(p.yaw) * 1.4, sideZ = -Math.sin(p.yaw) * 1.4;
      const fwdX = -Math.sin(p.yaw) * 2.2, fwdZ = -Math.cos(p.yaw) * 2.2;
      this._flyToward(p.pos.x + fwdX + side * 0.5, p.pos.y + 1.85 + Math.sin(this.saluteT * 12) * 0.22, p.pos.z + fwdZ + sideZ * 0.5, 14, dt);
      this.yaw += dt * 13;
      this.pitch = -0.2;
      this._syncVisual(42, 18);
      return;
    }

    // 倒地救援流程
    if (this.mode === 'revive') {
      this._flyToward(p.pos.x, p.pos.y + 1.85, p.pos.z, 20, dt);
      this.yaw += dt * 5;
      this.pitch = 0.65;
      this.reviveT -= dt;
      // 持续救援激光束
      G.fx.tracer(this.pos.x, this.pos.y - 0.2, this.pos.z, p.pos.x, p.pos.y + 0.55, p.pos.z, 0x62f0ff, 0.08, 0.06);
      if (Math.random() < dt * 28) {
        G.fx.p(p.pos.x + (Math.random() - 0.5) * 0.9, p.pos.y + 0.3, p.pos.z + (Math.random() - 0.5) * 0.9, 0, 2.2, 0, 0.4, 0.18, 0.04, 0x7dffb0, 1, -1, 1, true, true);
      }
      if (this.reviveT <= 0) {
        // EMP 震退周围异虫并复活玩家！
        G.enemies.forEachInRadius(p.pos.x, p.pos.y + 0.8, p.pos.z, 8.5, (e) => {
          const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
          const l = Math.hypot(dx, dz) || 1;
          e.damage(65, { type: 'electric', dx: dx / l, dy: 0.2, dz: dz / l, knock: 14 });
          e.slowT = 2.0;
          e.slowMul = 0.35;
        });
        G.fx.ring(p.pos.x, p.pos.y + 0.3, p.pos.z, 0x62f0ff, 0.5, 9.5, 0.55);
        G.fx.flash(p.pos.x, p.pos.y + 1.2, p.pos.z, 0x62f0ff, 120, 18, 0.35);
        G.audio.play('boscoRevive', { vol: 1 });
        p.finishRevive();
        this.mode = 'follow';
      }
      this._syncVisual(58, 18);
      return;
    }

    // 最高优先级：玩家被洞顶捕食触手抓住时立刻升空紧急火力营救！
    if (p.grabbedBy && !p.grabbedBy.dead) {
      const lc = p.grabbedBy;
      this.mode = 'attack';
      this.target = lc;
      this._flyToward(lc.pos.x + Math.cos(this.t * 2.5) * 3.0, lc.pos.y - 1.4, lc.pos.z + Math.sin(this.t * 2.5) * 3.0, 22, dt);
      if (this.rocketCd <= 0) {
        this.rocketCd = 11;
        this.fireRocket(lc);
      }
      this._autoShoot(dt, lc);
      this._syncVisual(54, 18);
      return;
    }

    let bright = 26 + this.mineTier * 8;
    let lDist = 15 + this.mineTier * 3;

    if (this.mode === 'mine' && this.order) {
      const o = this.order;
      this.orderT -= dt;
      const hx = o.x + o.nx * 2.1, hy = o.y + o.ny * 1.4 + 0.5, hz = o.z + o.nz * 2.1;
      const d = this._flyToward(hx, hy, hz, 16, dt);
      const dx = o.x - this.pos.x, dy = o.y - this.pos.y, dz = o.z - this.pos.z;
      this.yaw += angleDiff(this.yaw, Math.atan2(dx, dz)) * Math.min(1, 10 * dt);
      this.pitch = damp(this.pitch, clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1), 10, dt);
      if (d < 4.5) {
        const rate = 0.36 / (1 + 0.45 * this.mineTier);
        this.mineAcc += dt;
        // 持续青色采矿激光
        G.fx.tracer(this.pos.x, this.pos.y, this.pos.z, o.x, o.y, o.z, 0x42f0ff, 0.055, 0.06);
        if (Math.random() < dt * 24) {
          G.fx.p(o.x, o.y, o.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.28, 0.16, 0.03, 0x9ef4ff, 1, 6, 1, true, true);
        }
        if (this.mineAcc >= rate) {
          this.mineAcc = 0;
          o.ticks++;
          const res = w.digSphere(o.x, o.y, o.z, 1.35 + o.ticks * 0.08, 2);
          G.mission.onDig(res, o.x, o.y, o.z, false);
          G.audio.play('boscoLaser', { pos: o, vol: 0.65 });
          G.fx.debris(o.x + o.nx * 0.2, o.y + o.ny * 0.2, o.z + o.nz * 0.2, 3, w.biome.rockB, 3.5, 0.7);
          let gotOre = 0;
          for (const k in res) {
            const id = Number(k);
            if (id !== MAT.AIR && id !== MAT.ROCK && id !== MAT.HARD && id !== MAT.BEDROCK && id !== MAT.DIRT) gotOre += res[k];
          }
          // 挖完附近矿脉自动寻找邻近同种体素，否则返回护航
          if (o.ticks >= 8 || (o.ticks >= 3 && gotOre === 0)) {
            this.mode = 'follow';
            this.order = null;
            G.audio.play('boscoChirp', { pos: this.pos, pitch: 1.25, vol: 0.65 });
          } else {
            o.x -= o.nx * 0.28;
            o.y -= o.ny * 0.28;
            o.z -= o.nz * 0.28;
          }
        }
      }
      if (this.orderT <= 0) this.mode = 'follow';
    } else if (this.mode === 'attack' && this.target && !this.target.dead) {
      this.orderT -= dt;
      const e = this.target;
      const a = this.t * 1.1;
      this._flyToward(e.pos.x + Math.cos(a) * 5.2, e.pos.y + e.height + 2.4, e.pos.z + Math.sin(a) * 5.2, 16, dt);
      this._autoShoot(dt, e);
      if (this.orderT <= 0) this.mode = 'follow';
    } else if (this.mode === 'light' && this.order) {
      this.orderT -= dt;
      this._flyToward(this.order.x, this.order.y, this.order.z, 17, dt);
      bright = 64 + this.mineTier * 14;
      lDist = 24 + this.mineTier * 4;
      this._autoShoot(dt, null);
      if (this.orderT <= 0) this.mode = 'follow';
    } else {
      this.mode = 'follow';
      // 柔和跟随在玩家左后上方，绝不遮挡准星
      const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      const gx = p.pos.x - rx * 2.1 - fx * 1.2 + Math.cos(this.t * 0.9) * 0.45;
      const gy = p.pos.y + 2.35 + Math.sin(this.t * 2.1) * 0.2;
      const gz = p.pos.z - rz * 2.1 - fz * 1.2 + Math.sin(this.t * 0.9) * 0.45;
      this._flyToward(gx, gy, gz, 14.5, dt);
      const shooting = this._autoShoot(dt, null);
      if (!shooting) {
        const wantYaw = Math.atan2(fx, fz);
        this.yaw += angleDiff(this.yaw, wantYaw) * Math.min(1, 4.5 * dt);
        this.pitch = damp(this.pitch, 0.12, 4, dt);
      }
    }

    this._syncVisual(bright, lDist);
  }

  _syncVisual(bright, lDist) {
    this.group.position.copy(this.pos);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = this.pitch;
    this.group.rotation.z = clamp(-this.vel.x * 0.025 * Math.cos(this.yaw) - this.vel.z * 0.025 * Math.sin(this.yaw), -0.25, 0.25);
    this.lightSrc.x = this.pos.x + Math.sin(this.yaw) * 0.5;
    this.lightSrc.y = this.pos.y;
    this.lightSrc.z = this.pos.z + Math.cos(this.yaw) * 0.5;
    this.lightSrc.intensity = bright;
    this.lightSrc.dist = lDist;
  }

  dispose() {
    this.G.scene.remove(this.group);
    const k = this.G.fx.sources.indexOf(this.lightSrc);
    if (k >= 0) this.G.fx.sources.splice(k, 1);
  }
}
