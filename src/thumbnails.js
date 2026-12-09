// 实时离屏 3D PBR 工作室缩略图引擎：复用游戏真实高精度 3D 模型与分层着色器（金属/折射水晶/SSS 植物/异虫）
// 生成职业半身像、五大群系微缩生态沙盘、深渊酒吧精酿酒杯、异虫图鉴（含未解锁剪影）、伙伴与 3D 矿石标本，零外部资源且结果按需懒缓存。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BIOMES, RES } from './materials.js';
import { TERRAIN_UNIFORMS } from './world.js';
import { BEERS } from './data.js';
import {
  buildDwarf, buildEnemyModels, buildBosco, buildLootbug,
  buildDeco, buildCeilDeco, buildFlora, buildHazard, buildSecondary,
  splitCrystalGeo,
  S_PAINT, S_STEEL, S_BRASS, S_GRIP, S_WOOD, S_CRYSTAL, S_SKIN,
  CB, LTH, SP, TR, SEG,
} from './models.js';

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _tmpColor = new THREE.Color();

// Pass 1 影棚渐变背板（先于 3D 模型渲染到 HDR 目标，让透明折射 crystalMat 与背板发生真实物理叠加，杜绝二次 alpha 变暗！）
const THUMB_BG_FRAG = `
  uniform vec3 uBgInner;
  uniform vec3 uBgOuter;
  varying vec2 vUv;
  void main() {
    vec2 d = vUv - vec2(0.5, 0.44);
    float r = length(d * vec2(1.02, 1.18));
    vec3 bg = mix(uBgInner, uBgOuter, smoothstep(0.04, 0.94, r));
    gl_FragColor = vec4(bg, 1.0);
  }
`;

// Pass 2 后处理着色器：精确 ACES Filmic 色调映射 + 柔和暗角 + sRGB 编码
const THUMB_POST_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const THUMB_POST_FRAG = `
  uniform sampler2D tScene;
  uniform float uExposure;
  uniform float uVignette;
  varying vec2 vUv;

  vec3 aces(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 toSrgb(vec3 c) {
    return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }

  void main() {
    vec3 col = aces(texture2D(tScene, vUv).rgb * uExposure);
    vec2 d = vUv - vec2(0.5, 0.48);
    float r = length(d * vec2(1.04, 1.12));
    col *= 1.0 - uVignette * smoothstep(0.36, 1.12, r);
    gl_FragColor = vec4(toSrgb(clamp(col, 0.0, 1.0)), 1.0);
  }
`;

// 将 S_CRYSTAL 的白色顶点染色为群系/矿物目标宝石色
function tintCrystalGeo(geo, rgbArr) {
  if (!geo) return null;
  const g = geo.clone();
  const col = g.attributes.color;
  if (!col) return g;
  const [tr, tg, tb] = rgbArr;
  for (let i = 0; i < col.count; i++) {
    const r = col.getX(i), gg = col.getY(i), b = col.getZ(i);
    if (r > 0.9 && gg > 0.9 && b > 0.9) {
      col.setXYZ(i, r * tr, gg * tg, b * tb);
    }
  }
  col.needsUpdate = true;
  return g;
}

function addSplitObject(parent, geo, opaqueMat, crystalMat, crystalTint = null) {
  const { opaque, crystal } = splitCrystalGeo(geo);
  const disposables = [];
  if (opaque) {
    const m = new THREE.Mesh(opaque, opaqueMat);
    parent.add(m);
    disposables.push(opaque);
  }
  if (crystal) {
    const cg = crystalTint ? tintCrystalGeo(crystal, crystalTint) : crystal;
    if (cg !== crystal) disposables.push(crystal);
    const m = new THREE.Mesh(cg, crystalMat);
    m.renderOrder = 2;
    parent.add(m);
    disposables.push(cg);
  }
  return disposables;
}

