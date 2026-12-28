# 接入启动器

从通过[底层交付验收](reconstruction.md#进入启动器适配的门槛)的单机版开始。各作的编译、打包和资源路径从[作品目录](../../ports/README.md)进入。

## 定出适用项

在[产品目录](../../common/contracts/product-catalog.mjs)声明作品与模式能力，按[原生构建](build.md#原生构建)准备桌面运行包或 [Android 运行库](../../common/android/README.md)。核对宿主能读取的设置、资源位置和房间身份。

在[目录映射](../../tools/ports/workspace.json)和[Web 构建配方](../../tools/ports/runtime-builds.json)登记源码与浏览器入口。共用普通版源码的变体显式写 `"sameSourceAs": "normal"`，独立目录写 `workspaceRepository`。需要普通版产物的另写 `baseRuntime`。用 `candidate` 选择候选包的实际构建步骤。从仓库根目录生成能力清单和本作适配表。

```sh
npm --prefix launcher run adapter:inspect -- --game=th10
node tools/docs/new-adaptation.mjs --game=th10
```

把 `th10` 换成目标作品。基线必需项逐项验收。启动器已有的界面使用共用实现，逐作检查接线。语言包、thprac、MIDI、多人等义务按实际启用的能力和构建决定。[能力定义](../../launcher/docs/GAME_ADAPTER_CONTRACT.md)

## 先跑一个完整的启动流程

从[原生启动器](../../native/README.md)的作品详情页导入资源，修改一项支持的设置，进入游戏验证实际效果。退出后重开，核对存档与设置。联机版再验开局、局内发言、正常退出和游戏进程异常后的原座位恢复。

共用行为用同一份资源、输入或录像在 [Web 启动器](../../launcher/docs/DEVELOPMENT.md)复验。按平台分别记录构建、独立运行、启动器实战和恢复结果，注明使用的程序与资源。

## 逐项适配

| 顺序 | 要验证什么 |
| --- | --- |
| 1 | [源码、构建和来源](build.md) |
| 2 | [启动、资源、安装和离线重开](runtime.md) |
| 3 | [键盘、手柄、触控和重开](input.md) |
| 4 | [画面、帧率和声音](presentation.md) |
| 5 | [存档和 Replay](storage.md) |
| 6 | [语言和练习工具](localization.md) |
| 7 | [多人 Mod](multiplayer.md) |
| 8 | [验证与交付](validation.md) |

项目的检查项给出操作和通过条件。比如 `INPUT-02` 要在启动器保存键位，再进游戏验证实际动作。两种模式都受影响时分别运行。

## 自动核对实现情况

```sh
bun --bun run ports:check --game=th10 --variant=normal
npm run docs:check
```

检查源码归属、实现接线和适配表。需要更新各作自动状态时，运行 `npm run ports:status -- --all`。复核记录与当前源码身份用 `npm run ports:check -- --all --check-status`。完整入口见[检查工具](../../tools/ports/README.md)。

## 验收后启用

| 核对 | 通过条件 |
| --- | --- |
| 覆盖 | 能力编号与测试动作相符。该运行的场景都执行，普通版和多人版分别记。 |
| 身份 | 记录的源码、程序哈希、资源和模式能对应准备上线的构建。 |
| 结果 | 自动结果链接到执行报告。实际触控、手柄、联机等用[验收模板](record-template.md)记录操作、环境和结果。 |

用候选的程序清单和 DATA 核对报告里的 SHA-256，再把结果链接到本作 `ADAPTATION.md` 的「运行验收记录」。只运行了部分操作时，记录已验证的部分，其余仍待验。源码接线通过后标「已实现」，实跑通过后标「已验证」。按构建明确不启用的可选项写「不适用」和理由。

正式启用的审核要逐项核对适用结果。当前 `Checks` 检查来源历史和源码发布，`verify:release` 检查候选结构。运行和人工验收在[正式站点部署](../../launcher/docs/RELEASE.md#在测试站验收)核对。
