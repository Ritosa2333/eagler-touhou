# 東方地霊殿 TH11

本目录包含 TH11 的 C++ / SDL3 Web 实现。普通版 Runtime 配方启用 thprac 和 thcrap；多人变体位于 `ports/th11-mp/`。

[历史验收记录](../../archive/port-verification-20261229/th11.md) · [验收指南](../../docs/adaptation/README.md)

## 构建

`portable/build.mjs --thprac`。

快速步骤和源码布局见[开发指南](docs/DEVELOPMENT.md)。源码编译后，由仓库根目录发布流程组装启动器包。

## 资源

仓库不附带原版可执行文件、游戏数据、音乐、存档或 Replay。运行包需要本地合法取得的原版资源；按开发指南准备对应文件。
