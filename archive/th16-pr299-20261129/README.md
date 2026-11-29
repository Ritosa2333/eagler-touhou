# 天空璋长回放与 WASI 性能复核

本记录对应 [PR #299](https://github.com/Ritosa2333/eagler-touhou/pull/299) 的 normal 源码 `3df361d5499de530039066171d0ce4923951a4d6`。回放采集使用的 Git 树为 `c87db0d1b4ba85d43efc76f890a0651e81586366`，与此提交的源码树一致。复核环境为 Linux x86-64、AMD EPYC 9V74、Node.js 24.22.3 和 WASI SDK 34。

## 长回放

| 检查 | 操作与结果 | 附件 |
| --- | --- | --- |
| VERIFY-02 | 以灵梦春、琪露诺夏、文秋、魔理沙冬为机体样本。Easy、Normal、Hard、Lunatic 和原版固定季节的 Extra 各取连续五份通关录像，二十组共一百份。每份以 native harness 无绘制快进至通关，全部通过。 | [逐份结果](replay-gate.json) |
| VERIFY-03 | 登记原版 EXE、DAT、每份录像和采集用 harness 的 SHA-256，记录录像公开来源。 | [来源与哈希](replay-gate.json) |
| VERIFY-08 | 核对通关标记、关次顺序、逐关及最终分数、录像中保存的累计 Miss。结果同时保留宿主推进次数、末关逻辑帧和退出原因。 | [状态及结束条件](replay-gate.json) |

复核时从附件列出的来源取得各份录像并核对 SHA-256。按[开发说明](../../ports/th16/docs/DEVELOPMENT.md)构建 native harness，逐份执行 `harness replay-check th16.dat <Replay.rpy> fast`，将输出的 `stages`、`stage_results`、`score` 和 `cleared` 与附件对照。分数字段使用游戏内部单位，界面分数为该值的十倍。文 Extra 样本 `75968` 在原版播放也会失步，附件保留从原版观察到的分数和通关状态。

## WASI 3600 帧比较

输入沿用[交付存档的性能场景](../th16-delivery-20261123/README.md#wasi-3600-帧性能)。第 1 面 Easy，灵梦春持续射击，8 残机并补满。每条路径按基线、候选、候选、基线顺序运行，单个进程固定于同一逻辑核心。墙钟耗时包括 WASI 启动、资源加载与摘要输出。

| 路径 | 基线 `9c2bd10c` | 候选 `3df361d5` |
| --- | --- | --- |
| 逻辑与状态摘要 | 0.932、0.958 秒 | 1.031、0.823 秒 |
| 逻辑、完整绘制与逐帧摘要 | 10.620、10.491 秒 | 10.971、11.277 秒 |

四次逻辑摘要完全相同，四份 3600 帧绘制摘要文件的 SHA-256 同为 `b094b4a7fbb454807d5662c6c560c9f1e836b2f702090295a6913f53338ee72d`。本机完整绘制样本均超过 10 秒。Snapdragon 865 的浏览器帧时间验收需使用对应设备。[运行参数与原始测量](wasi-perf.json)

复现命令从仓库根执行。先按开发说明构建两个源码版本的 WASI harness，以 `TH16_HARNESS_WASM` 分别指向对应的产物。

```sh
node ports/th16/tools/run-harness.mjs game-digest games/th16/original/th16.dat \
  1 0 0 3600 '0:1' '' '' 0 -1 8 1 0
mkdir -p artifacts/th16
node ports/th16/tools/run-harness.mjs game-draw games/th16/original/th16.dat \
  1 0 0 3600 '0:1' '' '' 0 -1 8 1 0 digest:artifacts/th16/wasi-draw.jsonl 1 --draw-only
```
