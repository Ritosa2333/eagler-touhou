# TH04 原生版与本机合作

[th04-port](https://github.com/IxinorTyan/th04-port) 的源码基点为 `aef6a48124bef3ffb903df4dd9821af82ea2a7d2`。子树连接点 `b8ba944e651eb0cad5c65fcc33125fbbcbba61af` 在 `ports/th04/native` 保留原始目录树。后续迁至 `ports/th04`，替换旧 PC-98 模拟器。来源见 [source-import.json](../../ports/th04/source-import.json)。

在 `ports/th04` 配置 EMSDK，执行 `node scripts/build-eagler.mjs`。将自备的原版文件放到 `build/GENSO`，执行 `python scripts/play-local.py --players 3`。参数支持 1、2、3 人，默认单人。浏览器检查使用 `python scripts/check-local-coop.py`，需要 Chrome、Playwright 和 Pillow。

| 玩家 | 移动 | 射击 | 炸弹 | 低速 |
| --- | --- | --- | --- | --- |
| 1P | 方向键 | Z | X | 左 Shift |
| 2P | WASD | F | G | H |
| 3P | IJKL | U | O | P |

1P 操作菜单和暂停。各席位使用同一机型，独立移动、射击和受击。火力、残机、炸弹和分数由队伍共享。单人与合作分别挂载 `/savesth04` 和 `/savesth04mp`。合作对局不写入单人录像。
