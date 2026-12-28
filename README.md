# 脑环实时脑波 · BrainLink Android APK 与内嵌网页

基于 Macrotellect BrainLink（TGAM / ThinkGear，Fp1 单干电极）的实时脑波 Android 应用与配套网页源码。

## 最终产物

- `脑环实时脑波.apk` — 可直接安装的 Android APK（v1 签名，minSdk 23 / targetSdk 35）
- `brainlink.html` — APK 内嵌主网页（离线单文件，153279 B）

## 关键能力

- **蓝牙连接修复**：SPP 改用官方同款 `createInsecureRfcommSocketToServiceRecord`（原 Secure RFCOMM 在 Android 12+ 易被拒），补齐 Nordic `6e400001..6e400012` / `0000c800` / `f000ffc0` / `ffe0` / `00001101` UUID 与官方设备白名单，状态卡片提供 `[原生]` 实时日志。
- **脑波检测台**：专注度 / 放松度、8 频段、信号质量、电量、基础检测卡片与 5s/10s 趋势。
- **脑波作画 · 禅定花园**：Vogel / NeuroPhyllotaxis、TreeModel + L-System、Zazen Flow Field、Khong Khro RGB boids、Alhambra Mandalas 五种算法；3 场景 / 8 种子 / 对称与密度滑条 / 2x PNG 导出（含脑波元数据）/ localStorage 画廊。
- **Excellent Brain 训练课**：20 分钟疗程、x1–x4 倍率、星级评分、L1–L5 自适应阈值、6 个小游戏（含悬浮飞碟 Lift the Spaceship，支持「SEG 三明治飞碟 / 经典 UFO 简笔」双皮肤）、Raw EEG / Brain Waves HUD、3 步问卷，成绩并入报告存档。
- **mindMesh（脑能网）整合**：设备状态、排行榜（专注/放松/总/跟随/同步）、脑波竞技（掰手腕 3 局 2 胜等）、本地报告存档（对应 `MindMesh.db` / CSV 导出）。

## 模块化源码与注入器

`zen_art_engine.js` / `zen_art_section.html` / `zen_art_style.css`、`eb_training_module.js`、`mindmesh_module.js` / `mindmesh_section.html` / `mindmesh_style.css`、`inject_upgrade.py` / `inject_mindmesh.py`（严格锚点增量注入）、`qa_upgrade.py`（CDP 断言）、`seg_ufo.webp`（飞碟贴图）。

## 安装与升级

- 同签名证书持续迭代，升级安装无需卸载；首次安装需授予蓝牙与附近设备权限。
- 如连接失败，请查看状态卡片下 4 行 `[原生]` 日志定位。

## 验收

DEX 字符串、HTML 153279 B 功能锚点、MANIFEST/CERT.SF v1 摘要自洽与 OpenSSL CMS 验签全 PASS；CDP DOM/像素 QA 26/26 PASS。
