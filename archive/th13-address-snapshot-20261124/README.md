# th13 原版地址核查快照（2026-11-24）

源码改为不写注释之前，对 `ports/th13` 与 `ports/th13-mp` 引用的全部原版 th13.exe 地址做的最后一次核查。每一行是一个地址、它的类别、说明和引用它的源码文件。

| 文件 | 地址数 | 函数入口 | 函数体内指令 | 指令操作数 | 跳转表 | 回调入口 | 线性反汇编可达 | 数据 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `address-classes-th13.tsv` | 1464 | 407 | 813 | 4 | 9 | 2 | 40 | 189 |
| `address-classes-th13-mp.tsv` | 1467 | 409 | 814 | 4 | 9 | 2 | 40 | 189 |

核查条件：提交 `089c4066c` 的源码，Ghidra 12.1.3 导出的函数索引（2291 个函数），th13.exe v1.00c（SHA256 `f12760ca…80d`），capstone 5.0.7。类别含义与逐文件的函数映射见 [fidelity-map.md](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th13/docs/fidelity-map.md)。

此后源码不再携带地址注释：新增的原版地址依据写进提交说明，并登记到 `docs/fidelity-map.md`。
