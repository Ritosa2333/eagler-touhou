# 東方紺珠伝 TH15

本目录包含 TH15 C++ / SDL3 Web 实现和普通版运行时。普通版发布配方开启 thprac 与 thcrap；多人变体位于 `ports/th15-mp/`。

[历史验收记录](../../archive/port-verification-20261229/th15.md) | [验收指南](../../docs/adaptation/README.md)

## 构建

`web/scripts/build-sdl-application.mjs --release --thprac`。

快速步骤和源码布局见[开发指南](docs/DEVELOPMENT.md)。源码编译后，由仓库根目录发布流程组装启动器包。

[原生构建](docs/DEVELOPMENT.md#原生构建) | [Windows 回放与实战计时](../../archive/th15-windows-native-20261128/README.md)

## 资源

仓库不附带原版可执行文件、游戏数据、音乐、存档或 Replay。运行包需要本地合法取得的原版资源；按开发指南准备对应文件。
