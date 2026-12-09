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
  POD: 18,
  AQUARQ: 19,
  AQUARQ_ROCK: 20,
  SCORCH: 21,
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

// glow: 自发光强度（配合 HDR bloom）；hard: 硬度（1=十字镐一下挖穿）
export const MAT_INFO = [];
MAT_INFO[MAT.AIR] = { name: '空气', color: [0, 0, 0], glow: 0, hard: 0 };
MAT_INFO[MAT.ROCK] = { name: '岩层', color: C('#6b6f7a'), glow: 0, hard: 1 };
MAT_INFO[MAT.BEDROCK] = { name: '基岩', color: C('#181a20'), glow: 0, hard: 99 };
MAT_INFO[MAT.NITRA] = { name: '硝晶', color: C('#d92424'), glow: 0.44, hard: 1, res: 'nitra' };
MAT_INFO[MAT.MORKITE] = { name: '墨晶', color: C('#0eb8b4'), glow: 0.56, hard: 1, res: 'morkite' };
MAT_INFO[MAT.GOLD] = { name: '黄金', color: C('#eba41c'), glow: 0.02, hard: 1, res: 'gold' };
MAT_INFO[MAT.REDSUGAR] = { name: '红糖晶', color: C('#f21d58'), glow: 0.88, hard: 1, res: 'redsugar' };
MAT_INFO[MAT.CROPPA] = { name: '翠矿', color: C('#22cc4a'), glow: 0.44, hard: 1, res: 'croppa' };
MAT_INFO[MAT.ENOR] = { name: '紫珍珠', color: C('#9e42f5'), glow: 0.58, hard: 1, res: 'enor' };
MAT_INFO[MAT.JADIZ] = { name: '黄玉', color: C('#a8de18'), glow: 0.52, hard: 1, res: 'jadiz' };
MAT_INFO[MAT.MAGNITE] = { name: '赤铁', color: C('#d44812'), glow: 0.05, hard: 1, res: 'magnite' };
MAT_INFO[MAT.BITTER] = { name: '苦晶', color: C('#eb2ea8'), glow: 0.86, hard: 1, res: 'bitter' };
MAT_INFO[MAT.DIRT] = { name: '压实土', color: C('#8c6340'), glow: 0, hard: 2 };
MAT_INFO[MAT.ORGANIC] = { name: '有机质', color: C('#b83c6b'), glow: 0.34, hard: 1 };
MAT_INFO[MAT.EGG] = { name: '异虫卵', color: C('#ffe047'), glow: 1.4, hard: 1 };
MAT_INFO[MAT.COCOON] = { name: '虫茧', color: C('#853ca8'), glow: 0.45, hard: 1 };
MAT_INFO[MAT.PLATFORM] = { name: '工程平台', color: C('#eab73b'), glow: 0.14, hard: 1 };
MAT_INFO[MAT.HARD] = { name: '致密岩', color: C('#3e424e'), glow: 0, hard: 3 };
MAT_INFO[MAT.POD] = { name: '空降舱', color: C('#9e7014'), glow: 0, hard: 99 };
MAT_INFO[MAT.AQUARQ] = { name: '耀晶核', color: C('#36f2ff'), glow: 1.55, hard: 1 };
MAT_INFO[MAT.AQUARQ_ROCK] = { name: '耀晶脉岩', color: C('#1f86c4'), glow: 0.64, hard: 1 };
MAT_INFO[MAT.SCORCH] = { name: '焦黑炽岩', color: C('#1c1718'), glow: 0.16, hard: 1 };

// ---------- 群系（还原深岩银河 5 大标志性地貌配色与大气纵深） ----------
export const BIOMES = {
  crystal: {
    id: 'crystal',
    name: '晶簇洞穴',
    desc: '深蓝岩层间林立着电光晶簇，冷峻而通透。',
    rockA: C('#4b5d8f'),
    rockB: C('#293357'),
    rockC: C('#7e96cc'),
    fog: C('#070c22'),
    fogDensity: 0.017,
    ambient: 0.46,
    ambientColor: C('#6277b0'),
    deco: 'crystal',
    decoColorA: C('#63dcff'),
    decoColorB: C('#b084f5'),
    particles: 'dust',
    particleColor: C('#9ed4f5'),
    sky: C('#050919'),
  },
  fungus: {
    id: 'fungus',
    name: '菌沼',
    desc: '潮湿苔藓覆盖的幽绿菌沼，发光孢子弥漫。',
    rockA: C('#4c5c3e'),
    rockB: C('#2c3824'),
    rockC: C('#7e915c'),
    fog: C('#08150c'),
    fogDensity: 0.023,
    ambient: 0.44,
    ambientColor: C('#668c58'),
    deco: 'mushroom',
    decoColorA: C('#68eba8'),
    decoColorB: C('#edd064'),
    particles: 'spore',
    particleColor: C('#9ef0b0'),
    sky: C('#061008'),
  },
  magma: {
    id: 'magma',
    name: '熔火核心',
    desc: '焦黑玄武岩布满炽热熔岩裂隙，火星四溅。',
    rockA: C('#4f3532'),
    rockB: C('#281819'),
    rockC: C('#824b3d'),
    fog: C('#1c0803'),
    fogDensity: 0.021,
    ambient: 0.56,
    ambientColor: C('#b0623f'),
    deco: 'magma',
    decoColorA: C('#ff7d2e'),
    decoColorB: C('#f2b652'),
    particles: 'ember',
    particleColor: C('#ff9640'),
    sky: C('#140502'),
  },
  salt: {
    id: 'salt',
    name: '盐坑',
    desc: '深红陶土沉积峡谷，岩壁嵌满雪白与玫瑰盐晶。',
    rockA: C('#8a3c31'),
    rockB: C('#4c1d1b'),
    rockC: C('#c77d64'),
    fog: C('#1a0a08'),
    fogDensity: 0.017,
    ambient: 0.42,
    ambientColor: C('#ad6f5c'),
    deco: 'salt',
    decoColorA: C('#fae6dc'),
    decoColorB: C('#e08a94'),
    particles: 'dust',
    particleColor: C('#e6c8ba'),
    sky: C('#120705'),
  },
  glacial: {
    id: 'glacial',
    name: '冰封岩层',
    desc: '钴蓝玄冰洞壁与皑皑积雪，寒雾在洞中呼啸。',
    rockA: C('#5c8cb8'),
    rockB: C('#2e527a'),
    rockC: C('#b8e2f8'),
    fog: C('#091826'),
    fogDensity: 0.02,
    ambient: 0.54,
    ambientColor: C('#8db8d8'),
    deco: 'ice',
    decoColorA: C('#96e6ff'),
    decoColorB: C('#7a9ee6'),
    particles: 'snow',
    particleColor: C('#dceef8'),
    sky: C('#07121e'),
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
    const k = matId === MAT.GOLD || matId === MAT.MAGNITE ? 1.0 : 0.74;
    out[o] = l + (r - l) * k;
    out[o + 1] = l + (g - l) * k;
    out[o + 2] = l + (b - l) * k;
  }
}
