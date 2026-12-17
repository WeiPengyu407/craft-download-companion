<div align="center">
  <img src="ui/icon.png" alt="方块补全图标" width="80" height="80">
  <h1>方块补全</h1>
  <p><strong>下载好，再回到 PCL2。</strong></p>
  <p>与 PCL2 配合使用的独立 Minecraft Java 版下载工具</p>

  [![CI](https://github.com/WeiPengyu407/craft-download-companion/actions/workflows/ci.yml/badge.svg)](https://github.com/WeiPengyu407/craft-download-companion/actions/workflows/ci.yml)
  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
  ![Platform: Windows 10/11 x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-1679ce)
  ![Status: Preview](https://img.shields.io/badge/状态-预览版-orange)

  **[下载预览版 2](https://github.com/WeiPengyu407/craft-download-companion/releases/tag/v0.1.0-preview.2)** · **[使用指南](docs/usage.md)** · **[反馈问题](https://github.com/WeiPengyu407/craft-download-companion/issues/new/choose)** · **[参与开发](CONTRIBUTING.md)**
</div>

---

方块补全负责把新游戏版本下载、组装到你确认的 Minecraft 目录中，让你继续在 PCL2 中管理和启动游戏。熟悉的版本列表、组件选择和任务进度，放在一个独立工具里。

**本项目独立开发，不是 PCL 官方产品。** 它不修改 PCL 程序，不接管账号和游戏启动，也不捆绑 Minecraft 游戏文件。

> [!IMPORTANT]
> [**0.1.0 预览版 2**](https://github.com/WeiPengyu407/craft-download-companion/releases/tag/v0.1.0-preview.2) 已于 2026 年 12 月 16 日发布，适用于 Windows 10/11 x64。下载时请认准 `v0.1.0-preview.2`。
>
> **[PCL2 离线试玩验收通过](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49946007854)。** 在 Windows Server 2025 上，PCL2 成功启动了预览版 2 安装的原版 Minecraft 1.20.1。Windows 10/11 桌面和微软账号登录仍待实测。安装前请核对游戏根目录。

![方块补全的版本下载界面](docs/images/home.png)

<sub>截图来自实际运行的开发版本；版本列表随上游更新，画面中的最新版本不代表固定支持上限。</sub>

## 预览版 2 更新了什么

- **减少重复下载和复制。** 多个资源名指向同一份内容时只下载一次，资源下载并发上限从 8 提高到 16。已有的普通资源直接在原处校验，旧版游戏仍按名称生成所需文件。
- **更快切换镜像。** 自动模式下，同一资源连续两次连接官方服务器失败，且镜像文件通过校验后，当前任务会优先使用镜像，最长 30 秒。官方源恢复并通过校验后，先前发出的镜像请求即使较晚完成，也不会把下载切回镜像。仅官方模式保持不变。
- **修正 NeoForge 列表。** 自动安装和手动下载均按完整的 Minecraft 版本匹配，区分正式版、补丁版和各次快照。没有匹配项时显示“无对应版本”。
- **修复断点续传。** 服务器返回错误的续传位置（HTTP 206）或拒绝请求的范围（HTTP 416）时，下次重试会从头下载该文件，并照常校验。
- **修复清理时卡住的问题。** 如果无法打开临时文件，程序会关闭未读取的响应、报告错误并释放安装锁。取消并退出也会等待收尾，临时文件被持续占用时会提示路径和原因。

### 安装耗时对比

| 场景 | 优化前（`a7929c6`） | 优化后（`071213f`） | 耗时减少 |
| --- | ---: | ---: | ---: |
| 空目录首次安装 | 4,735 毫秒 | 2,544 毫秒 | 46.3% |
| 同一目录新增实例，已有全部资源 | 1,807 毫秒 | 469 毫秒 | 74.0% |

[受控测试](docs/testing.md)在 Linux 上使用本地 HTTP 服务，每次响应延迟 20 毫秒，提供 1,024 个互不相同的 16 KiB 资源。每轮从安装开始计时，直到清理结束。表中列出 5 轮耗时的中位数。两版新增实例时的资源请求均为 0 次，节省的主要是本地处理时间。公网下载还受带宽、延迟、磁盘和上游负载影响。

## 它能做什么

| 功能 | 说明 |
| --- | --- |
| 下载完整游戏 | 本体 JAR、版本 JSON、支持库、资源和日志配置一起准备；支持正式版、预览版、远古版及官方清单中的愚人节版本。 |
| 选择安装组件 | Forge、NeoForge、Fabric、Fabric API、OptiFine、OptiFabric、LiteLoader，按游戏版本读取可用列表。 |
| 寻找 PCL 目录 | 结合 PCL 配置、正在运行的程序、快捷方式、登记目录和常见路径，展示候选来源与已有版本。 |
| 切换下载来源 | 默认官方优先、BMCLAPI 回退；也可仅用官方，或优先使用自定义 BMCLAPI 兼容镜像。 |
| 处理中断 | 并发下载、重试、文件校验、取消；重新开始相同任务时复用已验证内容并尝试续传。 |
| 手动保存文件 | 原版服务端及启动脚本、客户端 JSON + JAR、组件安装器另存为。 |
| 准备安装器 Java | 需要执行组件安装器时查找合适 Java，缺少则下载独立运行环境。 |

本工具只负责**新建版本**：同名实例拒绝覆盖；共享文件若与已有内容冲突，会停止安装并说明原因。新实例单独放置 Mod，启用 PCL 版本隔离。

不提供整合包、通用 Mod / 资源包 / 光影检索、旧实例修复或升级、账号登录、游戏启动、软件自动更新。

## 下载与上手

### 1. 下载 Windows 包

在 [预览版 2 发布页](https://github.com/WeiPengyu407/craft-download-companion/releases/tag/v0.1.0-preview.2) 下载 [`CraftDownload-0.1.0-win-x64.zip`](https://github.com/WeiPengyu407/craft-download-companion/releases/download/v0.1.0-preview.2/CraftDownload-0.1.0-win-x64.zip) 和 [`SHA256SUMS.txt`](https://github.com/WeiPengyu407/craft-download-companion/releases/download/v0.1.0-preview.2/SHA256SUMS.txt)。两个预览版的文件名相同，请使用同一发布页的程序包和校验清单。

可在下载目录打开 PowerShell，执行 `Get-FileHash .\CraftDownload-0.1.0-win-x64.zip -Algorithm SHA256`，将结果与清单中 Windows 包对应的值逐位比较。若不一致，请勿运行。

- 系统：Windows 10 / 11，x64。
- 将压缩包**完整解压**，再运行 `CraftDownload.exe`；不要只取出 EXE。
- GitHub 自动生成的 `Source code` 是源码，不是可直接运行的 Windows 包。
- 当前构建没有代码签名；下载页同时提供 SHA-256 校验文件。

### 2. 核对游戏根目录

> [!WARNING]
> **自动识别只是候选结果，不保证正确。安装前请务必核对完整路径。**

在 PCL2 首页点击「版本选择」→ 找到左侧文件夹列表 → 对实际使用的文件夹点击右键「打开」，再比较资源管理器地址栏与本工具中的完整路径。

例如，实际根目录是 `D:\Games\.minecraft` 时，应选择这一层；不要选择下方的 `versions`、某个版本文件夹或 `saves`。没有找到正确候选时，可以「定位 PCL2 程序」或手动选择目录。核对后勾选确认。

### 3. 安装，再回到 PCL2

选择游戏版本和安装名称；不选组件就是原版。点击安装，等待任务成功，然后回到 PCL2 的「版本选择」刷新列表。后续登录、游戏启动和运行游戏所需的 Java 仍由 PCL2 处理。

想了解缓存位置、续传或故障处理，请看[完整使用指南](docs/usage.md)。

## 组件搭配

| 组件 | 组合边界 |
| --- | --- |
| Forge / NeoForge / Fabric | 三者择一。 |
| Fabric API | 需要 Fabric。 |
| OptiFine | 可独立安装；与 Forge 等组件搭配仍受具体版本的兼容性限制。 |
| OptiFabric | 需要同时选择 Fabric 和 OptiFine；只有上游提供对应文件时才可选。 |
| LiteLoader | 适用于对应旧版游戏；不能与 Fabric 或 NeoForge 同装。 |

界面会阻止已知不支持的选择，例如 NeoForge + OptiFine。**能完成安装不等于所有组合都能进入游戏**；请按组件发布说明搭配。

## 当前验证到了哪一步

[预览版 2 发布提交 `9f3f018` 的 CI](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49756471445) 在 Windows 和 Ubuntu 上各通过 **41 项自动化测试**，Windows x64 打包和 ZIP 检查通过。新增的 5 项回归测试覆盖临时文件打开失败、镜像响应晚到和异常续传。

**[PCL2 离线试玩验收](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49946007854)（2026 年 12 月 17 日）**。在 GitHub 托管的 Windows Server 2025 x64 测试机上，方块补全将原版 Minecraft 1.20.1 安装到中文路径。PCL2 2.99.1.1 识别了新实例。输入临时离线名并选择「试玩」后，成功进入单人世界。按住空格键后退出游戏，玩家统计文件记录了 3 次跳跃。

[多实例测试](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49795336963)也已通过。打开 PCL2「版本选择」后，同一目录下的两个实例都出现在列表中。

测试使用 Java 17 和 Mesa llvmpipe 软件渲染，安装时联网下载资源。Windows 10/11 桌面上的目录发现与启动、显卡硬件加速、微软账号登录后进入完整版、完全断网启动及各加载器和 Mod 组合仍需分别验证。

2026 年 12 月 14 日的隔离安装测试还核对了 Fabric Loader 0.20.1 + Fabric API 0.92.13 的安装文件。此前的 Windows EXE 和 Java 安装器测试在 CrossOver 中完成。各轮测试的环境、步骤和限制见[测试记录](docs/testing.md)。顶部 CI 徽章随主分支更新。

## 常见问题

<details>
<summary><strong>会修改 PCL、存档或已有版本吗？</strong></summary>

不修改 PCL 可执行文件，也不更新、修复或替换已有实例。新文件写入你确认的游戏根目录；共用的 `assets`、`libraries` 会补充缺少的文件，已有文件内容冲突时停止。请始终先核对目标目录。

</details>

<details>
<summary><strong>下载失败或取消后，要重新下载全部内容吗？</strong></summary>

不一定。选择相同游戏版本、组件与安装名称重新开始，程序会复用已校验的缓存。具有可靠校验值、且服务端支持 Range 的文件可以续传。没有可靠哈希的文件可能从头下载。任务记录中会显示失败原因和尝试过的来源。

</details>

<details>
<summary><strong>为什么有些旧组件无法下载？</strong></summary>

下载依赖上游可用性。首版验证时，部分 LiteLoader 安装器的 Jenkins 服务超时；这与 LiteLoader 自动安装使用的组件仓库是两条下载链。PCL 私有补充清单、已撤除的文件和所有历史特殊版本不在保证范围内。

</details>

<details>
<summary><strong>是否需要预装 Java？这是完全便携的软件吗？</strong></summary>

运行本工具不需要预装 Java；组件安装器需要时会准备独立 Java。它不改变系统 PATH 或 JAVA_HOME。软件免安装，但设置、日志和安装器 Java 存在 `%APPDATA%\CraftDownloadCompanion\`，不会全部跟随 EXE 移动。

</details>

<details>
<summary><strong>支持 Linux、macOS、Windows ARM64 吗？</strong></summary>

当前公开发行目标仅为 Windows 10/11 x64。Linux 用于开发和部分验证；没有承诺其他系统或架构可用，也没有将 CrossOver 测试等同于原生 Windows 验收。

</details>

## 从源码运行

推荐 **Node.js 24 LTS**，最低要求 Node.js 22.12。构建 Windows 程序不需要安装系统级 Java。

```sh
git clone https://github.com/WeiPengyu407/craft-download-companion.git
cd craft-download-companion
npm ci
npm test
npm start
```

如果本机禁用了 npm 安装脚本，启动前额外执行 `node node_modules/electron/install.js`。

```sh
npm run package:win
```

产物位于 `work/build/CraftDownload-win32-x64/`。测试、构建、真实下载验证与发布打包步骤见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 项目文档与贡献

| 文档 | 内容 |
| --- | --- |
| [使用指南](docs/usage.md) | 安装步骤、目录核对、缓存与日志位置。 |
| [实现说明](docs/architecture.md) | 目录发现、来源选择、安装与提交边界。 |
| [测试记录](docs/testing.md) | 已完成验证、已知限制和待验收项目。 |
| [贡献指南](CONTRIBUTING.md) | 本地开发、测试、提交 PR 与实机反馈。 |
| [更新记录](CHANGELOG.md) | 每个版本的变化。 |
| [安全报告](SECURITY.md) | 私下报告可能造成越界写入或执行风险的问题。 |

欢迎提交可复现的问题、目录识别案例、上游接口兼容性修复，以及原生 Windows + PCL 的验收记录。较大的功能变更建议先开 Issue 说明使用场景。

## 致谢与许可

本项目代码采用 **[MIT License](LICENSE)**。第三方组件遵循各自许可，详见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)；Windows 发行包另附 Electron / Chromium 许可。

- [PCL](https://github.com/Meloong-Git/PCL)：目录、隔离设置和安装流程的兼容性参考。没有复用其界面资源或图标。
- [XMCL Core](https://github.com/Voxelum/minecraft-launcher-core-node)：安装与版本解析能力。
- [BMCLAPI](https://bmclapidoc.bangbang93.com/)：国内下载镜像及协议文档。
- [Electron](https://www.electronjs.org/) 与 [Undici](https://github.com/nodejs/undici)：桌面运行时与网络请求。
- 各加载器、模组与运行环境的上游维护者。

Minecraft 及相关名称属于各自权利人。本项目与 Mojang、Microsoft、PCL 及各组件项目不存在官方隶属关系；不包含游戏本体、PCL 程序或账号凭据，不提供授权验证绕过功能。