// 3D 深渊酒吧重装矮人精酿酒杯模型（金属拉丝钢体 + 锻造黄铜箍环 + 通透发光精酿液窗 + 溢出立体绵密泡沫冠）
function buildBeerTankard(hexColor) {
  const cBrew = new THREE.Color(hexColor).getHex();
  const parts = [
    // 底座与收腰厚重钢制杯身
    LTH([
      [0.34, 0.0], [0.36, 0.05], [0.31, 0.09], [0.33, 0.16],
      [0.30, 0.45], [0.28, 0.72], [0.31, 0.80], [0.27, 0.82],
    ], 10, 0x3b4454, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    // 3 道锻造黄铜装甲箍带
    TR(0.325, 0.032, 0xe2a830, 0.04, 0, 0.14, 0, Math.PI / 2, 0, 0, 14, S_BRASS),
    TR(0.305, 0.028, 0xe2a830, 0.04, 0, 0.46, 0, Math.PI / 2, 0, 0, 14, S_BRASS),
    TR(0.295, 0.030, 0xe2a830, 0.04, 0, 0.76, 0, Math.PI / 2, 0, 0, 14, S_BRASS),
    // 发光精酿液位视窗条 + 杯顶发光酒面（由 crystalMat 渲染通透液体光晕！）
    LTH([[0.306, 0.19], [0.294, 0.43], [0.286, 0.72]], 10, cBrew, 0.65, 0, 0, 0, 0, 0, 0, 0, S_CRYSTAL),
    LTH([[0.01, 0.79], [0.265, 0.79], [0.275, 0.74]], 10, cBrew, 0.85, 0, 0, 0, 0, 0, 0, 0, S_CRYSTAL),
    // 工业粗犷 C 形把手（钢柱+黄铜接头）
    SEG(0.29, 0.66, 0, 0.50, 0.62, 0, 0.085, 0x626e82, 0, 0.075, 6, S_STEEL),
    SEG(0.50, 0.62, 0, 0.52, 0.24, 0, 0.085, 0x4b5566, 0, 0.085, 6, S_GRIP),
    SEG(0.52, 0.24, 0, 0.30, 0.18, 0, 0.085, 0x626e82, 0, 0.075, 6, S_STEEL),
    CB(0.11, 0.11, 0.12, 0.02, 0xe2a830, 0.04, 0.33, 0.65, 0, 0, 0, 0, S_BRASS),
    CB(0.11, 0.11, 0.12, 0.02, 0xe2a830, 0.04, 0.34, 0.19, 0, 0, 0, 0, S_BRASS),
    // 丰盈绵密奶油泡沫顶冠 + 挂壁溢流沫滴
    SP(0.23, 2, 0xfff3d8, 0.18, 0.0, 0.88, 0.0, 1.15, 0.78, 1.12, 0, 0, 0, 0.025, S_SKIN),
    SP(0.16, 2, 0xfff8e8, 0.22, -0.14, 0.85, 0.10, 1.05, 0.82, 1.0, 0, 0, 0, 0.02, S_SKIN),
    SP(0.15, 2, 0xfff5de, 0.20, 0.15, 0.84, 0.08, 1.02, 0.85, 1.02, 0, 0, 0, 0.02, S_SKIN),
    SP(0.14, 2, 0xfff6e2, 0.20, 0.02, 0.86, -0.15, 1.0, 0.78, 1.05, 0, 0, 0, 0.02, S_SKIN),
    SP(0.11, 2, 0xfffaf0, 0.24, -0.05, 0.96, 0.03, 1.08, 0.72, 1.02, 0, 0, 0, 0.015, S_SKIN),
    // 挂沿绵密流沫
    SP(0.085, 1, 0xfff4dc, 0.16, -0.24, 0.74, 0.18, 0.75, 1.25, 0.75, 0, 0, 0.15, 0.01, S_SKIN),
    SP(0.06, 1, 0xfff4dc, 0.16, -0.25, 0.62, 0.20, 0.68, 1.35, 0.68, 0, 0, 0.12, 0.01, S_SKIN),
    SP(0.072, 1, 0xfff4dc, 0.16, 0.08, 0.72, 0.26, 0.78, 1.2, 0.72, 0.12, 0, 0, 0.01, S_SKIN),
  ];
  // 金属箍铆钉点缀
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    parts.push(SP(0.024, 0, 0xffe094, 0.08, Math.cos(a) * 0.33, 0.46, Math.sin(a) * 0.33, 1, 1, 1, 0, 0, 0, 0, S_BRASS));
  }
  return mergeGeometries(parts, false);
}

// 3D 矿物标本簇（深色母岩基座 + 黄金锻造金块 / 赤铁金属棱晶 / 透明折射六棱宝石晶簇）
function buildMineralSpecimen(key) {
  const res = RES[key] || RES.gold;
  const hex = new THREE.Color(res.color).getHex();
  const isGold = key === 'gold';
  const isMagnite = key === 'magnite';
  const surf = isGold ? S_BRASS : isMagnite ? S_STEEL : S_CRYSTAL;
  const glow = isGold ? 0.04 : isMagnite ? 0.10 : 0.44;
  const parts = [
    // 深色火山板岩母岩基座
    LTH([[0.54, 0], [0.50, 0.14], [0.38, 0.24], [0.01, 0.28]], 7, 0x262d3d, 0, 0, 0, 0, 0, 0.4, 0, 0.055, S_GRIP),
    SP(0.32, 1, 0x313a4d, 0, -0.18, 0.10, 0.12, 1.1, 0.55, 1.0, 0, 0.8, 0, 0.04, S_GRIP),
  ];
  if (isGold) {
    // 24K 纯金脉块与多面锻造金锭结晶（纯金属镜像反光，绝不用塑料黄发光！）
    const nuggets = [
      [0.02, 0.30, 0.02, 0.24, 1.15, 0.92, 0.98, 0.2, 0.5, 0.1],
      [-0.22, 0.22, 0.14, 0.17, 1.25, 0.82, 0.90, -0.3, 1.2, 0.4],
      [0.22, 0.24, -0.08, 0.18, 0.95, 1.10, 1.15, 0.4, 2.1, -0.2],
      [0.08, 0.20, 0.24, 0.14, 1.10, 0.80, 0.95, 0.1, 0.9, 0.5],
      [-0.10, 0.28, -0.20, 0.15, 1.05, 0.95, 0.85, -0.2, 1.7, -0.3],
    ];
    for (const [x, y, z, r, sx, sy, sz, rx, ry, rz] of nuggets) {
      parts.push(SP(r, 1, 0xf2b422, glow, x, y, z, sx, sy, sz, rx, ry, rz, 0.04, S_BRASS));
    }
  } else if (isMagnite) {
    // 炽铜玄铁层叠方柱晶簇
    const bars = [
      [0.0, 0.14, 0.0, 0.22, 0.72, 0.22, 0.10, 0.3, -0.08],
      [-0.20, 0.12, 0.12, 0.16, 0.52, 0.16, 0.26, 0.9, 0.24],
      [0.20, 0.12, -0.10, 0.18, 0.56, 0.18, -0.22, 1.5, -0.28],
      [0.12, 0.10, 0.20, 0.14, 0.38, 0.14, 0.32, 2.2, -0.18],
    ];
    for (const [x, y, z, w, h, d, rx, ry, rz] of bars) {
      parts.push(CB(w, h, d, 0.03, 0xd85c24, glow, x, y + h * 0.42, z, rx, ry, rz, S_STEEL));
    }
    parts.push(SP(0.14, 1, 0xff9a38, 0.9, 0.02, 0.34, 0.08, 1.0, 0.65, 1.0, 0, 0, 0, 0.02, S_CRYSTAL));
  } else {
    // 通透折射六棱晶体簇（主晶 + 5 根黄金角副晶）
    const spires = [
      [0.0, 0.0, 0.88, 0.17, 0.08, 0.2, -0.06],
      [0.20, 0.10, 0.64, 0.13, 0.24, 1.1, -0.34],
      [-0.20, 0.12, 0.58, 0.12, 0.22, 2.2, 0.36],
      [0.08, -0.20, 0.54, 0.11, -0.32, 3.4, -0.18],
      [-0.14, -0.18, 0.44, 0.10, -0.28, 4.6, 0.32],
      [0.26, -0.08, 0.38, 0.085, -0.16, 5.5, -0.44],
    ];
    for (const [x, z, h, r, rx, ry, rz] of spires) {
      parts.push(LTH([[r * 1.08, 0], [r * 0.92, h * 0.60], [r * 0.64, h * 0.82], [0.01, h]], 6, hex, glow, x, 0.14, z, rx, ry, rz, 0, surf));
    }
  }
  return mergeGeometries(parts, false);
}

