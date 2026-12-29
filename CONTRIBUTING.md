# 参与开发

参与 [#343 的三端迁移](docs/migration.md)时，先确认负责的工作和交接点。

从受影响的入口复现问题。先确认该由谁决定行为，再选改动和验证范围。只改一个组件时，从[工作区](WORKSPACE.md)直达它的指南。

## 1. 检出仓库

先按[工作区指南](WORKSPACE.md)选择组件。平台支持情况见[原生启动器](docs/dev/native.md)和 [Web 开发指南](docs/dev/web.md)。

准备 Git 和 Node.js 24。原生启动器使用 [Flutter](docs/dev/native.md#本地运行)，Web 启动器使用 Bun 1.4.4。在 GitHub 上 fork 仓库，把 `YOUR-NAME` 换成你的账号后运行：

```sh
git clone --filter=blob:none --sparse https://github.com/YOUR-NAME/eagler-touhou.git
cd eagler-touhou
git sparse-checkout set tools docs
node tools/workspace.mjs select frontend
git remote add upstream https://github.com/Ritosa2333/eagler-touhou.git
git switch -c your-change
```

## 2. 运行要改的组件

| 要改什么 | 从仓库根目录开始 |
| --- | --- |
| 原生启动器 | 先运行 `git sparse-checkout add native docs`，再按[本地运行](docs/dev/native.md#本地运行)启动 Flutter。要进入游戏，另按[平台说明](docs/dev/native.md)准备对应的游戏运行库和原作资源。 |
| Web 启动器 | 运行 `bun install --cwd launcher --frozen-lockfile --ignore-scripts`，再运行 `bun run dev`。打开终端显示的地址，看到书库即可以开始改。 |
| 游戏普通版或多人版 | 在[作品目录](docs/games.md)选作品和版本。用 `node tools/workspace.mjs select th10 --variant=both` 检出源码，把 `th10` 换成你的作品。按[构建指南](docs/design/delivery.md)核对实际输入并启动一次。 |
| 启动器与游戏的交互 | 按[启动流程](docs/design/runtime.md#启动与退出)从作品详情页进入游戏，核对设置生效和退出恢复。 |
| 共享运行库 | 按[公共库开发指南](docs/dev/common.md)运行对应检查。 |
| 其他服务 | 从[工作区](WORKSPACE.md)选择资源路由、站点分发、遥测或 TURN，沿服务自己的启动入口验证。 |
| Relay | 运行 `git sparse-checkout add services/relay common/contracts tools/testing docs/dev`，再按[服务开发指南](docs/dev/services.md#relay)启动。 |

## 3. 修改代码和验收记录

### 一个需求只做一次决定

先写清谁做了什么、应看到什么。找出真正决定结果的代码，沿调用追到最终画面、文件、消息或安装包。旧文档、测试和实现互相矛盾时，先找已经确认的需求。没有结论的玩家取舍单独提出，给出能区分选项的例子。

- 项目新增的功能遵循同一规则。例如两作都支持赠送，不能各自定连按次数。原作差异只有在影响已选玩法时才保留。协议、设备和文件格式造成的差异放在相应边界。
- 分开回答两个问题。删掉这项改动会损失什么？将它放到公共层，下一次改需求能少改哪里？查改动范围外的同类实现，指出真实路径、相邻职责、不同输入与代价。单人、多人和三个端仍算同一作。区分已接入的调用方与未来用途。
- 先找能直接用的模块或有维护的库，核对许可、目标平台和包体成本。共用判断不要求整作同构。若只共享部分行为，就只提取那一部分。共享后迁完调用方并删旧实现。
- 按[源码归属](docs/design/runtime.md#共享代码归属)放置新增代码。接入、更新、换核和整理已有作品用同一套规则。来源工程的目录、开发指令、断言和流水线都要重新判断。保留来源、许可和有用行为样本。
- 只记录当前读者需要做的决定。能让错误写不出来时先改结构或类型，再考虑让已有检查报出修正入口。可自动判定的规则先用历史错误和合法反例验证。通用判断写在这里，特例就近解释。历史原件留在 `archive/`，失效操作从现行入口撤掉。

### 普通版与多人版怎么提交

普通版拥有基础玩法。多人复用它的修复，另行组织席位和合作或对战规则。改普通版后，沿[实际构建输入](docs/dev/port-sync.md#查普通版新增了什么)追到多人结果。补丁能自动合入，仍要查多人是否绕过修复。按各自目录提交。

若为共用改变普通版，说明相同输入为何得到相同状态变化、事件顺序、外部效果和失败结果。用真实样本找反例。若只能证明某些录像通过，保留证据，改在多人侧解决未证明的差异。多人不得改变普通版玩法、成绩、录像和房间状态。主动共享的设置按[设置归属](docs/design/runtime.md#设置归属)处理。

新增作品先登记[来源提交、子树连接点与导出基点](docs/migration/README.md)。提交后以目标分支作对照，运行 `python tools/ports/check-history.py --base <目标分支>`。涉及目录投影时核对独立导出的源码树与父链。

### 记录改动

让结构先排除错误。能从目标、实际依赖或类型得出的事实不再抄表。其余能自动判断的要求用现有检查入口执行。证明它能拦住一次真实错误，也能接受合法差异。报错给出出错的目标、原因和修正入口。

接口契约放在公开声明旁。注释解释代码看不出的原因。长期说明集中在 [docs](docs/README.md)。先在主题页讲共通规则和原因，只有会影响操作或判断的差异才进[作品附录](docs/games.md)。发布包需要说明时，打包器读取同一份正文。日期性实验与配套证据归入 `archive/<主题-日期>/`，注明版本和验证范围。无需为每次改动新建文档。

## 4. 按改动范围跑检查

多平台分支的每次推送都有一份快速反馈。完整结果看同一提交的 CI → Checks。排队期间推送多次，CI 会从最近通过的祖先累计选测。显示 `provisional` 时，本轮只排查局部问题。修复后在 Actions → CI 手动选择该分支，重建全量基线。分支通过仍需另验与 main 的合并结果及真机表现。

从实际消费改动的地方选择检查。改说明文字通常只查文档。若同一文件还是打包、生成或运行的输入，再验对应产物。跨组件变更分别验证受影响的两端。

| 改动 | 从哪里开始 | 交付时看什么 |
| --- | --- | --- |
| 游戏与共用库 | [游戏构建](docs/design/delivery.md)、[公共组件](docs/dev/common.md)、[多平台验收](docs/design/runtime.md#推进与验收) | 核对源码、模式、实际加载的程序和行为。共用行为覆盖受影响调用方。核实必跑项真实执行 |
| 网页与启动器 | 根目录依次运行 `bun run lint`、`bun run i18n:check`、`bun run typecheck`、`bun run build`、`bun run test` | 这些命令验证网页。另从受影响页面操作，核对实际请求、错误恢复和交接 |
| 原生启动器 | 在 `native/` 运行 `flutter analyze`、`flutter test --concurrency=1` | 从相应平台启动、操作、退出和重开。真机表现单独验证 |
| 服务与协议 | 从[服务入口](WORKSPACE.md)执行对应组件检查 | 核对实际客户端和服务端的消息、失败与重连。改变协议还要验新旧端组合 |
| 构建、缓存与发行 | [工作区](WORKSPACE.md)、[CI 选择](tools/ci/affected-components.mjs)和本端打包入口 | 修改一个真实依赖，对比增量和干净结果。缺件、错模式或旧产物不能冒充成功。无关改动不得扩大交付范围 |
| 文档 | 新增、改标题或移动后运行 `npm run docs:index`，再运行 `npm run docs:check` | 读者入口能到正确章节，生成源与实际发布内容相符 |

修复先保留原问题的输入，再验修复结果和相邻正常情况。重构用独立参考对比前后行为。性能结论说明设备、负载、基线、重复次数和波动。没有设备、资源或对应构建时，列出未验范围。

界面先读[网页控件说明](docs/dev/web-ui.md)或[原生页面基准](docs/dev/native-ui.md)，优先复用组件。同视口、数据、语言和主题对比改前改后。分开验证外观与操作，覆盖窄屏、长文本、滚动、返回、键盘和减少动画。交互或设计基准改变须先确认。

## 5. 提交与合并

- 每笔提交解决一个能独立验证和撤回的问题。附复现方法、实际结果和未验项。迁移说明失败时怎样保住原有数据。涉及交接的修改在切换前一起验证。
- 任务指定分支时按指定分支协作。普通外部贡献从 fork 提交 [PR](.github/PULL_REQUEST_TEMPLATE.md)。有直推权限的协作者可先推到 `ci/<主题>` 运行[检查](.github/workflows/ci.yml)，通过后把同一提交推到 `main` 并清理临时分支。
- 作品目录 PR、来源导入及同步用合并提交保留父链。合入后核对[来源](docs/migration/README.md)与[目录历史](docs/dev/port-sync.md#原分支历史投影)。[旧分支](docs/history/README.md#转入旧分支改动)父链已断时先[恢复来源](docs/history/README.md#恢复来源历史)。
