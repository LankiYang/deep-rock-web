// 材质 / 群系 / 矿物定义
import * as THREE from 'three';

export const MAT = {
  AIR: 0,
  ROCK: 1,
  BEDROCK: 2,
  NITRA: 3,
  MORKITE: 4,
  GOLD: 5,
  REDSUGAR: 6,
  CROPPA: 7,
  ENOR: 8,
  JADIZ: 9,
  MAGNITE: 10,
  BITTER: 11,
  DIRT: 12,
  ORGANIC: 13,
  EGG: 14,
  COCOON: 15,
  PLATFORM: 16,
  HARD: 17,
};

// 资源 key（与存档/结算对应）
export const RES = {
  nitra: { name: '硝晶', color: '#d9534a', desc: '呼叫补给仓的必需品' },
  morkite: { name: '墨晶', color: '#3fd0c9', desc: '主要任务目标矿物' },
  gold: { name: '黄金', color: '#f2c14e', desc: '通用货币' },
  redsugar: { name: '红糖晶', color: '#ff3b6b', desc: '挖到即回复生命，不进背包' },
  croppa: { name: '翠矿', color: '#6fd67a', desc: '升级材料' },
  enor: { name: '紫珍珠', color: '#c07ff0', desc: '升级材料' },
  jadiz: { name: '黄玉', color: '#d7e84a', desc: '升级材料' },
  magnite: { name: '赤铁', color: '#f08a3c', desc: '升级材料' },
  bitter: { name: '苦晶', color: '#ff7ac8', desc: '稀有矿物，价值连城' },
};

const C = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// glow: 自发光强度（配合 bloom）；hard: 硬度（1=十字镐一下挖穿）
export const MAT_INFO = [];
MAT_INFO[MAT.AIR] = { name: '空气', color: [0, 0, 0], glow: 0, hard: 0 };
MAT_INFO[MAT.ROCK] = { name: '岩层', color: C('#6b6f7a'), glow: 0, hard: 1 };
MAT_INFO[MAT.BEDROCK] = { name: '基岩', color: C('#1c1d22'), glow: 0, hard: 99 };
MAT_INFO[MAT.NITRA] = { name: '硝晶', color: C('#d9534a'), glow: 0.25, hard: 1, res: 'nitra' };
MAT_INFO[MAT.MORKITE] = { name: '墨晶', color: C('#35cfc6'), glow: 0.55, hard: 1, res: 'morkite' };
MAT_INFO[MAT.GOLD] = { name: '黄金', color: C('#f5c542'), glow: 0.45, hard: 1, res: 'gold' };
MAT_INFO[MAT.REDSUGAR] = { name: '红糖晶', color: C('#ff3b6b'), glow: 1.1, hard: 1, res: 'redsugar' };
MAT_INFO[MAT.CROPPA] = { name: '翠矿', color: C('#58d96a'), glow: 0.4, hard: 1, res: 'croppa' };
MAT_INFO[MAT.ENOR] = { name: '紫珍珠', color: C('#b86cf5'), glow: 0.6, hard: 1, res: 'enor' };
MAT_INFO[MAT.JADIZ] = { name: '黄玉', color: C('#d9ec3c'), glow: 0.5, hard: 1, res: 'jadiz' };
MAT_INFO[MAT.MAGNITE] = { name: '赤铁', color: C('#f0822e'), glow: 0.4, hard: 1, res: 'magnite' };
MAT_INFO[MAT.BITTER] = { name: '苦晶', color: C('#ff6fc0'), glow: 1.0, hard: 1, res: 'bitter' };
MAT_INFO[MAT.DIRT] = { name: '压实土', color: C('#8a6a48'), glow: 0, hard: 2 };
MAT_INFO[MAT.ORGANIC] = { name: '有机质', color: C('#b0476e'), glow: 0.25, hard: 1 };
MAT_INFO[MAT.EGG] = { name: '异虫卵', color: C('#f2d24a'), glow: 1.3, hard: 1 };
MAT_INFO[MAT.COCOON] = { name: '虫茧', color: C('#7a3f8f'), glow: 0.35, hard: 1 };
MAT_INFO[MAT.PLATFORM] = { name: '工程平台', color: C('#5b93ad'), glow: 0.22, hard: 1 };
MAT_INFO[MAT.HARD] = { name: '致密岩', color: C('#4a4d58'), glow: 0, hard: 3 };

