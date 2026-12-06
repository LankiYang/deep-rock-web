// 玩家：第一人称移动 / 碰撞 / 生命护盾 / 抓钩与滑索状态
import * as THREE from 'three';
import { CLASSES } from './data.js';
import { clamp, damp } from './util.js';

const R = 0.4;
const LOWER = 0.4;
const UPPER = 1.1;
export const EYE = 1.28;
const GRAV = 21;
const JUMP = 6.9;
const _g = new THREE.Vector3();

export class Player {
  constructor(G, clsId, stats) {
    this.G = G;
    this.cls = CLASSES[clsId];
    this.clsId = clsId;
    this.stats = stats;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.maxHp = this.cls.hp + stats.maxHp;
    this.hp = this.maxHp;
    this.maxShield = this.cls.shield + stats.maxShield;
    this.shield = this.maxShield;
    this.shieldTimer = 0;
    this.onGround = false;
    this.dead = false;
    this.carry = null;
    this.grenades = 0;
    this.flares = 0;
    this.backpack = { morkite: 0, gold: 0, croppa: 0, enor: 0, jadiz: 0, magnite: 0, bitter: 0 };
    this.grapple = null;
    this.grappleCd = 0;
    this.zip = null;
    this.bob = 0;
    this.bobAmp = 0;
    this.stepAcc = 0;
    this.stuckT = 0;
    this.safe = new THREE.Vector3();
    this.safeT = 0;
    this.speedMul = 1;
    this.slow = 1;
    this.lampOn = true;
    this.lastHurt = -99;
    this.kick = 0;
    this.roll = 0;
    this.airTime = 0;
    this.regenDisabled = false;
  }

  eye(out) {
    return out.set(this.pos.x, this.pos.y + EYE, this.pos.z);
  }

  chest(out) {
    return out.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
  }

  forward(out) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  damage(amount, from = null, type = 'melee') {
    if (this.dead || this.G.mission.invuln) return;
    if (this.G.mission.inPod) return;
    const G = this.G;
    let dmg = amount;
    if (G.mission.inShield) dmg *= 0.5;
    this.lastHurt = G.time;
    this.shieldTimer = this.stats.shieldDelay;
    if (this.shield > 0) {
      const ab = Math.min(this.shield, dmg);
      this.shield -= ab;
      dmg -= ab;
      if (this.shield <= 0) G.audio.play('shieldBreak');
      else G.audio.play('hit', { vol: 0.5 });
    }
    if (dmg > 0) {
      this.hp -= dmg;
      G.audio.play('hurt', { vol: 0.9 });
      G.fx.addShake(0.25 + dmg * 0.01);
    }
    G.hud.hurt(dmg > 0);
    if (from) {
      const ang = Math.atan2(-(from.x - this.pos.x), -(from.z - this.pos.z));
      G.hud.damageFrom(ang - this.yaw);
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      G.mission.fail('death');
    }
  }

  heal(v) {
    this.hp = Math.min(this.maxHp, this.hp + v);
  }

