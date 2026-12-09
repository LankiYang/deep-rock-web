// 游戏总控：UE4 级渲染管线（HDR MSAA 后期、实时阴影、程序环境反射 IBL、体积头灯光束）、状态机、声呐扫描波、酒吧、交易所、博斯科、存档
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { World, TERRAIN_UNIFORMS } from './world.js';
import { generateWorld, WORLD_W, WORLD_H, WORLD_D } from './worldgen.js';
import { FX } from './fx.js';
import { AudioSys } from './audio.js';
import { Input, detectTouchDevice } from './input.js';
import { HUD } from './hud.js';
import { UI } from './ui.js';
import { ThumbnailStudio } from './thumbnails.js';
import { Player } from './player.js';
import { WeaponSystem } from './weapons.js';
import { EnemySystem } from './enemies.js';
import { Director } from './director.js';
import { Mission } from './mission.js';
import { Bosco } from './bosco.js';
import { SquadSystem } from './squad.js';
import { CoopClient } from './coop.js';
import {
  buildViewModels, buildProjectiles, buildSentry, buildEgg, buildAquarq,
  buildResupply, buildDropPod, buildMule, buildBosco, buildDeco, splitCrystalGeo, glowMat,
} from './models.js';
import { loadSave, writeSave, resetSave } from './save.js';
import { UPGRADES, upgradeCost, xpForLevel, HAZARDS, BEERS, TRADE_PRICES } from './data.js';

const BIOME_INDEX = { crystal: 0, fungus: 1, magma: 2, salt: 3, glacial: 4 };

// UE4 风格终末后期处理：边缘色散 + 抗过冲锐化 + 暗部深邃 S 曲线调色 + 轻暗角 + 消色带抖动
const DRG_CINE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uTime: { value: 0 },
    uSharp: { value: 0.24 },
    uCA: { value: 0.0006 },
    uTintShadow: { value: new THREE.Color(0x0b1224) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uTime;
    uniform float uSharp;
    uniform float uCA;
    uniform vec3 uTintShadow;
    varying vec2 vUv;
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      // 极轻边缘色散（爆炸/受击时随震动放大，中心绝对清晰）
      vec2 off = d * (uCA * (0.4 + r2 * 2.8));
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + off).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - off).b;

      // 4 邻域稳健微锐化（突出低多边形岩壁凿面与枪械倒角，限制幅值杜绝白边）
      if (uSharp > 0.001) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
        vec3 avg = (n + s + e + w) * 0.25;
        vec3 detail = clamp(c - avg, -0.09, 0.09);
        c = max(vec3(0.0), c + detail * uSharp);
      }

      // 电影感对比度 + 群系冷暖分离微调 + 柔和暗角
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = c * c * (3.0 - 2.0 * clamp(c, 0.0, 1.0));
      c = mix(c, graded, 0.14);
      // 暗部轻染群系氛围色，高光略暖
      c += uTintShadow * (1.0 - smoothstep(0.0, 0.36, lum)) * 0.06;
      c *= vec3(1.015, 1.005, 0.992);
      // 轻饱和增强，避免暗洞发灰
      float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l2), c, 1.07);
      // 电影暗角
      c *= 1.0 - r2 * 0.34;
      // 蓝噪近似三角抖动（消除深洞暗部 8-bit 阶梯色带）
      float n1 = hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0);
      float n2 = hash12(gl_FragCoord.xy + fract(uTime * 29.7 + 0.5) * 100.0);
      c += (n1 - n2) * (1.0 / 255.0);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// 头灯体积光束着色器（边缘菲涅尔软消融 + 飘动洞穴尘雾，模拟 UE4 Volumetric Fog 光柱）
