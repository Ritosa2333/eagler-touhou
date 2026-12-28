# 東方地霊殿 th11 多人版

本目录包含 th11 多人构建与多人浏览器 Runtime 代码。该变体关闭 thprac、开启 thcrap，并与普通版分开输出。

[历史验收记录](../../archive/port-verification-20261229/th11-mp.md) | [验收指南](../../docs/adaptation/README.md)

## 构建

`portable/build.mjs --multiplayer`。

快速步骤、源码布局和[原生构建](docs/DEVELOPMENT.md#原生构建)见开发指南。源码编译后，由仓库根目录发布流程组装启动器包。

## 资源

仓库不附带原版可执行文件、游戏数据、音乐、存档或 Replay。运行包需要本地合法取得的原版资源；按开发指南准备对应文件。
