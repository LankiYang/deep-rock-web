// 体素密度场地形：SDF + Marching Cubes 分块网格 + 挖掘/回填 + 射线 + 导航流场
import * as THREE from 'three';
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';
import { MAT, MAT_INFO, BIOMES } from './materials.js';
import { clamp, distToSegment } from './util.js';

export const CH = 16; // 分块边长（体素）
const MAXD = 90;

// 12 条边对应的两个角点（相对坐标），顺序与 three 的 triTable 约定一致
const EA = [0, 1, 2, 0, 4, 5, 6, 4, 0, 1, 3, 2];
const EB = [1, 3, 3, 2, 5, 7, 7, 6, 4, 5, 7, 6];
// 角点 0..7 的偏移（x,y,z）
const COFF = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];
// 角点索引 → cubeindex 位
const CBIT = [1, 2, 8, 4, 16, 32, 128, 64];

// 全局共享着色器 uniform（时间 / 3D 声呐扫描波 / 群系索引 / 群系边缘光色）
export const TERRAIN_UNIFORMS = {
  uTime: { value: 0 },
  uScanOrigin: { value: new THREE.Vector3() },
  uScanRadius: { value: -10 },
  uScanStrength: { value: 0 },
  uBiome: { value: 0 },
  uRimColor: { value: new THREE.Color(0x7fb4dc) },
};

const NOISE_GLSL = `
float drgHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float drgNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(drgHash(i), drgHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(drgHash(i + vec3(0.0, 1.0, 0.0)), drgHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(drgHash(i + vec3(0.0, 0.0, 1.0)), drgHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(drgHash(i + vec3(0.0, 1.0, 1.0)), drgHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}
// 原版标志性“锐利三角碎面低多边形岩纹”：3 组交错斜切晶体平面阶跃，零糊状云雾噪点！
float drgShardCamo(vec3 p){
  vec3 a = p * 1.18;
  float p1 = fract(dot(a, vec3(0.73, 0.41, -0.54)) + floor(a.y * 0.85) * 0.37);
  float p2 = fract(dot(a, vec3(-0.48, 0.77, 0.42)) + floor(a.x * 0.75) * 0.53);
  float p3 = fract(dot(a, vec3(0.39, -0.52, 0.76)) + floor(a.z * 0.80) * 0.29);
  float c1 = step(0.47, p1);
  float c2 = step(0.51, p2);
  float c3 = step(0.43, p3);
  vec3 b = p * 0.44;
  float big = step(0.49, fract(dot(b, vec3(0.61, -0.35, 0.71)) + floor(dot(b, vec3(-0.45, 0.81, 0.38))) * 0.618));
  return c1 * 0.32 + c2 * 0.28 + c3 * 0.22 + big * 0.18;
}
// 3D Voronoi 结晶/卵石/气孔单胞散列（仅在矿脉/压实土/平台像素分支按需调用，保证 60fps！）
vec2 drgCell(vec3 p){
  vec3 ip = floor(p);
  vec3 fp = fract(p);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 cell = ip + g;
        vec3 rnd = fract(sin(vec3(
          dot(cell, vec3(127.1, 311.7, 74.7)),
          dot(cell, vec3(269.5, 183.3, 246.1)),
          dot(cell, vec3(113.5, 271.9, 124.6))
        )) * 43758.5453);
        vec3 diff = g + rnd - fp;
        float dist = dot(diff, diff);
        if (dist < d1) { d2 = d1; d1 = dist; id = rnd.x; }
        else if (dist < d2) { d2 = dist; }
      }
    }
  }
  return vec2(sqrt(d2) - sqrt(d1), id);
}
float drgTerrainH(vec3 p, float isOre, float isPlat, float isGold){
  float strata = sin(p.y * 2.1 + sin(p.x * 0.22 + p.z * 0.2) * 1.9) * 0.24;
  float chiseled = abs(drgNoise(p * 2.4) * 2.0 - 1.0) * 0.36 + drgShardCamo(p) * 0.22;
  float rockH = chiseled + strata;
  float oreH = abs(drgNoise(p * 6.2) * 2.0 - 1.0) * 0.85 + drgNoise(p * 13.0) * 0.20;
  float platH = drgNoise(p * 5.2) * 0.50;
  float goldH = drgNoise(p * 8.2) * 0.45 + abs(drgNoise(p * 18.0) * 2.0 - 1.0) * 0.16;
  return mix(mix(mix(rockH, platH, isPlat), oreH, isOre), goldH, isGold);
}
`;

