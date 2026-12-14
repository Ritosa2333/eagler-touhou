# 参与开发

## 1. 检出仓库

当前优先开发 Windows、Linux 和 Android 原生版本。先读[三端交付范围](docs/architecture/native-platforms.md#三端交付范围)，按[工作区](WORKSPACE.md)选择游戏、宿主或共享模块。Web 与原生共用游戏核心，跨端改动用同一份输入回归。

准备 Git 和 Node.js 24。原生启动器使用 [Flutter](native/README.md#本地运行)，Web 启动器使用 Bun 1.4.4。在 GitHub 上 fork 仓库，把 `YOUR-NAME` 换成你的账号后运行：

```sh
git clone --filter=blob:none --sparse https://github.com/YOUR-NAME/eagler-touhou.git
cd eagler-touhou
git sparse-checkout set native launcher common tools docs
git remote add upstream https://github.com/Ritosa2333/eagler-touhou.git
git switch -c your-change
```

## 2. 运行要改的组件

| 要改什么 | 从仓库根目录开始 |
| --- | --- |
| 原生启动器 | 按[本地运行](native/README.md#本地运行)启动 Flutter。要进入游戏，另按[平台说明](native/docs/platforms.md)准备对应的游戏运行库和原作资源。 |
| Web 启动器 | 运行 `bun install --cwd launcher --frozen-lockfile --ignore-scripts`，再运行 `bun run dev`。打开终端显示的地址，看到书库即可以开始改。 |
| 游戏普通版或多人版 | 在[作品目录](ports/README.md)选作品和版本。用 `node tools/workspace.mjs select th10 --variant=both` 检出源码，把 `th10` 换成你的作品。按本作指南构建并启动一次。 |
| 启动器与游戏的交互 | 按[启动流程](docs/adaptation/README.md#先跑一个完整的启动流程)从作品详情页进入游戏，核对设置生效和退出恢复。 |
| 共享运行库 | 按[公共库开发指南](common/README.md)运行对应检查。 |
| Relay | 运行 `git sparse-checkout add services/relay`，再按[服务开发指南](services/relay/README.md)启动。 |

## 3. 修改代码和验收记录

- 改了游戏行为，更新对应目录的 `ADAPTATION.md`，按[适配流程](docs/adaptation/README.md)找到受影响的项目。两版共用的改动要各跑一次。
- 改了共用接口，用[目录映射](launcher/config/workspace.json)和[构建配方](launcher/config/runtime-builds.json)查调用方，并一起更新调用方与测试。
- 新增作品源码时，按[迁移指南](docs/migration/README.md)登记来源提交、子树连接点和导出基点。准备 Python 并提交代码和来源登记，再运行：

  ```sh
  git fetch upstream main
  python tools/ports/check-history.py --base upstream/main
  ```

### 普通版与 MP 怎么提交

普通版和多人版的日常改动直接提交到各自的源码目录。普通版改动默认进入多人版的接收范围。负责把普通版合到多人版时，按[同步指南](docs/adaptation/port-sync.md#下一次提交与同步)合并目录历史并记录结果。两边都改过或已经手工迁入时，同样按这份指南核对历史。

## 4. 按改动范围跑检查

| 改动 | 检查 |
| --- | --- |
| 文档 | 在仓库根目录运行 `npm run docs:check`。新增或移动文档时，先运行 `npm run docs:index`。 |
| 原生启动器 | 在 `native/` 运行 `flutter analyze` 和 `flutter test --concurrency=1`，再从受影响平台的实际入口复验。 |
| Web 启动器 | 在仓库根目录依次运行 `bun run lint`、`bun run i18n:check`、`bun run typecheck`、`bun run build` 和 `bun run test`。 |
| 游戏 | 按[各作开发指南](ports/README.md)编译，然后验证 `ADAPTATION.md` 里受影响的操作。使用[验收模板](docs/adaptation/record-template.md)记录作品、模式、构建和结果。 |
| 共享库或服务 | 从[工作区指南](WORKSPACE.md#验证改动)进入组件检查。 |

实验、压测和部署记录连同配套文件放进 `archive/<主题-日期>/`。开发指南引用旧结果时，链接到原记录，注明验证过的版本和范围。

## 5. 提交与合并

- **外部贡献者从自己的 fork 向上游 `main` 开 PR。** 请按 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md)撰写。协作者需要别人审核时也使用 PR。

- **具备直推权限的协作者处理小改动时，可先推到 `ci/<主题>` 临时分支运行检查。** `Checks` 通过后，将同一提交推到 `main`，再删除临时分支。推送触发器只匹配 `main` 和 `ci/**`；实际写入权限以仓库设置为准。

- **导入作品目录或同步普通版到 MP 时，用 `Create a merge commit`。** 合入后按[迁移指南](docs/migration/README.md)或[同步指南](docs/adaptation/port-sync.md#下一次提交与同步)核对来源提交。父链已断时，见[恢复来源历史](docs/history/README.md#恢复来源历史)。

- **从旧仓库迁入改动时，先查原源码归属。** 见[转入旧分支改动](docs/history/README.md#转入旧分支改动)。
