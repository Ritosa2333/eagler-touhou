# 東方風神録 TH10 多人版

本目录提供 TH10 多人变体的独立 WASM 构建。它启用多人玩法和网络代码；该变体 Runtime 关闭 thprac，并启用 thcrap。

[历史验收记录](../../archive/port-verification-20261229/th10-mp.md) · [验收指南](../../docs/adaptation/README.md)

## 构建

`portable/build.mjs --multiplayer`。

快速步骤和源码布局见[开发指南](docs/DEVELOPMENT.md)。源码编译后，由仓库根目录发布流程组装启动器包。

高刷新源码契约同时核对普通帧单次推进和多人等待预算。反例检查改写当前 `offered` 声明，验证普通分支的意外追赶会被拦下。

## 资源

仓库不附带原版可执行文件、游戏数据、音乐、存档或 Replay。运行包需要本地合法取得的原版资源；按开发指南准备对应文件。

## 神德练习延迟

神德练习与普通版共用紫版难度规则：Easy／Normal／Hard／Lunatic 的范围上限和初始值为 140／120／100／50。同难度保留设置，切换难度恢复对应默认值。录像按录制参数还原。
