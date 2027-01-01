# 東方地霊殿 TH11

本目录包含 TH11 的 C++ / SDL3 Web 实现。普通版 Runtime 配方启用 thprac 和 thcrap；多人变体位于 `ports/th11-mp/`。

**适配明细：** [本游戏适配表](./ADAPTATION.md) · [全项目适配总览与分类](../../docs/adaptation/README.md)

移植代码 © 2026-2027 Eagler Touhou 贡献者，采用 [GPL-3.0-or-later](LICENSE)。原作素材、启动器及第三方组件的归属见[第三方声明](THIRD-PARTY-NOTICES.txt)。

## 构建

`portable/build.mjs --thprac`。

快速步骤和源码布局见[开发指南](docs/DEVELOPMENT.md)。源码编译后，由仓库根目录发布流程组装启动器包。

## 资源

仓库不附带原版可执行文件、游戏数据、音乐、存档或 Replay。运行包需要本地合法取得的原版资源；按开发指南准备对应文件。