function createHeadlampBeam() {
  const geo = new THREE.ConeGeometry(4.4, 15.5, 24, 1, true);
  // 尖端置于原点附近，沿 -Z 向前投射
  geo.translate(0, -7.75, 0);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: TERRAIN_UNIFORMS.uTime,
      uColor: { value: new THREE.Color(0xffe9c2) },
      uOpacity: { value: 0.044 },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying float vDist;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vDist = -position.z;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying float vDist;
      varying vec3 vLocal;
      void main() {
        vec3 V = normalize(vViewPos);
        float edge = pow(abs(dot(normalize(vNormalV), V)), 2.35);
        float along = smoothstep(0.9, 3.6, vDist) * (1.0 - smoothstep(6.5, 15.2, vDist));
        float dust = 0.78 + 0.22 * sin(vLocal.x * 2.1 + uTime * 0.7) * cos(vLocal.y * 2.3 - uTime * 0.5 + vDist * 0.65);
        float a = edge * along * dust * uOpacity;
        if (a < 0.001) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0.04, 0.14, -0.35);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

export function computeStats(up, beer = null, mutator = 'none') {
  const t = (id) => up[id] || 0;
  const bid = beer ? beer.id : null;
  return {
    maxHp: 25 * t('armor'),
    hpMul: bid === 'redrock' ? 1.3 : 1,
    maxShield: 15 * t('shieldcap'),
    shieldRate: 14 + 5 * t('shieldcap'),
    shieldDelay: 3.6 - 0.45 * t('shieldcap'),
    ammoMul: 1 + 0.2 * t('ammo'),
    digMul: (1 + 0.15 * t('pickaxe')) * (bid === 'rockymtn' ? 1.3 : 1),
    digPowerBonus: bid === 'rockymtn' ? 1 : 0,
    meleeMul: 1 + 0.3 * t('pickaxe'),
    powerCdMul: bid === 'slayer' ? 0.6 : 1,
    powerDmgMul: bid === 'slayer' ? 1.35 : 1,
    mineMul: bid === 'darkmorkite' ? 1.25 : 1,
    speedMul: (1 + 0.06 * t('boots')) * (bid === 'tunnelrat' ? 1.1 : 1),
    fallMul: Math.max(0.2, (1 - 0.25 * t('boots')) * (bid === 'tunnelrat' ? 0.45 : 1) * (mutator === 'lowgrav' ? 0.55 : 1)),
    gravMul: mutator === 'lowgrav' ? 0.58 : 1,
    flareMax: 4 + 2 * t('flares'),
    flareLife: 18 + 6 * t('flares'),
    flareCd: Math.max(5.5, 10.5 - 2.0 * t('flares')),
  };
}

export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.save = loadSave();
    this.settings = this.save.settings;
    this.state = 'boot';
    this.time = 0;
    this.stats = { kills: 0, mined: 0 };
    this.autotest = false;
    this.activeBeer = null;
    this.showDmgNums = true;
    this.scanWave = { active: false, t: 0, dur: 2.2, maxR: 58 };
    this.coop = new CoopClient(this);
    this.squad = null;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this._envRT = null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 16 / 9, 0.05, 220);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // 三层洞穴主照明：半球环境光 + 洞顶柔光轮廓方向灯 + 带实时阴影的矮人头灯（微偏置产生立体棱边阴影）
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x050505, 1);
    this.scene.add(this.hemi);

    this.cavernRim = new THREE.DirectionalLight(0x8bb6ff, 0.36);
    this.cavernRim.position.set(18, 34, 14);
    this.cavernRim.castShadow = false;
    this.cavernRim.shadow.mapSize.set(1024, 1024);
    this.cavernRim.shadow.camera.near = 2;
    this.cavernRim.shadow.camera.far = 65;
    this.cavernRim.shadow.camera.left = -16;
    this.cavernRim.shadow.camera.right = 16;
    this.cavernRim.shadow.camera.top = 16;
    this.cavernRim.shadow.camera.bottom = -16;
    this.cavernRim.shadow.bias = -0.0008;
    this.cavernRim.shadow.normalBias = 0.05;
    this.scene.add(this.cavernRim, this.cavernRim.target);

    this.lamp = new THREE.SpotLight(0xfff0d4, 14, 78, 0.72, 0.76, 0.62);
    this.lamp.position.set(0.08, 0.14, 0.08);
    this.lamp.target.position.set(0, -0.04, -1);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.camera.near = 0.55;
    this.lamp.shadow.camera.far = 52;
    this.lamp.shadow.bias = -0.0005;
    this.lamp.shadow.normalBias = 0.065;
    this.camera.add(this.lamp, this.lamp.target);

    this.lampBeam = createHeadlampBeam();
    this.camera.add(this.lampBeam);

    this.glow = new THREE.PointLight(0xdce8ff, 1.35, 12, 1.15);
    this.camera.add(this.glow);

    this.composer = null;
    this.bloom = null;
    this.cinePass = null;
    this._composerQuality = null;
    this.rebuildComposer('high');

    this.input = new Input(canvas);
    this.audio = new AudioSys();
    this.fx = new FX(this.scene, null);
    this.hud = new HUD(this, uiRoot);
    this.ui = new UI(this, uiRoot);

    this.viewModels = buildViewModels();
    this.projModels = buildProjectiles();
    this.sentryModel = buildSentry();
    this.eggModel = buildEgg();
    this.aquarqModel = buildAquarq();
    this.resupplyModel = buildResupply();
    // 分层 PBR 材质：8 合 1 工业多材质 + 真半透明折射水晶 + 活体生态植物次表面透光 (SSS) + 异虫生物材质
    this.propMat = glowMat({ roughness: 0.44, metalness: 0.40, lightScale: 0.96, glowScale: 0.60, grainScale: 0.95, envMapIntensity: 1.08, mode: 'metal' });
    this.crystalMat = glowMat({ roughness: 0.05, metalness: 0.06, lightScale: 1.0, glowScale: 0.72, envMapIntensity: 1.85, mode: 'crystal' });
    this.floraMat = glowMat({ roughness: 0.44, metalness: 0.04, lightScale: 1.0, glowScale: 0.72, envMapIntensity: 1.25, mode: 'flora' });
    this.viewMat = glowMat({ roughness: 0.34, metalness: 0.56, lightScale: 0.54, glowScale: 0.60, grainScale: 3.2, envMapIntensity: 1.32, mode: 'metal' });
    this.enemyMat = glowMat({ roughness: 0.32, metalness: 0.22, lightScale: 0.88, glowScale: 0.92, envMapIntensity: 0.88, mode: 'organic' });
    this.thumbs = new ThumbnailStudio(this);

    this.world = null;
    this.gen = null;
    this.player = null;
    this.weapons = null;
    this.enemies = null;
    this.director = null;
    this.mission = null;
    this.bosco = null;
    this.menuProps = [];
    this.menuBosco = null;
    this.menuT = 0;
    this.lastCfg = null;

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });
    this.input.onLockChange = (locked) => {
      if (!locked && this.state === 'playing' && !this.autotest && !this.input.touchMode) this.pause();
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyP' && this.state === 'playing') this.pause();
      if (e.code === 'KeyM' && !e.repeat) {
        const muted = this.audio.toggleMute();
        if (this.state === 'playing') this.hud.toast(muted ? '已静音（按 M 恢复）' : '已恢复声音');
      }
    });
    this.applySettings();
    this.resize();
    this.clock = performance.now();
    this.frame = 0;
    this.fps = 60;
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---------- 渲染管线（HDR MSAA + 实时阴影 + 群系程序环境贴图 IBL） ----------
  rebuildComposer(quality) {
    if (this._composerQuality === quality && this.composer) return;
    this._composerQuality = quality;
    if (this.composer) {
      if (this.composer.renderTarget1) this.composer.renderTarget1.dispose();
      if (this.composer.renderTarget2) this.composer.renderTarget2.dispose();
    }
    const w = Math.max(2, window.innerWidth);
    const h = Math.max(2, window.innerHeight);
    const isGL2 = this.renderer.capabilities.isWebGL2;
    const rtOpts = isGL2
      ? { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 0 }
      : {};
    const rt = new THREE.WebGLRenderTarget(w, h, rtOpts);
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(2, w >> 1), Math.max(2, h >> 1)),
      quality === 'high' ? 0.28 : 0.22,
      0.5,
      0.95
    );
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.cinePass = new ShaderPass(DRG_CINE_SHADER);
    this.cinePass.uniforms.uSharp.value = quality === 'high' ? 0.24 : 0.14;
    this.composer.addPass(this.cinePass);
  }

  buildBiomeEnv(b) {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 16, 12);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color(b.rockC[0] * 0.55, b.rockC[1] * 0.55, b.rockC[2] * 0.55) },
        uMid: { value: new THREE.Color(b.ambientColor[0] * 0.72, b.ambientColor[1] * 0.72, b.ambientColor[2] * 0.72) },
        uBot: { value: new THREE.Color(b.fog[0] * 0.55, b.fog[1] * 0.55, b.fog[2] * 0.55) },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 uTop, uMid, uBot; varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 c = h >= 0.0 ? mix(uMid, uTop, pow(h, 0.75)) : mix(uMid, uBot, pow(-h, 0.75));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));
    // 七块高动态对比反射光板（明暗反差强烈，让洞内各朝向的纯金矿脉、黄金甲虫与枪钢均呈现锐利镜面金属高光）
    const panels = [
      { pos: [6, 11, 5], rot: [0.6, -0.5, 0], sc: [5.5, 3.0, 1], col: [3.4, 2.95, 2.25] },
      { pos: [-7, 8, 8], rot: [0.5, 0.6, 0], sc: [4.2, 2.4, 1], col: [2.7, 2.4, 1.95] },
      { pos: [8, 6, -9], rot: [0.4, -0.7, 0], sc: [4.4, 2.4, 1], col: [2.1, 2.28, 2.65] },
      { pos: [-9, 5, -6], rot: [0.3, 0.9, 0], sc: [6.0, 3.6, 1], col: [b.decoColorA[0] * 2.5, b.decoColorA[1] * 2.5, b.decoColorA[2] * 2.5] },
      { pos: [4, -4, -9], rot: [-0.4, 0.2, 0], sc: [5.0, 3.0, 1], col: [b.decoColorB[0] * 1.9, b.decoColorB[1] * 1.9, b.decoColorB[2] * 1.9] },
      { pos: [12, 1.5, 1], rot: [0, -Math.PI / 2, 0], sc: [8.0, 4.0, 1], col: [1.65, 1.82, 2.15] },
      { pos: [-12, 1.5, 1], rot: [0, Math.PI / 2, 0], sc: [8.0, 4.0, 1], col: [1.45, 1.62, 1.95] },
    ];
    const pGeo = new THREE.PlaneGeometry(1, 1);
    const pMats = [];
    for (const pl of panels) {
      const pm = new THREE.MeshBasicMaterial({ color: new THREE.Color(pl.col[0], pl.col[1], pl.col[2]), side: THREE.DoubleSide });
      pMats.push(pm);
      const m = new THREE.Mesh(pGeo, pm);
      m.position.set(...pl.pos);
      m.lookAt(0, 0, 0);
      m.scale.set(...pl.sc);
      envScene.add(m);
    }
    const nextEnv = this.pmrem.fromScene(envScene, 0.038);
    if (this._envRT) this._envRT.dispose();
    this._envRT = nextEnv;
    this.scene.environment = nextEnv.texture;
    domeGeo.dispose(); domeMat.dispose(); pGeo.dispose();
    for (const pm of pMats) pm.dispose();
  }

  // ---------- 设置 / 存档 / 酒吧 / 交易所 ----------
  applyTouchSetting() {
    const mode = this.settings.touch || 'auto';
    const on = mode === 'on' ? true : mode === 'off' ? false : detectTouchDevice();
    this.input.setTouchMode(on);
    if (this.hud) this.hud.setTouchMode(on);
  }

  applySettings() {
    const s = this.settings;
    this.applyTouchSetting();
    this.audio.setVolume(s.vol);
    this.audio.setMusicVolume(s.music);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.fx.shakeScale = s.shake;
    const q = s.quality;
    const pr = q === 'low' ? 1 : q === 'med' ? Math.min(window.devicePixelRatio || 1, 1.25) : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    const shadowsOn = q !== 'low';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.lamp.castShadow = shadowsOn;
    const smSize = q === 'high' ? 1024 : 512;
    if (this.lamp.shadow.mapSize.x !== smSize) {
      this.lamp.shadow.mapSize.set(smSize, smSize);
      if (this.lamp.shadow.map) {
        this.lamp.shadow.map.dispose();
        this.lamp.shadow.map = null;
      }
    }
    this.useComposer = q !== 'low';
    if (this.useComposer) this.rebuildComposer(q);
    this.resize();
  }

  saveNow() {
    writeSave(this.save);
  }

  resetProgress() {
    this.save = resetSave();
    this.settings = this.save.settings;
    this.activeBeer = null;
    this.applySettings();
  }

  buyUpgrade(id) {
    const up = UPGRADES.find((u) => u.id === id);
    if (!up) return false;
    const s = this.save;
    const tier = s.upgrades[id] || 0;
    if (tier >= up.max) return false;
    const cost = upgradeCost(up, tier);
    if (s.credits < cost.gold) return false;
    for (const k in cost.mins) if ((s.minerals[k] || 0) < cost.mins[k]) return false;
    s.credits -= cost.gold;
    for (const k in cost.mins) s.minerals[k] -= cost.mins[k];
    s.upgrades[id] = tier + 1;
    this.saveNow();
    return true;
  }

  buyBeer(id) {
    const b = BEERS.find((x) => x.id === id);
    if (!b) return false;
    if (this.activeBeer && this.activeBeer.id === id) return false;
    if (this.save.credits < b.cost) return false;
    this.save.credits -= b.cost;
    this.activeBeer = b;
    this.saveNow();
    return true;
  }

  tradeMineral(key, dir, qty = 5) {
    const price = TRADE_PRICES[key];
    if (!price) return false;
    const s = this.save;
    if (dir === 'buy') {
      const total = price.buy * qty;
      if (s.credits < total) return false;
      s.credits -= total;
      s.minerals[key] = (s.minerals[key] || 0) + qty;
    } else {
      const have = s.minerals[key] || 0;
      const take = Math.min(have, qty);
      if (take <= 0) return false;
      s.minerals[key] -= take;
      s.credits += price.sell * take;
    }
    this.saveNow();
    return true;
  }

  triggerScanWave(x, y, z) {
    TERRAIN_UNIFORMS.uScanOrigin.value.set(x, y, z);
    TERRAIN_UNIFORMS.uScanRadius.value = 0;
    TERRAIN_UNIFORMS.uScanStrength.value = 1;
    this.scanWave.active = true;
    this.scanWave.t = 0;
  }

  resize() {
    const w = Math.max(2, window.innerWidth), h = Math.max(2, window.innerHeight);
    const pr = this.renderer.getPixelRatio();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
    if (this.cinePass) this.cinePass.uniforms.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fx.setViewport(h * pr, this.camera.fov);
    this.applyTouchSetting();
  }

  // ---------- 世界 ----------
  applyBiome() {
    const b = this.world.biome;
    this.scene.background = new THREE.Color(b.sky[0], b.sky[1], b.sky[2]);
    this.scene.fog = new THREE.FogExp2(new THREE.Color(b.fog[0], b.fog[1], b.fog[2]), b.fogDensity);
    this.hemi.color.setRGB(b.ambientColor[0], b.ambientColor[1], b.ambientColor[2]);
    this.hemi.groundColor.setRGB(b.fog[0] * 0.55, b.fog[1] * 0.55, b.fog[2] * 0.55);
    this.hemi.intensity = b.ambient * 1.38;
    this.cavernRim.color.setRGB(b.decoColorA[0] * 0.9 + 0.15, b.decoColorA[1] * 0.9 + 0.15, b.decoColorA[2] * 0.9 + 0.15);
    this.cavernRim.intensity = b.id === 'magma' ? 0.55 : b.id === 'glacial' ? 0.5 : 0.42;
    this.fx.setFog(b.fogDensity);

    // 同步着色器群系参数与体积头灯光束微调
    TERRAIN_UNIFORMS.uBiome.value = BIOME_INDEX[b.id] ?? 0;
    TERRAIN_UNIFORMS.uRimColor.value.setRGB(
      b.decoColorA[0] * 0.72 + b.ambientColor[0] * 0.35,
      b.decoColorA[1] * 0.72 + b.ambientColor[1] * 0.35,
      b.decoColorA[2] * 0.72 + b.ambientColor[2] * 0.35
    );
    this.lampBeam.material.uniforms.uColor.value.setRGB(
      0.85 + b.ambientColor[0] * 0.25,
      0.8 + b.ambientColor[1] * 0.25,
      0.66 + b.ambientColor[2] * 0.28
    );
    if (this.cinePass) {
      this.cinePass.uniforms.uTintShadow.value.setRGB(b.fog[0] * 2.2, b.fog[1] * 2.2, b.fog[2] * 2.2);
    }
    this.buildBiomeEnv(b);
  }

  clearMenuProps() {
    for (const m of this.menuProps) this.scene.remove(m);
    this.menuProps.length = 0;
    this.menuBosco = null;
  }

  buildMenuShowcase() {
    this.clearMenuProps();
    const g = this.gen;
    if (!g) return;
    const pod = g.pod;
    const podM = new THREE.Mesh(buildDropPod(), this.propMat);
    podM.position.set(pod.x, pod.y, pod.z);
    podM.rotation.y = 0.6;
    podM.castShadow = true;
    podM.receiveShadow = true;
    this.scene.add(podM);
    this.menuProps.push(podM);

    const mm = buildMule();
    const muleG = new THREE.Group();
    for (const geo of [mm.body, mm.legsA, mm.legsB]) {
      const m = new THREE.Mesh(geo, this.propMat);
      m.castShadow = true;
      m.receiveShadow = true;
      muleG.add(m);
    }
    muleG.position.set(pod.x + 3.4, pod.y, pod.z + 2.8);
    muleG.rotation.y = -0.7;
    this.scene.add(muleG);
    this.menuProps.push(muleG);

    const bm = buildBosco();
    const bg = new THREE.Group();
    const bBody = new THREE.Mesh(bm.body, this.propMat);
    const rL = new THREE.Mesh(bm.rotorL, this.propMat);
    const rR = new THREE.Mesh(bm.rotorR, this.propMat);
    bBody.castShadow = true;
    rL.position.set(-0.48, 0.2, 0);
    rR.position.set(0.48, 0.2, 0);
    bg.add(bBody, rL, rR);
    bg.position.set(pod.x - 2.6, pod.y + 3.2, pod.z + 2.6);
    this.scene.add(bg);
    this.menuProps.push(bg);
    this.menuBosco = { g: bg, rL, rR, base: bg.position.clone() };

    // 环绕发光晶簇（晶簇/冰/盐启用真半透明折射水晶层）
    const dGeo = buildDeco(this.world.biome.deco);
    const b = this.world.biome;
    const isCrysBiome = b.deco === 'crystal' || b.deco === 'ice' || b.deco === 'salt';
    const dParts = isCrysBiome ? splitCrystalGeo(dGeo) : { opaque: dGeo, crystal: null };
    const maxN = Math.min(34, g.decos.length);
    const im = dParts.opaque ? new THREE.InstancedMesh(dParts.opaque, this.propMat, maxN) : null;
    const cm = dParts.crystal ? new THREE.InstancedMesh(dParts.crystal, this.crystalMat, maxN) : null;
    if (im) { im.castShadow = true; im.receiveShadow = true; }
    if (cm) { cm.castShadow = false; cm.receiveShadow = true; cm.renderOrder = 2; }
    const col = new THREE.Color();
    const mat4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    let cnt = 0;
    for (const d of g.decos) {
      if (cnt >= 34) break;
      if (Math.hypot(d.x - pod.x, d.z - pod.z) > 18) continue;
      q.setFromAxisAngle(up, d.rot);
      mat4.compose(p.set(d.x, d.y - 0.05, d.z), q, sc.setScalar(d.s * 1.15));
      col.setRGB(...(d.kind === 0 ? b.decoColorA : b.decoColorB));
      if (im) { im.setMatrixAt(cnt, mat4); im.setColorAt(cnt, col); }
      if (cm) { cm.setMatrixAt(cnt, mat4); cm.setColorAt(cnt, col); }
      cnt++;
    }
    if (im) {
      im.count = cnt;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.scene.add(im);
      this.menuProps.push(im);
    }
    if (cm) {
      cm.count = cnt;
      cm.instanceMatrix.needsUpdate = true;
      if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
      this.scene.add(cm);
      this.menuProps.push(cm);
    }

    // 戏剧性三点主副轮廓光（主暖光 + 博斯科青光 + 矿骡绿光 + 后景晶蓝轮廓光）
    this.cavernRim.position.set(pod.x + 12, pod.y + 20, pod.z + 10);
    this.cavernRim.target.position.set(pod.x, pod.y + 2, pod.z);
    this.cavernRim.target.updateMatrixWorld();
    this.fx.sources.push(
      { x: pod.x + 1.8, y: pod.y + 4.4, z: pod.z + 2.6, color: new THREE.Color(0xffc966), intensity: 78, dist: 24, on: true, haloSize: 3.4, haloAlpha: 0.24 },
      { x: pod.x - 3.0, y: pod.y + 3.4, z: pod.z + 2.6, color: new THREE.Color(0x52e5ff), intensity: 56, dist: 20, on: true, haloSize: 2.8, haloAlpha: 0.24 },
      { x: pod.x + 3.6, y: pod.y + 1.8, z: pod.z + 3.0, color: new THREE.Color(0x7dffb0), intensity: 34, dist: 15, on: true, haloSize: 2.2, haloAlpha: 0.2 },
      { x: pod.x - 4.5, y: pod.y + 2.2, z: pod.z - 4.2, color: new THREE.Color(0x7f95ff), intensity: 44, dist: 20, on: true, haloSize: 3.0, haloAlpha: 0.18 }
    );
  }

  async buildWorld(seed, cfg, onProgress) {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
    }
    const world = new World(WORLD_W, WORLD_H, WORLD_D, cfg.biome);
    this.world = world;
    this.gen = generateWorld(world, seed, cfg);
    world.rebuildNavAll();
    world.updateFlow(this.gen.spawn.x, this.gen.spawn.y + 0.6, this.gen.spawn.z);
    this.scene.add(world.group);
    this.menuCenter = new THREE.Vector3(this.gen.pod.x, this.gen.pod.y + 2.5, this.gen.pod.z);
    this.applyBiome();
    this.fx.world = world;
    await world.buildAll(onProgress);
  }

  disposeMission() {
    this.clearMenuProps();
    if (this.bosco) this.bosco.dispose();
    if (this.squad) this.squad.dispose();
    if (this.weapons) this.weapons.dispose();
    if (this.enemies) this.enemies.dispose();
    if (this.mission) this.mission.dispose();
    this.bosco = null;
    this.squad = null;
    this.weapons = null;
    this.enemies = null;
    this.mission = null;
    this.director = null;
    this.player = null;
    this.scanWave.active = false;
    TERRAIN_UNIFORMS.uScanStrength.value = 0;
    this.fx.clear();
    this.audio.bossMode = false;
    this.audio.stopAllLoops();
    this.hud.reset();
  }

  async ensureMenuWorld() {
    if (this.world) return;
    const cfg = { mission: 'mining', biome: this.save.last.biome || 'crystal', length: 1 };
    await this.buildWorld((Math.random() * 1e9) | 0, cfg, null);
    const g = this.gen;
    this.menuCenter = new THREE.Vector3(g.pod.x, g.pod.y + 2.5, g.pod.z);
    this.buildMenuShowcase();
  }

  // ---------- 状态切换 ----------
  async toHub(tab) {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.show(false);
    this.ui.showHub(tab || 'mission');
    this.audio.bossMode = false;
    this.audio.setIntensity(0.03);
    this.lamp.intensity = 9;
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();
    await this.ensureMenuWorld();
  }

  async showTitle() {
    this.state = 'menu';
    this.hud.show(false);
    this.ui.showTitle();
    this.lamp.intensity = 9;
    await this.ensureMenuWorld();
  }

  async startMission(cfg) {
    if (this.state === 'loading') return;
    this.state = 'loading';
    const fullCfg = { mutator: 'none', complexity: 2, ...cfg };
    this.lastCfg = { ...fullCfg };
    // 只往存档 last 写入服务端契约内的 5 个字段
    this.save.last = {
      cls: fullCfg.cls,
      mission: fullCfg.mission,
      biome: fullCfg.biome,
      length: fullCfg.length,
      hazard: fullCfg.hazard,
    };
    this.saveNow();
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.show(false);
    this.disposeMission();
    this.ui.showLoading('空降舱发射中…', 0.05);
    await new Promise((r) => setTimeout(r, 50));
    const seed = fullCfg.seed ? (Number(fullCfg.seed) | 0) : (Math.random() * 1e9) | 0;
    await this.buildWorld(seed, fullCfg, (f) => this.ui.setLoading(0.1 + f * 0.8, '正在钻穿玄岩星地层…'));
    this.ui.setLoading(0.95, '部署矿骡与岩蜂 X-17 无人机…');
    await new Promise((r) => setTimeout(r, 25));

    const beerUsed = this.activeBeer;
    this.missionBeer = beerUsed;
    this.activeBeer = null;

    const stats = computeStats(this.save.upgrades, beerUsed, fullCfg.mutator);
    this.stats = { kills: 0, mined: 0 };
    this.time = 0;
    this.player = new Player(this, fullCfg.cls, stats);
    const sp = this.gen.spawn;
    this.player.pos.set(sp.x, sp.y, sp.z);
    this.player.safe.copy(this.player.pos);
    const pod = this.gen.pod;
    if (Number.isFinite(this.gen.spawnYaw)) {
      this.player.yaw = this.gen.spawnYaw;
      this.player.pitch = 0.04;
    } else {
      this.player.yaw = Math.atan2(-(pod.x - sp.x), -(pod.z - sp.z)) + Math.PI * 0.72;
      this.player.pitch = 0.22;
    }
    this.weapons = new WeaponSystem(this, fullCfg.cls, stats, this.save.upgrades);
    this.weapons.refillAll();
    const squadMode = fullCfg.squadMode || 'squad';
    let teamScale = { budgetMul: 1.0, largeHpMul: 0.86, bossHpMul: 0.76 };
    if (squadMode === 'squad') {
      teamScale = { budgetMul: 1.24, largeHpMul: 1.12, bossHpMul: 1.14 };
    } else if (squadMode === 'coop' && Array.isArray(fullCfg.roster)) {
      const humans = Math.max(1, fullCfg.roster.filter((r) => !r.isBot).length);
      const bots = Math.max(0, fullCfg.roster.filter((r) => r.isBot).length);
      teamScale = {
        budgetMul: 1 + 0.24 * (humans - 1) + 0.08 * bots,
        largeHpMul: 0.86 + 0.14 * humans + 0.04 * bots,
        bossHpMul: 0.76 + 0.24 * humans + 0.06 * bots,
      };
    }
    this.enemies = new EnemySystem(this);
    const hz = HAZARDS[fullCfg.hazard - 1] || HAZARDS[1];
    this.enemies.setHazard(hz, fullCfg.mutator, teamScale);
    this.director = new Director(this, hz, this.gen.spec, fullCfg.mutator, teamScale);
    this.mission = new Mission(this, fullCfg);
    // 生成洞窟穹顶蛰伏的捕食触手（+ 黄金矿潮或终末宝库稀有概率生成黄金巨爆虫！）
    for (const lc of this.gen.leeches || []) {
      this.enemies.spawn('leech', lc.x, lc.y, lc.z, { state: 'chase' });
    }
    const vault = (this.gen.rooms || []).find((r) => r.role === 'vault');
    if (vault && Math.random() < (fullCfg.mutator === 'goldrush' ? 0.35 : 0.12)) {
      const gy = this.world.groundBelow(vault.x, vault.floor + 3, vault.z, 6);
      if (gy !== null) this.enemies.spawn('gold_detonator', vault.x, gy, vault.z, { state: 'chase' });
    }
    if (squadMode === 'solo') {
      this.bosco = new Bosco(this, this.save.upgrades);
      this.squad = null;
    } else {
      this.bosco = null;
      this.squad = new SquadSystem(this, { mode: squadMode, roster: fullCfg.roster });
    }
    this.lamp.intensity = 10.5;
    this.state = 'playing';
    this.ui.hideAll();
    this.hud.show(true);
    this.applyTouchSetting();
    this.input.enabled = true;
    this.audio.init();
    this.audio.setIntensity(0.05);
    if (!this.autotest && !this.input.touchMode) this.input.requestLock();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.exitLock();
    this.audio.stopAllLoops();
    this.ui.showPause();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.hideAll();
    this.input.enabled = true;
    if (!this.input.touchMode) this.input.requestLock();
    this.clock = performance.now();
  }

  abandon() {
    if (!this.mission) {
      this.toHub('mission');
      return;
    }
    this.mission.failReason = 'abandon';
    this.endMission(this.mission.computeResults(false));
  }

  endMission(res) {
    const s = this.save;
    this.state = 'results';
    this.input.enabled = false;
    this.input.exitLock();
    this.audio.bossMode = false;
    this.audio.stopAllLoops();
    this.hud.show(false);
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();

    s.credits += res.credits;
    for (const k in res.minerals) s.minerals[k] = (s.minerals[k] || 0) + res.minerals[k];
    s.stats.missions++;
    if (res.success) {
      s.stats.successes++;
      s.stats.bestHazard = Math.max(s.stats.bestHazard || 0, res.hazard.level);
    }
    s.stats.kills += res.kills;
    s.stats.mined += res.mined;
    s.stats.time += res.time;
    const cs = s.classes[res.cls];
    cs.xp += res.xp;
    res.leveled = false;
    while (cs.xp >= xpForLevel(cs.level)) {
      cs.xp -= xpForLevel(cs.level);
      cs.level++;
      res.leveled = true;
    }
    this.saveNow();
    this.audio.play(res.success ? 'levelup' : 'fail', { vol: 0.8 });
    this.ui.showResults(res);
  }

  // ---------- 主循环 ----------
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    let dt = (now - this.clock) / 1000;
    this.clock = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0) dt = 0.001;
    this.fps += (1 / dt - this.fps) * 0.05;
    this.frame++;
    try {
      this.update(dt);
      this.render(dt);
    } catch (e) {
      if (!this._err) {
        this._err = true;
        console.error('LOOP ERROR', e && e.stack ? e.stack : e);
      }
    }
    this.input.endFrame();
  }

  update(dt) {
    const st = this.state;
    TERRAIN_UNIFORMS.uTime.value += dt;

    if (this.scanWave.active) {
      this.scanWave.t += dt;
      const k = this.scanWave.t / this.scanWave.dur;
      if (k >= 1) {
        this.scanWave.active = false;
        TERRAIN_UNIFORMS.uScanStrength.value = 0;
      } else {
        TERRAIN_UNIFORMS.uScanRadius.value = k * this.scanWave.maxR;
        TERRAIN_UNIFORMS.uScanStrength.value = (1 - k) * (1 - k * 0.45);
      }
    }

    if (this.cinePass) {
      this.cinePass.uniforms.uTime.value = TERRAIN_UNIFORMS.uTime.value;
      const caBase = this.settings.quality === 'high' ? 0.00055 : 0.0003;
      this.cinePass.uniforms.uCA.value = caBase + Math.min(0.004, this.fx.shake * 0.0038);
    }

    if (st === 'playing') {
      this.time += dt;
      this.player.update(dt);
      this.weapons.update(dt);
      this.mission.update(dt);
      if (this.bosco) this.bosco.update(dt);
      if (this.squad) this.squad.update(dt);
      if (this.coop) this.coop.tick(dt);
      this.enemies.update(dt);
      this.director.update(dt);
      this.world.flushNavDirty();
      this.world.updateDirty(8);
      this.fx.update(dt, this.camera.position);
      this.hud.update(dt);
      this.lamp.intensity = this.player.lampOn ? 11.8 : 0;
      this.lampBeam.visible = this.player.lampOn && this.settings.quality !== 'low';
      this.cavernRim.castShadow = false;
      if (this.input.hit('KeyL')) {
        this.player.lampOn = !this.player.lampOn;
        this.audio.play('ui', { vol: 0.35, pitch: this.player.lampOn ? 1.3 : 0.7 });
      }
      // 真实归一化相机右向量（修复立体声声像）
      this.audio.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, Math.cos(this.player.yaw), -Math.sin(this.player.yaw));
      this.ambientParticles(dt);
    } else if (st === 'menu' || st === 'results' || st === 'boot') {
      this.menuT += dt;
      this.lampBeam.visible = false;
      this.cavernRim.castShadow = this.settings.quality !== 'low';
      if (this.world && this.menuCenter) {
        const a = this.menuT * 0.09 + 0.55;
        const c = this.menuCenter;
        const r = 9.2;
        const cam = this.camera;
        cam.position.set(c.x + Math.cos(a) * r, c.y + 1.4 + Math.sin(this.menuT * 0.28) * 0.65, c.z + Math.sin(a) * r);
        cam.rotation.order = 'YXZ';
        cam.lookAt(c.x, c.y + 0.3, c.z);
        this.lamp.intensity = 15.5;
        if (this.menuBosco) {
          this.menuBosco.rL.rotation.y += dt * 32;
          this.menuBosco.rR.rotation.y -= dt * 32;
          this.menuBosco.g.position.y = this.menuBosco.base.y + Math.sin(this.menuT * 2.2) * 0.25;
          this.menuBosco.g.rotation.y = Math.sin(this.menuT * 0.6) * 0.7 + 0.5;
        }
        this.fx.update(dt, cam.position);
        this.ambientParticles(dt);
        this.world.updateDirty(4);
      }
    }
  }

  ambientParticles(dt) {
    const w = this.world;
    if (!w) return;
    const b = w.biome;
    const cam = this.camera.position;
    const rate = b.particles === 'snow' ? 56 : b.particles === 'ember' ? 34 : b.particles === 'spore' ? 28 : 20;
    this._amb = (this._amb || 0) + dt * rate;
    while (this._amb >= 1) {
      this._amb -= 1;
      const x = cam.x + (Math.random() - 0.5) * 24, y = cam.y + (Math.random() - 0.35) * 10, z = cam.z + (Math.random() - 0.5) * 24;
      if (w.sample(x, y, z) > -0.3) continue;
      const col = b.particleColor;
      const color = new THREE.Color(col[0], col[1], col[2]);
      if (b.particles === 'snow') this.fx.p(x, y, z, (Math.random() - 0.5) * 1.6 - 0.9, -1.2 - Math.random(), (Math.random() - 0.5) * 1.6, 4.2, 0.085, 0.075, color, 0.85, 0, 0, false);
      else if (b.particles === 'ember') this.fx.p(x, y, z, (Math.random() - 0.5) * 0.9, 0.65 + Math.random() * 1.1, (Math.random() - 0.5) * 0.9, 3.6, 0.08, 0.02, color, 1.0, -0.22, 0.3, true, true);
      else if (b.particles === 'spore') this.fx.p(x, y, z, (Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.55, 5.2, 0.1, 0.13, color, 0.62, 0, 0, true);
      else this.fx.p(x, y, z, (Math.random() - 0.5) * 0.35, -0.12 + (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.35, 5.5, 0.06, 0.055, color, 0.48, 0, 0, true);
    }
  }

  render(dt) {
    if (this.useComposer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}