// ---------- 群系 ----------
export const BIOMES = {
  crystal: {
    id: 'crystal',
    name: '晶簇洞穴',
    desc: '幽蓝晶簇遍布的古老洞穴，视野通透。',
    rockA: C('#5a6a9a'),
    rockB: C('#3c4470'),
    rockC: C('#7d8fc4'),
    fog: C('#0a0f24'),
    fogDensity: 0.018,
    ambient: 0.5,
    ambientColor: C('#66739e'),
    deco: 'crystal',
    decoColorA: C('#7fc4d6'),
    decoColorB: C('#9a8fc8'),
    particles: 'dust',
    particleColor: C('#a9c8dc'),
    sky: C('#070b1c'),
  },
  fungus: {
    id: 'fungus',
    name: '菌沼',
    desc: '潮湿的菌类沼泽，孢子弥漫。',
    rockA: C('#5c6b4a'),
    rockB: C('#3e4a33'),
    rockC: C('#8a9468'),
    fog: C('#0c1408'),
    fogDensity: 0.024,
    ambient: 0.45,
    ambientColor: C('#6f8a5c'),
    deco: 'mushroom',
    decoColorA: C('#8fcf9f'),
    decoColorB: C('#d9c777'),
    particles: 'spore',
    particleColor: C('#b4d6a4'),
    sky: C('#081006'),
  },
  magma: {
    id: 'magma',
    name: '熔火核心',
    desc: '灼热的火山岩层，余烬飘飞。',
    rockA: C('#6e4a42'),
    rockB: C('#42292a'),
    rockC: C('#a05c46'),
    fog: C('#1a0904'),
    fogDensity: 0.022,
    ambient: 0.68,
    ambientColor: C('#a9684a'),
    deco: 'magma',
    decoColorA: C('#d9803f'),
    decoColorB: C('#d9ad62'),
    particles: 'ember',
    particleColor: C('#d99a62'),
    sky: C('#140703'),
  },
  salt: {
    id: 'salt',
    name: '盐坑',
    desc: '干燥的盐晶矿坑，岩壁惨白。',
    rockA: C('#b8a88c'),
    rockB: C('#8c7a62'),
    rockC: C('#e0d2b4'),
    fog: C('#15110b'),
    fogDensity: 0.017,
    ambient: 0.42,
    ambientColor: C('#b5a37f'),
    deco: 'salt',
    decoColorA: C('#fff3d6'),
    decoColorB: C('#d9a88c'),
    particles: 'dust',
    particleColor: C('#d9cdb4'),
    sky: C('#120e09'),
  },
  glacial: {
    id: 'glacial',
    name: '冰封岩层',
    desc: '永冻冰层，暴风雪在洞中呼啸。',
    rockA: C('#8fb4cc'),
    rockB: C('#5f86a6'),
    rockC: C('#d0e8f5'),
    fog: C('#0c1820'),
    fogDensity: 0.021,
    ambient: 0.6,
    ambientColor: C('#9cb6c8'),
    deco: 'ice',
    decoColorA: C('#b4d6e0'),
    decoColorB: C('#8fa8cc'),
    particles: 'snow',
    particleColor: C('#d4e2ea'),
    sky: C('#0a141c'),
  },
};

export const BIOME_ORDER = ['crystal', 'fungus', 'magma', 'salt', 'glacial'];

export function matColorArray(matId, biome, out, o) {
  const info = MAT_INFO[matId];
  if (matId === MAT.ROCK) {
    out[o] = biome.rockA[0];
    out[o + 1] = biome.rockA[1];
    out[o + 2] = biome.rockA[2];
  } else {
    // 矿物/装饰在地形上降低饱和度（UI 与图鉴仍用原色），避免大面积高饱和色块
    const r = info.color[0], g = info.color[1], b = info.color[2];
    const l = (r + g + b) / 3;
    const k = 0.62;
    out[o] = l + (r - l) * k;
    out[o + 1] = l + (g - l) * k;
    out[o + 2] = l + (b - l) * k;
  }
}
