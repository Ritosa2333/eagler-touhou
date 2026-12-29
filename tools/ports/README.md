# 各作源码检查

在主仓库根目录运行 `node --test "tools/ports/common/*.test.mjs"`，核对跨作品的输入、练习、启动画面、磁盘音频、回滚和观战接入。这组测试需要完整检出作品及 Relay。

用 `node tools/ports/required-tests.mjs tests/practice tests/th128` 递归执行指定目录的必跑 Node 用例。可传目录或文件。目录识别 `test-*`、`*-test`、`*.test` 的 `.mjs` 和 `.cjs` 文件，跳过 `fixtures` 和 `node_modules`。每个目录都要有测试文件，每个文件都要有实际通过的用例。单文件可用多个 `-t` 指定必跑名称片段，按含上级名称的完整用例名匹配。指定范围内跳过或待办的用例也会使命令失败。

用 `node tools/ports/required-tests.mjs tests/pc98/managed-adapter.test.mjs` 检查 th01 至 th04 普通版和多人版的启动、输入、存档同步与退出。在命令末尾加 `-t "th03/multiplayer pc98 protocol:"` 可单查梦时空多人版的协议。用例执行各作网页入口和输入模块，原生引擎、浏览器和存储由测试替身提供。th01 与 th04 的帧率检查单独运行 `node --test tests/pc98/presentation.test.mjs`。

th06、th07 的回滚存储基准共用 [同一份负载](../../common/testkit/rollback-journal-benchmark.cpp)。运行 `python tools/ports/benchmark-rollback-journal.py --before-ref <历史版本> --toolchain native`，选择 `wasm` 时通过 `EMSDK` 指定工具链。旧版从 Git 中读取，当前版直接编译共用层源码。两者用相同编译器轮换执行，结果衡量快照存储开销。

普通版与多人版通过[同步基线和历史](../../docs/adaptation/port-sync.md)追踪来源与接收进度。`node tools/ports/sync.mjs status` 查看待同步提交，`log <game>` 阅读处理历史，`merge <game> --from <commit>` 预览 Git 三方合并。

需要原生 ahead／behind 与分支合并时，使用 `project-history.py` 按原仓库来源投影目录历史。先在临时克隆验证内容树、祖先和同步往返；操作方法与已验证快照见上述文档。

`Source history` 每次检查原仓库祖先、子树连接和新作品的来源登记。新增子树或修改来源连接时，它导出受影响的目录并核对内容与父链。手动验收单个目录用 `python tools/ports/check-history.py --subtree ports/th12`。回推独立仓库时加 `--push <远端> <分支>`，工具校验通过后推送同一个导出提交。其他目录投影见[普通版与多人版同步](../../docs/adaptation/port-sync.md)。

`audit-history.py` 对照目录历史分支，识别整提交、文件与修改块补丁对应，生成[历史对账表](../../docs/history/port-sync-audit.md)；MP 来源比较覆盖普通版完整历史；当前内容证据结合路径迁移检查，固定快照决定明确已接收、同次维护、共用目录接替和待同步范围。MP 逐项来源与合并节点也进入固定快照决定；待同步范围须通过来源新增与目标缺失证据检查。快照变化时保留历史决定并标明需要复核。

命令按目标检查音效，按源码目录检查触控。前端构建失败时仍会检查游戏源码，并在报告中标出未执行的启动器检查，命令最终返回失败。Vitest 用启动器锁定的 Bun 版本，原生 `node:test` 用 Node。

源码检查只包含声明了 `sourceBuild` 的目标。仅接入预制 Runtime Release 的作品不写入源码验收状态；显式选择这类作品时会报告尚未声明源码构建。浏览器 Runtime 验收仍按实际发布产品覆盖。

从根目录运行 `bun --bun run --cwd launcher install:locked` 安装依赖，再运行 `bun --bun run ports:check --all`。可用 `--game=th08 --variant=both` 选择一作。Windows 上把 Bun 1.4.4 的 `bun.exe` 所在目录加入 `PATH`。原生时钟组件检查使用 C++17 编译器（默认 `g++`，可设置 `CXX`）。

`--write-status` 将实际结果写入 `docs/adaptation/status.json` 并生成各作 `ADAPTATION.md`。`--check-status` 检查当前源码身份是否与已登记结果一致。完整日志、源码输入与报告保存在 `artifacts/validation/ports/`，可用 `--output=DIR` 指定证据目录。

| 结果范围 | 执行内容 |
| --- | --- |
| `source-inputs` | 读取真实构建配方，核对文件存在、普通版／MP 归属与目录规则。Node 使用实际构建入口，CMake 使用条件声明并集。 |
| `source-contract` | 分别检查各源码所有者的协议、选项转发和 native 输入接口。 |
| `module` | 执行共用输入、触控、Package、存储等实际模块检查。 |

这些结果在适配表中标为“已实现”；源码归属检查标为“已验证”。实际编译使用 `npm run build:runtime -- --game=th08 --variant=normal --emsdk=/path/to/emsdk`，浏览器、设备和网络验收按[适配分项](../../docs/adaptation/README.md)执行并附记录。

新增检查在 `shared-checks.json` 声明共用测试的编号和适用模式；作品接口由 `runtime-contracts.mjs` 分目录检查。完整覆盖才能更新整行状态，部分覆盖使用 `complete: false`。检查范围、失败、源码内容与构建参数进入报告，源文件或检查方法变更会使旧源码身份过期。

目录规则检查 Git 当前跟踪或新增的源码，生成物和本地依赖继续由忽略规则隔离。退役目录、组件内 CI 和未登记的汇编／目标文件会使检查失败。当前目录职责见[源码布局](../../docs/architecture/source-layout.md)。

根 CI 检查受影响作品的构建入口和共用依赖。各作编译、全作适配和专项回归按需在本地执行，构建参数见[源码与构建](../../docs/adaptation/build.md)。

已执行的构建和打包可在 `status.json` 登记 `build`／`package` 范围的结果，附命令、环境与产物 SHA-256。源码身份相同时，重新检查会保留这些执行记录并显示“已验证”；源码身份改变后重新验收。源码接口检查失败始终优先显示。

桌面实跑使用 `ports:runtime` 与 `ports:rooms`，资源清单与本地导入包由调用方显式提供。加 `--gamepad` 可验证生产映射到正式 WASM 的同步取样，报告保留驱动、生产映射 bundle 和逐次动作记录。操作范围见[运行验收](../../docs/adaptation/validation.md)。

`ports:mp` 将合作游戏的普通／挑战旁观行为汇入同一入口：真实多人开局、观看历史、暂停、回退重放、上传受阻恢复和新观众加入。每个场景使用独立 Relay 与浏览器上下文，沿用生产选项转换和 Runtime 协议，并逐项保存实际产物身份、动作结果和截图。输入格式与命令见[运行验收](../../docs/adaptation/validation.md)。

`--restart=both --recover` 增加原生按键重开和真实旁观连接中断，核对新局 Replay 身份、自动恢复及重开后的独立观众入场。每个动作使用本作正式菜单与网络协议。

CMake 依赖的 Git 固定版本与本地变更进入源码身份。干净依赖在已初始化和按需检出环境中使用相同身份；已检出的依赖提交必须与登记版本一致。