// 构建 5 大群系微缩 3D PBR 洞穴生态沙盘（全部采用游戏真实 3D 地形基座 + 折射水晶/精雕蘑菇/火山玄武/盐晶/冰川 + 活体生态植物）
function buildBiomeDiorama(G, biomeId, scene) {
  const b = BIOMES[biomeId] || BIOMES.crystal;
  const disposables = [];
  const root = new THREE.Group();
  scene.add(root);

  const rockHexA = new THREE.Color(...b.rockA).getHex();
  const rockHexB = new THREE.Color(...b.rockB).getHex();
  const rockHexC = new THREE.Color(...b.rockC).getHex();

  // 洞底基岩坡地 + 自然错落低矮岩脊（绝不出现生硬的左右大圆包剪影！）
  const baseParts = [
    LTH([[4.4, -0.55], [4.0, -0.06], [2.6, 0.08], [0.01, 0.12]], 12, rockHexA, 0, 0, -0.04, 0, 0, 0.3, 0, 0.10, S_GRIP),
    LTH([[1.55, -0.4], [1.28, 0.35], [0.78, 0.92], [0.01, 1.18]], 6, rockHexB, 0, -2.15, -0.1, -1.75, 0.12, 0.5, -0.14, 0.12, S_GRIP),
    LTH([[1.62, -0.4], [1.34, 0.42], [0.84, 1.04], [0.01, 1.32]], 6, rockHexB, 0, 2.20, -0.1, -1.85, -0.10, 1.4, 0.16, 0.12, S_GRIP),
    LTH([[1.35, -0.35], [1.10, 0.24], [0.62, 0.58], [0.01, 0.72]], 7, rockHexC, 0, 0.12, -0.08, -2.35, 0.08, 0.8, 0, 0.10, S_GRIP),
  ];
  if (biomeId === 'magma') {
    // 熔火核心地面炽热熔岩裂隙池
    baseParts.push(
      LTH([[2.45, -0.06], [2.2, 0.01], [0.01, 0.02]], 10, 0xff5a12, 1.55, 0.1, 0.0, 0.35, 0, 0, 0, 0.02, S_CRYSTAL),
      SP(0.85, 1, 0xffb830, 1.9, -0.6, 0.04, 0.55, 1.4, 0.12, 0.55, 0, 0.35, 0, 0.03, S_CRYSTAL)
    );
  } else if (biomeId === 'glacial') {
    // 冰封岩层皑皑白雪表层
    baseParts.push(
      LTH([[3.4, -0.02], [2.9, 0.09], [1.5, 0.14], [0.01, 0.16]], 12, 0xd8eefb, 0.05, 0, -0.02, 0.1, 0, 0.2, 0, 0.06, S_SKIN)
    );
  }
  const baseGeo = mergeGeometries(baseParts, false);
  disposables.push(...addSplitObject(root, baseGeo, G.propMat, G.crystalMat));
  disposables.push(baseGeo);

  const placeProp = (geo, x, y, z, ry, s, matMode, tint = null) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.scale.setScalar(s);
    if (matMode === 'flora') {
      disposables.push(...addSplitObject(g, geo, G.floraMat, G.crystalMat, tint));
    } else if (matMode === 'crystal') {
      disposables.push(...addSplitObject(g, geo, G.propMat, G.crystalMat, tint));
    } else {
      const m = new THREE.Mesh(geo, G.propMat);
      g.add(m);
    }
    disposables.push(geo);
    root.add(g);
  };

  const placeCeil = (geo, x, y, z, ry, s, matMode, tint = null) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.scale.setScalar(s);
    if (matMode === 'flora') {
      disposables.push(...addSplitObject(g, geo, G.floraMat, G.crystalMat, tint));
    } else {
      disposables.push(...addSplitObject(g, geo, G.propMat, G.crystalMat, tint));
    }
    disposables.push(geo);
    root.add(g);
  };

  if (biomeId === 'crystal') {
    placeProp(buildDeco('crystal', 0), -0.65, 0.0, -0.15, 0.45, 0.84, 'crystal', b.decoColorA);
    placeProp(buildDeco('crystal', 1), 0.92, 0.0, -0.45, -0.85, 0.88, 'crystal', b.decoColorB);
    placeProp(buildDeco('crystal', 0), 1.75, 0.08, -1.15, 1.4, 0.56, 'crystal', b.decoColorA);
    placeProp(buildFlora('crystal', 0), 0.15, 0.02, 0.58, 0.3, 0.85, 'flora');
    placeProp(buildFlora('crystal', 1), -1.45, 0.02, 0.42, 1.8, 0.88, 'flora');
    placeCeil(buildCeilDeco('crystal', 0), -0.15, 2.55, -0.65, 0.4, 0.78, 'crystal', b.decoColorA);
    placeCeil(buildCeilDeco('crystal', 0), 1.25, 2.50, -0.95, 2.1, 0.66, 'crystal', b.decoColorB);
  } else if (biomeId === 'fungus') {
    // 全 3D 精雕荧光伞菇 + 褶皱鸡油杯菇 + 羽状洞穴蕨 + 发光灯笼草（彻底告别旧版丑陋三角+圆柱！）
    placeProp(buildDeco('mushroom', 0), -0.45, 0.0, -0.18, 0.4, 0.96, 'flora');
    placeProp(buildDeco('mushroom', 1), 0.98, 0.0, 0.08, -0.65, 0.98, 'flora');
    placeProp(buildFlora('fungus', 0), -1.55, 0.02, 0.28, 0.8, 1.0, 'flora');
    placeProp(buildFlora('fungus', 1), 0.25, 0.02, 0.62, 2.2, 0.92, 'flora');
    placeProp(buildDeco('mushroom', 0), 1.55, 0.10, -1.15, 2.5, 0.72, 'flora');
    placeCeil(buildCeilDeco('mushroom', 0), 0.22, 2.48, -0.45, 0.5, 0.82, 'flora');
  } else if (biomeId === 'magma') {
    placeProp(buildDeco('magma', 0), -0.62, 0.0, -0.15, 0.35, 0.92, 'crystal', b.decoColorA);
    placeProp(buildDeco('magma', 1), 0.95, 0.0, -0.38, -0.7, 0.96, 'crystal', b.decoColorB);
    placeProp(buildHazard('geyser'), 0.22, 0.02, 0.42, 0.5, 0.72, 'crystal', [1.0, 0.52, 0.14]);
    placeProp(buildFlora('magma', 0), -1.45, 0.02, 0.35, 0.9, 1.0, 'flora');
    placeProp(buildFlora('magma', 1), 1.48, 0.02, 0.45, -1.1, 0.95, 'flora');
  } else if (biomeId === 'salt') {
    placeProp(buildDeco('salt', 0), -0.58, 0.0, -0.12, 0.35, 0.92, 'crystal', b.decoColorA);
    placeProp(buildDeco('salt', 1), 0.96, 0.0, -0.40, -0.8, 0.94, 'crystal', b.decoColorB);
    placeProp(buildDeco('salt', 0), -1.62, 0.06, -0.85, 1.9, 0.68, 'crystal', b.decoColorB);
    placeProp(buildFlora('salt', 0), 0.32, 0.02, 0.55, 0.4, 0.95, 'flora');
    placeProp(buildFlora('salt', 1), -1.25, 0.02, 0.52, 1.5, 0.90, 'flora');
    placeCeil(buildCeilDeco('salt', 0), 0.18, 2.52, -0.60, 0.8, 0.76, 'crystal', b.decoColorA);
  } else {
    // glacial
    placeProp(buildDeco('ice', 0), -0.60, 0.0, -0.15, 0.5, 0.88, 'crystal', b.decoColorA);
    placeProp(buildDeco('ice', 1), 0.94, 0.0, -0.35, -0.6, 0.92, 'crystal', b.decoColorB);
    placeProp(buildFlora('glacial', 0), 0.18, 0.04, 0.58, 0.4, 0.98, 'flora');
    placeProp(buildFlora('glacial', 1), -1.42, 0.04, 0.42, 1.6, 0.95, 'flora');
    placeCeil(buildCeilDeco('ice', 0), -0.12, 2.55, -0.55, 0.2, 0.78, 'crystal', b.decoColorA);
    placeCeil(buildCeilDeco('ice', 0), 1.32, 2.50, -0.85, 2.2, 0.68, 'crystal', b.decoColorB);
  }

  return disposables;
}