  update(dt) {
    const G = this.G;
    const inp = G.input;
    const w = G.world;
    if (this.dead) {
      // 倒地：视角下沉
      this.vel.x *= 0.9;
      this.vel.z *= 0.9;
      this.vel.y -= GRAV * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.collide();
      this.roll = damp(this.roll, 0.5, 4, dt);
      this.applyCamera(dt);
      return;
    }
    // ---- 视角 ----
    if (inp.locked || inp.fake) {
      const s = 0.0022 * G.settings.sens;
      this.yaw -= inp.mouse.dx * s;
      this.pitch -= inp.mouse.dy * s * (G.settings.invertY ? -1 : 1);
      this.pitch = clamp(this.pitch, -1.5, 1.5);
    }
    this.kick = damp(this.kick, 0, 9, dt);

    // ---- 抓钩 / 滑索 ----
    if (this.grappleCd > 0) this.grappleCd -= dt;
    if (this.grapple) {
      this.updateGrapple(dt);
    } else if (this.zip) {
      this.updateZip(dt);
    } else {
      // ---- 常规移动 ----
      let fx = (inp.down('KeyD') ? 1 : 0) - (inp.down('KeyA') ? 1 : 0);
      let fz = (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      let wx = -sin * fz + cos * fx;
      let wz = -cos * fz - sin * fx;
      const wl = Math.hypot(wx, wz);
      if (wl > 0) {
        wx /= wl;
        wz /= wl;
      }
      const sprint = inp.down('ShiftLeft') && fz > 0 && !this.carry;
      let speed = this.cls.speed * (sprint ? 1.38 : 1) * this.speedMul * this.slow;
      if (this.carry) speed *= 0.82;
      if (this.onGround) {
        const acc = 62;
        const tx = wx * speed, tz = wz * speed;
        const dx = tx - this.vel.x, dz = tz - this.vel.z;
        const dl = Math.hypot(dx, dz);
        const stepv = acc * dt;
        if (dl <= stepv) {
          this.vel.x = tx;
          this.vel.z = tz;
        } else {
          this.vel.x += (dx / dl) * stepv;
          this.vel.z += (dz / dl) * stepv;
        }
        this.airTime = 0;
      } else {
        this.airTime += dt;
        const cur = Math.hypot(this.vel.x, this.vel.z);
        const cap = Math.max(speed, cur);
        this.vel.x += wx * 22 * dt;
        this.vel.z += wz * 22 * dt;
        const n = Math.hypot(this.vel.x, this.vel.z);
        if (n > cap) {
          this.vel.x *= cap / n;
          this.vel.z *= cap / n;
        }
      }
      if (inp.hit('Space') && (this.onGround || this.airTime < 0.13) && this.vel.y <= 0.5) {
        this.vel.y = JUMP;
        this.onGround = false;
        this.airTime = 1;
        G.audio.play('jump', { vol: 0.6 });
      }
      this.vel.y -= GRAV * dt;
      if (this.vel.y < -45) this.vel.y = -45;
      const wasGround = this.onGround;
      const vyBefore = this.vel.y;
      this.move(dt);
      // 下坡贴地
      if (!this.onGround && wasGround && this.vel.y <= 0.5) {
        const gy = w.groundBelow(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.8);
        if (gy !== null && this.pos.y - gy < 0.42) {
          this.pos.y = gy;
          this.vel.y = 0;
          this.onGround = true;
        }
      }
      if (this.onGround && !wasGround) {
        if (vyBefore < -15) {
          this.damage((-vyBefore - 15) * 9, null, 'fall');
          G.audio.play('land', { vol: 1 });
          G.fx.addShake(0.3);
        } else if (vyBefore < -5) {
          G.audio.play('land', { vol: 0.5 });
        }
      }
      // 脚步声与镜头晃动
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (this.onGround && hs > 1.2) {
        this.stepAcc += hs * dt;
        this.bob += hs * dt * 1.55;
        if (this.stepAcc > 2.3) {
          this.stepAcc = 0;
          G.audio.play('step', { vol: 0.5 });
        }
      }
      this.bobAmp = damp(this.bobAmp, this.onGround ? clamp(hs / 6, 0, 1.2) : 0, 8, dt);
      this.roll = damp(this.roll, -fx * 0.018, 8, dt);
    }

    // ---- 护盾回充 ----
    this.shieldTimer -= dt;
    if (this.shieldTimer <= 0 && this.shield < this.maxShield) {
      if (!this._wasRegen) G.audio.play('shieldUp', { vol: 0.35 });
      this._wasRegen = true;
      this.shield = Math.min(this.maxShield, this.shield + this.stats.shieldRate * dt);
    } else if (this.shield >= this.maxShield) this._wasRegen = false;

    // ---- 卡住检测 ----
    const inside = w.sample(this.pos.x, this.pos.y + 0.8, this.pos.z) > 0.15;
    if (inside) {
      this.stuckT += dt;
      if (this.stuckT > 0.6) {
        this.pos.copy(this.safe);
        this.vel.set(0, 0, 0);
        this.stuckT = 0;
      }
    } else {
      this.stuckT = 0;
      this.safeT += dt;
      if (this.safeT > 0.5 && this.onGround) {
        this.safeT = 0;
        this.safe.copy(this.pos);
      }
    }
    // 边界
    this.pos.x = clamp(this.pos.x, 1, w.W - 1);
    this.pos.z = clamp(this.pos.z, 1, w.D - 1);
    if (this.pos.y < -5) {
      this.pos.copy(this.safe);
      this.vel.set(0, 0, 0);
    }
    this.applyCamera(dt);
  }

  move(dt) {
    const sp = this.vel.length();
    const steps = Math.max(1, Math.ceil((sp * dt) / 0.22));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(this.vel, sdt);
      this.collide();
    }
  }

