# 兽王园四角色逐帧对齐验收

孙美天、天火人血枪、日白残无、豫母都日狭美均完成默认种子 36000 帧验收，并在各自冻结构建下完成全新随机五组首跑 5/5。**日狭美 R187 B02 五组各 36000 帧一次通过，批内未修改游戏源码或测试工具。**

| 角色 | 冻结构建 / 批次 | 新五组首跑 | 每组累计帧数 | 证据 |
| --- | --- | --- | --- | --- |
| 孙美天 | R48 / B03 | 5/5 | 36000 | [验收记录](evidence/biten/fresh/final-gate.json) |
| 天火人血枪 | R42 / B05 | 5/5 | 36000 | [验收记录](evidence/chiyari/fresh/final-gate.json) |
| 日白残无 | R90 / B03 | 5/5 | 36000 | [验收记录](evidence/zanmu/fresh/final-gate.json) |
| 豫母都日狭美 | R187 / B02 | 5/5 | 36000 | [验收记录](evidence/hisami/fresh/final-gate.json) |

## 源码修复

本次提交包含正式 C++ 源码：四角色蓄力与光环接触几何、弹药登记与伤害访问顺序、死亡复活发射原点、EX 到场与消弹生命周期、曲线激光出生/切段/缓存有效期，以及影响换轮波次的动画随机消费顺序。对照拼图工具增加观测条件附注；回滚快照同步保存新增的战斗结果归属状态。

普通版与多人版使用同一套 th19 C++ 引擎源码。R187 两种包装的 wasm 哈希一致，记录见[整合证明](evidence/hisami/r187-product-integration-proof.json)。th19 没有独立 MP 源码目录，不适用其他作品的双目录投影同步流程。

## 验收口径

Lunatic、同角色 CPU 对 CPU、无卡，双方 CPU 独立运行，自然跨轮累计 36000 帧。敌弹坐标容差固定为 0.021；仅忽略已独立审核、不影响玩法且自行恢复的微差。随机数、波次、输入和游戏状态不做同步覆盖。

日狭美测试原版按已确认条件初始化 CPU 曲线半径为 0，条件同时标注在截图与[归一化证明](evidence/hisami/native-cpu-radius0-normalization-proof.json)中。新五组主 RNG、CPU 输入、自机位置、轮时钟、换轮前后双 RNG 与末帧双 RNG 检查全部一致。第二组累计 24406 帧原始弹幕配对报警经独立审核接受，严格原始差异保留于证据，不描述为逐像素完全相同。

默认与修复回归记录、全新首跑记录分开保存。前三角色成绩属于各自表列冻结构建；本次最终产品源码为 R187，不将历史成绩视作 R187 全角色重新回归。

## 左网页、右原版同帧截图

每角色五组共 15 张拼图，总计 60 张；以下每组展示一张代表图，全部图片索引位于各角色 evidence 目录的 screenshots.json。

### 孙美天

![孙美天 种子669965562 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/biten/biten-r48-b03-fresh-five-20261229-seed-669965562/frame-120.png)

![孙美天 种子596579965 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/biten/biten-r48-b03-fresh-five-20261229-seed-596579965/frame-120.png)

![孙美天 种子748996913 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/biten/biten-r48-b03-fresh-five-20261229-seed-748996913/frame-120.png)

![孙美天 种子1086672498 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/biten/biten-r48-b03-fresh-five-20261229-seed-1086672498/frame-120.png)

![孙美天 种子1410784956 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/biten/biten-r48-b03-fresh-five-20261229-seed-1410784956/frame-120.png)

### 天火人血枪

![天火人血枪 种子1083436747 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/chiyari/chiyari-r42-b05-fresh-five-20261229-seed-1083436747/frame-120.png)

![天火人血枪 种子237098822 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/chiyari/chiyari-r42-b05-fresh-five-20261229-seed-237098822/frame-120.png)

![天火人血枪 种子94206448 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/chiyari/chiyari-r42-b05-fresh-five-20261229-seed-94206448/frame-120.png)

![天火人血枪 种子1302781611 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/chiyari/chiyari-r42-b05-fresh-five-20261229-seed-1302781611/frame-120.png)

![天火人血枪 种子1528266555 累计120帧 左网页右原版；差异计数见图和本组报告](screenshots/chiyari/chiyari-r42-b05-fresh-five-20261229-seed-1528266555/frame-120.png)

### 日白残无

![日白残无 种子135982858 累计34792帧 左网页右原版；差异计数见图和本组报告](screenshots/zanmu/zanmu-r90-b03-fresh-five-20261229-seed-135982858/frame-34792.png)

![日白残无 种子897662488 累计35065帧 左网页右原版；差异计数见图和本组报告](screenshots/zanmu/zanmu-r90-b03-fresh-five-20261229-seed-897662488/frame-35065.png)

![日白残无 种子1117073513 累计34674帧 左网页右原版；差异计数见图和本组报告](screenshots/zanmu/zanmu-r90-b03-fresh-five-20261229-seed-1117073513/frame-34674.png)

![日白残无 种子1043739643 累计33175帧 左网页右原版；差异计数见图和本组报告](screenshots/zanmu/zanmu-r90-b03-fresh-five-20261229-seed-1043739643/frame-33175.png)

![日白残无 种子2107148675 累计30312帧 左网页右原版；差异计数见图和本组报告](screenshots/zanmu/zanmu-r90-b03-fresh-five-20261229-seed-2107148675/frame-30312.png)

### 豫母都日狭美

![豫母都日狭美 种子1431790287 累计30621帧 左网页右原版；差异计数见图和本组报告](screenshots/hisami/hisami-r187-b02-fresh-five-20261229-seed-1431790287/frame-30621.png)

![豫母都日狭美 种子670021696 累计34166帧 左网页右原版；差异计数见图和本组报告](screenshots/hisami/hisami-r187-b02-fresh-five-20261229-seed-670021696/frame-34166.png)

![豫母都日狭美 种子994402280 累计31980帧 左网页右原版；差异计数见图和本组报告](screenshots/hisami/hisami-r187-b02-fresh-five-20261229-seed-994402280/frame-31980.png)

![豫母都日狭美 种子282670977 累计32620帧 左网页右原版；差异计数见图和本组报告](screenshots/hisami/hisami-r187-b02-fresh-five-20261229-seed-282670977/frame-32620.png)

![豫母都日狭美 种子598145344 累计31493帧 左网页右原版；差异计数见图和本组报告](screenshots/hisami/hisami-r187-b02-fresh-five-20261229-seed-598145344/frame-31493.png)

[机器汇总](acceptance-summary.json)包含全部种子与构建哈希；[导出清单](export-manifest.json)保留原始文件与导出文件 SHA-256。JSON 中 workspace/ 表示本机原始证据目录，完整采集轨迹仍保存在本机；本归档保存验收证明、审核工具与对照截图。 导出的审核脚本仅规范行尾空白，原始工具未改动；导出清单保留两份哈希。源码提交整理仅清除一行空白行尾空格，见[格式记录](evidence/source-formatting.json)，C++ token 不变。
