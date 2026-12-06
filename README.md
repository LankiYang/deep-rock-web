# 深岩银河 · 网页版（Deep Rock Web）

一个跑在浏览器里的第一人称挖矿射击游戏：完全可破坏的洞穴、程序化生成的群系、虫潮从岩壁里钻出来追你，挖满矿物后呼叫撤离舱逃回地面。

**单文件、零依赖、离线可玩**——`index.html` 双击即开，不需要服务器、不需要联网、不加载任何外部资源。

> 致敬 [Deep Rock Galactic](https://www.deeprockgalactic.com/) 的非商业同人作品。所有美术、音效、配乐均为代码程序化生成，**未使用任何原作素材**，矿物/敌人/台词均为自拟名称。

![标题界面](docs/screenshots/title.png)

## 直接开玩

```bash
# 方式一：双击
index.html

# 方式二：本地静态服务（可选）
npx serve .
```

**在线试玩**：<https://lankiyang.github.io/deep-rock-web/>（GitHub Pages，首屏需下载约 730 KB 的单文件，之后完全离线）

## 操作

| 按键 | 功能 | 按键 | 功能 |
| --- | --- | --- | --- |
| `W A S D` | 移动 | `鼠标左键` | 开火 / 挖掘 |
| `空格` | 跳跃 | `鼠标右键` | 武器副功能 |
| `Shift` | 冲刺 | `1`–`5` | 切换武器槽位 |
| `Ctrl` | 蹲下 | `R` | 换弹 |
| `E` | 交互（存矿 / 呼叫撤离 / 登舱） | `G` | 手雷 |
| `Tab` | 地形扫描（透视矿物与队友） | `F` | 照明弹 |
| `C` | 呼叫矿骡 | `X` | 呼叫补给仓 |
| `Esc` | 暂停 | `M` | 静音 |

## 内容

**4 个职业**，每个 5 个武器槽位 + 专属手雷，手感与定位完全不同：

| 职业 | 定位 | 代表装备 |
| --- | --- | --- |
| 钻机手 | 开路、近距清场 | 火焰喷射器、急冻枪、动力钻机、炸药包 |
| 工程师 | 阵地、控场 | 霰弹枪、榴弹发射器、哨戒炮台、平台枪 |
| 枪手 | 火力压制、保护队友 | 转管机枪、加农炮、护盾发生器、滑索枪 |
| 侦察兵 | 机动、照明、点杀 | 突击步枪、双管霰弹枪、抓钩枪、照明弹枪 |

**3 种任务 × 5 级危险度 × 3 档洞穴长度**：

- **采矿远征**——挖够墨晶并存入矿骡
- **虫蛋狩猎**——挖出虫卵并搬运回矿骡（搬运时无法开火）
- **歼灭行动**——找到虫茧、打破它、击杀无畏巨虫

**5 个群系**：晶簇洞穴、菌沼、熔火核心、盐坑、冰封岩层，各自有独立的岩层配色、雾效、环境光与装饰物。

**8 种敌人**：蜂拥幼虫、工兵异虫、撕裂者、自爆虫、吐酸虫、禁卫异虫、飞螳、无畏巨虫（Boss，带弱点与震地硬直）。

**成长**：任务结算获得金币与经验，空间站里有 25 项升级可买；存档写在 `localStorage`，随时关掉浏览器也不丢。

<p align="center">
  <img src="docs/screenshots/mission-terminal.png" width="32%" />
  <img src="docs/screenshots/extraction.png" width="32%" />
  <img src="docs/screenshots/results.png" width="32%" />
</p>

<p align="center">
  <img src="docs/screenshots/cave.png" width="49%" />
  <img src="docs/screenshots/enemy.png" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/flamethrower.png" width="49%" />
  <img src="docs/screenshots/biome-fungus.png" width="49%" />
</p>

## 技术实现

| 模块 | 做法 |
| --- | --- |
| 地形 | 密度场（近似 SDF，单位≈米）+ **Marching Cubes** 分块网格化，`16³` 一个 chunk，非索引三角形 + 导数法线得到低多边形硬边 |
| 挖掘 | 硬度机制：`offset = max(0, hardness - power) × 0.45`，对密度场做减法后只重建脏 chunk；被挖穿的采样按材质计入矿物产出 |
| 碰撞 | 玩家用双球体（脚/头）对密度场 SDF 求推离方向 + 梯度法线，支持贴地、下坡吸附、卡住回退、坠落伤害 |
| 敌人寻路 | 以玩家为中心的 **BFS 流场**（每 0.35s 重算）；无路可走或卡住时进入「打洞」状态，直接穿岩层再在脚边出土 |
| 渲染 | Three.js + `InstancedMesh`（每种敌人 3 个批次：躯干/两组腿，交替三角步态）；EffectComposer + UnrealBloom；地形/敌人/道具共用一套注入 `aGlow` 顶点属性的发光材质 |
| 过曝治理 | 着色器内做高光软压缩 + 局部去饱和，动态光源统一按物理单位换算，避免贴墙时白屏 |
| 音频 | WebAudio 纯合成：噪声/振荡器拼出约 50 种音效（带距离衰减与声像），环境垫 + 战斗鼓点/贝斯/琶音随战况切换 |
| 构建 | esbuild 打包为 IIFE，把 CSS 与 JS 内联进单个 HTML —— 因此**没有运行时依赖，也没有 CDN** |

美术风格刻意保持低多边形与**低饱和度**配色，洞穴靠头灯与矿物自发光营造纵深。

## 开发

```bash
npm install
npm run build        # 生产构建 → index.html（约 730 KB）
npm run build:dev    # 保留可读函数名，便于调试
```

### 自测

自测脚本用 `playwright-core` 驱动本机 Edge 无头模式（SwiftShader 软件渲染），逐场景截图并收集控制台报错：

```bash
node tools/shot.mjs menu      # 标题与空间站四个标签页
node tools/shot.mjs play      # 钻机手：行走、挖墙、刷怪、火焰喷射
node tools/shot.mjs mission   # 完整闭环：存矿 → 呼叫撤离 → 登舱 → 结算
node tools/shot.mjs flows     # 歼灭/虫蛋/失败结算/升级购买
node tools/shot.mjs arsenal   # 4 职业共 20 个槽位的左右键 + 手雷/扫描/补给/滑索
node tools/shot.mjs closeup   # 8 种敌人特写
node tools/shot.mjs biomes    # 5 个群系取景
node tools/shot.mjs boss      # 虫茧与 Boss 战
node tools/shot.mjs classes flame
```

截图输出到 `shots/`（已 gitignore）。最后一次全量回归：**10 个场景 0 报错**。

## 目录结构

```
deep-rock-web/
├── index.html            # 交付物：单文件游戏（构建产物，可直接运行）
├── build.mjs             # esbuild 打包 + 内联
├── src/
│   ├── world.js          # 密度场、Marching Cubes、光线步进、导航流场
│   ├── worldgen.js       # 房间/隧道生成、矿脉、目标、起始房间整平
│   ├── materials.js      # 材质表与 5 个群系配色
│   ├── player.js         # 移动、碰撞、镜头、抓钩、滑索、生命护盾
│   ├── weapons.js        # 武器系统、投射物、区域效果、部署物
│   ├── enemies.js        # 敌人 AI、流场寻路、打洞出土、实例化渲染
│   ├── director.js       # 虫潮节奏与配乐强度
│   ├── mission.js        # 任务状态机、矿骡、撤离舱、结算
│   ├── models.js         # 程序化模型 DSL（敌人/载具/武器视图模型）
│   ├── fx.js             # 粒子池、曳光、冲击波、动态光源池
│   ├── audio.js          # WebAudio 合成音效与配乐
│   ├── hud.js / ui.js    # HUD 与空间站界面
│   ├── save.js           # 存档门面
│   ├── storage/          # 可替换存储端口（本地 / 内存 / 云端同步）
│   └── game.js           # 装配与主循环
├── tools/                # 无头自测脚本与场景
├── docs/screenshots/     # README 用截图
└── server/               # 可选后端（见下）
```

## 可选后端：云存档与排行榜

游戏本身不需要后端就能玩。`server/` 是一个**独立可选**的服务，提供账号、跨设备云存档、任务记录与排行榜，用分层 + 端口适配器组织，依赖只向内：

```
domain（纯规则，零 IO）
   ↑
application（用例，只依赖 ports.js 声明的端口）
   ↑
adapters（sqlite / postgres / redis / 内存，可替换）
   ↑
http（路由 + 中间件 + 探针 + 指标）　bootstrap（唯一装配点）
```

```bash
cd server
npm start            # 默认 SQLite，零外部依赖
npm test             # 63 项单元 + 集成测试
```

针对高可用的设计取舍（无状态 token、存档 revision + 条件更新、上报幂等、缓存故障降级、就绪探针、优雅关闭、Prometheus 指标）以及如何新增存储/新增业务域，详见 **[server/README.md](server/README.md)**。

前端启用云同步只需加一个查询参数，游戏代码无需改动：

```js
// index.html?api=http://127.0.0.1:8787
await window.__drgCloud.connect('dwarf01', 'rockstone1', { register: true });
```

## 已知限制

- 全程单人。原作的核心是四人协作，这里的职业分工只在单人视角下成立。
- 无畏巨虫只有一种攻击循环，难度主要靠危险度与数量堆叠。
- 无头自测只能验证逻辑与画面，**手感（鼠标灵敏度、跳跃曲线、后坐力）需要真实设备上手调**。
- 语音/文字聊天、赛季系统、装饰性外观都没有实现。

## 声明

本项目是非商业的**同人学习作品**。「Deep Rock Galactic」「深岩银河」及相关商标、世界观归属 **Ghost Ship Games**，本项目与其无任何关联，也未获得其背书。仓库内不含任何原作素材，所有图形与声音均由代码实时生成。

代码以 MIT 许可证开源，见 [LICENSE](LICENSE)。
