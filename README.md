<div align="center">
  <img src="ui/icon.png" alt="方块补全图标" width="80" height="80">
  <h1>方块补全</h1>
  <p><strong>下载好，再回到 PCL2。</strong></p>
  <p>与 PCL2 配合使用的独立 Minecraft Java 版下载工具</p>

  [![CI](https://github.com/WeiPengyu407/craft-download-companion/actions/workflows/ci.yml/badge.svg)](https://github.com/WeiPengyu407/craft-download-companion/actions/workflows/ci.yml)
  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
  ![Platform: Windows 10/11 x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-1679ce)
  ![Status: Preview](https://img.shields.io/badge/状态-预览版-orange)

  **[下载预览版](https://github.com/WeiPengyu407/craft-download-companion/releases/tag/v0.1.0-preview.1)** · **[使用指南](docs/usage.md)** · **[反馈问题](https://github.com/WeiPengyu407/craft-download-companion/issues/new/choose)** · **[参与开发](CONTRIBUTING.md)**
</div>

---

方块补全负责把新游戏版本下载、组装到你确认的 Minecraft 目录中，让你继续在 PCL2 中管理和启动游戏。熟悉的版本列表、组件选择和任务进度，放在一个独立工具里。

**本项目独立开发，不是 PCL 官方产品。** 它不修改 PCL 程序，不接管账号和游戏启动，也不捆绑 Minecraft 游戏文件。

> [!IMPORTANT]
> 当前是 **0.1.0 预览版**。原版及多种组件的真实下载安装、CrossOver 中的 Windows EXE 流程已实测；**原生 Windows 上通过 PCL 刷新识别并进入游戏的完整验收仍未完成**。自动化测试、安装完成和游戏实际可玩是不同层面的验证，具体见[测试记录](docs/testing.md)。

![方块补全的版本下载界面](docs/images/home.png)

<sub>截图来自实际运行的开发版本；版本列表随上游更新，画面中的最新版本不代表固定支持上限。</sub>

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

前往 **[Releases](https://github.com/WeiPengyu407/craft-download-companion/releases)**，下载 `CraftDownload-0.1.0-win-x64.zip`。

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

首版已有 **16 项核心测试**，覆盖目录和路径检查、组件约束、清单刷新、续传和校验、避免覆盖、取消与实例提交。

真实安装记录包括 1.20.1、26.3、现代和旧版 Forge、NeoForge、Fabric、OptiFine、LiteLoader，以及 Fabric API / OptiFabric 配套组合。Windows EXE 与 Windows Java 安装器流程在隔离的 CrossOver 环境中执行过；Linux 原版测试实例到达渲染和图集加载阶段。

以下项目仍需实机反馈：

- 原生 Windows 下的 PCL 目录发现与完整 GUI 流程。
- PCL 直接识别安装结果，再通过正常账号进入游戏。
- 各加载器组合的实际运行兼容性。

CI 徽章表示当前提交的自动化测试与 Windows 打包状态，**不代表上述人工验收已经完成**。[查看完整测试报告 →](docs/testing.md)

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
