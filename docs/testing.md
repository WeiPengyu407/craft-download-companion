# 方块补全 0.1.0 预览版测试记录

验证日期：2026-10-31。目标：Windows 10/11 x64。

**交付是可执行预览版；原生 Windows + PCL 启动游戏的最终验收仍待完成。** 当前主机是 Linux，Windows 程序通过隔离的 CrossOver 测试环境执行，不能视为原生 Windows 验收。

## 已完成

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

### 2026-12-12 NeoForge 版本筛选验证（未发布）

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

### 2026-11-07 下载收尾修复验证（未发布）

- Linux 与 CrossOver 内的 Windows Electron/Node 运行时均通过 21 项测试。新增测试覆盖完成提示时机、占用缓存提示、另存为临时文件残留、取消退出等待、任务互斥。
- 针对本次改动的 5 项回归测试在旧代码上失败，在修复后通过。
- 用独立 Windows 测试进程通过 `CreateFileW` 持有文件且不共享删除权限，确认原始删除失败；修复后的缓存清理在句柄释放后自动成功，实测约 1.6 秒。
- 长期占用通过注入 `EPERM` 验证：保留完整安装结果，提示残留路径，释放可释放的安装锁。
- Windows API 验证运行于 CrossOver，尚未取得用户原始报错、文件路径或原生 Windows 复现，不能据此断言就是用户记忆中的那条反馈。

### 后续验收

- 在原生 Windows 10/11 上检查中文目录、PCL 快捷方式、正在运行的 PCL 和注册表目录发现；当前有配置解析测试与 CrossOver 运行记录，但不能替代原生系统行为。
- 在 PCL 中刷新并直接看到新实例，再使用正常账号启动游戏。本次官方 PCL 下载托管跳转未能取得有效 ZIP，未执行 PCL 二进制，因此不能宣称这项已通过。
- 各加载器组合的游戏运行兼容性、全部历史版本及每个快照没有穷举。完成下载和安装不代表组件之间一定兼容。
- 新 LiteLoader 安装器另存为依赖旧 Jenkins 官方服务；本次该服务超时。LiteLoader 自动安装使用另一条组件下载链，已通过实测。
- 版本说明会打开对应社区 Wiki 或组件官方发布页；古老特殊版本的页面命名可能不同。
- 仅列出官方清单中的游戏版本。PCL 的私有补充清单和已经撤下的历史文件不在保证范围。
- 软件未签名，不提供自动更新。Windows 包必须完整解压；用户数据保存在 APPDATA，不是所有文件均跟随 EXE 的单文件便携模式。

## 实现边界

只新建版本。同名实例拒绝覆盖。共享文件逐一比较；内容不同则在实例提交前停止。下载缓存使用 `.pcl-download`，最后才将完整实例目录移动到 `versions`。已存在的存档、模组、账号配置及 PCL 可执行文件不由本工具修改。

没有整合包、通用 Mod/资源包/光影检索、旧实例更新/修复、账号登录或游戏启动功能。运行游戏所需的 Java 由 PCL 准备；本工具仅在执行组件安装器时获取所需 Java。

PCL 配置和安装流程核对基准：[PCL 公开源码提交 93ede5d](https://github.com/Meloong-Git/PCL/tree/93ede5d9e638c99fcec853a9ba1eecd91ceee7f5)。目录使用 `LaunchFolderSelect`、`LaunchFolders`；实例输出 `clientVersion` 与隔离标记。镜像路径依据 [BMCLAPI 文档](https://bmclapidoc.bangbang93.com/)。
