# Presentation Lab

Presentation Lab 是供开发和验收使用的固定步模拟、绘制检查工具。common 提供控制器、浏览器工作台、报告和通用分类。每个游戏适配层负责调用实际 Runtime，并解释自己的状态与原生记录。

## 运行契约测试

从仓库根目录执行：

```sh
node --test common/testkit/presentation-lab/controller-core.test.mjs common/testkit/presentation-lab/release-contract.test.mjs
```

## 接入游戏

实现 [`CONTRACT.md`](CONTRACT.md) 规定的 `RuntimeDriverV1` 与 `ObservationAdapterV1`，然后从作品的诊断配置启动工作台。适配层提供 `/lab-config.mjs`，说明固定步更新、绘制、输入、状态覆盖和 Replay 导航。

工作台支持原始当前帧、回顾插值和外推三种对照。外推使用当前帧到未来一帧的权重 `1..2`，由支持该能力的作品适配器显式开放。

现有原生观察适配器包括 th08、th10、th11 与 th15。是否支持由该游戏自己的绘制纯度证据决定。common 测试通过不代替游戏适配检查。

## th11 帧间位移巡检

要找出哪个对象在两帧之间跳动，先用普通版的 Demo 或录像复现。即使从 th11-mp 目录运行，单独指定 `--presentation-lab` 仍会选择普通版。联机等待和回滚后的画面要用多人构建另验。

从仓库根目录设置 `EMSDK` 和 `EAGLER_FONT_ROOT`，分别指向 SDK 和含 `cp932.bin` 的目录。`TH11_LAB_FONT` 指向 Gothic 字体，`TH11_LAB_DATA` 指向自备的 `th11.dat`。

```sh
node ports/th11/portable/build.mjs --presentation-lab
node ports/th11/portable/presentation-lab/serve.mjs
```

保持服务运行。另开终端，从仓库根目录任选一条命令。

```sh
node ports/th11/portable/presentation-lab/campaign.mjs --demo 0 --ticks 300 --stride 30
node ports/th11/portable/presentation-lab/campaign.mjs --replay D:/replays/th11_12.rpy --ticks 12000
```

服务默认使用 `http://127.0.0.1:8136/`。改用其他端口时，给服务设 `PORT`，给巡检命令传 `--url`。`TH11_OUTPUT` 和 `TH11_LAB_OUTPUT` 分别指定构建与运行目录。报告默认写入 `ports/th11/artifacts/presentation-lab/campaign/`，可用 `--out` 指定文件。

读报告时先核对 `build` 中的版本和 WASM 摘要。`complete` 表示巡检跑完，仍须查看 `checked` 和 `flagged`。用对象编号、代次、脚本和图层定位首次异常。比较相邻采样的最大位移与采样偏离直线路径的最大距离。只有原生相机设置事件和全部采样都指向当前端点时，才能把跳变归为相机重设。仅凭位移大小无法判断。

[普通版记录](https://github.com/Ritosa2333/eagler-touhou/blob/f321e7dbfc40874b7f9ebc4cc7d438480c6b4b4e/archive/th11-display-high-refresh-20261024/2026-10-24-display-high-refresh.md)和[多人目录的记录](https://github.com/Ritosa2333/eagler-touhou/blob/f321e7dbfc40874b7f9ebc4cc7d438480c6b4b4e/archive/th11-mp-display-high-refresh-20261024/2026-10-24-display-high-refresh.md)都引用同一份普通版构建回执。它们保留了当时的调查过程。

[公共开发入口](../../../docs/README.md)
