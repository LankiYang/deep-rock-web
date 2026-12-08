// 特效：多态湍流粒子（核心炽白火舌/锐利火花/雾气）、体积光晕、碎石弹壳、矿物吸附、曳光、冲击环、12 动态光源池
import * as THREE from 'three';

const VS = `
attribute vec4 aColor;
attribute float aSize;
attribute float aSeed;
varying vec4 vColor;
varying float vSeed;
uniform float uScale;
uniform float uFog;
void main(){
  vColor = aColor;
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(0.35, -mv.z);
  float fd = uFog * dist;
  vColor.a *= exp(-fd * fd * 0.85);
  // 限制最大像素尺寸，避免火焰贴近镜头时糊成一片巨型色块
  gl_PointSize = clamp(aSize * uScale / dist, 1.5, 110.0);
  gl_Position = projectionMatrix * mv;
}`;
const FS = `
varying vec4 vColor;
varying float vSeed;
uniform float uAdditive;
void main(){
  vec2 uv = gl_PointCoord - 0.5;
  float ang = fract(abs(vSeed) * 13.7) * 6.28318;
  float cs = cos(ang), sn = sin(ang);
  vec2 ruv = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);
  float d = length(uv);
  float a;
  vec3 col = vColor.rgb;
  if (vSeed < 0.0) {
    // 尖锐菱形火花 / 冰晶（中心炽亮）
    float dm = abs(ruv.x) * 1.65 + abs(ruv.y) * 0.85;
    a = smoothstep(0.5, 0.05, dm);
    float core = smoothstep(0.24, 0.0, dm);
    col = mix(col, col * 1.65 + vec3(0.35), core * uAdditive);
  } else {
    // 带多叶湍流边缘的立体火舌 / 浓烟（火芯炽白金，边缘过渡深红/烟灰）
    float th = atan(ruv.y, ruv.x);
    float lobe = 0.068 * sin(th * 3.0 + vSeed * 19.0) + 0.042 * cos(th * 5.0 - vSeed * 31.0);
    a = smoothstep(0.49 + lobe, 0.08, d);
    float core = pow(max(0.0, 1.0 - d * 2.25), 2.1);
    col = mix(col * (0.78 + 0.22 * (1.0 - uAdditive)), col * 1.55 + vec3(0.28, 0.22, 0.12), core * uAdditive);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const HALO_VS = `