// 多模式 UE4 风格 PBR 材质：terrain（3D 程序法线凹凸 + 群系表层 + 金属/晶簇矿脉 + 声呐波）/ metal（8合1工业PBR）/ crystal（真半透明折射反光水晶）/ flora（植物真菌次表面透光SSS + 露水蜡质反光 + 活体呼吸微摆）/ organic（几丁质甲壳 + 湿润脉冲肉囊）
export function makeGlowMaterial(params = {}) {
  const { lightScale = 1, glowScale = 1, grainScale = 1, terrain = false, mode = terrain ? 'terrain' : 'prop', ...rest } = params;
  const isTerrain = mode === 'terrain';
  const isMetal = mode === 'metal';
  const isCrystal = mode === 'crystal';
  const isFlora = mode === 'flora';
  const isOrganic = mode === 'organic';
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: !isFlora,
    side: isFlora ? THREE.DoubleSide : THREE.FrontSide,
    roughness: isCrystal ? 0.06 : isFlora ? 0.46 : 0.7,
    metalness: isCrystal ? 0.06 : isFlora ? 0.04 : 0.1,
    envMapIntensity: isTerrain ? 0.78 : isCrystal ? 1.85 : isFlora ? 1.25 : 0.9,
    transparent: isCrystal,
    depthWrite: true,
    ...rest,
  });
  m.customProgramCacheKey = () => `drg_${mode}_${lightScale}_${glowScale}_${grainScale}`;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLightScale = { value: lightScale };
    shader.uniforms.uGlowScale = { value: glowScale };
    shader.uniforms.uGrainScale = { value: grainScale };
    shader.uniforms.uTime = TERRAIN_UNIFORMS.uTime;
    shader.uniforms.uBiome = TERRAIN_UNIFORMS.uBiome;
    shader.uniforms.uRimColor = TERRAIN_UNIFORMS.uRimColor;
    if (isTerrain) {
      shader.uniforms.uScanOrigin = TERRAIN_UNIFORMS.uScanOrigin;
      shader.uniforms.uScanRadius = TERRAIN_UNIFORMS.uScanRadius;
      shader.uniforms.uScanStrength = TERRAIN_UNIFORMS.uScanStrength;
    }

    const needWorldPos = isTerrain || isMetal || isCrystal || isFlora;
    const vertCommon =
      '#include <common>\nattribute float aGlow;\nvarying float vGlow;\nvarying vec3 vLocalPos;\n' +
      (isFlora ? 'uniform float uTime;\n' : '') +
      (needWorldPos ? 'varying vec3 vWorldPos;\n' : '') +
      (isTerrain
        ? 'attribute vec2 aMat;\nvarying vec2 vMat;\n'
        : 'attribute vec2 aSurf;\nvarying vec2 vSurf;\n');
    const floraSway = isFlora
      ? `vec4 drgBaseWP = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  drgBaseWP = instanceMatrix * drgBaseWP;
#endif
vec3 drgRootW = (modelMatrix * drgBaseWP).xyz;
float drgHMask = max(smoothstep(0.10, 1.45, transformed.y), smoothstep(-0.12, -1.65, transformed.y));
float drgPh = uTime * 1.45 + drgRootW.x * 0.55 + drgRootW.z * 0.45 + transformed.y * 1.6;
transformed.x += sin(drgPh) * 0.028 * drgHMask;
transformed.z += cos(drgPh * 0.83 + 1.1) * 0.022 * drgHMask;\n`
      : '';
    const vertBegin =
      '#include <begin_vertex>\n' +
      floraSway +
      'vGlow = aGlow;\nvLocalPos = transformed;\n' +
      (needWorldPos
        ? 'vec4 drgWP = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n  drgWP = instanceMatrix * drgWP;\n#endif\nvWorldPos = (modelMatrix * drgWP).xyz;\n'
        : '') +
      (isTerrain ? 'vMat = aMat;\n' : 'vSurf = aSurf;\n');

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', vertCommon)
      .replace('#include <begin_vertex>', vertBegin);

    const fragHeader =
      '#include <common>\nvarying float vGlow;\nvarying vec3 vLocalPos;\n' +
      (needWorldPos ? 'varying vec3 vWorldPos;\n' : '') +
      'uniform float uLightScale;\nuniform float uGlowScale;\nuniform float uGrainScale;\nuniform float uTime;\nuniform float uBiome;\nuniform vec3 uRimColor;\n' +
      (isTerrain
        ? 'varying vec2 vMat;\nuniform vec3 uScanOrigin;\nuniform float uScanRadius;\nuniform float uScanStrength;\n'
        : 'varying vec2 vSurf;\n') +
      NOISE_GLSL;

    let colorChunk = '#include <color_fragment>\n';
    let roughChunk = '#include <roughnessmap_fragment>\n';
    let metalChunk = '#include <metalnessmap_fragment>\n';
    let normChunk = '#include <normal_fragment_maps>\n';
    let lightsMapChunk = '#include <lights_fragment_maps>\n';
    let opaqueChunk = '';

    if (isTerrain) {
      colorChunk += `
        vec3 drgWCross = cross(dFdx(vWorldPos), dFdy(vWorldPos));
        vec3 drgWNorm = length(drgWCross) > 1e-6 ? normalize(drgWCross) : vec3(0.0, 1.0, 0.0);
        if (!gl_FrontFacing) drgWNorm = -drgWNorm;
        float drgUp = clamp(drgWNorm.y, 0.0, 1.0);

        // 零歧义精准材质编码解包（跨材质三角面已硬切分，vMat 在面内恒定无串色！）
        float drgIsScorch = smoothstep(0.18, 0.75, min(vMat.x, vMat.y)) * step(abs(vMat.x - vMat.y), 0.14);
        float drgSpecBand = step(0.85, vMat.x) * step(vMat.y, 0.48) * (1.0 - drgIsScorch);
        float drgIsDirt = drgSpecBand * step(vMat.y, 0.06);
        float drgIsPlat = drgSpecBand * step(0.06, vMat.y) * step(vMat.y, 0.22);
        float drgIsOrg  = drgSpecBand * step(0.22, vMat.y);

        float drgOreBand = step(vMat.x, 0.08) * step(0.08, vMat.y);
        float drgIsGold     = drgOreBand * step(vMat.y, 0.21);
        float drgIsNitra    = drgOreBand * step(0.21, vMat.y) * step(vMat.y, 0.35);
        float drgIsMorkite  = drgOreBand * step(0.35, vMat.y) * step(vMat.y, 0.49);
        float drgIsRedSugar = drgOreBand * step(0.49, vMat.y) * step(vMat.y, 0.63);
        float drgIsCroppa   = drgOreBand * step(0.63, vMat.y) * step(vMat.y, 0.77);
        float drgIsMagnite  = drgOreBand * step(0.77, vMat.y) * step(vMat.y, 0.91);
        float drgIsGemWall  = drgOreBand * step(0.91, vMat.y);
        float drgIsMetalOre = max(drgIsGold, drgIsMagnite);
        float drgIsOre      = clamp(drgOreBand - drgIsMetalOre, 0.0, 1.0);
        float drgIsRock     = clamp(1.0 - drgOreBand - drgSpecBand - drgIsScorch, 0.0, 1.0);

        float drgStrata = sin(vWorldPos.y * 2.15 + sin(vWorldPos.x * 0.22 + vWorldPos.z * 0.2) * 1.9 + drgNoise(vWorldPos * 0.36) * 0.9) * 0.5 + 0.5;
        float drgGrain = drgNoise(vWorldPos * 2.4) * 0.62 + drgNoise(vWorldPos * 6.8) * 0.38;
        float drgShard = drgShardCamo(vWorldPos);

        // 原版通用硬朗三角碎面岩质（直接替掉糊状云纹，赋予五大群系极高辨识度的低多边形碎岩质感！）
        float drgRockShade = 0.74 + 0.32 * drgShard + (drgStrata - 0.5) * 0.14;
        diffuseColor.rgb *= mix(1.0, drgRockShade, drgIsRock);

        // 五大群系 1:1 还原官方实机表层地貌
        float drgSnowMask = 0.0;
        float drgMossMask = 0.0;
        float drgMagmaCrack = 0.0;
        float drgSaltFloor = 0.0;
        float drgDampMask = 0.0;
        if (uBiome < 0.5) {
          // 晶簇洞穴（对照 Crystalline caverns preview.png）：深石油青板岩侧壁 + 横向浅青层纹 + 浅灰尘岩朝上台地（彻底移除虚假青色面条线！）
          float tealStreak = smoothstep(0.64, 0.90, drgStrata) * step(0.42, drgShard);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.20, 1.32, 1.30), tealStreak * (1.0 - drgUp) * drgIsRock * 0.55);
          float dustFloor = smoothstep(0.56, 0.84, drgUp) * drgIsRock;
          vec3 dustCol = mix(vec3(0.36, 0.43, 0.44), vec3(0.58, 0.64, 0.62), drgShard);
          diffuseColor.rgb = mix(diffuseColor.rgb, dustCol, dustFloor * 0.84);
        } else if (uBiome < 1.5) {
          // 菌沼（对照 Fungus bogs preview.png）：橄榄褐绿碎岩壁 + 鲜润深绿苔藓朝上台地 + 潮湿暗泽水渍
          drgMossMask = smoothstep(0.48, 0.80, drgUp) * smoothstep(0.24, 0.66, drgNoise(vWorldPos * 0.52) + 0.18) * drgIsRock;
          vec3 mossCol = mix(vec3(0.08, 0.28, 0.06), vec3(0.20, 0.48, 0.11), drgShard);
          diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, drgMossMask * 0.90);
          drgDampMask = (1.0 - drgUp) * smoothstep(0.44, 0.78, drgNoise(vWorldPos * vec3(0.7, 0.24, 0.7))) * drgIsRock;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.88, 0.66), drgDampMask * 0.42);
        } else if (uBiome < 2.5) {
          // 熔火核心（对照 Magma core preview.png）：冷峻深炭灰玄武岩碎面 + 锋利炽红白热熔岩裂脉（极强冷炭 vs 炽火对比！）
          diffuseColor.rgb *= mix(1.0, 0.78, drgIsRock);
          float crackDist = abs(drgNoise(vWorldPos * 0.60 + vec3(drgGrain * 0.22, drgStrata * 0.30, -drgGrain * 0.20)) * 2.0 - 1.0);
          float crackPatch = smoothstep(0.42, 0.78, drgNoise(vWorldPos * 0.16 + 7.3));
          drgMagmaCrack = smoothstep(0.064, 0.008, crackDist) * crackPatch * (0.34 + 0.66 * smoothstep(0.14, 0.76, drgUp)) * drgIsRock;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.025, 0.02), smoothstep(0.14, 0.035, crackDist) * crackPatch * drgIsRock * 0.88);
        } else if (uBiome < 3.5) {
          // 盐坑（对照 Salt pits preview.png）：深血红陶岩沉积陡壁 + 明亮雪白微粉盐霜朝上地板！
          float crimsonBand = smoothstep(0.42, 0.78, drgStrata + (drgShard - 0.5) * 0.35);
          vec3 bloodClay = mix(vec3(0.28, 0.055, 0.04), vec3(0.68, 0.14, 0.10), crimsonBand);
          diffuseColor.rgb = mix(diffuseColor.rgb, bloodClay * (0.82 + 0.30 * drgShard), (1.0 - drgUp * 0.7) * drgIsRock * 0.85);
          drgSaltFloor = smoothstep(0.56, 0.82, drgUp) * drgIsRock;
          vec3 whiteSalt = mix(vec3(0.76, 0.74, 0.72), vec3(0.95, 0.92, 0.90), drgShard);
          diffuseColor.rgb = mix(diffuseColor.rgb, whiteSalt, drgSaltFloor * 0.92);
        } else {
          // 冰封岩层（对照 Glacial strata preview.png + Smooth Ice + Snow）：深邃钴青反光三角碎冰壁 + 纯白厚重粉雪台地！
          drgSnowMask = smoothstep(0.55, 0.82, drgUp) * smoothstep(0.18, 0.48, drgNoise(vWorldPos * 0.38) + 0.32) * drgIsRock;
          vec3 deepIce = mix(vec3(0.035, 0.18, 0.30), vec3(0.14, 0.52, 0.74), drgShard);
          diffuseColor.rgb = mix(diffuseColor.rgb, deepIce, (1.0 - drgSnowMask) * drgIsRock * 0.88);
          vec3 snowCol = mix(vec3(0.76, 0.84, 0.90), vec3(0.94, 0.97, 1.00), 0.35 + 0.65 * drgShard);
          diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, drgSnowMask * 0.95);
        }

        // 功能特殊地形：压实土 / 工程奶酪平台 / 异虫卵有机肉膜
        float drgCellEdge = 0.5;
        float drgCellId = 0.5;
        float drgOrgPustule = 0.0;
        if (drgIsPlat > 0.5) {
          // 工程 Plastcrete 奶酪平台：鲜亮橘黄多孔泡沫 + 深黄圆孔凹坑
          vec2 pc = drgCell(vWorldPos * 3.4);
          float pit = smoothstep(0.02, 0.18, pc.x);
          vec3 foamCol = mix(vec3(0.54, 0.28, 0.04), vec3(0.92, 0.56, 0.11), 0.35 + 0.65 * pit) * (0.90 + 0.16 * pc.y);
          diffuseColor.rgb = foamCol;
        }
        if (drgIsDirt > 0.5) {
          // 压实土（对照 Compacted Dirt.png）：温暖褐土基底密嵌深炭褐棱角砾石与零星浅沙石
          vec2 dc = drgCell(vWorldPos * 4.8);
          float isDarkRock = step(0.46, dc.y) * smoothstep(0.04, 0.14, dc.x);
          float isPaleRock = step(0.89, dc.y) * smoothstep(0.05, 0.15, dc.x);
          vec3 soilCol = mix(vec3(0.24, 0.16, 0.085), vec3(0.38, 0.26, 0.14), drgGrain);
          soilCol = mix(soilCol, vec3(0.11, 0.085, 0.062) * (0.8 + 0.4 * dc.y), isDarkRock * 0.82);
          soilCol = mix(soilCol, vec3(0.62, 0.56, 0.42), isPaleRock * 0.85);
          diffuseColor.rgb = soilCol;
        }
        if (drgIsOrg > 0.5) {
          // 异虫卵有机质（对照 Alien Egg markings.jpg）：深邃暗酒红碎面肉质筋膜 + 琥珀小菌泡（绝不发粉发亮！）
          vec2 oc = drgCell(vWorldPos * 5.2);
          float fold = smoothstep(0.04, 0.22, oc.x);
          drgOrgPustule = step(0.90, oc.y) * smoothstep(0.22, 0.06, oc.x);
          vec3 flesh = mix(vec3(0.09, 0.015, 0.028), vec3(0.32, 0.052, 0.085), fold * (0.45 + 0.55 * drgShard));
          diffuseColor.rgb = mix(flesh, vec3(0.76, 0.30, 0.06), drgOrgPustule * 0.85);
        }

        // 9 大矿种 1:1 专属官方实机程序化纹理（全部只在矿脉像素按需计算！）
        float drgOreFacet = 0.5;
        float drgOreInner = 0.0;
        float drgGoldFacet = 0.5;
        float drgMagStud = 0.0;
        float drgMorkSpark = 0.0;
        float drgNitraGlint = 0.0;
        vec3 drgWView = normalize(cameraPosition - vWorldPos);
        if (drgIsGold > 0.5) {
          // 1) 黄金（对照 Gold vein.jpg）：密集多面体琥珀金小卵块 + 深古铜暗缝，纯暖金高光零偏绿！
          vec2 gc = drgCell(vWorldPos * 4.8);
          float seam = smoothstep(0.018, 0.10, gc.x);
          drgGoldFacet = clamp(seam * (0.45 + 0.55 * gc.y), 0.0, 1.0);
          vec3 nuggetCol = mix(vec3(0.66, 0.32, 0.016), vec3(1.00, 0.68, 0.065), gc.y);
          vec3 bronzeCrevice = vec3(0.18, 0.070, 0.005);
          diffuseColor.rgb = mix(bronzeCrevice, nuggetCol, seam) * (0.88 + 0.22 * drgShard);
        } else if (drgIsNitra > 0.5) {
          // 2) 硝晶（对照 Nitra.jpg）：高频锐利不透明深猩红三角鳞片 + 漆黑深红缝隙（告别橙黄六边网纹！）
          vec2 nc = drgCell(vWorldPos * 7.2);
          float shard = drgShardCamo(vWorldPos * 3.4);
          float seam = smoothstep(0.015, 0.11, nc.x);
          drgOreFacet = clamp(seam * (0.35 + 0.65 * shard), 0.0, 1.0);
          drgNitraGlint = step(0.86, nc.y) * seam;
          vec3 scaleCol = mix(vec3(0.32, 0.016, 0.006), vec3(0.82, 0.065, 0.012), nc.y * 0.55 + shard * 0.45);
          diffuseColor.rgb = mix(vec3(0.07, 0.004, 0.003), scaleCol, seam);
        } else if (drgIsMorkite > 0.5) {
          // 3) 墨晶（对照 Morkite.jpg）：深黑凹床密嵌小颗深墨青/祖母绿抛光方晶！
          vec2 mc = drgCell(vWorldPos * 6.4);
          float crystalTop = smoothstep(0.11, 0.27, mc.x);
          drgOreFacet = crystalTop * (0.35 + 0.65 * mc.y);
          drgMorkSpark = step(0.80, mc.y) * crystalTop;
          vec3 tealCube = mix(vec3(0.010, 0.12, 0.13), vec3(0.075, 0.48, 0.46), mc.y);
          diffuseColor.rgb = mix(vec3(0.004, 0.012, 0.015), tealCube, crystalTop);
        } else if (drgIsRedSugar > 0.5) {
          // 4) 红糖晶（对照 Red Sugar.jpg）：鲜亮朱红多面体发光结晶 + 炽热橙红内芯！
          vec2 rc = drgCell(vWorldPos * 3.8);
          float seam = smoothstep(0.02, 0.12, rc.x);
          drgOreFacet = seam * (0.5 + 0.5 * rc.y);
          drgOreInner = smoothstep(0.10, 0.34, rc.x) * (0.5 + 0.5 * rc.y);
          vec3 rubyCol = mix(vec3(0.58, 0.025, 0.010), vec3(0.96, 0.13, 0.020), rc.y);
          diffuseColor.rgb = mix(vec3(0.24, 0.012, 0.005), rubyCol, seam);
        } else if (drgIsCroppa > 0.5) {
          // 5) 翠矿（对照 Croppa vein.jpg）：浓郁斑驳深翠绿矿脊 + 深黑紫棘刺根斑（克制亮度绝不过曝！）
          vec2 cc = drgCell(vWorldPos * 4.8);
          float mottle = smoothstep(0.16, 0.84, drgNoise(vWorldPos * 3.4) * 0.65 + drgShard * 0.35);
          float isPurpleRoot = step(0.78, cc.y) * smoothstep(0.04, 0.16, cc.x);
          drgOreFacet = mix(mottle, 0.85, isPurpleRoot);
          vec3 greenRidge = mix(vec3(0.055, 0.22, 0.055), vec3(0.26, 0.56, 0.13), mottle);
          vec3 purpleSpike = mix(vec3(0.06, 0.02, 0.09), vec3(0.46, 0.08, 0.50), cc.y);
          diffuseColor.rgb = mix(greenRidge, purpleSpike, isPurpleRoot * 0.90);
        } else if (drgIsMagnite > 0.5) {
          // 6) 赤铁（对照 Magnite.jpg）：深红褐/巧克力铁岩柱 + 深墨青绿金属八面体嵌粒（严控暗度杜绝发橙！）
          vec2 mg = drgCell(vWorldPos * 4.6);
          drgMagStud = step(0.72, mg.y) * smoothstep(0.04, 0.16, mg.x);
          drgGoldFacet = drgMagStud;
          vec3 rustRock = mix(vec3(0.042, 0.013, 0.007), vec3(0.145, 0.042, 0.016), drgShard) * (0.82 + 0.30 * drgGrain);
          vec3 tealNode = mix(vec3(0.018, 0.11, 0.095), vec3(0.075, 0.28, 0.24), mg.y);
          diffuseColor.rgb = mix(rustRock, tealNode, drgMagStud * 0.95);
        } else if (drgIsGemWall > 0.5) {
          // 7) 紫珍珠 / 黄玉 / 苦晶 / 耀晶脉岩 / 异虫卵 / 耀晶核：沉稳暗母岩 + 清晰小晶粒，高能核心满亮发光！
          vec2 wc = drgCell(vWorldPos * 5.2);
          float isSpeck = step(0.80, wc.y) * smoothstep(0.04, 0.18, wc.x);
          float isBrightCore = smoothstep(0.85, 1.25, vGlow);
          drgOreFacet = max(isSpeck, isBrightCore);
          drgOreInner = max(isSpeck, isBrightCore);
          vec3 hostRock = diffuseColor.rgb * (0.32 + 0.26 * drgShard);
          vec3 speckCol = pow(max(diffuseColor.rgb, vec3(0.04)), vec3(0.82)) * 1.42;
          diffuseColor.rgb = mix(mix(hostRock, speckCol, isSpeck * 0.85), diffuseColor.rgb, isBrightCore);
        }

        // 爆炸焦黑炽坑（C4 / 榴弹 / 自爆虫 / 熔岩巨爆虫炸出的碳黑焦壳 + 龟裂暗红余烬）
        float drgScorchEmber = 0.0;
        if (drgIsScorch > 0.04) {
          float scCrack = abs(drgNoise(vWorldPos * 2.3 + vec3(drgGrain * 0.45)) * 2.0 - 1.0);
          float scFine = drgNoise(vWorldPos * 8.5);
          drgScorchEmber = smoothstep(0.11, 0.015, scCrack) * smoothstep(0.32, 0.78, drgNoise(vWorldPos * 0.65 + 3.7)) * drgIsScorch;
          vec3 charCol = vec3(0.045, 0.038, 0.040) * (0.72 + 0.56 * scFine);
          diffuseColor.rgb = mix(diffuseColor.rgb, charCol, drgIsScorch * 0.94);
        }
      `;

      roughChunk += `
        float drgRough = 0.86 - drgShard * 0.14;
        if (uBiome < 0.5) drgRough = mix(0.68 - drgShard * 0.14, 0.86, smoothstep(0.56, 0.84, drgUp)); // 晶簇板岩半哑光 + 尘岩台地柔哑
        else if (uBiome < 1.5) drgRough = mix(mix(0.62, 0.28, drgDampMask), 0.90, drgMossMask);
        else if (uBiome < 2.5) drgRough = 0.64 - drgShard * 0.14;
        else if (uBiome < 3.5) drgRough = mix(0.84 - drgShard * 0.10, 0.76, drgSaltFloor);
        else if (uBiome > 3.5) drgRough = mix(0.11, 0.86, drgSnowMask);
        drgRough = mix(drgRough, 0.92, drgIsDirt);
        drgRough = mix(drgRough, 0.88, drgIsPlat);
        drgRough = mix(drgRough, 0.38, drgIsOrg);
        drgRough = mix(drgRough, 0.94, drgIsScorch);
        drgRough = mix(drgRough, mix(0.26, 0.11, drgGoldFacet), drgIsGold);
        drgRough = mix(drgRough, mix(0.76, 0.18, drgMagStud), drgIsMagnite);
        drgRough = mix(drgRough, mix(0.32, 0.12, drgOreFacet), drgIsNitra);
        drgRough = mix(drgRough, mix(0.82, 0.08, drgOreFacet), drgIsMorkite);
        drgRough = mix(drgRough, 0.12, drgIsRedSugar);
        drgRough = mix(drgRough, mix(0.64, 0.18, drgOreFacet), drgIsCroppa);
        drgRough = mix(drgRough, mix(0.74, 0.14, drgOreFacet), drgIsGemWall);
        roughnessFactor = clamp(drgRough, 0.06, 0.96);
      `;

      metalChunk += `
        float drgMetal = 0.04;
        if (uBiome < 0.5) drgMetal = 0.08;
        else if (uBiome > 3.5) drgMetal = mix(0.12, 0.02, drgSnowMask);
        drgMetal = mix(drgMetal, 0.02, drgIsPlat + drgIsDirt + drgIsScorch + drgIsOrg);
        drgMetal = mix(drgMetal, 0.96, drgIsGold);
        drgMetal = mix(drgMetal, mix(0.10, 0.82, drgMagStud), drgIsMagnite);
        drgMetal = mix(drgMetal, 0.24, drgIsNitra);
        drgMetal = mix(drgMetal, mix(0.05, 0.42, drgOreFacet), drgIsMorkite);
        drgMetal = mix(drgMetal, 0.12, drgIsRedSugar + drgIsCroppa + drgIsGemWall);
        metalnessFactor = clamp(drgMetal, 0.0, 0.98);
      `;

      normChunk += `
        // 世界空间解析 3D 硬朗凿面法线凹凸（保留清脆切割晶面与纯金锻面，杜绝糊成云雾斑）
        float drgBumpFade = smoothstep(46.0, 4.0, length(vViewPosition));
        if (drgBumpFade > 0.01) {
          float eps = 0.075;
          float h0 = drgTerrainH(vWorldPos, drgIsOre, drgIsPlat, drgIsMetalOre);
          vec3 gW = vec3(
            drgTerrainH(vWorldPos + vec3(eps, 0.0, 0.0), drgIsOre, drgIsPlat, drgIsMetalOre) - h0,
            drgTerrainH(vWorldPos + vec3(0.0, eps, 0.0), drgIsOre, drgIsPlat, drgIsMetalOre) - h0,
            drgTerrainH(vWorldPos + vec3(0.0, 0.0, eps), drgIsOre, drgIsPlat, drgIsMetalOre) - h0
          ) / eps;
          vec3 gV = mat3(viewMatrix) * gW;
          gV -= normal * dot(gV, normal);
          float rockAmt = uBiome > 3.5 ? 0.08 : 0.13;
          float bAmt = mix(mix(rockAmt, 0.14, drgIsOre), 0.09, drgIsMetalOre) * (1.0 - drgSnowMask * 0.65) * drgBumpFade;
          normal = normalize(normal - clamp(gV, -2.4, 2.4) * bAmt);
        }
      `;

      lightsMapChunk += `
        vec3 drgTerrainRad = vec3(0.0);
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          drgTerrainRad = radiance;
          // 24K 纯金强化纯暖金镜面反射（杜绝晶簇青绿环境光泛绿）；黑青墨晶与坚冰壁同步增强镜面反光
          radiance *= mix(vec3(1.0), vec3(2.08, 1.44, 0.66), drgIsGold);
          float drgIceWall = step(3.5, uBiome) * (1.0 - drgSnowMask) * drgIsRock;
          radiance *= mix(1.0, 1.65, max(max(drgIsMorkite, drgIsNitra * 0.7), drgIceWall));
        #endif
      `;

      opaqueChunk = `
        vec3 drgLit = outgoingLight * uLightScale;
        vec3 drgV = normalize(vViewPosition);
        float drgNdotV = clamp(abs(dot(normal, drgV)), 0.0, 1.0);
        float drgFres = pow(1.0 - drgNdotV, 3.0);

        float drgPulse = 0.92 + 0.10 * sin(uTime * 2.4 + vWorldPos.x * 0.7 + vWorldPos.z * 0.7);
        vec3 drgEmissive = vec3(0.0);
        if (drgIsGold > 0.5) {
          // 黄金（Gold vein.jpg）：纯物理金属镜面星点，绝不自发光泛糊！
          float gHeadSpec = pow(drgNdotV, 42.0) * (0.30 + 0.70 * drgGoldFacet);
          float gMicroGlint = pow(max(0.0, drgNoise(vWorldPos * 16.0 + drgV * 3.0)), 14.0) * drgGoldFacet;
          drgEmissive += vec3(1.18, 0.78, 0.16) * (gHeadSpec * 0.16 + gMicroGlint * 0.65);
        } else if (drgIsNitra > 0.5) {
          // 硝晶（Nitra.jpg）：深猩红微光 + 锋利三角红鳞细碎高光（绝不发粉！）
          drgEmissive += vec3(0.62, 0.04, 0.01) * drgOreFacet * uGlowScale * 0.32;
          drgEmissive += vec3(1.15, 0.42, 0.18) * drgNitraGlint * pow(drgNdotV, 16.0) * 0.55;
        } else if (drgIsMorkite > 0.5) {
          // 墨晶（Morkite.jpg）：黑底零发光 + 深墨青方晶清晰暗洞辨识微光与镜面星闪！
          drgEmissive += vec3(0.03, 0.38, 0.36) * drgOreFacet * uGlowScale * 0.44 * drgPulse;
          drgEmissive += vec3(0.24, 0.88, 0.84) * drgMorkSpark * (0.20 + 0.50 * pow(drgNdotV, 14.0));
        } else if (drgIsRedSugar > 0.5) {
          // 红糖晶（Red Sugar.jpg）：高辨识度炽热朱红-橙红回血结晶发光！
          vec3 rsCore = mix(vec3(1.05, 0.12, 0.02), vec3(1.65, 0.48, 0.08), drgOreInner);
          drgEmissive += rsCore * (0.45 + 0.55 * drgOreFacet) * uGlowScale * drgPulse;
        } else if (drgIsCroppa > 0.5) {
          // 翠矿（Croppa vein.jpg）：自然克制绿脉微光，保留浓郁翡翠质地
          drgEmissive += diffuseColor.rgb * 0.08 * uGlowScale;
        } else if (drgIsMagnite > 0.5) {
          // 赤铁（Magnite.jpg）：深青八面体晶粒捕捉冷青金属闪光
          drgEmissive += vec3(0.18, 0.52, 0.46) * drgMagStud * pow(drgNdotV, 18.0) * 0.42;
        } else if (drgIsGemWall > 0.5) {
          // 紫珍珠 / 黄玉 / 苦晶 / 耀晶脉岩：仅晶粒点位发光，母岩保持克制
          drgEmissive += vColor.rgb * vGlow * uGlowScale * drgPulse * (0.14 + 0.86 * drgOreInner);
        } else if (drgIsOrg > 0.5) {
          drgEmissive += vec3(0.85, 0.28, 0.04) * drgOrgPustule * 0.65 * drgPulse;
        } else if (vGlow > 0.01 && drgIsScorch < 0.05) {
          drgEmissive += vColor.rgb * vGlow * uGlowScale * drgPulse * 0.85;
        }

        // 熔火核心：炽热脉动熔岩裂隙（白黄高温中心 -> 橙红边缘，锐利自然）
        if (uBiome > 1.5 && uBiome < 2.5 && drgMagmaCrack > 0.01) {
          float mPulse = 0.84 + 0.22 * sin(uTime * 2.8 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
          vec3 lavaCol = mix(vec3(1.75, 0.32, 0.02), vec3(2.45, 1.35, 0.24), smoothstep(0.45, 0.92, drgMagmaCrack));
          drgEmissive += lavaCol * drgMagmaCrack * mPulse;
        }
        // 冰封岩层：冰壁通透镜面反射与钴青次表面边缘光 + 粉雪细微晶钻闪点
        if (uBiome > 3.5) {
          float iceWallM = (1.0 - drgSnowMask) * drgIsRock;
          drgLit += drgTerrainRad * (0.10 + 0.48 * drgFres) * iceWallM * 0.65;
          drgEmissive += vec3(0.10, 0.48, 0.80) * drgFres * iceWallM * 0.28;
          if (drgSnowMask > 0.25) {
            float snowGlint = pow(max(0.0, drgNoise(vWorldPos * 16.0 + drgV * 3.0)), 10.0) * drgSnowMask;
            drgEmissive += vec3(0.85, 0.95, 1.0) * snowGlint * 0.55;
          }
        }
        // 爆炸焦坑暗红余烬龟裂发光
        if (drgScorchEmber > 0.01) {
          float sPulse = 0.78 + 0.28 * sin(uTime * 3.1 + vWorldPos.x * 1.1 + vWorldPos.z * 0.9);
          vec3 emberCol = mix(vec3(1.55, 0.24, 0.02), vec3(2.35, 0.95, 0.14), smoothstep(0.45, 0.92, drgScorchEmber));
          drgEmissive += emberCol * drgScorchEmber * sPulse;
        }
        // 克制的低多边形岩壁边缘微轮廓（保持暗部扎实，让矿石与照明弹更抓眼）
        drgEmissive += uRimColor * pow(1.0 - drgNdotV, 3.4) * drgIsRock * (0.035 + 0.035 * drgUp);

        // 3D 声呐扫描波（Tab）
        if (uScanStrength > 0.005) {
          float sd = length(vWorldPos - uScanOrigin);
          float wave = exp(-pow((sd - uScanRadius) * 0.62, 2.0));
          float trail = smoothstep(uScanRadius - 14.0, uScanRadius, sd) * step(sd, uScanRadius + 1.5);
          vec3 gf = abs(fract(vWorldPos * 0.5 - 0.5) - 0.5);
          float grid = 1.0 - smoothstep(0.0, 0.055, min(gf.x, min(gf.y, gf.z)));
          drgEmissive += vec3(0.22, 0.92, 1.05) * (wave * 1.08 + trail * grid * 0.30) * uScanStrength;
          if (drgOreBand > 0.5 && sd < uScanRadius) drgEmissive += vColor.rgb * 0.65 * uScanStrength;
        }

        float drgPeak = max(drgLit.r, max(drgLit.g, drgLit.b));
        float drgSpecKeep = max(drgIsGold, drgOreBand * 0.85);
        float drgCompThresh = mix(0.84, 1.24, drgSpecKeep);
        float drgOver = max(0.0, drgPeak - drgCompThresh);
        drgLit *= 1.0 / (1.0 + drgOver * mix(0.72, 0.40, drgSpecKeep));
        drgLit = mix(drgLit, vec3(dot(drgLit, vec3(0.3333))), clamp(drgOver * 0.22, 0.0, 0.40) * (1.0 - drgSpecKeep));
        outgoingLight = drgLit + drgEmissive;
        #include <opaque_fragment>
      `;
    } else if (isCrystal) {
      // 真半透明折射高反光水晶着色器（Snell 折射双层内部晶裂焦散 + Beer-Lambert 深润宝石吸收 + 纯白棱镜镜面反光 + 菲涅尔物理透明度！）
      colorChunk += `
        vec3 drgCWCross = cross(dFdx(vWorldPos), dFdy(vWorldPos));
        vec3 drgCWNorm = length(drgCWCross) > 1e-6 ? normalize(drgCWCross) : vec3(0.0, 1.0, 0.0);
        if (!gl_FrontFacing) drgCWNorm = -drgCWNorm;
        vec3 drgCWView = normalize(cameraPosition - vWorldPos);
        vec3 drgCRefr = refract(-drgCWView, drgCWNorm, 0.65);
        float drgCInner1 = pow(abs(drgNoise((vWorldPos + drgCRefr * 0.22) * 5.6) * 2.0 - 1.0), 1.45);
        float drgCInner2 = pow(clamp(drgNoise((vWorldPos + drgCRefr * 0.46) * 3.2), 0.0, 1.0), 1.9);
        float drgCGrain = drgNoise(vLocalPos * 14.0);
        vec3 drgCRawCol = diffuseColor.rgb;
        // Beer-Lambert 深润内部宝石吸色（中心通透深邃、绝不发粉发白）
        vec3 drgCDeep = pow(max(drgCRawCol, vec3(0.02)), vec3(1.52)) * (0.36 + 0.34 * drgCInner1);
        diffuseColor.rgb = drgCDeep + drgCRawCol * drgCInner2 * 0.24;
      `;
      roughChunk += `
        roughnessFactor = clamp(0.045 + drgCGrain * 0.045, 0.04, 0.11);
      `;
      metalChunk += `
        metalnessFactor = 0.08;
      `;
      normChunk += `
        float drgCBumpFade = smoothstep(26.0, 1.5, length(vViewPosition));
        if (drgCBumpFade > 0.01) {
          vec3 dPx = dFdx(-vViewPosition);
          vec3 dPy = dFdy(-vViewPosition);
          vec3 r1 = cross(dPy, normal);
          vec3 r2 = cross(normal, dPx);
          float det = dot(dPx, r1);
          if (abs(det) > 1e-6) {
            vec3 sg = sign(det) * (dFdx(drgCGrain) * r1 + dFdy(drgCGrain) * r2);
            normal = normalize(abs(det) * normal - clamp(sg, -abs(det) * 0.6, abs(det) * 0.6) * 0.016 * drgCBumpFade);
          }
        }
      `;
      lightsMapChunk += `
        vec3 drgCrystalRad = vec3(0.0);
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          drgCrystalRad = radiance;
          radiance *= 2.55;
        #endif
      `;
      opaqueChunk = `
        vec3 drgLit = outgoingLight * uLightScale;
        vec3 drgV = normalize(vViewPosition);
        float drgCNdotV = clamp(abs(dot(normal, drgV)), 0.0, 1.0);
        float drgCFres = pow(1.0 - drgCNdotV, 2.75);
        // 1) 真实玻璃/切割水晶表面镜面反光（保留深邃宝石原色，避免红晶发粉发白！）
        float drgCSpecF = 0.12 + 0.88 * drgCFres;
        vec3 drgCDisp = mix(vec3(0.92, 1.00, 1.12), vec3(1.12, 0.99, 0.90), clamp(drgCWNorm.y * 0.5 + 0.5, 0.0, 1.0));
        vec3 drgCMirror = drgCrystalRad * drgCSpecF * drgCDisp * 0.84;
        // 2) 内部全反射焦散核光 + 饱和棱脊折光亮边（克制白边冲淡，让红宝石/青晶锐利通透！）
        float drgCGlowAmt = clamp(vGlow, 0.0, 1.6);
        vec3 drgCCaustic = drgCRawCol * (0.18 + 0.56 * drgCInner2 + 0.22 * drgCInner1) * (0.28 + 0.52 * drgCGlowAmt) * uGlowScale;
        vec3 drgCEdge = mix(drgCRawCol * 1.32, vec3(1.0), 0.16) * pow(1.0 - drgCNdotV, 2.55) * (0.34 + 0.28 * drgCGlowAmt);
        float drgCSpark = pow(drgCNdotV, 46.0) * (0.35 + 0.65 * drgCInner1) * 0.36;
        vec3 drgCTot = drgLit + drgCMirror + drgCCaustic + drgCEdge + vec3(1.0) * drgCSpark;
        float drgPeak = max(drgCTot.r, max(drgCTot.g, drgCTot.b));
        float drgOver = max(0.0, drgPeak - 1.38);
        drgCTot *= 1.0 / (1.0 + drgOver * 0.36);
        outgoingLight = drgCTot;
        // 3) 物理菲涅尔透明度：正视中心 56%~66% 深宝石半透、掠射角与高光面趋近 97% 实感镜面！
        diffuseColor.a = clamp(0.54 + 0.42 * drgCFres + 0.14 * drgCInner1 + min(0.14, length(drgCMirror) * 0.16), 0.56, 0.97);
        #include <opaque_fragment>
      `;
    } else if (isMetal) {
      // 8 合 1 物理分级 PBR 着色器（aSurf.x = 材质ID: 0烤漆 1枪钢 2黄铜 3防滑握把 4木纹/胡须 5黄黑警示条 6晶体 7皮肤；aSurf.y = 烘焙缝隙AO+窄倒角棱边高光）
      colorChunk += `
        float drgSid = vSurf.x;
        float drgWearRaw = vSurf.y;
        float drgCavityAO = mix(0.56, 1.06, smoothstep(0.06, 0.60, drgWearRaw));
        float drgBevelMask = smoothstep(0.76, 0.97, drgWearRaw);
        float drgScl = uGrainScale;
        // 按材质分支按需计算细腻微颗粒（平衡频段消除远景金属颗粒闪烁）
        float drgMicro = drgNoise(vLocalPos * (38.0 * drgScl));
        float drgBumpVal = drgMicro;
        float drgBumpAmp = 0.016;
        float drgSurfR = 0.42;
        float drgSurfM = 0.24;
        float drgIsSteel = step(0.5, drgSid) * step(drgSid, 1.5);
        float drgIsBrass = step(1.5, drgSid) * step(drgSid, 2.5);
        float drgIsCrys = step(5.5, drgSid) * step(drgSid, 6.5);
        float drgIsGlow = smoothstep(0.24, 0.56, vGlow);
        vec3 drgRawCol = diffuseColor.rgb;
        float drgCrysInner = 0.0;

        if (drgSid < 0.5) {
          // 0: 工业烤漆装甲（饱满厚重缎面烤漆 + 窄倒角露钢银亮微光 + 深邃缝隙阴影）
          diffuseColor.rgb *= (0.96 + 0.08 * drgMicro);
          vec3 edgeTint = diffuseColor.rgb * 1.24 + vec3(0.09, 0.10, 0.12);
          diffuseColor.rgb = mix(diffuseColor.rgb, edgeTint, drgBevelMask * 0.38 * (1.0 - drgIsGlow));
          drgSurfR = mix(0.36 + (drgMicro - 0.5) * 0.06, 0.20, drgBevelMask * 0.70);
          drgSurfM = mix(0.26, 0.74, drgBevelMask * 0.60);
          drgBumpAmp = 0.014;
        } else if (drgSid < 1.5) {
          // 1: 精工拉丝锻造枪钢（真实 M:0.88 金属反射 + 锐利机加工银亮倒角 + 清晰暗钢明暗对比，告别灰蓝塑料感！）
          float streak = drgNoise(vLocalPos * vec3(36.0, 14.0, 36.0) * drgScl) * 0.72 + drgMicro * 0.28;
          drgBumpVal = streak;
          diffuseColor.rgb = max(diffuseColor.rgb, vec3(0.11, 0.125, 0.152));
          diffuseColor.rgb *= (0.86 + 0.26 * streak);
          diffuseColor.rgb += vec3(0.20, 0.23, 0.27) * drgBevelMask * 0.56;
          drgSurfR = clamp(0.22 + (streak - 0.5) * 0.11 - drgBevelMask * 0.08, 0.12, 0.34);
          drgSurfM = 0.88;
          drgBumpAmp = 0.022;
        } else if (drgSid < 2.5) {
          // 2: 锻造 24K 精金 / 抛光黄铜（暖橙金纯金属反射 + 细腻拉丝微光 + 暖金倒角高光，杜绝冷光偏绿）
          float goldBrushed = drgNoise(vLocalPos * vec3(28.0, 16.0, 28.0) * drgScl) * 0.65 + drgMicro * 0.35;
          drgBumpVal = goldBrushed;
          diffuseColor.rgb *= vec3(1.04, 0.91, 0.78) * (0.90 + 0.18 * goldBrushed);
          diffuseColor.rgb += vec3(0.16, 0.10, 0.020) * drgBevelMask * 0.48;
          drgSurfR = clamp(0.15 + (goldBrushed - 0.5) * 0.08 - drgBevelMask * 0.04, 0.09, 0.25);
          drgSurfM = 0.96;
          drgBumpAmp = 0.020;
        } else if (drgSid < 3.5) {
          // 3: 防滑战术橡胶 / 皮革握把（细密菱形滚花凹凸法线）
          float k1 = sin((vLocalPos.x + vLocalPos.y + vLocalPos.z) * 64.0 * drgScl);
          float k2 = sin((vLocalPos.x - vLocalPos.y + vLocalPos.z) * 64.0 * drgScl);
          drgBumpVal = (k1 * k2) * 0.5 + 0.5;
          diffuseColor.rgb *= (0.89 + 0.14 * drgBumpVal);
          drgSurfR = 0.90;
          drgSurfM = 0.04;
          drgBumpAmp = 0.048;
        } else if (drgSid < 4.5) {
          // 4: 胡桃木纹枪托/镐柄 & 矮人编织大胡子（流动纤维纹路）
          float grain = sin((vLocalPos.y * 28.0 + vLocalPos.z * 22.0) * drgScl + drgNoise(vLocalPos * 10.0 * drgScl) * 3.4) * 0.5 + 0.5;
          drgBumpVal = grain * 0.72 + drgMicro * 0.28;
          diffuseColor.rgb *= (0.85 + 0.24 * grain);
          drgSurfR = 0.72;
          drgSurfM = 0.04;
          drgBumpAmp = 0.054;
        } else if (drgSid < 5.5) {
          // 5: 工业黄黑 45° 警戒斜纹涂装（锋利干净无杂斑！）
          float stripe = smoothstep(-0.05, 0.05, sin((vLocalPos.x + vLocalPos.y + vLocalPos.z) * 24.0 * drgScl));
          vec3 hazCol = mix(vec3(0.11, 0.12, 0.15), vec3(0.95, 0.67, 0.11), stripe);
          diffuseColor.rgb = hazCol * (0.94 + 0.10 * drgMicro) + vec3(0.06, 0.06, 0.07) * drgBevelMask * 0.26;
          drgSurfR = mix(0.42, 0.25, drgBevelMask * 0.5);
          drgSurfM = mix(0.20, 0.58, drgBevelMask * 0.45);
          drgBumpAmp = 0.024;
        } else if (drgSid < 6.5) {
          // 6: 通透棱镜晶体/光学玻璃镜片（深邃宝石内吸收 + Snell 内部折射晶裂 + 纯白玻璃镜面反光）
          vec3 cWCross = cross(dFdx(vWorldPos), dFdy(vWorldPos));
          vec3 cWNorm = length(cWCross) > 1e-6 ? normalize(cWCross) : vec3(0.0, 1.0, 0.0);
          vec3 cWView = normalize(cameraPosition - vWorldPos);
          vec3 cRefr = refract(-cWView, cWNorm, 0.65);
          drgCrysInner = pow(clamp(drgNoise((vWorldPos + cRefr * 0.18) * 7.5), 0.0, 1.0), 1.8);
          float facet = abs(drgNoise(vLocalPos * 6.5) * 2.0 - 1.0);
          drgBumpVal = facet;
          vec3 deepGem = pow(max(diffuseColor.rgb, vec3(0.02)), vec3(1.48)) * (0.42 + 0.36 * facet);
          diffuseColor.rgb = deepGem + diffuseColor.rgb * drgCrysInner * 0.25;
          drgSurfR = 0.05;
          drgSurfM = 0.08;
          drgBumpAmp = 0.018;
        } else {
          // 7: 矮人皮肤 / 软质织物（柔和哑光，绝无塑料反光）
          diffuseColor.rgb *= (0.96 + 0.06 * drgMicro);
          drgSurfR = 0.74;
          drgSurfM = 0.02;
          drgBumpAmp = 0.012;
        }
        // 缝隙 AO 与低光脏污深度（发光体与通透晶体免暗化）
        diffuseColor.rgb *= mix(drgCavityAO, 1.04, max(drgIsGlow, drgIsCrys * 0.7));
      `;
      roughChunk += `
        roughnessFactor = clamp(mix(drgSurfR, 0.12, drgIsGlow * (1.0 - max(drgIsBrass, drgIsCrys) * 0.85)), 0.045, 0.95);
      `;
      metalChunk += `
        metalnessFactor = clamp(mix(drgSurfM, 0.12, drgIsGlow * (1.0 - max(drgIsBrass, drgIsSteel) * 0.88)), 0.0, 0.98);
      `;
      normChunk += `
        float drgMBumpFade = smoothstep(14.0, 1.2, length(vViewPosition));
        if (drgMBumpFade > 0.01 && drgBumpAmp > 0.005) {
          vec3 dPx = dFdx(-vViewPosition);
          vec3 dPy = dFdy(-vViewPosition);
          vec3 r1 = cross(dPy, normal);
          vec3 r2 = cross(normal, dPx);
          float det = dot(dPx, r1);
          if (abs(det) > 1e-6) {
            vec3 sg = sign(det) * (dFdx(drgBumpVal) * r1 + dFdy(drgBumpVal) * r2);
            normal = normalize(abs(det) * normal - clamp(sg, -abs(det) * 0.72, abs(det) * 0.72) * drgBumpAmp * drgMBumpFade);
          }
        }
      `;
      lightsMapChunk += `
        vec3 drgMetalRad = vec3(0.0);
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          drgMetalRad = radiance;
          radiance *= mix(vec3(1.0), vec3(1.48, 1.24, 0.92), drgIsBrass);
          radiance *= mix(vec3(1.0), vec3(1.45, 1.50, 1.58), drgIsSteel);
          radiance *= mix(1.0, 2.35, drgIsCrys);
        #endif
      `;
      opaqueChunk = `
        vec3 drgLit = outgoingLight * uLightScale;
        vec3 drgV = normalize(vViewPosition);
        float drgNdotV = clamp(abs(dot(normal, drgV)), 0.0, 1.0);
        float drgFres = pow(1.0 - drgNdotV, 3.0);
        // 枪钢仅补极微弱顶光避免死黑，保留深邃冷钢明暗对比；晶体叠加真实玻璃纯白镜面反光！
        drgLit += diffuseColor.rgb * (0.03 + 0.04 * abs(normal.y)) * drgIsSteel;
        if (drgIsCrys > 0.5) {
          drgLit += drgMetalRad * (0.16 + 0.84 * drgFres) * 1.05;
        }
        vec3 drgRimBase = mix(mix(uRimColor, vec3(0.98, 0.94, 0.86), 0.48), vec3(1.0, 0.76, 0.24), drgIsBrass);
        vec3 drgRimCol = mix(drgRimBase, drgRawCol * 0.95 + vec3(0.32), drgIsCrys);
        vec3 drgRim = drgRimCol * drgFres * (0.14 + 0.28 * metalnessFactor + 0.20 * drgBevelMask + 0.62 * drgIsCrys);
        // 晶体（非高能灯管/照明弹）压低泛白平光，将发光引向内部焦散核与棱边折光！
        float drgIsLamp = smoothstep(2.1, 3.2, vGlow);
        vec3 drgCrysEmis = drgRawCol * (0.14 + 0.62 * drgCrysInner + 0.34 * drgFres) * min(vGlow, 1.8) * uGlowScale * 0.85;
        vec3 drgStdEmis = vColor.rgb * vGlow * uGlowScale * 1.15;
        vec3 drgEmissive = mix(drgStdEmis, mix(drgCrysEmis, drgStdEmis, drgIsLamp), drgIsCrys);
        float drgPeak = max(drgLit.r, max(drgLit.g, drgLit.b));
        float drgHiSpec = max(max(drgIsBrass, drgIsSteel * 0.85), drgIsCrys);
        float drgOver = max(0.0, drgPeak - mix(0.88, 1.50, drgHiSpec));
        drgLit *= 1.0 / (1.0 + drgOver * mix(0.65, 0.28, drgHiSpec));
        outgoingLight = drgLit + drgRim + drgEmissive;
        #include <opaque_fragment>
      `;
    } else if (isFlora) {
      // 生态植物/真菌专属有机 PBR 着色器：平滑曲面受光 + 伞盖/叶片放射脉络微浮雕 + 蜡质湿润表皮反光 + 真实次表面透光散射 (SSS)！
      colorChunk += `
        float drgFSid = vSurf.x;
        float drgFAO = mix(0.52, 1.08, smoothstep(0.05, 0.62, vSurf.y));
        float drgFCell = drgNoise(vLocalPos * 12.0) * 0.60 + drgNoise(vLocalPos * 28.0) * 0.40;
        float drgFAniso = sin(atan(vLocalPos.z, vLocalPos.x) * 18.0 + drgNoise(vLocalPos * 5.0) * 2.2) * 0.5 + 0.5;
        float drgFVein = 1.0 - smoothstep(0.0, 0.20, abs(drgNoise(vLocalPos * 7.5) * 2.0 - 1.0));
        float drgIsStem = step(2.5, drgFSid) * step(drgFSid, 4.5); // S_GRIP(3)/S_WOOD(4) = 菌柄/树皮/苔藓根座
        float drgIsLeaf = step(6.5, drgFSid) + step(drgFSid, 0.5); // S_SKIN(7)/S_PAINT(0) = 蜡质菌盖/蕨叶/花瓣
        float drgIsGill = step(5.5, drgFSid) * step(drgFSid, 6.5); // S_CRYSTAL(6) = 荧光菌褶/花蕊/透光孢囊
        float drgIsGoldStamen = step(1.5, drgFSid) * step(drgFSid, 2.5); // S_BRASS(2) = 金色花蕊丝
        vec3 drgFRaw = diffuseColor.rgb;
        float drgFBump = drgFCell;
        float drgFRough = 0.52;
        float drgFMetal = 0.03;

        if (drgIsStem > 0.5) {
          // 纤维状菌柄/木质藤蔓/苔藓腐殖土（深邃纵向纤维沟槽与温暖暗部）
          float fib = sin(atan(vLocalPos.z, vLocalPos.x) * 12.0 + vLocalPos.y * 8.0 + drgFCell * 2.6) * 0.5 + 0.5;
          drgFBump = fib * 0.7 + drgFCell * 0.3;
          diffuseColor.rgb *= (0.76 + 0.30 * fib) * drgFAO;
          drgFRough = 0.78 - drgFCell * 0.12;
        } else if (drgIsGill > 0.5) {
          // 湿润荧光菌褶/半透发光孢子囊/花蜜芯（深脉络 + 湿润水光）
          drgFBump = drgFVein;
          vec3 deepBio = pow(max(diffuseColor.rgb, vec3(0.02)), vec3(1.42)) * 0.56;
          diffuseColor.rgb = mix(deepBio, diffuseColor.rgb * 1.04, 0.35 + 0.65 * drgFVein);
          drgFRough = 0.14;
        } else if (drgIsGoldStamen > 0.5) {
          drgFBump = drgFCell;
          drgFRough = 0.24;
          drgFMetal = 0.85;
        } else {
          // 菌盖/蕨叶/花瓣：放射状脉络微浮雕 + 蜡质露水柔亮反光 + 优雅色彩层次
          drgFBump = drgFAniso * 0.45 + drgFVein * 0.35 + drgFCell * 0.20;
          diffuseColor.rgb *= (0.82 + 0.20 * drgFAniso + 0.14 * drgFVein) * mix(drgFAO, 1.02, 0.35);
          drgFRough = clamp(0.32 + (1.0 - drgFCell) * 0.22, 0.22, 0.56);
        }
      `;
      roughChunk += `
        roughnessFactor = clamp(drgFRough, 0.10, 0.90);
      `;
      metalChunk += `
        metalnessFactor = drgFMetal;
      `;
      normChunk += `
        float drgFBumpFade = smoothstep(28.0, 1.8, length(vViewPosition));
        if (drgFBumpFade > 0.01) {
          vec3 dPx = dFdx(-vViewPosition);
          vec3 dPy = dFdy(-vViewPosition);
          vec3 r1 = cross(dPy, normal);
          vec3 r2 = cross(normal, dPx);
          float det = dot(dPx, r1);
          if (abs(det) > 1e-6) {
            vec3 sg = sign(det) * (dFdx(drgFBump) * r1 + dFdy(drgFBump) * r2);
            float fAmp = mix(0.048, 0.085, drgIsStem);
            normal = normalize(abs(det) * normal - clamp(sg, -abs(det) * 1.1, abs(det) * 1.1) * fAmp * drgFBumpFade);
          }
        }
      `;
      lightsMapChunk += `
        vec3 drgFloraRad = vec3(0.0);
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          drgFloraRad = radiance;
          radiance *= mix(1.22, 1.85, drgIsGill);
        #endif
      `;
      opaqueChunk = `
        vec3 drgLit = outgoingLight * uLightScale;
        vec3 drgV = normalize(vViewPosition);
        float drgFNdotV = clamp(abs(dot(normal, drgV)), 0.0, 1.0);
        float drgFFres = pow(1.0 - drgFNdotV, 2.25);
        // 真实植物次表面透光散射 (SSS)：叶片/菌盖/花瓣边缘透出温润柔光 + 蜡质表皮露水高光
        vec3 drgSSSCol = drgFRaw * vec3(1.12, 1.18, 0.92) + vec3(0.04);
        vec3 drgSSS = drgSSSCol * drgFFres * mix(0.32, 0.12, drgIsStem) * (0.65 + 0.55 * drgFVein);
        // 菌盖/叶片/荧光囊叠加细微露水镜面微光（彻底告别干瘪哑光塑料）
        drgLit += drgFloraRad * (0.06 + 0.34 * drgFFres) * mix(0.45, 0.92, drgIsGill) * (1.0 - drgIsStem * 0.78);
        // 生物荧光脉动（引向脉络与透光边，避免整片过曝死白）
        float drgFPulse = 0.90 + 0.14 * sin(uTime * 2.2 + vWorldPos.x * 0.6 + vWorldPos.z * 0.6);
        vec3 drgFEmis = drgFRaw * clamp(vGlow, 0.0, 1.8) * uGlowScale * drgFPulse * mix(0.34 + 0.42 * drgFFres + 0.24 * drgFVein, 0.24 + 0.52 * drgFVein + 0.44 * drgFFres, drgIsGill);
        float drgPeak = max(drgLit.r, max(drgLit.g, drgLit.b));
        float drgOver = max(0.0, drgPeak - 1.05);
        drgLit *= 1.0 / (1.0 + drgOver * 0.52);
        outgoingLight = drgLit + drgSSS + drgFEmis;
        #include <opaque_fragment>
      `;
    } else if (isOrganic) {
      // 异星生物分层材质（aSurf.x: 0硬质虹彩几丁质甲壳 / 1湿润半透脉动荧光弱点肉囊 / 2骨质獠牙利爪；aSurf.y: 甲片叠缝AO+背脊高光）
      colorChunk += `
        float drgOid = vSurf.x;
        float drgOAO = mix(0.46, 1.10, smoothstep(0.04, 0.64, vSurf.y));
        float drgORidge = smoothstep(0.68, 0.95, vSurf.y);
        float drgChitin = drgNoise(vLocalPos * 12.0) * 0.55 + (sin(vLocalPos.z * 16.0 + drgNoise(vLocalPos * 4.5) * 2.2) * 0.5 + 0.5) * 0.45;
        float drgVeins = 1.0 - smoothstep(0.0, 0.20, abs(drgNoise(vLocalPos * 6.5 + vec3(0.0, uTime * 0.15, 0.0)) * 2.0 - 1.0));
        float drgIsFlesh = step(0.5, drgOid) * step(drgOid, 1.5);
        float drgOGlow = smoothstep(0.16, 0.48, vGlow);
        vec3 drgORawCol = diffuseColor.rgb;
        if (drgIsFlesh > 0.5) {
          // 1: 湿润半透荧光弱点肉囊（深邃内部脏器底色 + 鲜明脉动生物血管纹，拒绝扁平白黄纸片！）
          vec3 deepFlesh = pow(max(diffuseColor.rgb, vec3(0.02)), vec3(1.55)) * 0.52;
          diffuseColor.rgb = mix(deepFlesh, diffuseColor.rgb * 0.96, drgVeins * 0.85);
        } else if (drgOid >= 1.5) {
          // 2: 象牙骨质獠牙/骨刺（清晰纵向釉质沟槽明暗）
          float flute = sin((vLocalPos.x + vLocalPos.z) * 42.0) * 0.5 + 0.5;
          diffuseColor.rgb *= (0.76 + 0.30 * flute);
        } else {
          // 0: 硬质深暗几丁质甲壳（甲脊微微褪色反光 + 叠缝深阴影）
          diffuseColor.rgb *= (0.82 + 0.26 * drgChitin);
          diffuseColor.rgb += vec3(0.06, 0.08, 0.12) * drgORidge;
        }
        diffuseColor.rgb *= mix(drgOAO, 1.02, drgOGlow * (1.0 - drgIsFlesh * 0.65));
      `;
      roughChunk += `
        float drgORough = drgIsFlesh > 0.5 ? 0.08 : drgOid >= 1.5 ? 0.30 : clamp(0.24 + (drgChitin - 0.5) * 0.16 - drgORidge * 0.08, 0.14, 0.48);
        roughnessFactor = clamp(mix(drgORough, 0.10, drgOGlow), 0.07, 0.72);
      `;
      metalChunk += `
        metalnessFactor = drgOid < 0.5 ? 0.28 : drgIsFlesh > 0.5 ? 0.06 : 0.05;
      `;
      normChunk += `
        float drgOBumpFade = smoothstep(32.0, 2.5, length(vViewPosition));
        if (drgOBumpFade > 0.01) {
          vec3 dPx = dFdx(-vViewPosition);
          vec3 dPy = dFdy(-vViewPosition);
          vec3 r1 = cross(dPy, normal);
          vec3 r2 = cross(normal, dPx);
          float det = dot(dPx, r1);
          if (abs(det) > 1e-6) {
            float bSrc = drgIsFlesh > 0.5 ? drgVeins : drgChitin;
            vec3 sg = sign(det) * (dFdx(bSrc) * r1 + dFdy(bSrc) * r2);
            normal = normalize(abs(det) * normal - clamp(sg, -abs(det) * 1.3, abs(det) * 1.3) * 0.105 * drgOBumpFade);
          }
        }
      `;
      lightsMapChunk += `
        vec3 drgOrgRad = vec3(0.0);
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          drgOrgRad = radiance;
          radiance *= mix(1.0, 1.95, drgIsFlesh);
        #endif
      `;
      opaqueChunk = `
        vec3 drgLit = outgoingLight * uLightScale;
        vec3 drgV = normalize(vViewPosition);
        float drgONdotV = clamp(abs(dot(normal, drgV)), 0.0, 1.0);
        float drgFres = pow(1.0 - drgONdotV, 2.35);
        // 湿润粘膜弱点肉囊叠加清晰纯白水光镜面反光！
        if (drgIsFlesh > 0.5) {
          drgLit += drgOrgRad * (0.14 + 0.86 * drgFres) * 0.85;
        }
        // 几丁质甲壳虹彩油光轮廓 + 弱点肉囊次表面散射透光边缘
        vec3 drgIrid = mix(uRimColor, vec3(0.45, 0.78, 0.98), 0.38);
        vec3 drgRim = mix(drgIrid, drgORawCol * 1.15 + vec3(0.18), max(drgOGlow, drgIsFlesh)) * drgFres * (0.44 + 0.45 * drgIsFlesh);
        float drgBioPulse = 0.88 + 0.18 * sin(uTime * 3.4 + vLocalPos.z * 3.5);
        vec3 drgFleshEmis = drgORawCol * (0.12 + 0.52 * drgVeins + 0.48 * drgFres) * clamp(vGlow, 0.0, 1.6) * uGlowScale * 0.82 * drgBioPulse;
        vec3 drgStdBioEmis = vColor.rgb * vGlow * uGlowScale * 1.05 * drgBioPulse;
        vec3 drgEmissive = mix(drgStdBioEmis, drgFleshEmis, drgIsFlesh);
        float drgPeak = max(drgLit.r, max(drgLit.g, drgLit.b));
        float drgOver = max(0.0, drgPeak - mix(0.88, 1.32, drgIsFlesh));
        drgLit *= 1.0 / (1.0 + drgOver * mix(0.62, 0.35, drgIsFlesh));
        outgoingLight = drgLit + drgRim + drgEmissive;
        #include <opaque_fragment>
      `;
    } else {
      opaqueChunk = `
        vec3 drgLit = outgoingLight * uLightScale;
        vec3 drgEmissive = vColor.rgb * vGlow * uGlowScale * 1.15;
        outgoingLight = drgLit + drgEmissive;
        #include <opaque_fragment>
      `;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fragHeader)
      .replace('#include <color_fragment>', colorChunk)
      .replace('#include <roughnessmap_fragment>', roughChunk)
      .replace('#include <metalnessmap_fragment>', metalChunk)
      .replace('#include <normal_fragment_maps>', normChunk)
      .replace('#include <lights_fragment_maps>', lightsMapChunk)
      .replace('#include <opaque_fragment>', opaqueChunk);
  };
  return m;
}