export class ThumbnailStudio {
  constructor(G) {
    this.G = G;
    this.cache = new Map();
    this._rts = new Map();
    this._envRT = null;
    this._enemyModels = null;
    this._dwarfModels = {};
    this._postScene = null;
    this._postCam = null;
    this._postMat = null;
    this._silhouetteMat = null;
  }

  _ensurePost() {
    if (this._postScene) return;
    this._postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    this._bgScene = new THREE.Scene();
    this._bgMat = new THREE.ShaderMaterial({
      uniforms: {
        uBgInner: { value: new THREE.Color(0x162235) },
        uBgOuter: { value: new THREE.Color(0x070b14) },
      },
      vertexShader: THUMB_POST_VERT,
      fragmentShader: THUMB_BG_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this._bgScene.add(new THREE.Mesh(quadGeo, this._bgMat));

    this._postScene = new THREE.Scene();
    this._postMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        uExposure: { value: 1.18 },
        uVignette: { value: 0.28 },
      },
      vertexShader: THUMB_POST_VERT,
      fragmentShader: THUMB_POST_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this._postScene.add(new THREE.Mesh(quadGeo, this._postMat));
  }

  _ensureEnv() {
    if (this._envRT) return this._envRT.texture;
    const G = this.G;
    if (!G || !G.pmrem) return null;
    const es = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x1a263a, side: THREE.BackSide })
    );
    es.add(dome);
    const panel = (w, h, col, px, py, pz) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
      );
      m.position.set(px, py, pz);
      m.lookAt(0, 0, 0);
      es.add(m);
    };
    // 高对比影棚柔光箱：让 24K 黄金、拉丝枪钢、半透明水晶折射面都有清晰高光条纹！
    panel(12, 6, 0xfff2dc, 0, 11, 5);
    panel(8, 9, 0xffe4b4, -10, 5, 8);
    panel(7, 9, 0x8be2ff, 11, 4, -5);
    panel(6, 5, 0xffd078, 8, 7, 7);
    panel(10, 4, 0x5c82b8, 0, -9, 6);
    this._envRT = G.pmrem.fromScene(es, 0.04);
    es.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    return this._envRT.texture;
  }

  _ensureSilhouetteMat() {
    if (this._silhouetteMat) return this._silhouetteMat;
    this._silhouetteMat = new THREE.ShaderMaterial({
      uniforms: {
        uRimCol: { value: new THREE.Color(0xcfd6de) },
      },
      vertexShader: `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uRimCol;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
          float rim = pow(1.0 - ndv, 2.25);
          vec3 col = vec3(0.024, 0.026, 0.030) + uRimCol * (rim * 1.15 + 0.05);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return this._silhouetteMat;
  }

  _getRT(w, h) {
    const k = `${w}x${h}`;
    let pair = this._rts.get(k);
    if (!pair) {
      const isGL2 = this.G.renderer.capabilities.isWebGL2;
      const hdr = new THREE.WebGLRenderTarget(w, h, {
        format: THREE.RGBAFormat,
        type: isGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      const ldr = new THREE.WebGLRenderTarget(w, h, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false,
      });
      pair = { hdr, ldr, pixels: new Uint8Array(w * h * 4) };
      this._rts.set(k, pair);
    }
    return pair;
  }

  _renderToDataUrl(outW, outH, {
    ssaa = 1.5,
    bgInner = 0x162235,
    bgOuter = 0x070b14,
    rimUniform = null,
    exposure = 1.18,
    vignette = 0.26,
    build,
  }) {
    const G = this.G;
    if (!G || !G.renderer || !G.propMat) return '';
    this._ensurePost();
    const renderer = G.renderer;
    const rw = Math.round(outW * ssaa);
    const rh = Math.round(outH * ssaa);
    const { hdr, ldr, pixels } = this._getRT(rw, rh);

    const scene = new THREE.Scene();
    scene.environment = this._ensureEnv() || G.scene.environment;
    const camera = new THREE.PerspectiveCamera(34, rw / rh, 0.05, 80);

    const disposables = build(scene, camera) || [];

    // 完整保存并恢复主渲染器状态与共享边缘光 Uniform（绝不污染主画面或引起闪屏）
    const prevRT = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevRim = TERRAIN_UNIFORMS.uRimColor.value.clone();
    if (rimUniform !== null) TERRAIN_UNIFORMS.uRimColor.value.setHex(rimUniform);

    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(hdr);
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);

    // 1) 先画线性 HDR 工作室渐变背板，再叠加 3D 实体与真半透明折射水晶层
    this._bgMat.uniforms.uBgInner.value.setHex(bgInner).multiplyScalar(0.95);
    this._bgMat.uniforms.uBgOuter.value.setHex(bgOuter).multiplyScalar(0.85);
    renderer.render(this._bgScene, this._postCam);
    renderer.render(scene, camera);

    // 2) ACES Filmic + 柔暗角 + sRGB 输出到 LDR
    this._postMat.uniforms.tScene.value = hdr.texture;
    this._postMat.uniforms.uExposure.value = exposure;
    this._postMat.uniforms.uVignette.value = vignette;

    renderer.setRenderTarget(ldr);
    renderer.clear(true, false, false);
    renderer.render(this._postScene, this._postCam);

    renderer.readRenderTargetPixels(ldr, 0, 0, rw, rh, pixels);

    // 还原渲染器与着色器全局状态
    TERRAIN_UNIFORMS.uRimColor.value.copy(prevRim);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAutoClear;
    renderer.shadowMap.autoUpdate = prevShadowAuto;

    // 释放本次临时几何体（缓存的共用模型除外）
    for (const d of disposables) {
      if (d && typeof d.dispose === 'function') d.dispose();
    }

    // 翻转 Y 轴并高质量超采样降采样到目标尺寸（边缘极致锐利无锯齿）
    const srcCv = document.createElement('canvas');
    srcCv.width = rw;
    srcCv.height = rh;
    const sctx = srcCv.getContext('2d');
    const img = sctx.createImageData(rw, rh);
    const rowBytes = rw * 4;
    for (let y = 0; y < rh; y++) {
      const srcOff = (rh - 1 - y) * rowBytes;
      img.data.set(pixels.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
    }
    sctx.putImageData(img, 0, 0);

    const outCv = document.createElement('canvas');
    outCv.width = outW;
    outCv.height = outH;
    const octx = outCv.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(srcCv, 0, 0, outW, outH);
    return outCv.toDataURL('image/png');
  }

  // ---------- 1. 四大职业 3D PBR 英雄半身像 ----------
  classPortrait(clsId) {
    const key = `cls:${clsId}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    const theme = {
      driller:  { bgA: 0x2a241d, bgB: 0x0c0d0f, rim: 0xe2b074, key: 0xf4f2ee },
      engineer: { bgA: 0x2b1e1e, bgB: 0x0c0d0f, rim: 0xd9756c, key: 0xf4f2ee },
      gunner:   { bgA: 0x1d261d, bgB: 0x0c0d0f, rim: 0x8bc26c, key: 0xf4f2ee },
      scout:    { bgA: 0x1c232b, bgB: 0x0c0d0f, rim: 0x82b4d9, key: 0xf0f4f8 },
    }[clsId] || { bgA: 0x22252a, bgB: 0x0c0d0f, rim: 0xd0d4d8, key: 0xf4f4f4 };

    const url = this._renderToDataUrl(168, 168, {
      ssaa: 1.5,
      bgInner: theme.bgA,
      bgOuter: theme.bgB,
      rimUniform: theme.rim,
      exposure: 1.24,
      vignette: 0.30,
      build: (scene, cam) => {
        if (!this._dwarfModels[clsId]) this._dwarfModels[clsId] = buildDwarf(clsId);
        const md = this._dwarfModels[clsId];
        const grp = new THREE.Group();
        const disposables = [];
        disposables.push(...addSplitObject(grp, md.body, G.propMat, G.crystalMat));
        const armG = new THREE.Group();
        armG.position.set(0.34, 0.92, 0);
        armG.rotation.x = 0.08;
        disposables.push(...addSplitObject(armG, md.armR, G.propMat, G.crystalMat));
        grp.add(armG);
        const supM = new THREE.Mesh(md.supportArm, G.propMat);
        grp.add(supM);
        scene.add(grp);

        // 英雄 3/4 胸像构图（矮人模型面朝 -Z，从左前方仰角微拍突出头盔、发光护目镜、胡须与肩甲）
        cam.fov = 31;
        cam.updateProjectionMatrix();
        cam.position.set(-0.54, 1.38, -1.32);
        cam.lookAt(0.03, 1.22, -0.06);

        scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x1e1918, 0.85));
        const keyL = new THREE.DirectionalLight(theme.key, 2.35);
        keyL.position.set(-2.2, 3.0, -2.6);
        scene.add(keyL);
        const rimL = new THREE.DirectionalLight(theme.rim, 2.8);
        rimL.position.set(2.4, 2.2, 1.8);
        scene.add(rimL);
        const fillL = new THREE.PointLight(theme.rim, 2.2, 5.5);
        fillL.position.set(0.85, 1.15, -0.8);
        scene.add(fillL);
        return disposables;
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  // ---------- 2. 五大群系 3D PBR 微缩生态沙盘横幅 ----------
  biomeArt(biomeId) {
    const key = `biome:${biomeId}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    const palettes = {
      crystal: { bgA: 0x142b5e, bgB: 0x050918, key: 0xbce6ff, rimA: 0x52e5ff, rimB: 0xb078ff, hemiA: 0x6f98e0, hemiB: 0x0c132b, exp: 1.24 },
      fungus:  { bgA: 0x163822, bgB: 0x050e08, key: 0xeaffd6, rimA: 0x62f2a2, rimB: 0xffd258, hemiA: 0x76b874, hemiB: 0x0c1b0e, exp: 1.28 },
      magma:   { bgA: 0x451508, bgB: 0x0e0402, key: 0xffcaa0, rimA: 0xff6e1e, rimB: 0xffc84a, hemiA: 0xc26e48, hemiB: 0x260903, exp: 1.24 },
      salt:    { bgA: 0x4d1d1a, bgB: 0x100505, key: 0xffe8da, rimA: 0xffa8b4, rimB: 0xffc494, hemiA: 0xc98272, hemiB: 0x260d0a, exp: 1.22 },
      glacial: { bgA: 0x193f68, bgB: 0x06101c, key: 0xe6f8ff, rimA: 0x82e6ff, rimB: 0x88b4ff, hemiA: 0x9cd2f0, hemiB: 0x102438, exp: 1.22 },
    };
    const pal = palettes[biomeId] || palettes.crystal;
    const url = this._renderToDataUrl(400, 168, {
      ssaa: 1.25,
      bgInner: pal.bgA,
      bgOuter: pal.bgB,
      rimUniform: pal.rimA,
      exposure: pal.exp,
      vignette: 0.24,
      build: (scene, cam) => {
        scene.fog = new THREE.FogExp2(pal.bgB, 0.13);
        const disposables = buildBiomeDiorama(G, biomeId, scene);
        cam.fov = 33;
        cam.updateProjectionMatrix();
        cam.position.set(0.18, 1.22, 3.78);
        cam.lookAt(0.06, 0.82, -0.25);

        scene.add(new THREE.HemisphereLight(pal.hemiA, pal.hemiB, 1.05));
        const keyL = new THREE.DirectionalLight(pal.key, 2.05);
        keyL.position.set(-2.5, 4.8, 3.6);
        scene.add(keyL);
        const rimA = new THREE.PointLight(pal.rimA, 14, 9.5, 1.35);
        rimA.position.set(-1.6, 1.8, 1.4);
        scene.add(rimA);
        const rimB = new THREE.PointLight(pal.rimB, 13, 9.5, 1.35);
        rimB.position.set(1.9, 1.6, 0.8);
        scene.add(rimB);
        const backL = new THREE.PointLight(pal.rimA, 10, 9.0, 1.4);
        backL.position.set(0.0, 2.3, -1.8);
        scene.add(backL);
        return disposables;
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  // ---------- 3. 深渊酒吧 3D PBR 精酿酒杯 ----------
  beerArt(beerId, hexColor) {
    const key = `beer:${beerId}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    const b = BEERS.find((x) => x.id === beerId);
    const colHex = hexColor || (b && b.color) || '#f5a623';
    const c = new THREE.Color(colHex);
    const bgA = c.clone().multiplyScalar(0.28).getHex();

    const url = this._renderToDataUrl(120, 120, {
      ssaa: 1.5,
      bgInner: bgA,
      bgOuter: 0x0a0b0d,
      exposure: 1.24,
      vignette: 0.34,
      build: (scene, cam) => {
        const geo = buildBeerTankard(colHex);
        const grp = new THREE.Group();
        grp.rotation.y = -0.36;
        const disposables = addSplitObject(grp, geo, G.propMat, G.crystalMat);
        disposables.push(geo);
        scene.add(grp);

        cam.fov = 30;
        cam.updateProjectionMatrix();
        cam.position.set(-0.32, 0.84, 1.98);
        cam.lookAt(0.04, 0.50, 0.0);

        scene.add(new THREE.HemisphereLight(0xffe9c8, 0x1a1510, 0.92));
        const keyL = new THREE.DirectionalLight(0xfff1d6, 2.25);
        keyL.position.set(-2.4, 3.2, 2.6);
        scene.add(keyL);
        const rimL = new THREE.DirectionalLight(c.getHex(), 2.6);
        rimL.position.set(2.2, 1.8, -1.4);
        scene.add(rimL);
        const glowL = new THREE.PointLight(c.getHex(), 3.2, 4.5);
        glowL.position.set(-0.4, 0.45, 0.85);
        scene.add(glowL);
        return disposables;
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  // ---------- 4. 异星图鉴 3D PBR 敌人（含未解锁悬疑轮廓剪影） ----------
  enemyArt(id, known = true) {
    const key = `enemy:${id}:${known ? 1 : 0}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    if (!this._enemyModels) this._enemyModels = buildEnemyModels();
    const md = this._enemyModels[id];
    if (!md) return '';

    const accentMap = {
      swarmer: 0xe87a48, grunt: 0xd97882, slasher: 0xff524a, exploder: 0xffb838,
      spitter: 0x99f048, webspitter: 0xd070ff, warden: 0xff6ad5, praetorian: 0xa8f244,
      mactera: 0x70c8ff, dreadnought: 0xff6e2e, oppressor: 0x82ff4a,
      detonator: 0xff7a1a, gold_detonator: 0xffe066, leech: 0xff3b52,
    };
    const rimHex = known ? (accentMap[id] || 0xd4d8dc) : 0xcfd6de;
    const bgA = known ? _tmpColor.setHex(rimHex).multiplyScalar(0.16).getHex() : 0x181a1d;

    const url = this._renderToDataUrl(196, 118, {
      ssaa: 1.2,
      bgInner: bgA,
      bgOuter: 0x0a0b0d,
      exposure: known ? 1.22 : 1.12,
      vignette: 0.34,
      build: (scene, cam) => {
        const grp = new THREE.Group();
        const mat = known ? G.enemyMat : this._ensureSilhouetteMat();
        if (!known) this._silhouetteMat.uniforms.uRimCol.value.setHex(0xd2d8de);
        for (const g of [md.body, md.legsA, md.legsB]) {
          if (g) grp.add(new THREE.Mesh(g, mat));
        }
        grp.rotation.y = 0.56;
        grp.updateMatrixWorld(true);
        _box.setFromObject(grp);
        _box.getSize(_size);
        _box.getCenter(_center);
        scene.add(grp);

        const maxDim = Math.max(_size.x * 0.72, _size.y * 1.12, _size.z * 0.78, 0.45);
        cam.fov = 34;
        cam.updateProjectionMatrix();
        const dist = maxDim * 2.15;
        cam.position.set(_center.x + dist * 0.16, _center.y + maxDim * 0.36, _center.z + dist);
        cam.lookAt(_center.x, _center.y, _center.z);

        scene.add(new THREE.HemisphereLight(0xd4e2ff, 0x161218, 0.88));
        const keyL = new THREE.DirectionalLight(0xfff0dc, 2.25);
        keyL.position.set(-2.5, 4.2, 3.4);
        scene.add(keyL);
        const rimL = new THREE.DirectionalLight(rimHex, 2.75);
        rimL.position.set(2.8, 2.0, -2.4);
        scene.add(rimL);
        return [];
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  // ---------- 5. 伙伴与中立生态（博斯科 / 黄金战利品甲虫） ----------
  companionArt(kind) {
    const key = `comp:${kind}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    const isBosco = kind === 'bosco';
    const url = this._renderToDataUrl(200, 128, {
      ssaa: 1.4,
      bgInner: isBosco ? 0x1c2228 : 0x262118,
      bgOuter: 0x0a0b0d,
      exposure: 1.22,
      vignette: 0.30,
      build: (scene, cam) => {
        const grp = new THREE.Group();
        const disposables = [];
        if (isBosco) {
          const bm = buildBosco();
          disposables.push(...addSplitObject(grp, bm.body, G.propMat, G.crystalMat));
          const rL = new THREE.Mesh(bm.rotorL, G.propMat);
          const rR = new THREE.Mesh(bm.rotorR, G.propMat);
          rL.position.set(-0.48, 0.2, 0);
          rR.position.set(0.48, 0.2, 0);
          rL.rotation.y = 0.5;
          rR.rotation.y = -0.35;
          grp.add(rL, rR);
          disposables.push(bm.body, bm.rotorL, bm.rotorR);
          grp.rotation.set(0.08, -0.45, 0.04);
        } else {
          const geo = buildLootbug(true);
          disposables.push(...addSplitObject(grp, geo, G.propMat, G.crystalMat));
          disposables.push(geo);
          grp.rotation.y = 0.62;
        }
        grp.updateMatrixWorld(true);
        _box.setFromObject(grp);
        _box.getSize(_size);
        _box.getCenter(_center);
        scene.add(grp);

        const maxDim = Math.max(_size.x * 0.72, _size.y * 1.15, _size.z * 0.78, 0.5);
        cam.fov = 32;
        cam.updateProjectionMatrix();
        const dist = maxDim * 2.18;
        cam.position.set(_center.x + dist * 0.14, _center.y + maxDim * 0.36, _center.z + dist);
        cam.lookAt(_center.x, _center.y, _center.z);

        scene.add(new THREE.HemisphereLight(0xdceeff, 0x1b1612, 0.95));
        const keyL = new THREE.DirectionalLight(0xfff1da, 2.35);
        keyL.position.set(-2.5, 3.6, 3.2);
        scene.add(keyL);
        const rimL = new THREE.DirectionalLight(isBosco ? 0x52e5ff : 0xffcc4a, 2.7);
        rimL.position.set(2.6, 2.0, -2.0);
        scene.add(rimL);
        return disposables;
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  // ---------- 6. 3D PBR 矿石标本与副目标（24K 黄金 / 折射晶矿 / 幽光菌盖 / 岩壁圣花 / 化石） ----------
  mineralArt(minKey) {
    const key = `min:${minKey}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    const res = RES[minKey] || RES.gold;
    const c = new THREE.Color(res.color);
    const bgA = c.clone().multiplyScalar(0.24).getHex();

    const url = this._renderToDataUrl(104, 104, {
      ssaa: 1.25,
      bgInner: bgA,
      bgOuter: 0x0a0b0d,
      exposure: 1.24,
      vignette: 0.32,
      build: (scene, cam) => {
        const geo = buildMineralSpecimen(minKey);
        const grp = new THREE.Group();
        grp.rotation.y = 0.45;
        const disposables = addSplitObject(grp, geo, G.propMat, G.crystalMat);
        disposables.push(geo);
        grp.updateMatrixWorld(true);
        _box.setFromObject(grp);
        _box.getSize(_size);
        _box.getCenter(_center);
        scene.add(grp);

        const maxDim = Math.max(_size.x, _size.y, _size.z, 0.5);
        cam.fov = 30;
        cam.updateProjectionMatrix();
        const dist = maxDim * 2.12;
        cam.position.set(_center.x + dist * 0.25, _center.y + maxDim * 0.52, _center.z + dist * 0.92);
        cam.lookAt(_center.x, _center.y, _center.z);

        scene.add(new THREE.HemisphereLight(0xdcebff, 0x16141a, 0.92));
        const keyL = new THREE.DirectionalLight(0xfff2dc, 2.4);
        keyL.position.set(-2.2, 3.6, 2.8);
        scene.add(keyL);
        const rimL = new THREE.DirectionalLight(c.getHex(), 2.8);
        rimL.position.set(2.4, 2.2, -2.0);
        scene.add(rimL);
        return disposables;
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  secondaryArt(secId) {
    const key = `sec:${secId}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const G = this.G;
    const rimHex = secId === 'boolo' ? 0xb47aff : secId === 'bloom' ? 0xffe484 : 0xd8b482;
    const bgA = _tmpColor.setHex(rimHex).multiplyScalar(0.22).getHex();

    const url = this._renderToDataUrl(104, 104, {
      ssaa: 1.25,
      bgInner: bgA,
      bgOuter: 0x0a0b0d,
      exposure: 1.24,
      vignette: 0.32,
      build: (scene, cam) => {
        const geo = buildSecondary(secId);
        const grp = new THREE.Group();
        const useFlora = secId === 'boolo' || secId === 'bloom';
        const disposables = addSplitObject(grp, geo, useFlora ? G.floraMat : G.propMat, G.crystalMat);
        disposables.push(geo);
        if (secId === 'bloom') {
          grp.rotation.set(-0.32, 0.28, 0);
        } else {
          grp.rotation.y = 0.42;
        }
        grp.updateMatrixWorld(true);
        _box.setFromObject(grp);
        _box.getSize(_size);
        _box.getCenter(_center);
        scene.add(grp);

        const maxDim = Math.max(_size.x, _size.y, _size.z, 0.5);
        cam.fov = 31;
        cam.updateProjectionMatrix();
        const dist = maxDim * 2.10;
        cam.position.set(_center.x + dist * 0.22, _center.y + maxDim * 0.42, _center.z + dist * 0.94);
        cam.lookAt(_center.x, _center.y, _center.z);

        scene.add(new THREE.HemisphereLight(0xdcebff, 0x16141a, 0.95));
        const keyL = new THREE.DirectionalLight(0xfff2dc, 2.3);
        keyL.position.set(-2.2, 3.4, 3.0);
        scene.add(keyL);
        const rimL = new THREE.DirectionalLight(rimHex, 2.75);
        rimL.position.set(2.4, 2.0, -2.0);
        scene.add(rimL);
        return disposables;
      },
    });
    if (url) this.cache.set(key, url);
    return url;
  }

  dispose() {
    for (const pair of this._rts.values()) {
      pair.hdr.dispose();
      pair.ldr.dispose();
    }
    this._rts.clear();
    if (this._envRT) this._envRT.dispose();
    this._envRT = null;
    this.cache.clear();
  }
}
