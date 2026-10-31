# 参与贡献

谢谢你愿意帮助方块补全变得更可靠。代码修复、清楚的复现步骤和原生 Windows 验收记录都很有价值。

## 先了解范围

本工具只安装新游戏版本，把结果交给 PCL2。当前优先修复目录识别、下载可靠性、版本兼容和错误提示；整合包、账号、启动游戏及旧实例升级不在首版范围内。新增功能请先开 Issue 描述玩家遇到的问题。

## 本地运行

准备 Git 和 Node.js 24 LTS，然后：

```sh
git clone https://github.com/WeiPengyu407/craft-download-companion.git
cd craft-download-companion
npm ci
npm test
npm start
```

如果 npm 安装脚本被本机策略关闭，补执行 `node node_modules/electron/install.js`。不要通过改变全局 npm 设置解决单个项目的问题。

项目使用 CommonJS、原生 HTML/CSS/JavaScript 和 Node 内置测试框架。安装核心在 `src/`，桌面 IPC 在 `main.cjs` / `preload.cjs`，界面在 `ui/`。尽量沿用现有结构，避免为小改动引入新的框架或依赖。

## 验证改动

`npm test` 使用临时目录与本地 HTTP 服务，不下载完整游戏。涉及路径、续传、文件覆盖、取消或安装提交的改动，需要有能复现问题的测试。

真实安装测试会访问上游并下载大量内容，只使用隔离目录：

```sh
node scripts/smoke.cjs 1.20.1
node scripts/smoke.cjs 1.20.1 fabric
node scripts/smoke.cjs 1.20.1 fabric+fabricapi
```

默认写入 `work/integration/.minecraft`。再次测试同一配置前，通过 `SMOKE_NAME` 使用新名称，或换一个专用测试根目录。**不要将 `SMOKE_ROOT` 指向自己日常游玩的目录。**

PowerShell 示例：

```powershell
$env:SMOKE_ROOT = "$PWD\work\my-test\.minecraft"
$env:SMOKE_NAME = "1.20.1-fabric-check"
node scripts/smoke.cjs 1.20.1 fabric
```

Linux / macOS shell 示例（只用于开发验证）：

```sh
SMOKE_ROOT=work/my-test/.minecraft SMOKE_NAME=1.20.1-fabric-check node scripts/smoke.cjs 1.20.1 fabric
```

GUI 改动应记录实际运行截图。PCL 兼容性反馈请注明 Windows、PCL、游戏和组件版本，以及是否完成「刷新识别 → 正常账号启动 → 进入游戏」；不要把安装成功直接写成可玩。

## 提交 PR

1. Fork 仓库并从 `main` 创建分支。
2. 让一次 PR 聚焦一个问题；说明触发条件和改动后的行为。
3. 运行相关测试。上游接口或安装流程变更，还要记录一次真实请求或隔离安装结果。
4. 同步需要调整的文档；不要提交下载缓存、运行日志、游戏文件、安装器 Java 或用户配置。

PR 模板会提示必要信息。不要求额外签署 CLA；提交内容按本仓库的 MIT 许可提供，新增第三方素材必须注明来源与许可。

## 构建与发布

```sh
npm run package:win
```

输出目录为 `work/build/CraftDownload-win32-x64/`。打包会生成第三方许可说明，并将使用指南和测试报告放入发行目录。

发布 ZIP 需要 Python 3.11 或更新版本，且所有拟发布内容已提交到 Git：

```sh
python scripts/release.py
```

Linux 上可使用 `python3`。脚本生成 Windows ZIP、来自当前 Git 提交的源码 ZIP 和 SHA-256 清单，输出到 `outputs/release/`，**不会自动向 GitHub 上传或创建 Release**。未提交的已跟踪文件会使打包停止，避免源码包与程序来自不同状态。

CI 会在 Windows 与 Linux 上运行测试，在 Windows 上构建下载包。CI 构建包是临时产物；面向玩家的版本应放在 [Releases](https://github.com/WeiPengyu407/craft-download-companion/releases)，预览版保持 prerelease 标记。