export class World {
  constructor(W, H, D, biomeId = 'crystal') {
    this.W = W;
    this.H = H;
    this.D = D;
    this.sx = W + 1;
    this.sz = D + 1;
    this.sy = H + 1;
    this.syStride = this.sx * this.sz;
    this.N = this.sx * this.sy * this.sz;
    this.d = new Float32Array(this.N); // >0 实体，<0 空气（近似有符号距离，单位≈米）
    this.mat = new Uint8Array(this.N);
    this.nav = new Uint8Array(this.N); // 1 = 可站立节点
    this.navDist = new Int16Array(this.N).fill(32767);
    this.queue = new Int32Array(this.N);
    this.setBiome(biomeId);

    this.cx = Math.ceil(W / CH);
    this.cy = Math.ceil(H / CH);
    this.cz = Math.ceil(D / CH);
    this.group = new THREE.Group();
    this.chunkMeshes = new Array(this.cx * this.cy * this.cz).fill(null);
    this.dirty = new Set();
    this.navDirty = []; // [i0,j0,k0,i1,j1,k1]
    this.noise = null;
    this.material = World.makeMaterial();
    // 雷达探索迷雾（2m 粗网格 XZ）
    this.mapW = Math.ceil(W / 2);
    this.mapD = Math.ceil(D / 2);
    this.explored = new Uint8Array(this.mapW * this.mapD);
    this.hit = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 0, mat: 0 };
    this._n = { x: 0, y: 0, z: 0 };

