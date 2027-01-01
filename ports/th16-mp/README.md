# th16 多人版

[适配检查](ADAPTATION.md) | [开发指南](docs/DEVELOPMENT.md)

`ports/th16-mp` 负责二至三人合作、观战和多人录像。单人版由 [ports/th16](../th16/README.md) 维护。两版共享原版游戏数据，分别编译并使用独立存档目录。

移植代码 © 2026-2027 Eagler Touhou 贡献者，采用 [GPL-3.0-or-later](LICENSE)。原作程序、素材和第三方代码各自适用原有条款。

## 房间设置

房间默认使用直接回滚，输入延迟为 0 帧，最多预测 12 帧。关闭回滚后可手动设置 0–9 帧纯延迟。菜单、对话和切关等待输入确认。观战与录像只接收确认后的输入。

挑战模式按玩家统计失误，残机不限，禁用炸弹，季节解放照常可用。房主可以选择被弹后是否清除弹幕。

**季节道具独立** 默认开启。玩家只能看到和拾取自己的季节道具。擦弹和消弹产生的道具归本人。多人合力击破敌机时，按各自造成的伤害分配原有掉落。房主关闭此项后，全员共享季节道具。两种模式下，每拾取一个季节道具，双人局季节槽增加 2 点，三人局增加 3 点。

## 开发与验证

从总仓库根目录执行以下命令。构建使用 `EMSDK` 指定的 Emscripten 工具链，实战测试从 `games/th16/original/` 读取原版数据。

```sh
node launcher/scripts/build-runtime.mjs --game=th16 --variant=multiplayer
node ports/th16-mp/portable/package-eagler.mjs
bash ports/th16-mp/tests/run.sh
```

- [房间与观战](web/cpp/multiplayer/Room.cpp)处理输入确认、观战和独立结局，通过[战斗快照](web/cpp/multiplayer/FrameState.cpp)回滚预测帧。
- [录像存取](web/cpp/multiplayer/ReplayArchive.cpp)接入启动器的本地回放组件。
- [合作测试](tests/coop.test.mjs)覆盖回滚、挑战规则、共享拾取、伤害、季节槽、推把、结局与录像。

## 目录历史

多人改动提交到 `ports/th16-mp`。通过 `port-history/th16mp` 查看多人历史，通过 `port-history/th16` 查看单人历史。通用修复沿[普通版与多人版同步流程](../../docs/adaptation/port-sync.md)从单人版合入。
