# TH143 共享启动器集成验证

本记录覆盖 2026-12-06 迁入的 TH143 普通版源码，以及使用共享构建入口重新编译的 WebAssembly 核心。来源身份见 [TH143 登记](../../docs/migration/th143-eagler-20261206.json)。

## 核心与存储

原版存档解析得到 75 个场景，编码再解码后有效载荷逐字节一致。第 3 日第 4 场景录像连续执行 1662 个逻辑帧，与迁入前核心比较状态、HUD 和绘制命令数量，全部一致。[原始基线与样本身份](core-regression.json)记录输入校验值；样本文件由测试者自行提供。

重新编译后的发布核心使用同一回归程序通过上述检查。该检查验证迁入与发布编译的行为一致性，原版逐帧采集属于此前独立对齐工作，不以这次编译回归替代。

```sh
node ports/th143/tools/verify-core.mjs --data=/path/to/th143.dat --score=/path/to/scoreth143.dat --replay=/path/to/th143_13.rpy --baseline=/path/to/baseline/runtime.mjs
```

## 音乐与性能

[音乐循环记录](audio-loops.json)覆盖十首原版音乐的 OGG 转换、解码与采样点循环。[连续播放记录](bgm-continuity.json)覆盖流式和全量解码两种模式：同曲目死亡重试与下一关保留播放进度，换曲目正常切换，Music Room 的主动播放仍可重新开始。

音效复用输出节点，存档压缩使用 Worker，练习菜单隐藏时跳过绘制。独立录像播放禁用 thprac，游戏内练习菜单默认中文。

## 发布构建

共享 `build-runtime.mjs --game=th143 --variant=normal` 构建通过。`package-runtime-release.mjs` 校验 56 个运行文件、资源提供方式、协议与功能声明，以及不可变运行文件的模块依赖闭包。启动器 TypeScript 检查通过。[发布构建记录](production-build.json)固定核心校验值和验证结果。

练习菜单从启动器接收共享 Unifont 文件，通过 FreeType 在运行时生成 436 个字形并输出菜单绘制数据；源码包不内嵌本机字体。

本机使用 Node 运行共享 Vitest 用例；零售资源包、Runtime Release 和源码构建规划用例通过。全作品目录用例在上游已有的 TH06 日文 DATA 文件名处失败：该用例要求 ASCII 路径，上游目录声明为 `/紅魔郷CM.DAT`，本次未改动 TH06 数据声明。标准 Bun 前端构建需要支持其 CPU 指令集的执行环境，由仓库 CI 执行。

## 验收范围

迁入包含键盘、共享触控、手柄映射、导入安装、存档与录像接口。桌面浏览器已完成游戏与录像人工验收；手机实机、全套共享适配场景和跨浏览器验收按 [适配检查](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th143/ADAPTATION.md)继续记录。
