# th16 多人版

[适配检查](ADAPTATION.md) | [开发指南](docs/DEVELOPMENT.md)

`ports/th16-mp` 负责二至三人合作、观战和多人录像。单人版由 [ports/th16](../th16/README.md) 维护。两版共享原版游戏数据，分别编译并使用独立存档目录。

## 开发与验证

从总仓库根目录执行以下命令。构建使用 `EMSDK` 指定的 Emscripten 工具链，实战测试从 `games/th16/original/` 读取原版数据。

```sh
node launcher/scripts/build-runtime.mjs --game=th16 --variant=multiplayer
node ports/th16-mp/portable/package-eagler.mjs
bash ports/th16-mp/tests/run.sh
```

- [房间与观战](web/cpp/multiplayer/Room.cpp)处理输入确认、观战和独立结局。
- [录像存取](web/cpp/multiplayer/ReplayArchive.cpp)接入启动器的本地回放组件。
- [合作测试](tests/coop.test.mjs)覆盖共享拾取、伤害、季节槽、推把、结局与录像。

## 目录历史

多人改动提交到 `ports/th16-mp`。通过 `port-history/th16mp` 查看多人历史，通过 `port-history/th16` 查看单人历史。通用修复沿[普通版与多人版同步流程](../../docs/adaptation/port-sync.md)从单人版合入。
