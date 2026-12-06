// 游戏总控：渲染、状态机、任务生命周期、存档
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { World } from './world.js';
import { generateWorld, WORLD_W, WORLD_H, WORLD_D } from './worldgen.js';
import { FX } from './fx.js';
import { AudioSys } from './audio.js';
import { Input } from './input.js';
import { HUD } from './hud.js';
import { UI } from './ui.js';
import { Player } from './player.js';
import { WeaponSystem } from './weapons.js';
import { EnemySystem } from './enemies.js';
import { Director } from './director.js';
import { Mission } from './mission.js';
import { buildViewModels, buildProjectiles, buildSentry, buildEgg, buildResupply, glowMat } from './models.js';
import { loadSave, writeSave, resetSave } from './save.js';
import { UPGRADES, upgradeCost, xpForLevel, CLASSES, HAZARDS } from './data.js';

export function computeStats(up) {
  const t = (id) => up[id] || 0;
  return {
    maxHp: 25 * t('armor'),
    maxShield: 15 * t('shieldcap'),
    shieldRate: 14 + 5 * t('shieldcap'),
    shieldDelay: 3.6 - 0.45 * t('shieldcap'),
    ammoMul: 1 + 0.2 * t('ammo'),
    digMul: 1 + 0.15 * t('pickaxe'),
    meleeMul: 1 + 0.3 * t('pickaxe'),
    flareMax: 4 + 2 * t('flares'),
    flareLife: 16 + 5 * t('flares'),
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

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 16 / 9, 0.05, 220);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x050505, 1);
    this.scene.add(this.hemi);
    this.lamp = new THREE.SpotLight(0xfff0d8, 7, 70, 0.72, 0.85, 0.6);
    this.lamp.position.set(0, 0.05, 0);
    this.lamp.target.position.set(0, -0.05, -1);
    this.camera.add(this.lamp, this.lamp.target);
    this.glow = new THREE.PointLight(0xdfe8ff, 1.5, 12, 1.0);
    this.camera.add(this.glow);

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.26, 0.45, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.input = new Input(canvas);
    this.audio = new AudioSys();
    this.fx = new FX(this.scene, null);
    this.hud = new HUD(this, uiRoot);
    this.ui = new UI(this, uiRoot);

    this.viewModels = buildViewModels();
    this.projModels = buildProjectiles();
    this.sentryModel = buildSentry();
    this.eggModel = buildEgg();
    this.resupplyModel = buildResupply();
    this.propMat = glowMat({ roughness: 0.55, metalness: 0.3, lightScale: 1.0, glowScale: 0.42 });
    this.viewMat = glowMat({ roughness: 0.45, metalness: 0.4, lightScale: 0.22, glowScale: 0.35 });
    this.enemyMat = glowMat({ roughness: 0.55, metalness: 0.12, lightScale: 0.7, glowScale: 0.7 });

    this.world = null;
    this.gen = null;
    this.player = null;
    this.weapons = null;
    this.enemies = null;
    this.director = null;
    this.mission = null;
    this.menuT = 0;
    this.lastCfg = null;

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });
    this.input.onLockChange = (locked) => {
      if (!locked && this.state === 'playing' && !this.autotest) this.pause();
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.state === 'paused') {
        // Esc 无法直接重新锁定指针，需点击按钮
      }
      if (e.code === 'KeyP' && this.state === 'playing') this.pause();
    });
    this.applySettings();
    this.resize();
    this.clock = performance.now();
    this.frame = 0;
    this.fps = 60;
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---------- 设置 / 存档 ----------
  applySettings() {
    const s = this.settings;
    this.audio.setVolume(s.vol);
    this.audio.setMusicVolume(s.music);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.fx.shakeScale = s.shake;
    const q = s.quality;
    const pr = q === 'low' ? 1 : q === 'med' ? Math.min(window.devicePixelRatio || 1, 1.25) : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    this.useComposer = q !== 'low';
    this.resize();
  }

  saveNow() {
    writeSave(this.save);
  }

  resetProgress() {
    this.save = resetSave();
    this.settings = this.save.settings;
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

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fx.setViewport(h * this.renderer.getPixelRatio(), this.camera.fov);
  }

  // ---------- 世界 ----------
  applyBiome() {
    const b = this.world.biome;
    this.scene.background = new THREE.Color(b.sky[0], b.sky[1], b.sky[2]);
    this.scene.fog = new THREE.FogExp2(new THREE.Color(b.fog[0], b.fog[1], b.fog[2]), b.fogDensity);
    this.hemi.color.setRGB(b.ambientColor[0], b.ambientColor[1], b.ambientColor[2]);
    this.hemi.groundColor.setRGB(b.fog[0] * 0.6, b.fog[1] * 0.6, b.fog[2] * 0.6);
    this.hemi.intensity = b.ambient * 1.5;
    this.fx.setFog(b.fogDensity);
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
    this.applyBiome();
    this.fx.world = world;
    await world.buildAll(onProgress);
  }

  disposeMission() {
    if (this.weapons) this.weapons.dispose();
    if (this.enemies) this.enemies.dispose();
    if (this.mission) this.mission.dispose();
    this.weapons = null;
    this.enemies = null;
    this.mission = null;
    this.director = null;
    this.player = null;
    this.fx.clear();
    this.audio.stopAllLoops();
    this.hud.reset();
  }

  async ensureMenuWorld() {
    if (this.world) return;
    const cfg = { mission: 'mining', biome: this.save.last.biome || 'crystal', length: 1 };
    await this.buildWorld((Math.random() * 1e9) | 0, cfg, null);
    const g = this.gen;
    this.menuCenter = new THREE.Vector3(g.pod.x, g.pod.y + 2.5, g.pod.z);
  }

  // ---------- 状态切换 ----------
  async toHub(tab) {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.show(false);
    this.ui.showHub(tab || 'mission');
    this.audio.setIntensity(0.03);
    this.lamp.intensity = 9;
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
    this.lastCfg = { ...cfg };
    this.save.last = { ...cfg };
    this.saveNow();
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.show(false);
    this.disposeMission();
    this.ui.showLoading('空降舱发射中…', 0.05);
    await new Promise((r) => setTimeout(r, 60));
    const seed = (Math.random() * 1e9) | 0;
    await this.buildWorld(seed, cfg, (f) => this.ui.setLoading(0.1 + f * 0.8, '空降舱发射中…'));
    this.ui.setLoading(0.95, '部署中…');
    await new Promise((r) => setTimeout(r, 30));

    const stats = computeStats(this.save.upgrades);
    this.stats = { kills: 0, mined: 0 };
    this.time = 0;
    this.player = new Player(this, cfg.cls, stats);
    const sp = this.gen.spawn;
    this.player.pos.set(sp.x, sp.y, sp.z);
    this.player.safe.copy(this.player.pos);
    const pod = this.gen.pod;
    this.player.yaw = Math.atan2(-(pod.x - sp.x), -(pod.z - sp.z)) + Math.PI * 0.75;
    this.player.pitch = 0.25;
    this.weapons = new WeaponSystem(this, cfg.cls, stats, this.save.upgrades);
    this.weapons.refillAll();
    this.enemies = new EnemySystem(this);
    this.enemies.setHazard(HAZARDS[cfg.hazard - 1] || HAZARDS[1]);
    this.director = new Director(this, HAZARDS[cfg.hazard - 1] || HAZARDS[1], this.gen.spec);
    this.mission = new Mission(this, cfg);
    this.lamp.intensity = 10;
    this.state = 'playing';
    this.ui.hideAll();
    this.hud.show(true);
    this.input.enabled = true;
    this.audio.init();
    this.audio.setIntensity(0.05);
    if (!this.autotest) this.input.requestLock();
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
    this.input.requestLock();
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
    this.audio.stopAllLoops();
    this.hud.show(false);
    // 应用收益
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
    if (st === 'playing') {
      this.time += dt;
      this.player.update(dt);
      this.weapons.update(dt);
      this.mission.update(dt);
      this.enemies.update(dt);
      this.director.update(dt);
      // 地形脏块
      this.world.flushNavDirty();
      this.world.updateDirty(8);
      this.fx.update(dt, this.camera.position);
      this.hud.update(dt);
      // 灯光随状态
      this.lamp.intensity = this.player.lampOn ? 10 : 0;
      if (this.input.hit('KeyL')) this.player.lampOn = !this.player.lampOn;
      const f = this.player.forward(_fwd);
      this.audio.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, -f.z, f.x);
      // 环境粒子
      this.ambientParticles(dt);
    } else if (st === 'menu' || st === 'results' || st === 'boot') {
      this.menuT += dt;
      if (this.world && this.menuCenter) {
        const a = this.menuT * 0.07;
        const c = this.menuCenter;
        const r = 8.5;
        const cam = this.camera;
        cam.position.set(c.x + Math.cos(a) * r, c.y + 1.5 + Math.sin(this.menuT * 0.2) * 0.8, c.z + Math.sin(a) * r);
        cam.rotation.order = 'YXZ';
        cam.lookAt(c.x, c.y + 0.5, c.z);
        this.lamp.intensity = 9;
        this.fx.update(dt, cam.position);
        this.ambientParticles(dt);
        this.world.updateDirty(4);
      }
    } else if (st === 'paused' || st === 'loading') {
      // 冻结
    }
  }

  ambientParticles(dt) {
    const w = this.world;
    if (!w) return;
    const b = w.biome;
    const cam = this.camera.position;
    const rate = b.particles === 'snow' ? 46 : b.particles === 'ember' ? 26 : b.particles === 'spore' ? 20 : 9;
    this._amb = (this._amb || 0) + dt * rate;
    while (this._amb >= 1) {
      this._amb -= 1;
      const x = cam.x + (Math.random() - 0.5) * 22, y = cam.y + (Math.random() - 0.3) * 9, z = cam.z + (Math.random() - 0.5) * 22;
      if (w.sample(x, y, z) > -0.3) continue;
      const col = b.particleColor;
      const color = new THREE.Color(col[0], col[1], col[2]);
      if (b.particles === 'snow') this.fx.p(x, y, z, (Math.random() - 0.5) * 1.5 - 0.8, -1.2 - Math.random(), (Math.random() - 0.5) * 1.5, 4, 0.09, 0.09, color, 0.8, 0, 0);
      else if (b.particles === 'ember') this.fx.p(x, y, z, (Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.9, (Math.random() - 0.5) * 0.8, 3.5, 0.08, 0.02, color, 1, -0.2, 0.3);
      else if (b.particles === 'spore') this.fx.p(x, y, z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5, 5, 0.1, 0.14, color, 0.5, 0, 0);
      else this.fx.p(x, y, z, (Math.random() - 0.5) * 0.3, -0.15, (Math.random() - 0.5) * 0.3, 5, 0.05, 0.05, color, 0.35, 0, 0);
    }
  }

  render(dt) {
    if (this.useComposer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}

const _fwd = new THREE.Vector3();