  collide() {
    const w = this.G.world;
    this.onGround = false;
    for (let iter = 0; iter < 4; iter++) {
      let any = false;
      for (let s = 0; s < 2; s++) {
        const cy = this.pos.y + (s === 0 ? LOWER : UPPER);
        const d = w.sample(this.pos.x, cy, this.pos.z);
        const pen = d + R;
        if (pen <= 0) continue;
        w.grad(this.pos.x, cy, this.pos.z, _g);
        const len = Math.hypot(_g.x, _g.y, _g.z);
        if (len < 1e-5) {
          this.pos.y += 0.05;
          continue;
        }
        const nx = _g.x / len, ny = _g.y / len, nz = _g.z / len;
        const slope = len / 0.9;
        const push = Math.min(0.6, pen / Math.max(slope, 0.4));
        this.pos.x -= nx * push;
        this.pos.y -= ny * push;
        this.pos.z -= nz * push;
        const vn = this.vel.x * nx + this.vel.y * ny + this.vel.z * nz;
        if (vn > 0) {
          this.vel.x -= nx * vn;
          this.vel.y -= ny * vn;
          this.vel.z -= nz * vn;
        }
        if (s === 0 && ny < -0.5) this.onGround = true;
        any = true;
      }
      if (!any) break;
    }
  }

  startGrapple(x, y, z) {
    this.grapple = { x, y, z, t: 0, blocked: 0 };
    this.G.audio.play('grapple');
  }

  updateGrapple(dt) {
    const G = this.G;
    const gp = this.grapple;
    const w = G.world;
    const dx = gp.x - this.pos.x, dy = gp.y - (this.pos.y + 0.9), dz = gp.z - this.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    gp.t += dt;
    if (dist < 1.9 || gp.t > 2.6) {
      this.endGrapple();
      return;
    }
    const sp = 27;
    this.vel.set((dx / dist) * sp, (dy / dist) * sp, (dz / dist) * sp);
    const bx = this.pos.x, by = this.pos.y, bz = this.pos.z;
    this.move(dt);
    const moved = Math.hypot(this.pos.x - bx, this.pos.y - by, this.pos.z - bz);
    if (moved < sp * dt * 0.35) gp.blocked += dt;
    else gp.blocked = 0;
    // 绳索
    const e = this.eye(_g);
    G.fx.tracer(e.x - 0.2, e.y - 0.25, e.z, gp.x, gp.y, gp.z, 0xffe9a0, 0.03, 0.04);
    if (gp.blocked > 0.3) this.endGrapple();
    this.bobAmp = 0;
  }

  endGrapple() {
    this.grapple = null;
    this.vel.multiplyScalar(0.42);
    if (this.vel.y < 3.2) this.vel.y = 3.2;
    this.airTime = 1;
  }

  updateZip(dt) {
    const z = this.zip;
    const line = z.line;
    z.s += z.dir * 15 * dt;
    const len = line.len;
    if (z.s <= 0.4 || z.s >= len - 0.4) {
      const d = line.dir;
      this.vel.set(d.x * z.dir * 6, 2, d.z * z.dir * 6);
      this.zip = null;
      this.airTime = 1;
      return;
    }
    const t = z.s / len;
    this.pos.set(line.ax + (line.bx - line.ax) * t, line.ay + (line.by - line.ay) * t - 1.5, line.az + (line.bz - line.az) * t);
    this.vel.set(0, 0, 0);
    if (Math.random() < dt * 14) {
      const e = this.pos;
      G_audio(this.G, e.x, e.y + 1.6, e.z);
    }
  }

  applyCamera(dt) {
    const G = this.G;
    const cam = G.camera;
    const bobY = Math.sin(this.bob * 2) * 0.035 * this.bobAmp;
    const bobX = Math.cos(this.bob) * 0.02 * this.bobAmp;
    const sh = G.fx.shake;
    const sx = sh > 0 ? (Math.random() - 0.5) * sh * 0.09 : 0;
    const sy = sh > 0 ? (Math.random() - 0.5) * sh * 0.09 : 0;
    let ey = EYE + bobY;
    if (this.dead) ey = 0.45;
    cam.position.set(this.pos.x + bobX, this.pos.y + ey + sy, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw + sx;
    cam.rotation.x = clamp(this.pitch + this.kick + sy, -1.55, 1.55);
    cam.rotation.z = this.roll + sx * 0.5;
  }
}

function G_audio(G, x, y, z) {
  G.audio.play('zip', { vol: 0.35 });
  G.fx.p(x, y, z, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, 0.25, 0.12, 0.02, 0xffe066, 1, 3, 1);
}
