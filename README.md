# 脑环实时脑波 · BrainLink Android APK 与内嵌网页

基于 Macrotellect BrainLink（TGAM / ThinkGear，Fp1 单干电极）的实时脑波 Android 应用与配套网页源码。

## 最终产物

- `脑环实时脑波.apk` — Android APK（**Google 官方 apksigner v1 + v2 + v3 签名**，minSdk 23 / targetSdk 35，含手机主页与 9 个子功能 icon）
- `brainlink.html` — APK 内嵌主网页（离线单文件，313804 B，与 APK 内嵌逐字节一致）
- `install_apk_adb.bat` — 一键 ADB 装机脚本（自动定位 adb 与正式 APK，走官方豁免通道）
- `tools/` — GitHub Actions 自动签名与验收源码（`sign_release.py` / `verify_release.py` / `base_unsigned.apk`）

## 自动签名与一键装机（默认交付路径）

1. **一次配置 Secrets**：在 GitHub 仓库 `Settings → Secrets and variables → Actions` 新增两个 Repository secrets：
   - `SIGNING_KEY_PEM` = `brainlink_signing_key.pem` 全文
   - `SIGNING_CERT_PEM` = `brainlink_signing_cert.pem` 全文
   
   私钥**只加密存于 Secrets，绝不进仓库明文**。固定证书 `CN=BrainLink Local`，SHA-256 `239752aab65804fc648f0cbcb930ffd119fd16520525007027de0d36f6c2f49d`，换证会导致已安装用户无法覆盖升级。
2. **触发构建**：`Actions → Sign & Release BrainLink APK → Run workflow`（或推送 `brainlink.html` 到 main 自动触发）。CI 下载 Google 官方 Android build-tools r36.1 的 `apksigner`，从 `tools/base_unsigned.apk`（保留官方原始 `classes.dex`）+ 最新 `brainlink.html` 重建 v1+v2+v3 签名正式包与同签名 ADV 空包 `com.vivo.unsign`，以官方 `apksigner verify --verbose --min-sdk-version 23` 为硬门槛并跑 `verify_release.py` 12/12 + 8/8 断言后发布 GitHub Release 与 Artifact。
3. **一键装机**：下载 Release 里的 `brainlink-realtime-eeg.apk`（纯 ASCII 文件名，避免中文在上传时被 sanitize 成 `default.apk`），与 `install_apk_adb.bat` 放同一目录后双击（手机开「USB 调试」与「通过 USB 安装应用」，USB 选「传输文件」）。ADB 通道是 Google 官方豁免通道，不受 ADV 24 小时等待限制；若 vivo 拦 `adb install`（`INSTALL_FAILED_ABORTED: User rejected permissions`），脚本自动回退 `adb push` + `pm install -r -d /data/local/tmp/...` + `pm enable` + `am start`。
4. **ADV 说明**：中国大陆 vivo / OPPO / 小米 / 荣耀的 ADV 按「包名＋签名＋实名认证结果」核验，GitHub 账号不能代替实名。ADV 实名完成后，用 Release 里的同签名空包绑定 `com.yuanbao.brainlink`，以后侧载也不再提示「缺乏开发者证书」；未完成前以 ADB 一键装机为保证可用路径。

## 关键能力

- **蓝牙连接**：补齐 Nordic `6e400001..6e400012` / `0000c800` / `f000ffc0` / `ffe0` / `00001101` UUID 与官方设备白名单，状态卡片提供 `[原生]` 实时日志。当前 `classes.dex` 保留官方原始代码（Secure RFCOMM），Android 12+ 首次连接请先在系统蓝牙中**配对 BrainLink 设备**；若需 Insecure RFCOMM，须按 DEX 规范重建字符串池而非就地改写（见 SOUL A38/N305）。
- **脑波检测台**：专注度 / 放松度、8 频段、信号质量、电量、基础检测卡片与 5s/10s 趋势。
- **三态用功引导 · 声音提示**：专注不足（低于可调阈值或放松占优）→「拿起，需要更专注一些」（上行双音）；专注过高 / 紧绷 →「放下，放轻放松一点」（下行双音）；专注与放松到位 →「松开，状态到位，保持自然」（柔和单音）。三种提示音＋中文语音播报＋大字幕，稳定时间与阈值可调，同状态防抖；POOR_SIGNAL ≥100 时提示「调整电极」而不会误播三态。
- **脑波作画 · 禅定花园**：Vogel / NeuroPhyllotaxis、TreeModel + L-System、Zazen Flow Field、Khong Khro RGB boids、Alhambra Mandalas 五种算法；3 场景 / 8 种子 / 对称与密度滑条 / 2x PNG 导出（含脑波元数据）/ localStorage 画廊。
- **Excellent Brain 训练课**：20 分钟疗程、x1–x4 倍率、星级评分、L1–L5 自适应阈值、6 个小游戏（含悬浮飞碟 Lift the Spaceship，支持「SEG 三明治飞碟 / 经典 UFO 简笔」双皮肤）、Raw EEG / Brain Waves HUD、3 步问卷，成绩并入报告存档。
- **mindMesh（脑能网）整合**：设备状态、排行榜（专注/放松/总/跟随/同步）、脑波竞技（掰手腕 3 局 2 胜等）、本地报告存档（对应 `MindMesh.db` / CSV 导出）。

## 模块化源码与注入器

`zen_art_engine.js` / `zen_art_section.html` / `zen_art_style.css`、`eb_training_module.js`、`guidance_module.js` / `guidance_section.html` / `guidance_style.css`、`mindmesh_module.js` / `mindmesh_section.html` / `mindmesh_style.css`、`inject_upgrade.py` / `inject_mindmesh.py` / `inject_guidance.py`（严格锚点增量注入）、`qa_upgrade.py` / `qa_guidance.py` / `qa_drone_sim.py`（CDP 断言与模拟信号回归）、`seg_ufo.webp`（飞碟贴图）。

## 安装与升级

- 同签名证书持续迭代，升级安装无需卸载；首次安装需授予蓝牙与附近设备权限。
- 如连接失败，请查看状态卡片下 4 行 `[原生]` 日志定位。

## 验收

Google 官方 `apksigner verify --verbose --min-sdk-version 23`（v1 / v2 / v3 全 true）+ `tools/verify_release.py` 12/12 PASS（正式包）、8/8 PASS（ADV 同签名空包）；DEX Adler32 + SHA1 校验通过；HTML 313804 B 功能锚点与 9 宫格 icon 齐全；CDP DOM/像素 QA 26/26 PASS，三态引导 + 6 游戏确定性信号 QA 17/17 PASS，无人机模拟信号 10 秒不出框（横向漂移 4.6px，修复前 8.1 秒出框 / 漂移 471px）。**真机可安装＋启动无崩溃为最终验收（A38/N305）**。
