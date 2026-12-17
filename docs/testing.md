# 方块补全 0.1.0 预览版测试记录

目标平台为 Windows 10/11 x64。**预览版 2 已在 Windows Server 2025 x64 上通过 PCL2 原版离线试玩验收。** Windows 10/11 桌面与微软账号登录仍待实测。

## 预览版 2

### 2026-12-17 PCL2 离线试玩验收

[离线试玩任务](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49946007854)使用[预览版 2 的 Windows x64 发布包](https://github.com/WeiPengyu407/craft-download-companion/releases/tag/v0.1.0-preview.2)（源码提交 `9f3f018`）和 PCL2 2.99.1.1。GitHub 托管的 Windows Server 2025 x64 测试机默认驱动无法创建所需的 OpenGL 窗口，因此在独立的 Java 17 目录中使用 Mesa 26.2.8 的 llvmpipe 软件渲染。

| 步骤 | 实测结果 |
| --- | --- |
| 安装 | 在方块补全界面确认中文路径下的游戏目录，安装原版 Minecraft 1.20.1。客户端 JAR、资源索引、3,577 个资源文件和 64 个库文件的大小与 SHA-1 校验通过。 |
| 启动 | PCL2 识别实例 `CDC-preview2-A`。输入临时离线名，在「正版验证」窗口选择「试玩」。游戏进程带有 `--demo` 参数，主菜单显示 1.20.1 Demo。 |
| 进入世界 | 进入单人试玩世界，实例日志确认本地服务器启动、玩家获得实体 ID。点击「继续游戏」后按住空格键 1.5 秒。 |
| 退出与存档 | 游戏进程退出后核对了 `level.dat`、玩家数据和同一玩家的统计文件，记录为 233 个游戏刻、3 次跳跃。 |

[同目录多实例测试](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49795336963)单独验证了版本列表。安装第二个实例后，使用 PCL2 的 `--test` 模式打开「版本选择」，PCL2 生成的列表同时包含两个实例，仍选中第一个。该测试未启动第二个实例。

本次安装联网获取资源，使用的是 PCL2 内置试玩入口。未测试完全断网启动、微软账号登录、完整版游戏或多人联机。

### 2026-12-16 预览版 2 发布验证

[预览版 2](https://github.com/WeiPengyu407/craft-download-companion/releases/tag/v0.1.0-preview.2) 对应提交 [`9f3f018`](https://github.com/WeiPengyu407/craft-download-companion/commit/9f3f01835413f263dd9b27fee15e5c950b741d74)。[CI #6](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49756471445) 在 Windows Server 2025 和 Ubuntu 26.04 上各运行同一套 41 项自动化测试，全部通过，无跳过或取消。Windows x64 构建、归档检查与[预发布流程](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49757556475)均通过。该次发布 CI 未运行 PCL2，后续启动验收见上方 12 月 17 日的记录。

[新增 5 项回归测试](https://github.com/WeiPengyu407/craft-download-companion/blob/9f3f01835413f263dd9b27fee15e5c950b741d74/test/network-regression.test.cjs) 在本地 HTTP 服务或模拟响应下覆盖以下情形。

| 情形 | 验证结果 |
| --- | --- |
| 临时文件打开失败 | 关闭响应并报告错误，日志保留原因，释放安装锁，不生成新实例。 |
| 镜像请求在官方源恢复后才完成 | 后续资源继续优先请求官方源。 |
| HTTP 206 的续传起点不匹配 | 丢弃错误响应，后续从头下载，不触发未捕获的流错误。 |
| HTTP 416 且未知目标大小（2 项） | 临时文件过长或恰好完整时，重试均不再发送无效的续传范围。 |

下方 36 项为提速阶段的历史结果。性能对比使用 `a7929c6` 与 `071213f`，发布时的 CI 未重新运行这组基准。

### 2026-12-15 自动化测试与打包

[CI #3](https://github.com/WeiPengyu407/craft-download-companion/actions/runs/49432616688) 对 `071213f` 运行同一套自动化测试，Windows Server 2025 和 Ubuntu 各通过 36 项，均无失败、跳过或取消。Windows x64 构建、两个 ZIP 的完整性检查和产物上传成功。本轮 CI 未运行 PCL2。

### 2026-12-14 资源下载与复用验证

Linux、Node.js 24.24.0。运行 `npm test`，36 项全部通过。新增测试覆盖多个资源名共用同一文件、旧版资源映射、损坏或消失的共享文件、目录联接、取消、并发写入冲突和镜像回退。

在同一台机器上对比 `a7929c6` 与优化版。将相同的 [benchmark.cjs](https://github.com/WeiPengyu407/craft-download-companion/blob/071213f00655abc82e412ed1786970c3038be767/scripts/benchmark.cjs) 放入两个版本的 `scripts/`，安装依赖后分别运行 `node scripts/benchmark.cjs`。脚本使用本地 HTTP 服务，每次响应延迟 20 毫秒。每轮在空目录安装 1,024 个不同的 16 KiB 资源，再在同一目录新增另一个实例。计时从安装任务开始到清理结束，取 5 轮中位数。

| 场景 | 优化前 | 优化后 | 耗时减少 |
| --- | ---: | ---: | ---: |
| 首次安装 | 4,735 毫秒 | 2,544 毫秒 | 46.3% |
| 已有全部资源 | 1,807 毫秒 | 469 毫秒 | 74.0% |

两版每轮首次安装均发出 1,024 次资源请求，新增实例时均为 0 次。复用场景的收益来自减少本地复制、重复校验和串行等待。公网下载时间还受带宽、延迟、磁盘和上游负载影响。

另用隔离目录实际安装 Windows 目标的 Minecraft 1.20.1 原版，在同一目录新增第二个原版实例，并在空目录安装 1.20.1 + Fabric Loader 0.20.1 + Fabric API 0.92.13。两套目录的资源索引、3,600 个资源名对应的 3,577 份文件和各实例客户端 JAR 均通过大小及 SHA-1 复核。未在原生 Windows 上启动 PCL 或进入游戏。

### 2026-12-12 NeoForge 版本筛选验证

- 在 CrossOver 中使用原版 `v0.1.0-preview.1` 和修复后的 Windows x64 包检查自动安装与手动下载。两个入口的结果一致。下表是当天读取的数量，后续发布会改变数量。

| Minecraft | 原预览版 | 修复后 |
|---|---:|---:|
| `26.1` | 175 | 18 |
| `26.1.2` | 175 | 128 |
| `26.1-snapshot-1` | 0 | 4 |
| `26.1.2-rc-1` | 175 | 0 |

- 修复包另测 `26.1.1`、`26.1-snapshot-5`、`26.1-snapshot-10`、`26.1-pre-3`、`1.21` 和 `1.20.1`。没有匹配项时，手动下载按钮不可用。直接提交不匹配的组件也会被拒绝。
- 按 NeoForge 的[正式版编号规则](https://neoforged.net/news/26.1release/)和[快照编号规则](https://neoforged.net/news/26.1snapshots/)解析版本。用 [Prism Launcher 元数据](https://meta.prismlauncher.org/v1/net.neoforged/index.json)独立核对当天 [NeoForge 主仓库](https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml)的 1,905 条记录，游戏版本全部吻合。程序运行时无需访问 Prism。
- 在 Linux 隔离目录为 Windows 客户端完整安装 `26.1` + `26.1.0.19-beta` 和 `26.1-snapshot-1` + `26.1.0.0-alpha.4+snapshot-1`。核对安装器声明、实例启动参数、客户端、补丁文件、支持库和资源。另存为 6 个安装器并验证 SHA-1 和目标版本。
- Linux 与 CrossOver 打包程序各通过 26 项测试，其中 5 项为新增回归测试。本次未做原生 Windows 或 PCL 启动验收。

### 2026-11-07 下载收尾修复验证

- Linux 与 CrossOver 内的 Windows Electron/Node 运行时均通过 21 项测试。新增测试覆盖完成提示时机、占用缓存提示、另存为临时文件残留、取消退出等待、任务互斥。
- 针对本次改动的 5 项回归测试在旧代码上失败，在修复后通过。
- 用独立 Windows 测试进程通过 `CreateFileW` 持有文件且不共享删除权限，确认原始删除失败；修复后的缓存清理在句柄释放后自动成功，实测约 1.6 秒。
- 长期占用通过注入 `EPERM` 验证：保留完整安装结果，提示残留路径，释放可释放的安装锁。
- Windows API 验证运行于 CrossOver，尚未取得用户原始报错、文件路径或原生 Windows 复现，不能据此断言就是用户记忆中的那条反馈。

## 预览版 1 历史记录（2026-10-31）

当时的测试主机为 Linux，Windows 程序通过隔离的 CrossOver 测试环境执行。以下结果仅对应首版验证。

| 项目 | 证据与结果 |
|---|---|
| 核心自动化测试 | 16/16 通过：路径越界、Windows 设备名/数据流、链接目录、PCL 配置与目录排序、来源顺序、组件互斥、继承合并、清单刷新、续传、错误校验值/格式回退、不覆盖、取消、最后提交实例。 |
| 1.20.1 原版 | 完整下载 Windows 支持库、资源、本体和 JSON，成功提交新实例。 |
| 26.3 原版 | 完整下载和校验 5,147 项资源、74 项所需库；成功提交。 |
| Fabric | 1.20.1 + Fabric Loader 0.20.1，完整安装。 |
| Forge | 1.20.1 现代安装器实际执行处理器，完整安装；1.7.10 Forge 10.13.4.1614 也完整安装。 |
| NeoForge | 1.20.1 对应分支，安装器处理器完成，完整安装。 |
| OptiFine | 1.20.1 HD U I6 独立安装，实际执行安装逻辑。 |
| LiteLoader | 1.12.2-SNAPSHOT 完整安装。 |
| 配套组合 | 1.20.1 + Fabric 0.20.1 + Fabric API 0.92.12 + OptiFine I6 + OptiFabric 1.14.3，下载、解包验证、隔离目录写入全部完成。未验证此组合进入游戏。 |
| 服务端另存为 | 1.20.1 官方服务端 JAR 通过清单 SHA-1 校验，生成启动 BAT；未运行服务端、未接受 EULA。 |
| 客户端另存为 | 1.20.1 JSON 与 JAR 保存为同名目录中的同名文件。 |
| Windows EXE 界面 | 在独立 CrossOver bottle 中启动 EXE，读取真实版本列表，经目录确认界面实际安装 1.20.1；任务页显示成功。 |
| Windows Java 与 Forge | 打包后的 Windows EXE 在 CrossOver 内自动获取并运行 Windows Java 17，执行真实 Forge 处理器并提交新实例；全流程成功。 |
| 游戏进程检查 | 同一安装实现切换为 Linux 原生库后，以 demo 模式运行 1.20.1：到达 Render thread、资源管理器重载、方块等图集创建阶段；测试程序随后主动结束游戏。没有进行游戏操作，不能作为 PCL 端的验收。 |
| 依赖审计 | `npm audit` 返回 0 条已知漏洞；这只代表本次依赖数据库检查结果。 |

游戏进程检查使用独立测试脚本和 XMCL 启动接口。PCL 元数据 `clientVersion` 与 XMCL 启动器的基底 JAR 定位规则不同，因此该脚本显式将解析对象的 JAR 定位设为生成的实例名；发行程序本身不提供启动游戏功能。PCL 源码确认它直接读取当前版本目录中的同名 JAR。

## 仍需验收及已知限制

- 在 Windows 10/11 x64 桌面上验证中文路径、PCL2 快捷方式、运行中进程和注册表等目录发现方式，以及显卡硬件加速下的游戏启动。
- 在 Windows 10/11 上手动刷新 PCL2 版本列表，使用有游戏授权的微软账号登录并进入完整版游戏。
- 各加载器组合的游戏运行兼容性、全部历史版本及每个快照没有穷举。完成下载和安装不代表组件之间一定兼容。
- 部分旧 LiteLoader 安装器另存为依赖 Jenkins 官方服务，此前测试时该服务超时。LiteLoader 自动安装使用另一条组件下载链，已通过实测。
- 版本说明会打开对应社区 Wiki 或组件官方发布页；古老特殊版本的页面命名可能不同。
- 仅列出官方清单中的游戏版本。PCL 的私有补充清单和已经撤下的历史文件不在保证范围。
- 软件未签名，不提供自动更新。Windows 包必须完整解压；用户数据保存在 APPDATA，不是所有文件均跟随 EXE 的单文件便携模式。

## 实现边界

只新建版本。同名实例拒绝覆盖。共享文件逐一比较；内容不同则在实例提交前停止。下载缓存使用 `.pcl-download`，最后才将完整实例目录移动到 `versions`。已存在的存档、模组、账号配置及 PCL 可执行文件不由本工具修改。

没有整合包、通用 Mod/资源包/光影检索、旧实例更新/修复、账号登录或游戏启动功能。运行游戏所需的 Java 由 PCL 准备；本工具仅在执行组件安装器时获取所需 Java。

PCL 配置和安装流程核对基准：[PCL 公开源码提交 93ede5d](https://github.com/Meloong-Git/PCL/tree/93ede5d9e638c99fcec853a9ba1eecd91ceee7f5)。目录使用 `LaunchFolderSelect`、`LaunchFolders`；实例输出 `clientVersion` 与隔离标记。镜像路径依据 [BMCLAPI 文档](https://bmclapidoc.bangbang93.com/)。