attribute vec4 aColor;
attribute float aSize;
varying vec4 vColor;
uniform float uScale;
uniform float uFog;
void main(){
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(0.5, -mv.z);
  // 太贴近镜头时自动柔和淡出，避免遮挡视野
  float nearFade = smoothstep(0.9, 2.8, dist);
  float fd = uFog * dist * 0.72;
  vColor.a *= nearFade * exp(-fd * fd);
  gl_PointSize = clamp(aSize * uScale / dist, 2.0, 260.0);
  gl_Position = projectionMatrix * mv;
}`;
const HALO_FS = `
varying vec4 vColor;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d >= 1.0) discard;
  // 真实大气光散射曲线：紧致核心 + 柔和指数外晕
  float scatter = pow(1.0 - d, 3.0) * 0.52 + exp(-d * d * 11.0) * 0.58;
  vec3 col = vColor.rgb * (0.85 + 0.65 * exp(-d * d * 14.0));
  gl_FragColor = vec4(col, vColor.a * scatter);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Pool {
  constructor(max, additive) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.seed = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: { uScale: { value: 600 }, uFog: { value: 0.02 }, uAdditive: { value: additive ? 1 : 0 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 11 : 10;
  }

  add(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, grav, drag, sharp = false) {
    let i = this.count;
    if (i >= this.max) {
      i = (Math.random() * this.max) | 0;
    } else this.count++;
    const o = i * 3;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    this.vel[o] = vx; this.vel[o + 1] = vy; this.vel[o + 2] = vz;
    const c = i * 4;
    this.col[c] = r; this.col[c + 1] = g; this.col[c + 2] = b; this.col[c + 3] = a;
    this.life[i] = life; this.maxLife[i] = life;
    this.s0[i] = s0; this.s1[i] = s1; this.size[i] = s0; this.a0[i] = a;
    this.grav[i] = grav; this.drag[i] = drag;
    this.seed[i] = sharp ? -(0.05 + Math.random() * 0.95) : Math.random();
  }

  update(dt) {
    let n = this.count;
    const { pos, vel, col, size, seed, life, maxLife, s0, s1, a0, grav, drag } = this;
    for (let i = 0; i < n; i++) {
      life[i] -= dt;
      if (life[i] <= 0) {
        n--;
        if (i !== n) {
          const o = i * 3, o2 = n * 3;
          pos[o] = pos[o2]; pos[o + 1] = pos[o2 + 1]; pos[o + 2] = pos[o2 + 2];
          vel[o] = vel[o2]; vel[o + 1] = vel[o2 + 1]; vel[o + 2] = vel[o2 + 2];
          const c = i * 4, c2 = n * 4;
          col[c] = col[c2]; col[c + 1] = col[c2 + 1]; col[c + 2] = col[c2 + 2]; col[c + 3] = col[c2 + 3];
          life[i] = life[n]; maxLife[i] = maxLife[n]; s0[i] = s0[n]; s1[i] = s1[n]; a0[i] = a0[n];
          grav[i] = grav[n]; drag[i] = drag[n]; size[i] = size[n]; seed[i] = seed[n];
        }
        i--;
        continue;
      }
      const o = i * 3;
      const dk = Math.max(0, 1 - drag[i] * dt);
      vel[o] *= dk; vel[o + 1] = vel[o + 1] * dk - grav[i] * dt; vel[o + 2] *= dk;
      pos[o] += vel[o] * dt; pos[o + 1] += vel[o + 1] * dt; pos[o + 2] += vel[o + 2] * dt;
      const t = 1 - life[i] / maxLife[i];
      size[i] = s0[i] + (s1[i] - s0[i]) * t;
      col[i * 4 + 3] = a0[i] * (1 - t * t);
    }
    this.count = n;
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aSeed.needsUpdate = true;
  }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _eu = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color();

export class FX {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.add = new Pool(4200, true);
    this.norm = new Pool(3000, false);
    scene.add(this.add.points, this.norm.points);

    // 碎石 & 矿物碎块（支持真空吸附回玩家）
    this.debMax = 420;
    this.deb = new THREE.InstancedMesh(
      new THREE.TetrahedronGeometry(0.1, 0),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.62, metalness: 0.28 }),
      this.debMax
    );
    this.deb.receiveShadow = true;
    this.deb.frustumCulled = false;
    this.deb.count = 0;
    this.deb.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.debMax * 3).fill(1), 3);
    scene.add(this.deb);
    this.debData = [];
    for (let i = 0; i < this.debMax; i++) {
      this.debData.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sp: 0, life: 0, sx: 1, sy: 1, sz: 1, rest: false, pull: false });
    }
    this.debCount = 0;

    // 曳光 / 激光束
    this.beamMax = 160;
    this.beam = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      this.beamMax
    );
    this.beam.frustumCulled = false;
    this.beam.count = 0;
    this.beam.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.beamMax * 3).fill(1), 3);
    this.beam.renderOrder = 12;
    scene.add(this.beam);
    this.beams = [];
    for (let i = 0; i < this.beamMax; i++) this.beams.push({ ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, life: 0, max: 1, w: 0.03, r: 1, g: 1, b: 1 });
    this.beamCount = 0;

    // 冲击环
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.84, 1.0, 48);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      );
      m.visible = false;
      m.renderOrder = 12;
      scene.add(m);
      this.rings.push({ mesh: m, life: 0, max: 1, r0: 0, r1: 1 });
    }

    // 体积光散射光晕池（自动包裹照明弹 / 发光晶体 / 耀晶核 / 熔岩喷口 / 博斯科灯）
    this.haloMax = 96;
    this.haloPos = new Float32Array(this.haloMax * 3);
    this.haloCol = new Float32Array(this.haloMax * 4);
    this.haloSize = new Float32Array(this.haloMax);
    const hGeo = new THREE.BufferGeometry();
    hGeo.setAttribute('position', new THREE.BufferAttribute(this.haloPos, 3).setUsage(THREE.DynamicDrawUsage));
    hGeo.setAttribute('aColor', new THREE.BufferAttribute(this.haloCol, 4).setUsage(THREE.DynamicDrawUsage));
    hGeo.setAttribute('aSize', new THREE.BufferAttribute(this.haloSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.haloGeo = hGeo;
    this.haloMat = new THREE.ShaderMaterial({
      vertexShader: HALO_VS,
      fragmentShader: HALO_FS,
      uniforms: { uScale: { value: 600 }, uFog: { value: 0.02 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.halos = new THREE.Points(hGeo, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 9;
    scene.add(this.halos);

    // 动态光源池（12 盏：照明弹 / 博斯科 / 矿骡 / 晶簇 / 熔岩口自然共存）
    this.lights = [];
    this.lightScale = 0.25;
    for (let i = 0; i < 12; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 18, 1.32);
      scene.add(l);
      this.lights.push(l);
    }
    this.flashes = [];
    this.sources = [];
    this.shake = 0;
    this.shakeScale = 1;
  }

  setFog(density) {
    this.add.mat.uniforms.uFog.value = density;
    this.norm.mat.uniforms.uFog.value = density;
    this.haloMat.uniforms.uFog.value = density;
  }

  setViewport(h, fovDeg) {
    const s = h / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.add.mat.uniforms.uScale.value = s;
    this.norm.mat.uniforms.uScale.value = s;
    this.haloMat.uniforms.uScale.value = s;
  }

  // ---------- 粒子 ----------
  p(x, y, z, vx, vy, vz, life, s0, s1, color, a = 1, grav = 0, drag = 0, additive = true, sharp = false) {
    _c.set(color);
    (additive ? this.add : this.norm).add(x, y, z, vx, vy, vz, life, s0, s1, _c.r, _c.g, _c.b, a, grav, drag, sharp);
  }

  burst(x, y, z, n, color, { speed = 3, life = 0.5, size = 0.25, grav = 4, drag = 1.5, a = 1, additive = true, up = 0, spread = 1, sharp = false } = {}) {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u) * spread;
      const sp = speed * (0.35 + Math.random() * 0.65);
      this.p(
        x + (Math.random() - 0.5) * 0.2,
        y + (Math.random() - 0.5) * 0.2,
        z + (Math.random() - 0.5) * 0.2,
        Math.cos(th) * r * sp,
        u * sp + up,
        Math.sin(th) * r * sp,
        life * (0.6 + Math.random() * 0.7),
        size * (0.6 + Math.random() * 0.8),
        size * 0.1,
        color,
        a,
        grav,
        drag,
        additive,
        sharp
      );
    }
  }

  cone(x, y, z, dx, dy, dz, n, color, { speed = 6, spread = 0.2, life = 0.3, size = 0.2, grav = 0, drag = 2, a = 1, additive = true, grow = 0.1, sharp = false } = {}) {
    for (let i = 0; i < n; i++) {
      const sp = speed * (0.5 + Math.random() * 0.5);
      const vx = dx + (Math.random() - 0.5) * spread * 2;
      const vy = dy + (Math.random() - 0.5) * spread * 2;
      const vz = dz + (Math.random() - 0.5) * spread * 2;
      this.p(x, y, z, vx * sp, vy * sp, vz * sp, life * (0.6 + Math.random() * 0.6), size * (0.7 + Math.random() * 0.6), size * grow, color, a, grav, drag, additive, sharp);
    }
  }

  dust(x, y, z, n, color, size = 0.7, speed = 1.6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random());
      this.p(x, y, z, Math.cos(a) * sp, 0.5 + Math.random() * 1.4, Math.sin(a) * sp, 0.65 + Math.random() * 0.75, size * 0.36, size * (1.1 + Math.random() * 0.7), color, 0.3, -0.25, 1.9, false);
    }
  }

  // ---------- 碎石 / 矿物块 / 弹壳 ----------
  _allocDeb() {
    let i = this.debCount;
    if (i >= this.debMax) i = (Math.random() * this.debMax) | 0;
    else this.debCount++;
    return i;
  }

  debris(x, y, z, n, color, speed = 4, size = 1, pull = false) {
    _c.set(color);
    for (let k = 0; k < n; k++) {
      const i = this._allocDeb();
      const d = this.debData[i];
      d.x = x + (Math.random() - 0.5) * 0.45;
      d.y = y + (Math.random() - 0.5) * 0.45;
      d.z = z + (Math.random() - 0.5) * 0.45;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.7);
      d.vx = Math.cos(a) * sp;
      d.vz = Math.sin(a) * sp;
      d.vy = 1.4 + Math.random() * speed * 0.9;
      d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
      d.sp = 5 + Math.random() * 11;
      d.life = pull ? 0.55 + Math.random() * 0.25 : 2.0 + Math.random() * 1.4;
      const sc = size * (0.55 + Math.random() * 1.0);
      d.sx = sc; d.sy = sc * (0.75 + Math.random() * 0.5); d.sz = sc;
      d.rest = false;
      d.pull = pull;
      const sh = pull ? 1.45 : 0.75 + Math.random() * 0.45;
      this.deb.instanceColor.setXYZ(i, _c.r * sh, _c.g * sh, _c.b * sh);
    }
    this.deb.instanceColor.needsUpdate = true;
  }

  // 抛壳（细长黄铜 / 红弹壳）
  casing(x, y, z, rx, ry, rz, color = 0xe8c45a) {
    const i = this._allocDeb();
    const d = this.debData[i];
    d.x = x; d.y = y; d.z = z;
    d.vx = rx * (2.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.5;
    d.vy = ry + 1.5 + Math.random() * 0.9;
    d.vz = rz * (2.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.5;
    d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
    d.sp = 18 + Math.random() * 14;
    d.life = 1.4;
    d.sx = 0.22; d.sy = 0.22; d.sz = 0.62;
    d.rest = false;
    d.pull = false;
    _c.set(color);
    this.deb.instanceColor.setXYZ(i, _c.r * 1.3, _c.g * 1.3, _c.b * 1.3);
    this.deb.instanceColor.needsUpdate = true;
  }

  // ---------- 曳光 / 激光 ----------
  tracer(ax, ay, az, bx, by, bz, color = 0xffe2a0, w = 0.035, life = 0.07) {
    let i = this.beamCount;
    if (i >= this.beamMax) i = (Math.random() * this.beamMax) | 0;
    else this.beamCount++;
    const b = this.beams[i];
    b.ax = ax; b.ay = ay; b.az = az; b.bx = bx; b.by = by; b.bz = bz;
    b.life = life; b.max = life; b.w = w;
    _c.set(color);
    b.r = _c.r * 2.2; b.g = _c.g * 2.2; b.b = _c.b * 2.2;
  }

  // ---------- 冲击环 ----------
  ring(x, y, z, color, r0, r1, life = 0.5, flat = true) {
    for (const r of this.rings) {
      if (r.life > 0) continue;
      r.life = life; r.max = life; r.r0 = r0; r.r1 = r1;
      r.mesh.visible = true;
      r.mesh.position.set(x, y, z);
      r.mesh.material.color.set(color);
      if (flat) r.mesh.rotation.set(-Math.PI / 2, 0, 0);
      else r.mesh.rotation.set(0, 0, 0);
      r.flat = flat;
      return r;
    }
    return null;
  }

  // ---------- 光 ----------
  flash(x, y, z, color, intensity = 40, dist = 12, life = 0.12) {
    this.flashes.push({ x, y, z, color: new THREE.Color(color), intensity, dist, life, max: life });
  }

  addShake(v) {
    this.shake = Math.min(1.6, this.shake + v * this.shakeScale);
  }

  // ---------- 更新 ----------
  update(dt, camPos) {
    this.add.update(dt);
    this.norm.update(dt);

    // 碎石 / 矿物吸附物理
    const w = this.world;
    let n = this.debCount;
    for (let i = 0; i < n; i++) {
      const d = this.debData[i];
      d.life -= dt;
      if (d.life <= 0) {
        n--;
        if (i !== n) {
          const l = this.debData[n];
          this.debData[n] = d;
          this.debData[i] = l;
          this.deb.instanceColor.setXYZ(i, this.deb.instanceColor.getX(n), this.deb.instanceColor.getY(n), this.deb.instanceColor.getZ(n));
          this.deb.instanceColor.needsUpdate = true;
        }
        i--;
        continue;
      }
      if (d.pull && camPos) {
        const tx = camPos.x - d.x, ty = (camPos.y - 0.5) - d.y, tz = camPos.z - d.z;
        const dist = Math.hypot(tx, ty, tz) || 1;
        if (dist < 0.75) {
          d.life = 0;
          continue;
        }
        const accel = d.life < 0.42 ? 38 : 10;
        d.vx += (tx / dist) * accel * dt;
        d.vy += (ty / dist) * accel * dt;
        d.vz += (tz / dist) * accel * dt;
        d.vx *= Math.max(0, 1 - 3.2 * dt);
        d.vy *= Math.max(0, 1 - 3.2 * dt);
        d.vz *= Math.max(0, 1 - 3.2 * dt);
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.rx += d.sp * dt; d.rz += d.sp * dt;
      } else if (!d.rest) {
        d.vy -= 16 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.rx += d.sp * dt; d.rz += d.sp * 0.7 * dt;
        if (w && d.vy < 0 && w.sample(d.x, d.y - 0.06, d.z) > 0) {
          if (d.vy > -2.5) {
            d.rest = true;
          } else {
            d.vy = -d.vy * 0.34;
            d.vx *= 0.55; d.vz *= 0.55;
            d.y += 0.08;
          }
        }
      }
      const sc = Math.min(1, d.life * 2.8);
      _q.setFromEuler(_eu.set(d.rx, d.ry, d.rz));
      _m.compose(_v.set(d.x, d.y, d.z), _q, _s.set(d.sx * sc, d.sy * sc, d.sz * sc));
      this.deb.setMatrixAt(i, _m);
    }
    this.debCount = n;
    this.deb.count = n;
    if (n > 0) this.deb.instanceMatrix.needsUpdate = true;

    // 曳光
    n = this.beamCount;
    for (let i = 0; i < n; i++) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        n--;
        if (i !== n) {
          const l = this.beams[n];
          this.beams[n] = b;
          this.beams[i] = l;
        }
        i--;
        continue;
      }
      const dx = b.bx - b.ax, dy = b.by - b.ay, dz = b.bz - b.az;
      const len = Math.hypot(dx, dy, dz) || 0.001;
      _v.set(dx / len, dy / len, dz / len);
      _q.setFromUnitVectors(_up, _v);
      const k = b.life / b.max;
      _m.compose(_v.set((b.ax + b.bx) / 2, (b.ay + b.by) / 2, (b.az + b.bz) / 2), _q, _s.set(b.w * k, b.w * k, len));
      this.beam.setMatrixAt(i, _m);
      this.beam.instanceColor.setXYZ(i, b.r * k, b.g * k, b.b * k);
    }
    this.beamCount = n;
    this.beam.count = n;
    if (n > 0) {
      this.beam.instanceMatrix.needsUpdate = true;
      this.beam.instanceColor.needsUpdate = true;
    }

    // 冲击环
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const t = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - t) * (1 - t));
      r.mesh.scale.setScalar(rad);
      r.mesh.material.opacity = 1 - t;
    }

    // 光源池分配 + 自动体积散射光晕
    const cand = [];
    let hc = 0;
    const pushHalo = (x, y, z, col, size, alpha) => {
      if (hc >= this.haloMax) return;
      const o3 = hc * 3, o4 = hc * 4;
      this.haloPos[o3] = x; this.haloPos[o3 + 1] = y; this.haloPos[o3 + 2] = z;
      this.haloCol[o4] = col.r; this.haloCol[o4 + 1] = col.g; this.haloCol[o4 + 2] = col.b; this.haloCol[o4 + 3] = alpha;
      this.haloSize[hc] = size;
      hc++;
    };
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.flashes.splice(i, 1);
        continue;
      }
      const k = f.life / f.max;
      cand.push({ x: f.x, y: f.y, z: f.z, c: f.color, i: f.intensity * k, d: f.dist, p: -1000 - f.intensity * k });
      if (f.intensity * k > 12) pushHalo(f.x, f.y, f.z, f.color, Math.min(4.8, 0.9 + f.intensity * k * 0.045), Math.min(0.45, 0.16 * k + 0.12));
    }
    for (const s of this.sources) {
      if (!s.on) continue;
      const dd = (s.x - camPos.x) ** 2 + (s.y - camPos.y) ** 2 + (s.z - camPos.z) ** 2;
      if (dd > 82 * 82) continue;
      const flick = s.flicker ? 0.90 + Math.random() * 0.20 : 1;
      const effI = s.intensity * flick;
      cand.push({ x: s.x, y: s.y, z: s.z, c: s.color, i: effI, d: s.dist, p: (s.priority || 0) + dd });
      if (effI >= 9 && !s.noHalo && dd > 1.8) {
        const hs = s.haloSize || Math.min(4.4, 0.85 + Math.sqrt(effI) * 0.34);
        const ha = s.haloAlpha || Math.min(0.32, 0.08 + effI * 0.0042);
        pushHalo(s.x, s.y, s.z, s.color, hs, ha);
      }
    }
    this.haloGeo.setDrawRange(0, hc);
    if (hc > 0) {
      this.haloGeo.attributes.position.needsUpdate = true;
      this.haloGeo.attributes.aColor.needsUpdate = true;
      this.haloGeo.attributes.aSize.needsUpdate = true;
    }
    cand.sort((a, b) => a.p - b.p);
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      const c = cand[i];
      if (!c) {
        l.intensity = 0;
        continue;
      }
      l.position.set(c.x, c.y, c.z);
      l.color.copy(c.c);
      l.intensity = c.i * this.lightScale;
      l.distance = c.d;
    }

    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.6);
  }

  clear() {
    this.add.count = 0;
    this.norm.count = 0;
    this.debCount = 0;
    this.deb.count = 0;
    this.beamCount = 0;
    this.beam.count = 0;
    this.haloGeo.setDrawRange(0, 0);
    this.flashes.length = 0;
    this.sources.length = 0;
    for (const r of this.rings) {
      r.life = 0;
      r.mesh.visible = false;
    }
    for (const l of this.lights) l.intensity = 0;
    this.shake = 0;
  }
}
