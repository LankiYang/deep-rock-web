// 玩家：第一人称移动 / 蹲下 / 岩沿攀爬 / 碰撞（地形 + 舱体圆柱） / 生命护盾 / 倒地救援 / 抓钩与滑索
import * as THREE from 'three';
import { CLASSES } from './data.js';
import { clamp, damp } from './util.js';

const R = 0.4;
const LOWER = 0.4;
const UPPER_STAND = 1.1;
const UPPER_CROUCH = 0.72;
export const EYE = 1.28;
const EYE_CROUCH = 0.8;
const BASE_GRAV = 21;
const JUMP = 7.05;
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
    this.maxHp = Math.round((this.cls.hp + stats.maxHp) * (stats.hpMul || 1));
    this.hp = this.maxHp;
    this.maxShield = this.cls.shield + stats.maxShield;
    this.shield = this.maxShield;
    this.shieldTimer = 0;
    this.onGround = false;
    this.crouching = false;
    this.eyeH = EYE;
    this.dead = false;
    this.downed = false;
    this.graceT = 0;
    this.carry = null;
    this.grenades = 0;
    this.flares = 0;
    this.flareCharge = 0;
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
    this.slowT = 0;
    this.webT = 0;
    this.ads = 0;
    this.sprinting = false;
    this.lampOn = true;
    this.lastHurt = -99;
    this._hitBurstT = 0;
    this.lowHpWarned = false;
    this.kick = 0;
    this.roll = 0;
    this.airTime = 0;
    this.jumpBuf = 0;
    this.mantleCd = 0;
    this.fovOffset = 0;
    this.regenDisabled = false;
    this.grabbedBy = null;
    this.leechDropGrace = 0;
  }

  eye(out) {
    return out.set(this.pos.x, this.pos.y + this.eyeH, this.pos.z);
  }

  chest(out) {
    return out.set(this.pos.x, this.pos.y + (this.crouching ? 0.55 : 0.9), this.pos.z);
  }

  forward(out) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  applySlow(mul, dur, web = false) {
    this.slow = Math.min(this.slow, mul);
    this.slowT = Math.max(this.slowT, dur);
    if (web) this.webT = Math.max(this.webT, dur);
  }

  damage(amount, from = null, type = 'melee') {
    if (this.dead || this.downed || this.G.mission.invuln || this.graceT > 0) return;
    if (this.G.mission.inPod) return;
    const G = this.G;
    let dmg = amount;
    if (type === 'fall') {
      if (this.leechDropGrace > 0) return;
      dmg *= this.stats.fallMul || 1;
      // 冰封岩层深坑厚积雪缓冲垫：大幅减免高处跃下伤害
      if (G.world && G.world.biome && G.world.biome.id === 'glacial' && G.gen && G.gen.snowZones && G.gen.snowZones.length) {
        const inSnow = G.gen.snowZones.some((sz) => Math.hypot(this.pos.x - sz.x, this.pos.z - sz.z) <= sz.r + 1.5 && Math.abs(this.pos.y - sz.y) <= 3.2);
        if (inSnow) {
          dmg *= 0.4;
          if (amount > 12) G.hud.toast('厚积雪缓冲了坠落冲击！');
        }
      }
    }
    if (G.mission.inShield && type !== 'test') dmg *= 0.4;
    // 防同帧多虫叠伤秒杀保护（0.14s 极短受击窗口内后续贴身叠伤按 45% 折算，保留被围杀的致命压力但不出现莫名瞬间蒸发）
    if (type !== 'test' && type !== 'fall' && type !== 'explosive') {
      if (this._hitBurstT > 0) dmg *= 0.45;
      this._hitBurstT = 0.14;
    }
    if (dmg <= 0.1) return;
    this.lastHurt = G.time;
    this.shieldTimer = this.stats.shieldDelay;
    if (this.shield > 0 && type !== 'fall') {
      const ab = Math.min(this.shield, dmg);
      this.shield -= ab;
      dmg -= ab;
      if (this.shield <= 0) {
        G.audio.play('shieldBreak');
        G.hud.shieldFlash();
      } else {
        G.audio.play('hit', { vol: 0.45 });
      }
    }
    if (dmg > 0) {
      this.hp -= dmg;
      G.audio.play('hurt', { vol: 0.9 });
      G.fx.addShake(0.22 + dmg * 0.009);
      if (this.hp > 0 && this.hp / this.maxHp < 0.3 && !this.lowHpWarned) {
        this.lowHpWarned = true;
        G.mission.radio('lowHp');
      }
    }
    G.hud.hurt(dmg > 0);
    if (from) {
      const ang = Math.atan2(-(from.x - this.pos.x), -(from.z - this.pos.z));
      G.hud.damageFrom(ang - this.yaw);
    }
    if (this.hp <= 0) {
      this.hp = 0;
      // 博斯科单人救援 或 四人小队队友救援（'test' 类型伤害直接触发失败，保证自动化结算测试不被拦截）
      if (type !== 'test' && G.bosco && G.bosco.startRevive()) {
        this.downed = true;
        this.grapple = null;
        this.zip = null;
        G.mission.dropCarry();
        G.hud.banner('你倒下了', `岩蜂 X-17 正在救援（剩余 ${G.bosco.revives} 次）`);
        return;
      }
      if (type !== 'test' && G.squad && G.squad.hasAliveAlly()) {
        this.downed = true;
        this.grapple = null;
        this.zip = null;
        G.mission.dropCarry();
        G.hud.banner('你倒下了', '矮人小队兄弟正在赶来救援！（不丢下任何矮人）');
        return;
      }
      this.dead = true;
      G.mission.fail('death');
    }
  }

  finishRevive() {
    this.downed = false;
    this.dead = false;
    this.hp = Math.round(this.maxHp * 0.58);
    this.shield = this.maxShield;
    this.graceT = 2.4;
    this.lowHpWarned = false;
    this.roll = 0;
    this.G.hud.toast('已复活！岩神启动！');
  }

  heal(v) {
    this.hp = Math.min(this.maxHp, this.hp + v);
    if (this.hp / this.maxHp >= 0.45) this.lowHpWarned = false;
  }

  update(dt) {
    const G = this.G;
    const inp = G.input;
    const w = G.world;
    const grav = BASE_GRAV * (this.stats.gravMul || 1);

    if (this.graceT > 0) this.graceT -= dt;
    if (this._hitBurstT > 0) this._hitBurstT = Math.max(0, this._hitBurstT - dt);
    if (this.leechDropGrace > 0) this.leechDropGrace -= dt;
    if (this.mantleCd > 0) this.mantleCd -= dt;
    if (this.slowT > 0) {
      this.slowT -= dt;
      if (this.slowT <= 0) this.slow = 1;
    }
    if (this.webT > 0) this.webT = Math.max(0, this.webT - dt);

    if (this.dead || this.downed) {
      this.vel.x *= 0.88;
      this.vel.z *= 0.88;
      this.vel.y -= grav * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.collide();
      this.roll = damp(this.roll, 0.48, 4, dt);
      this.eyeH = damp(this.eyeH, 0.45, 5, dt);
      this.applyCamera(dt);
      return;
    }

    // 被洞顶捕食触手抓起时：缓慢仰视洞顶、禁止常规走动，若无存活队友/岩蜂则可狂按空格强行挣脱！
    if (this.grabbedBy) {
      if (this.grabbedBy.dead) {
        this.grabbedBy = null;
        this.leechDropGrace = 2.0;
      } else {
        this.sprinting = false;
        this.onGround = false;
        this.vel.set(0, 0, 0);
        this.pitch = damp(this.pitch, 1.12, 3.5, dt);
        this.roll = damp(this.roll, Math.sin(G.time * 6) * 0.08, 6, dt);
        const hasRescuer = (G.bosco && G.bosco.mode !== 'revive') || (G.squad && G.squad.hasAliveAlly());
        if (!hasRescuer && (inp.hit('Space') || inp.hit('KeyE') || inp.mouse.pressed[0])) {
          this.grabbedBy.damage(45, { type: 'melee', weak: true });
        }
        this.applyCamera(dt);
        return;
      }
    }

    // ---- 视角 ----
    if (inp.locked || inp.fake) {
      const adsMul = 1 - 0.45 * this.ads;
      const s = 0.0022 * G.settings.sens * adsMul;
      this.yaw -= inp.mouse.dx * s;
      this.pitch -= inp.mouse.dy * s * (G.settings.invertY ? -1 : 1);
      this.pitch = clamp(this.pitch, -1.5, 1.5);
    }
    this.kick = damp(this.kick, 0, 10, dt);

    // ---- 蹲下 ----
    const wantCrouch = inp.down('ControlLeft') || inp.down('ControlRight');
    if (wantCrouch) {
      this.crouching = true;
    } else if (this.crouching) {
      // 头顶有空间才站起
      if (w.sample(this.pos.x, this.pos.y + UPPER_STAND + 0.15, this.pos.z) < -0.15) this.crouching = false;
    }
    this.eyeH = damp(this.eyeH, this.crouching ? EYE_CROUCH : EYE, 14, dt);

    // 跳跃输入缓冲
    if (inp.hit('Space')) this.jumpBuf = 0.14;
    else if (this.jumpBuf > 0) this.jumpBuf -= dt;

    // ---- 抓钩 / 滑索 ----
    if (this.grappleCd > 0) this.grappleCd -= dt;
    if (this.grapple) {
      this.sprinting = false;
      this.updateGrapple(dt);
    } else if (this.zip) {
      this.sprinting = false;
      this.updateZip(dt);
    } else {
      // ---- 常规移动（兼容键鼠与移动端虚拟摇杆连续输入） ----
      const kx = (inp.down('KeyD') ? 1 : 0) - (inp.down('KeyA') ? 1 : 0);
      const kz = (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0);
      const ax = inp.moveAxis ? inp.moveAxis.x : 0;
      const az = inp.moveAxis ? inp.moveAxis.y : 0;
      const fx = Math.abs(kx) > 0.01 ? kx : ax;
      const fz = Math.abs(kz) > 0.01 ? kz : az;
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      let wx = -sin * fz + cos * fx;
      let wz = -cos * fz - sin * fx;
      const wl = Math.hypot(wx, wz);
      const mag = Math.min(1, wl);
      if (wl > 0) {
        wx = (wx / wl) * mag;
        wz = (wz / wl) * mag;
      }
      const autoSprint = az > 0.84;
      const sprint = (inp.down('ShiftLeft') || inp.down('ShiftRight') || autoSprint) && fz > 0.35 && !this.carry && !this.crouching && this.ads < 0.2;
      this.sprinting = sprint;
      let speed = this.cls.speed * (this.stats.speedMul || 1) * (sprint ? 1.38 : 1) * this.speedMul * this.slow;
      if (this.crouching) speed *= 0.56;
      if (this.carry) speed *= 0.82;
      if (this.ads > 0.2) speed *= 0.72;

      if (this.onGround) {
        const acc = 64;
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
        this.vel.x += wx * 24 * dt;
        this.vel.z += wz * 24 * dt;
        const n = Math.hypot(this.vel.x, this.vel.z);
        if (n > cap) {
          this.vel.x *= cap / n;
          this.vel.z *= cap / n;
        }
      }

      // 跳跃（含土狼时间 + 输入缓冲）
      if (this.jumpBuf > 0 && (this.onGround || this.airTime < 0.14) && this.vel.y <= 0.6) {
        const jv = JUMP * (this.stats.gravMul && this.stats.gravMul < 1 ? 1.12 : 1);
        this.vel.y = jv;
        this.onGround = false;
        this.airTime = 1;
        this.jumpBuf = 0;
        G.audio.play('jump', { vol: 0.6 });
      }

      // 标志性矮人自动岩沿攀爬（按住空格或前进贴近齐腰岩阶时轻轻跃上）
      if (!this.onGround && this.mantleCd <= 0 && wl > 0.2 && inp.down('Space') && this.vel.y > -4 && this.vel.y < 3.5) {
        const ax = this.pos.x + wx * 0.72, az = this.pos.z + wz * 0.72;
        if (w.sample(ax, this.pos.y + 0.75, az) > 0.02 && w.sample(ax, this.pos.y + 1.55, az) < -0.25 && w.sample(ax, this.pos.y + 2.2, az) < -0.15) {
          this.vel.y = 6.2;
          this.vel.x += wx * 2.2;
          this.vel.z += wz * 2.2;
          this.mantleCd = 0.45;
          this.kick -= 0.035;
          G.audio.play('step', { vol: 0.75, pitch: 1.25 });
        }
      }

      this.vel.y -= grav * dt;
      if (this.vel.y < -45) this.vel.y = -45;
      const wasGround = this.onGround;
      const vyBefore = this.vel.y;
      this.move(dt);

      // 下坡贴地
      if (!this.onGround && wasGround && this.vel.y <= 0.5) {
        const gy = w.groundBelow(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.8);
        if (gy !== null && this.pos.y - gy < 0.44) {
          this.pos.y = gy;
          this.vel.y = 0;
          this.onGround = true;
        }
      }
      if (this.onGround && !wasGround) {
        // 塑钢平台缓冲坠落伤害（工程师经典机制！）
        const groundMat = w.matAt(this.pos.x, this.pos.y - 0.35, this.pos.z);
        const padFactor = groundMat === 16 ? 0.3 : 1; // MAT.PLATFORM === 16
        if (vyBefore < -14.5) {
          this.damage((-vyBefore - 14.5) * 8.5 * padFactor, null, 'fall');
          G.audio.play('land', { vol: padFactor < 1 ? 0.55 : 1 });
          G.fx.addShake(padFactor < 1 ? 0.1 : 0.3);
        } else if (vyBefore < -5) {
          G.audio.play('land', { vol: 0.45 });
        }
      }

      // 脚步声与镜头晃动
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (this.onGround && hs > 1.2) {
        this.stepAcc += hs * dt;
        this.bob += hs * dt * (this.crouching ? 1.2 : 1.55);
        if (this.stepAcc > (this.crouching ? 1.9 : 2.3)) {
          this.stepAcc = 0;
          G.audio.play('step', { vol: this.crouching ? 0.25 : 0.48 });
        }
      }
      this.bobAmp = damp(this.bobAmp, this.onGround ? clamp(hs / 6, 0, 1.2) * (1 - 0.7 * this.ads) : 0, 8, dt);
      this.roll = damp(this.roll, -fx * 0.018 * (1 - 0.6 * this.ads), 8, dt);
    }

    // ---- 护盾回充（在枪手护盾穹顶内更快回充！） ----
    const inDome = G.mission.inShield;
    this.shieldTimer -= dt * (inDome ? 3.5 : 1);
    if (this.shieldTimer <= 0 && this.shield < this.maxShield) {
      if (!this._wasRegen) G.audio.play('shieldUp', { vol: 0.32 });
      this._wasRegen = true;
      this.shield = Math.min(this.maxShield, this.shield + this.stats.shieldRate * (inDome ? 2.4 : 1) * dt);
    } else if (this.shield >= this.maxShield) this._wasRegen = false;

    // ---- 照明弹自动回充（DRG 标志性机制！） ----
    const flareMax = this.stats.flareMax;
    const flareCd = this.stats.flareCd || 10.5;
    if (this.flares < flareMax) {
      this.flareCharge += dt / flareCd;
      if (this.flareCharge >= 1) {
        this.flareCharge -= 1;
        this.flares++;
        G.audio.play('flareReady', { vol: 0.5 });
      }
    } else {
      this.flareCharge = 0;
    }

    // ---- 卡住检测 ----
    const inside = w.sample(this.pos.x, this.pos.y + 0.75, this.pos.z) > 0.18;
    if (inside) {
      this.stuckT += dt;
      if (this.stuckT > 0.55) {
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

    // 动态视野（冲刺拉远 / 开镜拉近 / 抓钩速度感）
    const targetFov = this.ads > 0.01 ? -22 * this.ads : this.grapple ? 9 : this.sprinting ? 6 : 0;
    this.fovOffset = damp(this.fovOffset, targetFov, 11, dt);
    const wantFov = clamp(G.settings.fov + this.fovOffset, 42, 118);
    if (Math.abs(G.camera.fov - wantFov) > 0.05) {
      G.camera.fov = wantFov;
      G.camera.updateProjectionMatrix();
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
    const upper = this.crouching ? UPPER_CROUCH : UPPER_STAND;
    this.onGround = false;
    for (let iter = 0; iter < 4; iter++) {
      let any = false;
      for (let s = 0; s < 2; s++) {
        const cy = this.pos.y + (s === 0 ? LOWER : upper);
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

    // 干净的圆柱碰撞：空降舱与补给仓（不再用粗糙体素块包裹模型）
    const m = this.G.mission;
    if (!m || m.inPod) return;
    if (m.podLanded && m.state !== 'extract' && m.state !== 'launch') {
      this._pushCyl(m.pod.x, m.pod.y, m.pod.z, 2.55, 5.8);
    }
    for (const r of m.resupplies) {
      if (r.landed) this._pushCyl(r.x, r.y, r.z, 1.25, 3.2);
    }
  }

  _pushCyl(cx, cy, cz, rad, h) {
    if (this.pos.y > cy + h || this.pos.y + 1.4 < cy) return;
    const dx = this.pos.x - cx, dz = this.pos.z - cz;
    const d = Math.hypot(dx, dz);
    const minD = rad + R;
    if (d < minD && d > 1e-4) {
      const push = minD - d;
      const nx = dx / d, nz = dz / d;
      this.pos.x += nx * push;
      this.pos.z += nz * push;
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) {
        this.vel.x -= nx * vn;
        this.vel.z -= nz * vn;
      }
    }
  }

  startGrapple(x, y, z) {
    this.grapple = { x, y, z, t: 0, blocked: 0 };
    this.G.audio.play('grapple');
  }

  updateGrapple(dt) {
    const G = this.G;
    const inp = G.input;
    const gp = this.grapple;
    if (inp.hit('Space') || inp.mouse.pressed[2]) {
      this.endGrapple(true);
      return;
    }
    const dx = gp.x - this.pos.x, dy = gp.y - (this.pos.y + 0.9), dz = gp.z - this.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    gp.t += dt;
    if (dist < 1.9 || gp.t > 2.6) {
      this.endGrapple(false);
      return;
    }
    const sp = 29;
    this.vel.set((dx / dist) * sp, (dy / dist) * sp, (dz / dist) * sp);
    const bx = this.pos.x, by = this.pos.y, bz = this.pos.z;
    this.move(dt);
    const moved = Math.hypot(this.pos.x - bx, this.pos.y - by, this.pos.z - bz);
    if (moved < sp * dt * 0.35) gp.blocked += dt;
    else gp.blocked = 0;
    const e = this.eye(_g);
    const rx = Math.cos(this.yaw) * 0.16, rz = -Math.sin(this.yaw) * 0.16;
    G.fx.tracer(e.x + rx, e.y - 0.18, e.z + rz, gp.x, gp.y, gp.z, 0xffe9a0, 0.032, 0.04);
    if (gp.blocked > 0.3) this.endGrapple(false);
    this.bobAmp = 0;
  }

  endGrapple(hop = false) {
    this.grapple = null;
    this.vel.multiplyScalar(hop ? 0.56 : 0.42);
    if (this.vel.y < (hop ? 5.6 : 3.5)) this.vel.y = hop ? 5.6 : 3.5;
    this.airTime = 1;
  }

  updateZip(dt) {
    const G = this.G;
    const inp = G.input;
    const z = this.zip;
    const line = z.line;
    // 空格跳离滑索
    if (inp.hit('Space')) {
      const d = line.dir;
      this.vel.set(d.x * z.dir * 7, 5.6, d.z * z.dir * 7);
      this.zip = null;
      this.airTime = 1;
      G.audio.play('jump', { vol: 0.7 });
      return;
    }
    // E 键反向滑行
    if (inp.hit('KeyE')) {
      z.dir *= -1;
      G.audio.play('ui', { vol: 0.4, pitch: 1.2 });
    }
    const downhill = line.dir.y * z.dir < -0.15;
    const boost = inp.down('ShiftLeft') || inp.down('ShiftRight');
    const sp = downhill ? (boost ? 22 : 16) : boost ? 14 : 11;
    z.s += z.dir * sp * dt;
    const len = line.len;
    if (z.s <= 0.4 || z.s >= len - 0.4) {
      const d = line.dir;
      this.vel.set(d.x * z.dir * 6, 2.8, d.z * z.dir * 6);
      this.zip = null;
      this.airTime = 1;
      return;
    }
    const t = z.s / len;
    this.pos.set(line.ax + (line.bx - line.ax) * t, line.ay + (line.by - line.ay) * t - 1.5, line.az + (line.bz - line.az) * t);
    this.vel.set(0, 0, 0);
    if (Math.random() < dt * 14) {
      const e = this.pos;
      G.audio.play('zip', { vol: 0.3 });
      G.fx.p(e.x, e.y + 1.6, e.z, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, 0.25, 0.1, 0.02, 0xffe066, 1, 3, 1, true, true);
    }
  }

  applyCamera(dt) {
    const G = this.G;
    const cam = G.camera;
    const bobY = Math.sin(this.bob * 2) * 0.032 * this.bobAmp;
    const bobSide = Math.cos(this.bob) * 0.022 * this.bobAmp;
    // 相机相对右向量（修复旧版直接加在世界 X 轴的 bug）
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const sh = G.fx.shake;
    const sx = sh > 0 ? (Math.random() - 0.5) * sh * 0.085 : 0;
    const sy = sh > 0 ? (Math.random() - 0.5) * sh * 0.085 : 0;
    cam.position.set(this.pos.x + rx * bobSide, this.pos.y + this.eyeH + bobY + sy, this.pos.z + rz * bobSide);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw + sx;
    cam.rotation.x = clamp(this.pitch + this.kick + sy, -1.55, 1.55);
    cam.rotation.z = this.roll + sx * 0.5;
  }
}