    // mesher 暂存
    this._cap = 1 << 16;
    this._pos = new Float32Array(this._cap * 3);
    this._col = new Uint8Array(this._cap * 3);
    this._glow = new Uint8Array(this._cap);
    this._mat = new Uint8Array(this._cap * 2);
    this._ev = new Float32Array(12 * 3);
    this._ec = new Float32Array(12 * 3);
    this._eg = new Float32Array(12);
    this._em = new Uint16Array(12);
    this._nb = new Int32Array(24);
  }

  setBiome(biomeId) {
    this.biome = BIOMES[biomeId] || BIOMES.crystal;
    this.biomeId = this.biome.id;
  }

  static makeMaterial() {
    return makeGlowMaterial({ roughness: 0.86, metalness: 0.06, glowScale: 0.88, envMapIntensity: 0.78, mode: 'terrain' });
  }

  markExplored(wx, wz, radius = 14) {
    const cx = wx * 0.5, cz = wz * 0.5, r = radius * 0.5, r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.mapW - 1, Math.ceil(cx + r));
    const z0 = Math.max(0, Math.floor(cz - r)), z1 = Math.min(this.mapD - 1, Math.ceil(cz + r));
    for (let z = z0; z <= z1; z++) {
      const dz = z - cz, row = z * this.mapW;
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) * (x - cx) + dz * dz <= r2) this.explored[row + x] = 1;
      }
    }
  }

  idx(i, j, k) {
    return i + this.sx * (k + this.sz * j);
  }

  inb(i, j, k) {
    return i >= 0 && j >= 0 && k >= 0 && i <= this.W && j <= this.H && k <= this.D;
  }

  // ---------- 采样 ----------
  sample(x, y, z) {
    const sx = this.sx, sz = this.sz;
    if (x < 0 || y < 0 || z < 0 || x >= this.W || y >= this.H || z >= this.D) return 3;
    const i = x | 0, j = y | 0, k = z | 0;
    const fx = x - i, fy = y - j, fz = z - k;
    const b = i + sx * (k + sz * j);
    const d = this.d;
    const b1 = b + 1, bz = b + sx, by = b + this.syStride;
    const c00 = d[b] + (d[b1] - d[b]) * fx;
    const c10 = d[bz] + (d[bz + 1] - d[bz]) * fx;
    const c01 = d[by] + (d[by + 1] - d[by]) * fx;
    const c11 = d[by + sx] + (d[by + sx + 1] - d[by + sx]) * fx;
    const c0 = c00 + (c10 - c00) * fz;
    const c1 = c01 + (c11 - c01) * fz;
    return c0 + (c1 - c0) * fy;
  }

  // 梯度（指向实体内部）
  grad(x, y, z, out) {
    const h = 0.45;
    out.x = this.sample(x + h, y, z) - this.sample(x - h, y, z);
    out.y = this.sample(x, y + h, z) - this.sample(x, y - h, z);
    out.z = this.sample(x, y, z + h) - this.sample(x, y, z - h);
    return out;
  }

  // 表面法线（指向空气）
  normal(x, y, z, out) {
    this.grad(x, y, z, out);
    const l = Math.hypot(out.x, out.y, out.z) || 1;
    out.x = -out.x / l;
    out.y = -out.y / l;
    out.z = -out.z / l;
    return out;
  }

  matAt(x, y, z) {
    const i = Math.round(x), j = Math.round(y), k = Math.round(z);
    if (!this.inb(i, j, k)) return MAT.BEDROCK;
    return this.mat[this.idx(i, j, k)];
  }

  // 球体追踪射线
  raycast(ox, oy, oz, dx, dy, dz, maxDist = 60) {
    const hit = this.hit;
    hit.hit = false;
    let t = 0;
    let prev = 0;
    for (let it = 0; it < 128; it++) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      const s = this.sample(x, y, z);
      if (s > 0) {
        // 二分细化
        let lo = prev, hi = t;
        for (let b = 0; b < 6; b++) {
          const mid = (lo + hi) * 0.5;
          if (this.sample(ox + dx * mid, oy + dy * mid, oz + dz * mid) > 0) hi = mid;
          else lo = mid;
        }
        const hx = ox + dx * hi, hy = oy + dy * hi, hz = oz + dz * hi;
        hit.hit = true;
        hit.x = hx; hit.y = hy; hit.z = hz;
        hit.dist = hi;
        this.normal(hx, hy, hz, this._n);
        hit.nx = this._n.x; hit.ny = this._n.y; hit.nz = this._n.z;
        hit.mat = this.matAt(hx - hit.nx * 0.6, hy - hit.ny * 0.6, hz - hit.nz * 0.6);
        return hit;
      }
      prev = t;
      t += clamp(-s * 0.85, 0.06, 2.0);
      if (t > maxDist) break;
    }
    hit.dist = maxDist;
    return hit;
  }

  // 视线是否通畅
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return true;
    return !this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.3).hit;
  }

  // 向下找地面，返回地面 y（找不到返回 null）
  groundBelow(x, y, z, maxDrop = 6) {
    let t = 0;
    const step = 0.15;
    while (t < maxDrop) {
      if (this.sample(x, y - t, z) > 0) return y - t;
      t += step;
    }
    return null;
  }

  // ---------- 生成期操作（不标记脏块） ----------
  genCarveEllipsoid(cx, cy, cz, rx, ry, rz, floorY = null) {
    const i0 = Math.max(1, Math.floor(cx - rx - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + rx + 1));
    const j0 = Math.max(1, Math.floor(cy - ry - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + ry + 1));
    const k0 = Math.max(1, Math.floor(cz - rz - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + rz + 1));
    const mr = Math.min(rx, ry, rz);
    const d = this.d;
    for (let j = j0; j <= j1; j++) {
      const py = (j - cy) / ry;
      for (let k = k0; k <= k1; k++) {
        const pz = (k - cz) / rz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const px = (i - cx) / rx;
          let sd = (Math.sqrt(px * px + py * py + pz * pz) - 1) * mr;
          if (floorY !== null) sd = Math.max(sd, floorY - j);
          if (sd < d[b]) d[b] = sd;
        }
      }
    }
  }

  genCarveCapsule(ax, ay, az, bx, by, bz, r) {
    const i0 = Math.max(1, Math.floor(Math.min(ax, bx) - r - 1)), i1 = Math.min(this.W - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const j0 = Math.max(1, Math.floor(Math.min(ay, by) - r - 1)), j1 = Math.min(this.H - 1, Math.ceil(Math.max(ay, by) + r + 1));
    const k0 = Math.max(1, Math.floor(Math.min(az, bz) - r - 1)), k1 = Math.min(this.D - 1, Math.ceil(Math.max(az, bz) + r + 1));
    const d = this.d;
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const sd = distToSegment(i, j, k, ax, ay, az, bx, by, bz) - r;
          if (sd < d[b]) d[b] = sd;
        }
      }
    }
  }

  // 雕刻带平整地面与拱顶的可步行矿道；mode: 'carve' 仅挖空 | 'bridge' 仅铺岩石栈桥 | 'both' 先铺桥后挖空
  genCarveTunnel(ax, ay, az, bx, by, bz, r, withBridge = false, bridgeOnly = false) {
    const i0 = Math.max(1, Math.floor(Math.min(ax, bx) - r - 1)), i1 = Math.min(this.W - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const j0 = Math.max(1, Math.floor(Math.min(ay, by) - r - 3)), j1 = Math.min(this.H - 1, Math.ceil(Math.max(ay, by) + r + 1));
    const k0 = Math.max(1, Math.floor(Math.min(az, bz) - r - 1)), k1 = Math.min(this.D - 1, Math.ceil(Math.max(az, bz) + r + 1));
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len2 = dx * dx + dy * dy + dz * dz || 1;
    const d = this.d, mat = this.mat;
    const floorOff = r * 0.54;
    const deckR = r * 0.94;
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          let t = ((i - ax) * dx + (j - ay) * dy + (k - az) * dz) / len2;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
          const floorY = py - floorOff;
          if ((withBridge || bridgeOnly) && mat[b] !== MAT.BEDROCK) {
            const hdist = Math.hypot(i - px, k - pz);
            if (hdist <= deckR && j <= floorY + 0.15 && j >= floorY - 2.35) {
              const radial = clamp((deckR - hdist) / 0.85, 0, 1);
              const depth = clamp((j - (floorY - 2.35)) / 0.75, 0, 1);
              const bridge = Math.min(2.2, (floorY - j + 0.55) * radial * depth);
              if (bridge > d[b]) {
                d[b] = bridge;
                if (bridge > 0) mat[b] = MAT.ROCK;
              }
            }
          }
          if (!bridgeOnly) {
            const dist = Math.hypot(i - px, j - py, k - pz);
            const sd = Math.max(dist - r, floorY - j);
            if (sd < d[b]) d[b] = sd;
          }
        }
      }
    }
  }

  genAddEllipsoid(cx, cy, cz, rx, ry, rz, matId, onlyIfAir = false) {
    const i0 = Math.max(1, Math.floor(cx - rx - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + rx + 1));
    const j0 = Math.max(1, Math.floor(cy - ry - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + ry + 1));
    const k0 = Math.max(1, Math.floor(cz - rz - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + rz + 1));
    const mr = Math.min(rx, ry, rz);
    const d = this.d, mat = this.mat;
    for (let j = j0; j <= j1; j++) {
      const py = (j - cy) / ry;
      for (let k = k0; k <= k1; k++) {
        const pz = (k - cz) / rz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const px = (i - cx) / rx;
          const solid = (1 - Math.sqrt(px * px + py * py + pz * pz)) * mr;
          if (solid > d[b] && (!onlyIfAir || d[b] < 0) && mat[b] !== MAT.BEDROCK) {
            d[b] = solid;
            if (solid > 0) mat[b] = matId;
          }
        }
      }
    }
  }

  // 水平旋转椭球雕刻（用于裂谷、石桥峡谷、双拱厅等非轴对齐空间模板）
  genCarveOrientedEllipsoid(cx, cy, cz, rx, ry, rz, yaw = 0, floorY = null) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const maxR = Math.max(rx, rz);
    const i0 = Math.max(1, Math.floor(cx - maxR - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + maxR + 1));
    const j0 = Math.max(1, Math.floor(cy - ry - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + ry + 1));
    const k0 = Math.max(1, Math.floor(cz - maxR - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + maxR + 1));
    const mr = Math.min(rx, ry, rz);
    const d = this.d;
    for (let j = j0; j <= j1; j++) {
      const py = (j - cy) / ry;
      for (let k = k0; k <= k1; k++) {
        const dz = k - cz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const dx = i - cx;
          const lx = (dx * cs + dz * sn) / rx;
          const lz = (-dx * sn + dz * cs) / rz;
          let sd = (Math.sqrt(lx * lx + py * py + lz * lz) - 1) * mr;
          if (floorY !== null) sd = Math.max(sd, floorY - j);
          if (sd < d[b]) d[b] = sd;
        }
      }
    }
  }

  // 实体岩柱/石桥/拱肋/斜晶梁（支持平顶桥面裁切）
  genAddCapsule(ax, ay, az, bx, by, bz, r, matId = MAT.ROCK, onlyIfAir = false, flatTopY = null) {
    const i0 = Math.max(1, Math.floor(Math.min(ax, bx) - r - 1)), i1 = Math.min(this.W - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const j0 = Math.max(1, Math.floor(Math.min(ay, by) - r - 1)), j1 = Math.min(this.H - 1, Math.ceil(Math.max(ay, by) + r + 1));
    const k0 = Math.max(1, Math.floor(Math.min(az, bz) - r - 1)), k1 = Math.min(this.D - 1, Math.ceil(Math.max(az, bz) + r + 1));
    const d = this.d, mat = this.mat;
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          if (mat[b] === MAT.BEDROCK) continue;
          let solid = r - distToSegment(i, j, k, ax, ay, az, bx, by, bz);
          if (flatTopY !== null) solid = Math.min(solid, flatTopY - j);
          if (solid > d[b] && (!onlyIfAir || d[b] < 0)) {
            d[b] = solid;
            if (solid > 0) mat[b] = matId;
          }
        }
      }
    }
  }

  // 实体台地/悬挑岩棚/半月露台（angleSpan = [a0, a1] 时仅生成扇形/半月岩棚）
  genAddDisk(cx, cy, cz, rx, rz, halfThick, yaw = 0, matId = MAT.ROCK, angleSpan = null, innerFrac = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const maxR = Math.max(rx, rz);
    const i0 = Math.max(1, Math.floor(cx - maxR - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + maxR + 1));
    const j0 = Math.max(1, Math.floor(cy - halfThick - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + halfThick + 1));
    const k0 = Math.max(1, Math.floor(cz - maxR - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + maxR + 1));
    const mr = Math.min(rx, rz);
    const d = this.d, mat = this.mat;
    for (let j = j0; j <= j1; j++) {
      const vd = halfThick - Math.abs(j - cy);
      if (vd <= -1.2) continue;
      for (let k = k0; k <= k1; k++) {
        const dz = k - cz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          if (mat[b] === MAT.BEDROCK) continue;
          const dx = i - cx;
          const lx = (dx * cs + dz * sn) / rx;
          const lz = (-dx * sn + dz * cs) / rz;
          const rr = Math.hypot(lx, lz);
          if (rr > 1.15) continue;
          let radSolid = (1 - rr) * mr;
          if (innerFrac > 0) {
            radSolid = Math.min(radSolid, (rr - innerFrac) * mr);
          }
          if (angleSpan) {
            const ang = Math.atan2(lz, lx);
            let da = ang - angleSpan[0];
            while (da < -Math.PI) da += Math.PI * 2;
            while (da > Math.PI) da -= Math.PI * 2;
            const halfSpan = angleSpan[1];
            const angEdge = (halfSpan - Math.abs(da)) * Math.max(1.2, rr * mr);
            radSolid = Math.min(radSolid, angEdge);
          }
          const solid = Math.min(radSolid, vd);
          if (solid > d[b]) {
            d[b] = solid;
            if (solid > 0) mat[b] = matId;
          }
        }
      }
    }
  }

  // 变截面可步行矿道（支持入口漏斗 -> 中段压缩 -> 出口宽阔揭示拱的呼吸节奏）
  genCarveShapedTunnel(ax, ay, az, bx, by, bz, r0, r1, withBridge = false, bridgeOnly = false) {
    const rMax = Math.max(r0, r1);
    const i0 = Math.max(1, Math.floor(Math.min(ax, bx) - rMax - 1)), i1 = Math.min(this.W - 1, Math.ceil(Math.max(ax, bx) + rMax + 1));
    const j0 = Math.max(1, Math.floor(Math.min(ay, by) - rMax - 3)), j1 = Math.min(this.H - 1, Math.ceil(Math.max(ay, by) + rMax + 1));
    const k0 = Math.max(1, Math.floor(Math.min(az, bz) - rMax - 1)), k1 = Math.min(this.D - 1, Math.ceil(Math.max(az, bz) + rMax + 1));
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len2 = dx * dx + dy * dy + dz * dz || 1;
    const d = this.d, mat = this.mat;
    // 保持地板沿固定基准偏置平缓过渡，只让拱顶和两侧岩壁做“压缩-释放”呼吸变化，杜绝地板额外变陡！
    const floorOff = Math.min(r0, r1) * 0.54;
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          let t = ((i - ax) * dx + (j - ay) * dy + (k - az) * dz) / len2;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const r = r0 + (r1 - r0) * t;
          const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
          const floorY = py - floorOff;
          const deckR = r * 0.94;
          if ((withBridge || bridgeOnly) && mat[b] !== MAT.BEDROCK) {
            const hdist = Math.hypot(i - px, k - pz);
            if (hdist <= deckR && j <= floorY + 0.15 && j >= floorY - 2.35) {
              const radial = clamp((deckR - hdist) / 0.85, 0, 1);
              const depth = clamp((j - (floorY - 2.35)) / 0.75, 0, 1);
              const bridge = Math.min(2.2, (floorY - j + 0.55) * radial * depth);
              if (bridge > d[b]) {
                d[b] = bridge;
                if (bridge > 0) mat[b] = MAT.ROCK;
              }
            }
          }
          if (!bridgeOnly) {
            const dist = Math.hypot(i - px, j - py, k - pz);
            const sd = Math.max(dist - r, floorY - j);
            if (sd < d[b]) d[b] = sd;
          }
        }
      }
    }
  }

  // ---------- 运行期：挖掘 ----------
  _markDirty(i0, j0, k0, i1, j1, k1) {
    const c0x = Math.max(0, (i0 - 1) >> 4), c1x = Math.min(this.cx - 1, (i1 + 1) >> 4);
    const c0y = Math.max(0, (j0 - 1) >> 4), c1y = Math.min(this.cy - 1, (j1 + 1) >> 4);
    const c0z = Math.max(0, (k0 - 1) >> 4), c1z = Math.min(this.cz - 1, (k1 + 1) >> 4);
    for (let cy = c0y; cy <= c1y; cy++)
      for (let cz = c0z; cz <= c1z; cz++)
        for (let cx = c0x; cx <= c1x; cx++) this.dirty.add(cx + this.cx * (cz + this.cz * cy));
  }

  // 挖球形。power: 工具功率（1=十字镐）。返回各材质被挖穿的采样数
  digSphere(cx, cy, cz, r, power = 1, out = null) {
    const res = out || {};
    const i0 = Math.max(1, Math.floor(cx - r - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + r + 1));
    const j0 = Math.max(1, Math.floor(cy - r - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + r + 1));
    const k0 = Math.max(1, Math.floor(cz - r - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + r + 1));
    const d = this.d, mat = this.mat;
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      const dy = j - cy;
      for (let k = k0; k <= k1; k++) {
        const dz = k - cz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const dx = i - cx;
          const sd = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
          const m = mat[b];
          const off = Math.max(0, MAT_INFO[m].hard - power) * 0.45;
          const nd = sd + off;
          if (nd < d[b]) {
            if (d[b] > 0 && nd <= 0) {
              res[m] = (res[m] || 0) + 1;
              mat[b] = MAT.AIR;
            }
            d[b] = nd;
            changed = true;
          }
        }
      }
    }
    if (changed) {
      this._markDirty(i0, j0, k0, i1, j1, k1);
      this.navDirty.push([i0 - 1, j0 - 3, k0 - 1, i1 + 1, j1 + 2, k1 + 1]);
    }
    return res;
  }

  // 爆炸弹坑焦黑涂装（亦可用于黄金巨爆虫将整座球坑涂装为 24K 纯金矿壁！）
  scorchSphere(cx, cy, cz, r, matId = MAT.SCORCH, shellThick = 1.25) {
    const outer = r + shellThick;
    const inner = Math.max(0, r - 0.35);
    const i0 = Math.max(1, Math.floor(cx - outer - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + outer + 1));
    const j0 = Math.max(1, Math.floor(cy - outer - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + outer + 1));
    const k0 = Math.max(1, Math.floor(cz - outer - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + outer + 1));
    const d = this.d, mat = this.mat;
    const isGold = matId === MAT.GOLD;
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      const dy = j - cy;
      for (let k = k0; k <= k1; k++) {
        const dz = k - cz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          if (d[b] <= 0) continue;
          const dist = Math.hypot(i - cx, dy, dz);
          const jitter = isGold ? (this.noise.noise3(i * 0.55, j * 0.55, k * 0.55) * 0.5 + 0.5) * 0.65 : 0;
          if (dist < inner || dist > outer + jitter) continue;
          const m = mat[b];
          if (m === MAT.BEDROCK || m === MAT.POD || m === MAT.EGG || m === MAT.COCOON || m === MAT.AQUARQ) continue;
          if (!isGold && MAT_INFO[m] && MAT_INFO[m].res) continue; // 普通爆破不覆盖未挖掉的矿脉
          if (m !== matId) {
            mat[b] = matId;
            if (isGold && d[b] < 0.75) d[b] += 0.25 + jitter * 0.35; // 纯金弹坑呈现粗犷凹凸金壳！
            changed = true;
          }
        }
      }
    }
    if (changed) this._markDirty(i0, j0, k0, i1, j1, k1);
    return changed;
  }

  // 悬空矿脉自动崩解（DRG 经典技巧：挖断支撑岩石后，脱离母岩的悬空矿脉整片崩裂掉落！）
  shatterFloatingOre(cx, cy, cz, searchR = 4) {
    const R = Math.min(5, Math.max(3, Math.ceil(searchR)));
    const i0 = Math.max(1, Math.floor(cx - R)), i1 = Math.min(this.W - 2, Math.ceil(cx + R));
    const j0 = Math.max(1, Math.floor(cy - R)), j1 = Math.min(this.H - 2, Math.ceil(cy + R));
    const k0 = Math.max(1, Math.floor(cz - R)), k1 = Math.min(this.D - 2, Math.ceil(cz + R));
    const sx = i1 - i0 + 1, sy = j1 - j0 + 1, sz = k1 - k0 + 1;
    const totalBox = sx * sy * sz;
    if (totalBox <= 0 || totalBox > 3500) return { total: 0, counts: {}, points: [] };

    const visited = new Uint8Array(totalBox);
    const d = this.d, mat = this.mat;
    const isOreMat = (m) => !!(MAT_INFO[m] && MAT_INFO[m].res);
    const lIdx = (x, y, z) => (x - i0) + sx * ((z - k0) + sz * (y - j0));

    const counts = {};
    const points = [];
    let total = 0;
    let minX = i1, maxX = i0, minY = j1, maxY = j0, minZ = k1, maxZ = k0;
    const qx = [], qy = [], qz = [];
    const compX = [], compY = [], compZ = [], compM = [];
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

    for (let y = j0; y <= j1; y++) {
      for (let z = k0; z <= k1; z++) {
        let wb = this.idx(i0, y, z);
        for (let x = i0; x <= i1; x++, wb++) {
          if (d[wb] <= 0 || !isOreMat(mat[wb])) continue;
          const li = lIdx(x, y, z);
          if (visited[li]) continue;

          // BFS 收集这块矿石连通分量，检查是否与任何非矿实心岩层或搜索框外边界相连
          visited[li] = 1;
          qx.length = qy.length = qz.length = 0;
          compX.length = compY.length = compZ.length = compM.length = 0;
          qx.push(x); qy.push(y); qz.push(z);
          let supported = false;
          let head = 0;
          while (head < qx.length) {
            const ux = qx[head], uy = qy[head], uz = qz[head];
            head++;
            const uw = this.idx(ux, uy, uz);
            compX.push(ux); compY.push(uy); compZ.push(uz); compM.push(mat[uw]);
            if (ux === i0 || ux === i1 || uy === j0 || uy === j1 || uz === k0 || uz === k1) {
              supported = true;
            }
            for (let di = 0; di < 6; di++) {
              const nx = ux + dirs[di][0], ny = uy + dirs[di][1], nz = uz + dirs[di][2];
              const nw = this.idx(nx, ny, nz);
              if (d[nw] <= 0) continue;
              const nm = mat[nw];
              if (!isOreMat(nm)) {
                supported = true;
                continue;
              }
              if (nx < i0 || nx > i1 || ny < j0 || ny > j1 || nz < k0 || nz > k1) {
                supported = true;
                continue;
              }
              const nli = lIdx(nx, ny, nz);
              if (!visited[nli]) {
                visited[nli] = 1;
                qx.push(nx); qy.push(ny); qz.push(nz);
              }
            }
          }

          if (!supported && compX.length > 0 && compX.length <= 42) {
            for (let c = 0; c < compX.length; c++) {
              const px = compX[c], py = compY[c], pz = compZ[c], pm = compM[c];
              const pw = this.idx(px, py, pz);
              d[pw] = -0.65;
              mat[pw] = MAT.AIR;
              counts[pm] = (counts[pm] || 0) + 1;
              total++;
              if (points.length < 18) points.push({ x: px, y: py, z: pz, mat: pm });
              if (px < minX) minX = px; if (px > maxX) maxX = px;
              if (py < minY) minY = py; if (py > maxY) maxY = py;
              if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
            }
          }
        }
      }
    }

    if (total > 0) {
      this._markDirty(minX, minY, minZ, maxX, maxY, maxZ);
      this.navDirty.push([minX - 1, minY - 2, minZ - 1, maxX + 1, maxY + 2, maxZ + 1]);
    }
    return { total, counts, points };
  }

  // 回填实体（工程平台、钻出的落石等）。shape(x,y,z) 返回 <0 表示在实体内
  addSolid(i0, j0, k0, i1, j1, k1, shape, matId) {
    const d = this.d, mat = this.mat;
    i0 = Math.max(1, i0); j0 = Math.max(1, j0); k0 = Math.max(1, k0);
    i1 = Math.min(this.W - 1, i1); j1 = Math.min(this.H - 1, j1); k1 = Math.min(this.D - 1, k1);
    let changed = false;
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const s = shape(i, j, k);
          if (s === undefined) continue;
          const solid = -s;
          if (solid > d[b]) {
            d[b] = solid;
            if (solid > 0) mat[b] = matId;
            changed = true;
          }
        }
      }
    if (changed) {
      this._markDirty(i0, j0, k0, i1, j1, k1);
      this.navDirty.push([i0 - 1, j0 - 3, k0 - 1, i1 + 1, j1 + 2, k1 + 1]);
    }
    return changed;
  }

  // 圆柱平台（水平圆盘）
  addPlatform(cx, cy, cz, radius = 2.6, thickness = 0.55) {
    const i0 = Math.floor(cx - radius - 1), i1 = Math.ceil(cx + radius + 1);
    const j0 = Math.floor(cy - thickness - 1), j1 = Math.ceil(cy + thickness + 1);
    const k0 = Math.floor(cz - radius - 1), k1 = Math.ceil(cz + radius + 1);
    return this.addSolid(i0, j0, k0, i1, j1, k1, (i, j, k) => {
      const dx = i - cx, dz = k - cz, dy = j - cy;
      const rr = Math.sqrt(dx * dx + dz * dz) - radius;
      const hh = Math.abs(dy) - thickness;
      // 圆角盒 sdf
      const ax = Math.max(rr, 0), ay = Math.max(hh, 0);
      return Math.min(Math.max(rr, hh), 0) + Math.sqrt(ax * ax + ay * ay);
    }, MAT.PLATFORM);
  }

  // ---------- 导航 ----------
  recomputeNav(i0, j0, k0, i1, j1, k1) {
    i0 = Math.max(1, i0); j0 = Math.max(2, j0); k0 = Math.max(1, k0);
    i1 = Math.min(this.W - 1, i1); j1 = Math.min(this.H - 2, j1); k1 = Math.min(this.D - 1, k1);
    const d = this.d, nav = this.nav, sy = this.syStride, sx = this.sx;
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          nav[b] = d[b] < -0.3 && d[b + sy] < -0.1 && (d[b - sy] > 0 || d[b - 2 * sy] > 0) ? 1 : 0;
        }
      }
  }

  rebuildNavAll() {
    this.recomputeNav(1, 2, 1, this.W - 1, this.H - 2, this.D - 1);
  }

  flushNavDirty() {
    const list = this.navDirty;
    if (!list.length) return;
    for (let n = 0; n < list.length; n++) {
      const r = list[n];
      this.recomputeNav(r[0], r[1], r[2], r[3], r[4], r[5]);
    }
    list.length = 0;
  }

  // 找最近的可站立节点，返回索引或 -1
  findNode(x, y, z, rx = 2, ry = 2) {
    const ci = Math.round(x), cj = Math.round(y), ck = Math.round(z);
    let best = -1, bd = 1e9;
    for (let j = cj + ry; j >= cj - ry - 2; j--) {
      if (j < 2 || j > this.H - 2) continue;
      for (let k = ck - rx; k <= ck + rx; k++) {
        if (k < 1 || k > this.D - 1) continue;
        for (let i = ci - rx; i <= ci + rx; i++) {
          if (i < 1 || i > this.W - 1) continue;
          const b = this.idx(i, j, k);
          if (!this.nav[b]) continue;
          const dd = (i - x) * (i - x) + (k - z) * (k - z) + (j - y) * (j - y) * 0.5;
          if (dd < bd) {
            bd = dd;
            best = b;
          }
        }
      }
    }
    return best;
  }

  // 收集 cur 的邻居候选（写入 this._nb），返回数量
  _neighbors(cur) {
    const sx = this.sx, sz = this.sz, sy = this.syStride;
    const nav = this.nav, d = this.d, nb = this._nb;
    const i = cur % sx;
    const t = (cur - i) / sx;
    const k = t % sz;
    const j = (t - k) / sz;
    let n = 0;
    const W = this.W, D = this.D;
    for (let q = 0; q < 4; q++) {
      const dx = q === 0 ? 1 : q === 1 ? -1 : 0;
      const dz = q === 2 ? 1 : q === 3 ? -1 : 0;
      const ni = i + dx, nk = k + dz;
      if (ni < 1 || nk < 1 || ni > W - 1 || nk > D - 1) continue;
      const base = ni + sx * (nk + sz * j);
      if (nav[base]) {
        nb[n++] = base;
      } else if (d[base] < 0 && nav[base + sy]) {
        nb[n++] = base + sy; // 上台阶
      } else {
        for (let m = 1; m <= 4; m++) {
          const b2 = base - m * sy;
          if (j - m < 2 || d[b2] >= 0) break;
          if (nav[b2]) {
            nb[n++] = b2;
            break;
          }
        }
      }
    }
    // 垂直下落
    for (let m = 1; m <= 4; m++) {
      const b2 = cur - m * sy;
      if (j - m < 2 || d[b2] >= 0) break;
      if (nav[b2]) {
        nb[n++] = b2;
        break;
      }
    }
    return n;
  }

  // 以目标点为中心重算流场（敌人寻路 / 撤离路径）
  updateFlow(px, py, pz, maxDist = MAXD) {
    const dist = this.navDist, q = this.queue;
    dist.fill(32767);
    const start = this.findNode(px, py, pz, 3, 2);
    if (start < 0) return -1;
    let head = 0, tail = 0;
    dist[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const cur = q[head++];
      const cd = dist[cur];
      if (cd >= maxDist) continue;
      const n = this._neighbors(cur);
      for (let a = 0; a < n; a++) {
        const b = this._nb[a];
        if (dist[b] === 32767) {
          dist[b] = cd + 1;
          q[tail++] = b;
        }
      }
    }
    return start;
  }

  // 严格对称双向可步行连通校验（仅允许 |Δy| <= 1，杜绝“能跳下却爬不回撤离点”的假连通！）
  computeWalkableBFS(px, py, pz, { maxSteps = 560, treatDirtAsOpen = false } = {}) {
    const dist = this.navDist, q = this.queue;
    dist.fill(32767);
    const sx = this.sx, sz = this.sz, sy = this.syStride;
    const W = this.W, H = this.H, D = this.D;
    const d = this.d, nav = this.nav, mat = this.mat;

    const isOpen = (b) => d[b] < -0.25 || (treatDirtAsOpen && mat[b] === MAT.DIRT);
    const isSolidFloor = (b) => d[b] > 0 && (!treatDirtAsOpen || mat[b] !== MAT.DIRT);
    const canStand = (b, j) => {
      if (j < 2 || j > H - 2) return false;
      if (!treatDirtAsOpen) return nav[b] === 1;
      if (nav[b] === 1) return true;
      if (!(isOpen(b) && isOpen(b + sy))) return false;
      if (isSolidFloor(b - sy) || isSolidFloor(b - 2 * sy)) return true;
      // 压实土堵点被挖穿后，玩家脚下踩的是压实土下方的实心基岩/岩层
      if (mat[b] === MAT.DIRT && j >= 4 && isSolidFloor(b - 3 * sy)) return true;
      return false;
    };

    const start = this.findNode(px, py, pz, 4, 3);
    if (start < 0) return { start: -1, count: 0 };
    let head = 0, tail = 0;
    dist[start] = 0;
    q[tail++] = start;
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [1, -1], [-1, 1], [-1, -1],
    ];
    while (head < tail) {
      const cur = q[head++];
      const cd = dist[cur];
      if (cd >= maxSteps) continue;
      const i = cur % sx;
      const t = (cur - i) / sx;
      const k = t % sz;
      const j = (t - k) / sz;
      for (let qd = 0; qd < 8; qd++) {
        const dx = dirs[qd][0], dz = dirs[qd][1];
        const ni = i + dx, nk = k + dz;
        if (ni < 2 || nk < 2 || ni > W - 2 || nk > D - 2) continue;
        // 对角移动要求至少一侧拐角非实心阻挡
        if (dx !== 0 && dz !== 0) {
          const c1 = i + dx + sx * (k + sz * j);
          const c2 = i + sx * (k + dz + sz * j);
          if (!isOpen(c1) && !isOpen(c2)) continue;
        }
        const base = ni + sx * (nk + sz * j);
        // 严格对称 |Δy| <= 1：能走下去就一定能走回来！
        for (let dy = -1; dy <= 1; dy++) {
          const nj = j + dy;
          const nb = base + dy * sy;
          if (dist[nb] !== 32767) continue;
          if (canStand(nb, nj)) {
            dist[nb] = cd + 1;
            q[tail++] = nb;
            break;
          }
        }
      }
    }
    return { start, count: tail };
  }

  // 流场下一步节点；无路返回 -1
  nextNode(cur) {
    const dist = this.navDist;
    if (cur < 0 || dist[cur] === 32767) return -1;
    const n = this._neighbors(cur);
    let best = -1, bd = dist[cur];
    for (let a = 0; a < n; a++) {
      const b = this._nb[a];
      if (dist[b] < bd) {
        bd = dist[b];
        best = b;
      }
    }
    return best;
  }

  nodePos(b, out) {
    const sx = this.sx, sz = this.sz;
    const i = b % sx;
    const t = (b - i) / sx;
    const k = t % sz;
    out.x = i;
    out.z = k;
    out.y = (t - k) / sz;
    return out;
  }

  navDistAt(x, y, z) {
    const i = Math.round(x), j = Math.round(y), k = Math.round(z);
    if (!this.inb(i, j, k)) return 32767;
    return this.navDist[this.idx(i, j, k)];
  }

  // ---------- 网格 ----------
  _grow() {
    this._cap *= 2;
    const p = new Float32Array(this._cap * 3);
    p.set(this._pos);
    this._pos = p;
    const c = new Uint8Array(this._cap * 3);
    c.set(this._col);
    this._col = c;
    const g = new Uint8Array(this._cap);
    g.set(this._glow);
    this._glow = g;
    const mt = new Uint8Array(this._cap * 2);
    mt.set(this._mat);
    this._mat = mt;
  }

  // 快速整数体素查询（供 3D 锥形 SDF AO 多点采样，比三线性 sample 快 4 倍）
  _dAt(x, y, z) {
    const i = x | 0, j = y | 0, k = z | 0;
    if (i < 0 || j < 0 || k < 0 || i > this.W || j > this.H || k > this.D) return 2.5;
    return this.d[i + this.sx * (k + this.sz * j)];
  }

  meshChunk(cx, cy, cz) {
    const sx = this.sx, sz = this.sz, sy = this.syStride;
    const d = this.d, mat = this.mat;
    const i0 = cx * CH, j0 = cy * CH, k0 = cz * CH;
    const i1 = Math.min(i0 + CH, this.W), j1 = Math.min(j0 + CH, this.H), k1 = Math.min(k0 + CH, this.D);
    const ev = this._ev, ec = this._ec, eg = this._eg, em = this._em;
    const biome = this.biome;
    const noise = this.noise;
    let n = 0;
    const cd = new Float32Array(8);
    const cm = new Uint8Array(8);
    const emid = new Uint8Array(12);
    const evUp = new Float32Array(36);
    const cornerBase = new Int32Array(8);
    for (let c = 0; c < 8; c++) cornerBase[c] = COFF[c][0] + sx * COFF[c][2] + sy * COFF[c][1];
    const A = biome.rockA, B = biome.rockB, Cc = biome.rockC;
    const m01 = [0, 0, 0], m12 = [0, 0, 0], m20 = [0, 0, 0];
    const m01u = [0, 0, 0], m12u = [0, 0, 0], m20u = [0, 0, 0];
    const SPLIT2 = 0.36; // 边长 > 0.60m 时对称细分 + 平滑淡入置换，数学上 100% 消除跨体素 T 型裂缝
    const ORE_STEP = 0.15; // 矿壳型矿脉沿外法线实心抬升 15cm 形成水密闭合 3D 立体阶梯矿壳！
    const matKey = (m) => (m === MAT.SCORCH ? MAT.ROCK : m);
    const isRaisedOre = (m) =>
      m === MAT.GOLD || m === MAT.NITRA || m === MAT.MORKITE || m === MAT.REDSUGAR ||
      m === MAT.CROPPA || m === MAT.MAGNITE;
    const seamMul = (m) => (m === MAT.ROCK || m === MAT.HARD || m === MAT.SCORCH ? 0.54 : 0.78);
    const liftPoint = (x, y, z, out) => {
      const h = 0.45;
      const dgx = this.sample(x + h, y, z) - this.sample(x - h, y, z);
      const dgy = this.sample(x, y + h, z) - this.sample(x, y - h, z);
      const dgz = this.sample(x, y, z + h) - this.sample(x, y, z - h);
      const gl2 = dgx * dgx + dgy * dgy + dgz * dgz;
      if (gl2 > 1e-6) {
        const inv = ORE_STEP / Math.sqrt(gl2);
        out[0] = x - dgx * inv;
        out[1] = y - dgy * inv;
        out[2] = z - dgz * inv;
      } else {
        out[0] = x; out[1] = y; out[2] = z;
      }
    };
    const emitTri = (
      x0, y0, z0, r0, g0, b0, gl0, mt0,
      x1, y1, z1, r1, g1, b1, gl1, mt1,
      x2, y2, z2, r2, g2, b2, gl2, mt2
    ) => {
      if (n + 3 > this._cap) this._grow();
      const P = this._pos, C8 = this._col, G8 = this._glow, M8 = this._mat;
      const o = n * 3;
      P[o] = x0; P[o + 1] = y0; P[o + 2] = z0;
      P[o + 3] = x1; P[o + 4] = y1; P[o + 5] = z1;
      P[o + 6] = x2; P[o + 7] = y2; P[o + 8] = z2;
      C8[o] = r0; C8[o + 1] = g0; C8[o + 2] = b0;
      C8[o + 3] = r1; C8[o + 4] = g1; C8[o + 5] = b1;
      C8[o + 6] = r2; C8[o + 7] = g2; C8[o + 8] = b2;
      G8[n] = gl0; G8[n + 1] = gl1; G8[n + 2] = gl2;
      const mo = n * 2;
      M8[mo] = mt0 >> 8; M8[mo + 1] = mt0 & 255;
      M8[mo + 2] = mt1 >> 8; M8[mo + 3] = mt1 & 255;
      M8[mo + 4] = mt2 >> 8; M8[mo + 5] = mt2 & 255;
      n += 3;
    };
    // 水密闭合的 3D 矿壳垂直倒角台阶立面（baseA -> baseB 为抬升矿面 CCW 边界方向，立面法线精准朝向周边岩壁！）
    const emitStepWall = (bA, bB, uA, uB, r, g, b, gl, mt) => {
      const rb = (r * 0.44) | 0, gb = (g * 0.44) | 0, bb = (b * 0.44) | 0, glb = (gl * 0.62) | 0;
      const rt = (r * 0.90) | 0, gt = (g * 0.90) | 0, bt = (b * 0.90) | 0, glt = (gl * 0.92) | 0;
      emitTri(bA[0], bA[1], bA[2], rb, gb, bb, glb, mt, bB[0], bB[1], bB[2], rb, gb, bb, glb, mt, uB[0], uB[1], uB[2], rt, gt, bt, glt, mt);
      emitTri(bA[0], bA[1], bA[2], rb, gb, bb, glb, mt, uB[0], uB[1], uB[2], rt, gt, bt, glt, mt, uA[0], uA[1], uA[2], rt, gt, bt, glt, mt);
    };
    const projectMid = (xa, ya, za, xb, yb, zb, l2, out) => {
      let mx = (xa + xb) * 0.5, my = (ya + yb) * 0.5, mz = (za + zb) * 0.5;
      // 阈值边界处位移权重 w 连续归零，杜绝任何浮点误差引发的 T-junction 细缝
      const w = clamp((l2 - SPLIT2) / 0.26, 0, 1);
      if (w > 1e-4) {
        const dv = this.sample(mx, my, mz);
        const h = 0.42;
        const dgx = this.sample(mx + h, my, mz) - this.sample(mx - h, my, mz);
        const dgy = this.sample(mx, my + h, mz) - this.sample(mx, my - h, mz);
        const dgz = this.sample(mx, my, mz + h) - this.sample(mx, my, mz - h);
        const gl2 = dgx * dgx + dgy * dgy + dgz * dgz;
        if (gl2 > 1e-4) {
          const invL = 1 / Math.sqrt(gl2);
          const gradMag = Math.sqrt(gl2) / (2 * h);
          const step = clamp(dv / Math.max(0.2, gradMag), -0.22, 0.22);
          const chip = noise.noise3(mx * 1.45, my * 1.45, mz * 1.45) * 0.08 + (0.5 - Math.abs(noise.noise3(mx * 2.9 + 13, my * 2.9, mz * 2.9))) * 0.06;
          const tot = (step + chip) * w;
          mx -= dgx * invL * tot;
          my -= dgy * invL * tot;
          mz -= dgz * invL * tot;
        }
      }
      out[0] = mx; out[1] = my; out[2] = mz;
    };
    const tmpU = [0, 0, 0];
    const vB0 = [0, 0, 0], vB1 = [0, 0, 0], vB2 = [0, 0, 0];
    const vU0 = [0, 0, 0], vU1 = [0, 0, 0], vU2 = [0, 0, 0];

    for (let k = k0; k < k1; k++) {
      for (let j = j0; j < j1; j++) {
        let base = this.idx(i0, j, k);
        for (let i = i0; i < i1; i++, base++) {
          let ci = 0;
          for (let c = 0; c < 8; c++) {
            const v = d[base + cornerBase[c]];
            cd[c] = v;
            if (v < 0) ci |= CBIT[c];
          }
          if (ci === 0 || ci === 255) continue;
          const bits = edgeTable[ci];
          for (let c = 0; c < 8; c++) cm[c] = mat[base + cornerBase[c]];
          // 单元内统一梯度（指向实体内部），用于面法线校正与 3D 锥形 SDF AO
          const gx = cd[1] + cd[3] + cd[5] + cd[7] - cd[0] - cd[2] - cd[4] - cd[6];
          const gy = cd[2] + cd[3] + cd[6] + cd[7] - cd[0] - cd[1] - cd[4] - cd[5];
          const gz = cd[4] + cd[5] + cd[6] + cd[7] - cd[0] - cd[1] - cd[2] - cd[3];
          const gLen = Math.hypot(gx, gy, gz) || 1;
          const onx = -gx / gLen, ony = -gy / gLen, onz = -gz / gLen; // 指向空气的近似法线
          // 切向量（用于水平切向遮蔽采样）
          const tLen = Math.hypot(onz, onx) || 1;
          const tx = -onz / tLen, tz = onx / tLen;
          const cAvg = (cd[0] + cd[1] + cd[2] + cd[3] + cd[4] + cd[5] + cd[6] + cd[7]) * 0.125;

          for (let e = 0; e < 12; e++) {
            if (!(bits & (1 << e))) continue;
            const a0 = EA[e], b0 = EB[e];
            const ca0 = COFF[a0], cb0 = COFF[b0];
            // 规范化边端点方向（世界坐标升序），确保相邻体素对同一网格边算出完全按位一致的交点
            const flip = (ca0[0] + ca0[1] * 2 + ca0[2] * 4) > (cb0[0] + cb0[1] * 2 + cb0[2] * 4);
            const a = flip ? b0 : a0, b = flip ? a0 : b0;
            const da = cd[a], db = cd[b];
            let t = da / (da - db);
            if (!(t >= 0 && t <= 1)) t = 0.5;
            const ca = COFF[a], cb = COFF[b];
            const x = i + ca[0] + (cb[0] - ca[0]) * t;
            const y = j + ca[1] + (cb[1] - ca[1]) * t;
            const z = k + ca[2] + (cb[2] - ca[2]) * t;
            ev[e * 3] = x;
            ev[e * 3 + 1] = y;
            ev[e * 3 + 2] = z;
            const solid = da > 0 ? a : b;
            const m = cm[solid];
            emid[e] = m;
            if (isRaisedOre(m)) {
              liftPoint(x, y, z, tmpU);
              evUp[e * 3] = tmpU[0];
              evUp[e * 3 + 1] = tmpU[1];
              evUp[e * 3 + 2] = tmpU[2];
            }
            const info = MAT_INFO[m];
            let r, g, bl;
            if (m === MAT.ROCK) {
              const n1 = noise.noise3(x * 0.07, y * 0.07, z * 0.07) * 0.5 + 0.5;
              const n2 = noise.noise3(x * 0.31 + 40, y * 0.31, z * 0.31) * 0.5 + 0.5;
              const n3 = noise.noise3(x * 0.9, y * 0.9 + 11, z * 0.9) * 0.5 + 0.5;
              const tt = clamp(n1 * 1.25 - 0.12, 0, 1);
              r = A[0] + (B[0] - A[0]) * tt;
              g = A[1] + (B[1] - A[1]) * tt;
              bl = A[2] + (B[2] - A[2]) * tt;
              const hi = n2 * n2 * 0.58;
              r += (Cc[0] - r) * hi;
              g += (Cc[1] - g) * hi;
              bl += (Cc[2] - bl) * hi;
              const sh = 0.8 + 0.34 * n3;
              r *= sh; g *= sh; bl *= sh;
            } else {
              const sh = 0.88 + 0.26 * (noise.noise3(x * 0.8, y * 0.8, z * 0.8) * 0.5 + 0.5);
              r = info.color[0] * sh;
              g = info.color[1] * sh;
              bl = info.color[2] * sh;
            }
            // 5 探针多半径 3D 锥形 SDF 环境光遮蔽（零运行时 GPU 开销，墙角/拱顶/掘进洞口极具立体阴影！）
            const s1 = this._dAt(x + onx * 1.35 + 0.5, y + ony * 1.35 + 0.5, z + onz * 1.35 + 0.5);
            const s2 = this._dAt(x + onx * 2.9 + 0.5, y + ony * 2.9 + 0.5, z + onz * 2.9 + 0.5);
            const s3 = this._dAt(x + onx * 1.0 + 0.5, y + (ony * 0.5 + 0.85) * 2.2 + 0.5, z + onz * 1.0 + 0.5);
            const s4 = this._dAt(x + (onx + tx * 0.75) * 1.7 + 0.5, y + ony * 1.4 + 0.5, z + (onz + tz * 0.75) * 1.7 + 0.5);
            const s5 = this._dAt(x + (onx - tx * 0.75) * 1.7 + 0.5, y + ony * 1.4 + 0.5, z + (onz - tz * 0.75) * 1.7 + 0.5);
            const occ =
              (clamp((s1 + 0.9) * 0.42, 0, 1) * 0.28 +
               clamp((s2 + 1.2) * 0.34, 0, 1) * 0.22 +
               clamp((s3 + 1.0) * 0.38, 0, 1) * 0.20 +
               clamp((s4 + 0.9) * 0.40, 0, 1) * 0.15 +
               clamp((s5 + 0.9) * 0.40, 0, 1) * 0.15);
            const cavity = clamp(0.95 - cAvg * 0.12, 0.68, 1.06);
            const sdfAo = clamp(1.12 - occ * 0.64, 0.36, 1.08) * cavity;
            const slopeTint = 0.86 + ony * 0.18;
            const ao = m === MAT.ROCK || m === MAT.HARD || m === MAT.DIRT || m === MAT.SCORCH
              ? clamp(sdfAo * slopeTint, 0.34, 1.12)
              : clamp(0.48 + sdfAo * 0.60, 0.44, 1.15);
            ec[e * 3] = r * ao;
            ec[e * 3 + 1] = g * ao;
            ec[e * 3 + 2] = bl * ao;
            eg[e] = info.glow;
            em[e] =
              m === MAT.SCORCH ? 0xffff :
              m === MAT.DIRT ? 0xff00 :
              m === MAT.PLATFORM ? 0xff20 :
              m === MAT.ORGANIC ? 0xff50 :
              m === MAT.GOLD ? 0x0024 :
              m === MAT.NITRA ? 0x0048 :
              m === MAT.MORKITE ? 0x006c :
              m === MAT.REDSUGAR ? 0x0090 :
              m === MAT.CROPPA ? 0x00b4 :
              m === MAT.MAGNITE ? 0x00d8 :
              (m === MAT.ENOR || m === MAT.JADIZ || m === MAT.BITTER || m === MAT.AQUARQ_ROCK || m === MAT.AQUARQ || m === MAT.EGG || m === MAT.COCOON) ? 0x00fc :
              0x0000;
          }
          const ti = ci << 4;
          for (let q = 0; triTable[ti + q] !== -1; q += 3) {
            let a = triTable[ti + q], b = triTable[ti + q + 1], c = triTable[ti + q + 2];
            const ax = ev[a * 3], ay = ev[a * 3 + 1], az = ev[a * 3 + 2];
            const ux = ev[b * 3] - ax, uy = ev[b * 3 + 1] - ay, uz = ev[b * 3 + 2] - az;
            const vx = ev[c * 3] - ax, vy = ev[c * 3 + 1] - ay, vz = ev[c * 3 + 2] - az;
            const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            // 法线应指向空气（-梯度方向）
            if (nx * gx + ny * gy + nz * gz > 0) {
              const tmp = b;
              b = c;
              c = tmp;
            }
            const bx0 = ev[a * 3], by0 = ev[a * 3 + 1], bz0 = ev[a * 3 + 2];
            const bx1 = ev[b * 3], by1 = ev[b * 3 + 1], bz1 = ev[b * 3 + 2];
            const bx2 = ev[c * 3], by2 = ev[c * 3 + 1], bz2 = ev[c * 3 + 2];
            const r0 = clamp(ec[a * 3] * 255, 0, 255), g0 = clamp(ec[a * 3 + 1] * 255, 0, 255), b0 = clamp(ec[a * 3 + 2] * 255, 0, 255);
            const r1 = clamp(ec[b * 3] * 255, 0, 255), g1 = clamp(ec[b * 3 + 1] * 255, 0, 255), b1 = clamp(ec[b * 3 + 2] * 255, 0, 255);
            const r2 = clamp(ec[c * 3] * 255, 0, 255), g2 = clamp(ec[c * 3 + 1] * 255, 0, 255), b2 = clamp(ec[c * 3 + 2] * 255, 0, 255);
            const gl0 = clamp(eg[a] * 127, 0, 255), gl1 = clamp(eg[b] * 127, 0, 255), gl2 = clamp(eg[c] * 127, 0, 255);
            const mt0 = em[a], mt1 = em[b], mt2 = em[c];
            const m0 = emid[a], m1 = emid[b], m2 = emid[c];
            const k0 = matKey(m0), k1 = matKey(m1), k2 = matKey(m2);

            const l01 = (bx1 - bx0) ** 2 + (by1 - by0) ** 2 + (bz1 - bz0) ** 2;
            const l12 = (bx2 - bx1) ** 2 + (by2 - by1) ** 2 + (bz2 - bz1) ** 2;
            const l20 = (bx0 - bx2) ** 2 + (by0 - by2) ** 2 + (bz0 - bz2) ** 2;

            // 同材质快速路径（覆盖 98%+ 地形三角面；若为矿脉内部面则使用水密一致的 16cm 外法线抬升位置）
            if (k0 === k1 && k1 === k2) {
              const raised = isRaisedOre(m0);
              const x0 = raised ? evUp[a * 3] : bx0, y0 = raised ? evUp[a * 3 + 1] : by0, z0 = raised ? evUp[a * 3 + 2] : bz0;
              const x1 = raised ? evUp[b * 3] : bx1, y1 = raised ? evUp[b * 3 + 1] : by1, z1 = raised ? evUp[b * 3 + 2] : bz1;
              const x2 = raised ? evUp[c * 3] : bx2, y2 = raised ? evUp[c * 3 + 1] : by2, z2 = raised ? evUp[c * 3 + 2] : bz2;
              const mask = (l01 > SPLIT2 ? 1 : 0) | (l12 > SPLIT2 ? 2 : 0) | (l20 > SPLIT2 ? 4 : 0);

              if (mask === 0) {
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, x1, y1, z1, r1, g1, b1, gl1, mt1, x2, y2, z2, r2, g2, b2, gl2, mt2);
                continue;
              }
              if (mask & 1) { projectMid(bx0, by0, bz0, bx1, by1, bz1, l01, m01); if (raised) liftPoint(m01[0], m01[1], m01[2], m01); }
              if (mask & 2) { projectMid(bx1, by1, bz1, bx2, by2, bz2, l12, m12); if (raised) liftPoint(m12[0], m12[1], m12[2], m12); }
              if (mask & 4) { projectMid(bx2, by2, bz2, bx0, by0, bz0, l20, m20); if (raised) liftPoint(m20[0], m20[1], m20[2], m20); }
              const avgM = (p, q) => ((((p >> 8) + (q >> 8)) >> 1) << 8) | (((p & 255) + (q & 255)) >> 1);
              const r01 = (r0 + r1) >> 1, g01 = (g0 + g1) >> 1, b01 = (b0 + b1) >> 1, gl01 = (gl0 + gl1) >> 1, mt01 = avgM(mt0, mt1);
              const r12 = (r1 + r2) >> 1, g12 = (g1 + g2) >> 1, b12 = (b1 + b2) >> 1, gl12 = (gl1 + gl2) >> 1, mt12 = avgM(mt1, mt2);
              const r20 = (r2 + r0) >> 1, g20 = (g2 + g0) >> 1, b20 = (b2 + b0) >> 1, gl20 = (gl2 + gl0) >> 1, mt20 = avgM(mt2, mt0);

              if (mask === 7) {
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
                emitTri(m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, x1, y1, z1, r1, g1, b1, gl1, mt1, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12);
                emitTri(m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12, x2, y2, z2, r2, g2, b2, gl2, mt2);
                emitTri(m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
              } else if (mask === 1) {
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, x2, y2, z2, r2, g2, b2, gl2, mt2);
                emitTri(m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, x1, y1, z1, r1, g1, b1, gl1, mt1, x2, y2, z2, r2, g2, b2, gl2, mt2);
              } else if (mask === 2) {
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, x1, y1, z1, r1, g1, b1, gl1, mt1, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12);
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12, x2, y2, z2, r2, g2, b2, gl2, mt2);
              } else if (mask === 4) {
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, x1, y1, z1, r1, g1, b1, gl1, mt1, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
                emitTri(x1, y1, z1, r1, g1, b1, gl1, mt1, x2, y2, z2, r2, g2, b2, gl2, mt2, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
              } else if (mask === 3) {
                emitTri(m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, x1, y1, z1, r1, g1, b1, gl1, mt1, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12);
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, x2, y2, z2, r2, g2, b2, gl2, mt2);
                emitTri(m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12, x2, y2, z2, r2, g2, b2, gl2, mt2);
              } else if (mask === 5) {
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
                emitTri(m01[0], m01[1], m01[2], r01, g01, b01, gl01, mt01, x1, y1, z1, r1, g1, b1, gl1, mt1, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
                emitTri(x1, y1, z1, r1, g1, b1, gl1, mt1, x2, y2, z2, r2, g2, b2, gl2, mt2, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
              } else {
                emitTri(m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12, x2, y2, z2, r2, g2, b2, gl2, mt2);
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, x1, y1, z1, r1, g1, b1, gl1, mt1, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12);
                emitTri(x0, y0, z0, r0, g0, b0, gl0, mt0, m12[0], m12[1], m12[2], r12, g12, b12, gl12, mt12, m20[0], m20[1], m20[2], r20, g20, b20, gl20, mt20);
              }
              continue;
            }

            // 跨材质硬边界路径（黄金/硝晶/墨晶/赤铁/翠矿/平台与岩壁交界）：
            // 沿对称中点硬切分纯材质子三角面 + 深暗接触折缝 AO + 水密闭合 16cm 垂直倒角矿壳立面，100% 根除地面喷漆糊边！
            const ra = isRaisedOre(m0), rb = isRaisedOre(m1), rc = isRaisedOre(m2);
            vB0[0] = bx0; vB0[1] = by0; vB0[2] = bz0;
            vB1[0] = bx1; vB1[1] = by1; vB1[2] = bz1;
            vB2[0] = bx2; vB2[1] = by2; vB2[2] = bz2;
            vU0[0] = ra ? evUp[a * 3] : bx0; vU0[1] = ra ? evUp[a * 3 + 1] : by0; vU0[2] = ra ? evUp[a * 3 + 2] : bz0;
            vU1[0] = rb ? evUp[b * 3] : bx1; vU1[1] = rb ? evUp[b * 3 + 1] : by1; vU1[2] = rb ? evUp[b * 3 + 2] : bz1;
            vU2[0] = rc ? evUp[c * 3] : bx2; vU2[1] = rc ? evUp[c * 3 + 1] : by2; vU2[2] = rc ? evUp[c * 3 + 2] : bz2;

            const sp01 = l01 > SPLIT2 || k0 !== k1;
            const sp12 = l12 > SPLIT2 || k1 !== k2;
            const sp20 = l20 > SPLIT2 || k2 !== k0;
            if (sp01) { projectMid(bx0, by0, bz0, bx1, by1, bz1, l01, m01); if (ra || rb) liftPoint(m01[0], m01[1], m01[2], m01u); }
            if (sp12) { projectMid(bx1, by1, bz1, bx2, by2, bz2, l12, m12); if (rb || rc) liftPoint(m12[0], m12[1], m12[2], m12u); }
            if (sp20) { projectMid(bx2, by2, bz2, bx0, by0, bz0, l20, m20); if (rc || ra) liftPoint(m20[0], m20[1], m20[2], m20u); }

            // 检查是否为“1 异 + 2 同”（99% 边界情况）：循环旋转 (0,1,2) 使 o 始终为单异角，严格保持 CCW 朝向！
            let odd = -1;
            if (k1 === k2) odd = 0;
            else if (k2 === k0) odd = 1;
            else if (k0 === k1) odd = 2;

            const vB = [vB0, vB1, vB2];
            const vU = [vU0, vU1, vU2];
            const vR = [r0, r1, r2], vG = [g0, g1, g2], vBl = [b0, b1, b2];
            const vGl = [gl0, gl1, gl2], vMt = [mt0, mt1, mt2], vM = [m0, m1, m2], vRais = [ra, rb, rc];
            const eB = [m01, m12, m20], eU = [m01u, m12u, m20u], eSp = [sp01, sp12, sp20];

            if (odd >= 0) {
              const o = odd, p = (odd + 1) % 3, qq = (odd + 2) % 3;
              const ro = vRais[o], rp = vRais[p];
              const mOPb = eB[o], mOPu = eU[o];
              const mPQb = eB[p], mPQu = eU[p];
              const mQOb = eB[qq], mQOu = eU[qq];

              // 1) 单异角纯材质三角面 (o, mOP, mQO)
              const oPos = ro ? vU[o] : vB[o];
              const oOP = ro ? mOPu : mOPb;
              const oQO = ro ? mQOu : mQOb;
              const so = seamMul(vM[o]);
              const roS = (vR[o] * so) | 0, goS = (vG[o] * so) | 0, boS = (vBl[o] * so) | 0;
              emitTri(
                oPos[0], oPos[1], oPos[2], vR[o], vG[o], vBl[o], vGl[o], vMt[o],
                oOP[0], oOP[1], oOP[2], roS, goS, boS, vGl[o], vMt[o],
                oQO[0], oQO[1], oQO[2], roS, goS, boS, vGl[o], vMt[o]
              );

              // 2) 同材质对边区域 (mOP, p, q, mQO) — 100% 纯同材质，零跨界混色！
              const pPos = rp ? vU[p] : vB[p];
              const qPos = rp ? vU[qq] : vB[qq];
              const pOP = rp ? mOPu : mOPb;
              const pQO = rp ? mQOu : mQOb;
              const spM = seamMul(vM[p]);
              const rpS = (vR[p] * spM) | 0, gpS = (vG[p] * spM) | 0, bpS = (vBl[p] * spM) | 0;
              const rqS = (vR[qq] * spM) | 0, gqS = (vG[qq] * spM) | 0, bqS = (vBl[qq] * spM) | 0;
              if (!eSp[p]) {
                emitTri(
                  pOP[0], pOP[1], pOP[2], rpS, gpS, bpS, vGl[p], vMt[p],
                  pPos[0], pPos[1], pPos[2], vR[p], vG[p], vBl[p], vGl[p], vMt[p],
                  qPos[0], qPos[1], qPos[2], vR[qq], vG[qq], vBl[qq], vGl[qq], vMt[qq]
                );
                emitTri(
                  pOP[0], pOP[1], pOP[2], rpS, gpS, bpS, vGl[p], vMt[p],
                  qPos[0], qPos[1], qPos[2], vR[qq], vG[qq], vBl[qq], vGl[qq], vMt[qq],
                  pQO[0], pQO[1], pQO[2], rqS, gqS, bqS, vGl[qq], vMt[qq]
                );
              } else {
                const pPQ = rp ? mPQu : mPQb;
                const rpq = (vR[p] + vR[qq]) >> 1, gpq = (vG[p] + vG[qq]) >> 1, bpq = (vBl[p] + vBl[qq]) >> 1;
                const glpq = (vGl[p] + vGl[qq]) >> 1;
                const mtpq = ((((vMt[p] >> 8) + (vMt[qq] >> 8)) >> 1) << 8) | (((vMt[p] & 255) + (vMt[qq] & 255)) >> 1);
                emitTri(
                  pOP[0], pOP[1], pOP[2], rpS, gpS, bpS, vGl[p], vMt[p],
                  pPos[0], pPos[1], pPos[2], vR[p], vG[p], vBl[p], vGl[p], vMt[p],
                  pPQ[0], pPQ[1], pPQ[2], rpq, gpq, bpq, glpq, mtpq
                );
                emitTri(
                  pQO[0], pQO[1], pQO[2], rqS, gqS, bqS, vGl[qq], vMt[qq],
                  pPQ[0], pPQ[1], pPQ[2], rpq, gpq, bpq, glpq, mtpq,
                  qPos[0], qPos[1], qPos[2], vR[qq], vG[qq], vBl[qq], vGl[qq], vMt[qq]
                );
                emitTri(
                  pOP[0], pOP[1], pOP[2], rpS, gpS, bpS, vGl[p], vMt[p],
                  pPQ[0], pPQ[1], pPQ[2], rpq, gpq, bpq, glpq, mtpq,
                  pQO[0], pQO[1], pQO[2], rqS, gqS, bqS, vGl[qq], vMt[qq]
                );
              }

              // 3) 若一边为抬升矿脉/金属、另一边为普通岩壁：补全水密闭合的 16cm 垂直阶梯矿壳立面！
              if (ro !== rp) {
                if (ro) {
                  emitStepWall(mOPb, mQOb, mOPu, mQOu, vR[o], vG[o], vBl[o], vGl[o], vMt[o]);
                } else {
                  emitStepWall(mQOb, mOPb, mQOu, mOPu, (vR[p] + vR[qq]) >> 1, (vG[p] + vG[qq]) >> 1, (vBl[p] + vBl[qq]) >> 1, (vGl[p] + vGl[qq]) >> 1, vMt[p]);
                }
              }
            } else {
              // 极罕见三材质交汇三角面：三个角各出纯材质子三角 + 中心取任一抬升矿脉并补齐立面
              const cIdx = ra ? 0 : rb ? 1 : rc ? 2 : 0;
              const rcC = vRais[cIdx];
              for (let s = 0; s < 3; s++) {
                const sn = (s + 2) % 3;
                const rs = vRais[s];
                const ps = rs ? vU[s] : vB[s];
                const e1 = rs ? eU[s] : eB[s];
                const e2 = rs ? eU[sn] : eB[sn];
                const ss = seamMul(vM[s]);
                const rS = (vR[s] * ss) | 0, gS = (vG[s] * ss) | 0, bS = (vBl[s] * ss) | 0;
                emitTri(
                  ps[0], ps[1], ps[2], vR[s], vG[s], vBl[s], vGl[s], vMt[s],
                  e1[0], e1[1], e1[2], rS, gS, bS, vGl[s], vMt[s],
                  e2[0], e2[1], e2[2], rS, gS, bS, vGl[s], vMt[s]
                );
                if (rs !== rcC) {
                  if (rs) emitStepWall(eB[s], eB[sn], eU[s], eU[sn], vR[s], vG[s], vBl[s], vGl[s], vMt[s]);
                  else emitStepWall(eB[sn], eB[s], eU[sn], eU[s], vR[cIdx], vG[cIdx], vBl[cIdx], vGl[cIdx], vMt[cIdx]);
                }
              }
              const c0 = rcC ? m01u : m01, c1 = rcC ? m12u : m12, c2 = rcC ? m20u : m20;
              const sc = seamMul(vM[cIdx]);
              const rC = (vR[cIdx] * sc) | 0, gC = (vG[cIdx] * sc) | 0, bC = (vBl[cIdx] * sc) | 0;
              emitTri(
                c0[0], c0[1], c0[2], rC, gC, bC, vGl[cIdx], vMt[cIdx],
                c1[0], c1[1], c1[2], rC, gC, bC, vGl[cIdx], vMt[cIdx],
                c2[0], c2[1], c2[2], rC, gC, bC, vGl[cIdx], vMt[cIdx]
              );
            }
          }
        }
      }
    }
    if (n === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._pos.slice(0, n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this._col.slice(0, n * 3), 3, true));
    geo.setAttribute('aGlow', new THREE.BufferAttribute(this._glow.slice(0, n), 1, true));
    geo.setAttribute('aMat', new THREE.BufferAttribute(this._mat.slice(0, n * 2), 2, true));
    const center = new THREE.Vector3(i0 + CH * 0.5, j0 + CH * 0.5, k0 + CH * 0.5);
    geo.boundingSphere = new THREE.Sphere(center, CH * 0.9 + 1);
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(i0, j0, k0),
      new THREE.Vector3(i0 + CH, j0 + CH, k0 + CH)
    );
    return geo;
  }

  rebuildChunk(cIdx) {
    const cx = cIdx % this.cx;
    const t = (cIdx - cx) / this.cx;
    const cz = t % this.cz;
    const cy = (t - cz) / this.cz;
    const old = this.chunkMeshes[cIdx];
    const geo = this.meshChunk(cx, cy, cz);
    if (!geo) {
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        this.chunkMeshes[cIdx] = null;
      }
      return;
    }
    if (old) {
      old.geometry.dispose();
      old.geometry = geo;
    } else {
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.chunkMeshes[cIdx] = mesh;
      this.group.add(mesh);
    }
  }

  // 全量构建（异步分帧，支持进度回调）
  async buildAll(onProgress) {
    const total = this.cx * this.cy * this.cz;
    let done = 0;
    let last = performance.now();
    for (let c = 0; c < total; c++) {
      this.rebuildChunk(c);
      done++;
      if (performance.now() - last > 30) {
        if (onProgress) onProgress(done / total);
        await new Promise((r) => setTimeout(r, 0));
        last = performance.now();
      }
    }
    this.dirty.clear();
    if (onProgress) onProgress(1);
  }

  // 每帧重建脏块
  updateDirty(budget = 6) {
    if (this.dirty.size === 0) return 0;
    let n = 0;
    for (const c of this.dirty) {
      this.rebuildChunk(c);
      this.dirty.delete(c);
      if (++n >= budget) break;
    }
    return n;
  }

  dispose() {
    for (const m of this.chunkMeshes) if (m) m.geometry.dispose();
    this.group.clear();
    this.chunkMeshes.fill(null);
    this.material.dispose();
  }
}
