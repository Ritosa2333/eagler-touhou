# th16 | 东方天空璋

[历史验收记录](../../archive/port-verification-20261229/th16.md) | [当前验证范围](docs/plans/roadmap.md) | [开发指南](docs/DEVELOPMENT.md)

本作依据日文原版 v1.00a 还原。网页与桌面共用 C++ 游戏逻辑。对照时先确定入口。独立试玩页直接读取 `th16.dat`，主启动器从运行包加载。用主启动器验证语言选择和存档。

| 要做什么 | 从这里开始 |
| --- | --- |
| 准备原版、运行测试 | [环境与原版](docs/DEVELOPMENT.md#环境与原版) |
| 在浏览器试玩或构建运行包 | [网页构建](docs/DEVELOPMENT.md#网页构建) |
| 从桌面启动、导入录像或测量帧时 | [原生桌面版](docs/DEVELOPMENT.md#原生桌面版) |
| 查原版函数对应的实现 | [地址表](web/cpp/rebuild/AddressMap.hpp)与[还原依据](docs/DEVELOPMENT.md#还原函数) |
| 对照贴图、档案和乐曲 | [资源与格式](docs/ASSETS.md) |
| 查一帧是怎么画出来的 | [绘制对照](docs/DEVELOPMENT.md#绘制对照) |
