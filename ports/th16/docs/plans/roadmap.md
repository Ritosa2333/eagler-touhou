# th16 | 还需要验证什么

## 长程绘制

[当前参考集](../../tests/golden/draw-long.json)中的 `verified` 表示这段参考已按原版重采核实。它决定[长程测试](../../tests/draw-long.test.mjs)会选哪些样本。查看本轮结果时，还要核对实际执行的样本名与跳过原因。

- 缺 `th16.dat` 时，已经重采的样本也会跳过。先按[开发指南](../DEVELOPMENT.md#环境与原版)补齐输入。
- 参考尚未重采时，按[绘制对照](../DEVELOPMENT.md#绘制对照)从原版取证。历史摘要可帮助定位差异，不能替代这次核对。

## 设备表现

[2026 年 11 月的验收](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/archive/th16-delivery-20261123/README.md)记录当时的绘制对照、WASI 耗时和网页打包。[后续复核](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/archive/th16-pr299-20261129/README.md)另测长录像与同机性能。两次都不能证明骁龙 865 级真机持续达到每秒 60 帧。此项仍待实测。

## 原版覆盖范围

查[地址表](../../web/cpp/rebuild/AddressMap.hpp)中标成 `nullptr` 的条目。先分清原版空操作、当前数据无法触发的路径和未接入的宿主行为。若替换了脚本或资源，重新核实原先的不可达判断。
