# th12 SDL 入口审核 | 2026-10-30

对应 [#163](https://github.com/Ritosa2333/eagler-touhou/pull/163)。本轮修复基于 `2010c70ffd72be121af88c656ea0f4d6d91aedd6`，合入主线 `73c192244290e721c81d7294f6564f1cda004d64`。代码与文档提交为 `96919d3fe003a177e738ef96d1bde02cd40193d5`、`b0adee3faa9477c1f21465f20cd81c233fadab57`，运行身份和结果见[验证数据](verification.json)。

## 修复范围

| 范围 | 结果 |
| --- | --- |
| 房间生命周期 | 返回房间等待原生标题呈现，连续三次旁观往返复用 Module、DATA 和页面；取消过期启动、关头重建及重复返回任务。 |
| 多人菜单 | 各席位独立处理松键与确认边沿，队友持续射击时可操作暂停菜单；R 经原生菜单同步重开。玩法版本升至 7。 |
| 旁观与结算 | 重开建立新旁观身份并同步新 seed；连续确认输入、发送等待与尾包沿共用发布器处理；播完尾部后进入本机原生录像保存。 |
| 音频与呈现 | 暂停、定位和首个逻辑输入之前关闭旁观输出；无音乐模式停止现有音源；60 Hz 呈现限制独立于逻辑更新。 |
| 构建与测试 | 构建核对编译输入及模块字节，源码清单登记正式 SDL 入口；共用驱动接入 th12 状态和显式 Relay 回退配置，浏览器报告核对实际交付程序。 |
| 文档 | 构建及 Launcher 指南指向正式 SDL 入口；旧网页实验去重归档，旧流程注明适用前端；适配表按实际测试范围记录。 |

## 验证结果

| 入口 | 本轮结果 |
| --- | --- |
| 两侧 `test:sdl` | 普通版 25/25，MP 41/41。包含原生时钟、动画、Replay、音频与托管协议。 |
| MP 原生 CTest | smoke 与菜单安全 2/2。 |
| 构建 | 普通版、MP 正式 Web 构建及打包通过；普通版 SDL3 桌面程序编译链接通过。 |
| Launcher 核心检查 | `npm --prefix launcher run check` 通过。 |
| 全作源码检查 | 19 个目标通过；th12 高刷门禁执行 SDL 原生时钟夹具。 |
| 普通版真实浏览器 | 正式 Wasm 与私有 DATA 下的启动、输入、触控、练习界面、全屏和原生 Replay；OGG 流式与整曲解码分别通过，暂停及定位采集 PCM 为静音。 |
| MP 真实浏览器 | 双人延迟、双人回滚、三人回滚、三人 3f 延迟及自动时序通过；最终程序另重复两次双人延迟及一次回滚，分别完成三次旁观往返。 |
| 共用 MP 生命周期 | 双人 RTC 普通局完成队友持射时的菜单操作、三次重开、接收连接恢复、上传受阻恢复、晚加入、自然结算尾部和原生选槽署名保存；102992 字节录像经原生解码器复验。 |
| 共用 MP 故障隔离 | 三人挑战局使用显式启用的 WebSocket 回退，接收恢复和旁观流中止检查通过，玩家持续演算。 |
| 共用普通版与改键 | 正式 Runtime 生命周期及虚拟手柄采样通过；th12 普通版和 MP 改键浏览器检查通过，负例能检出错误。 |
| 来源历史 | 13 个来源锚点及 th12、th12-mp、th15-mp 三份标准子树导出检查通过。 |

Web 构建使用本机 Emscripten 6.0.6-git，根 CI 固定版本为 6.0.9。浏览器验证为 Windows 上的桌面 Chromium，音频证据来自 SDL 混音回调后的 PCM 采集。桌面构建结论为编译链接通过；原版逐帧 Oracle、全关通关、实体触屏与手柄、设备扬声器和跨浏览器验收按各自专项记录。

普通版目录历史已合并进 MP，写回提交为 `8621034654f7548afa85580e60bd8edafead5205`。普通版待接收提交为 0，两侧投影树与已验证源码一致，原始来源祖先核验通过；接收决定登记在 [port-sync.json](../../docs/adaptation/port-sync.json)。

## 复验入口

从仓库根目录运行两侧构建和 `test:sdl`。真实素材的本地路径通过 `TH12_ASSETS`、`TH12_FONTS` 提供，普通版使用 `TH12_TEST_MUSIC=ogg` 和 `TH12_TEST_OGG_DECODE_MODE=stream`／`full` 分别运行浏览器检查。

共用驱动使用私有输入清单，选择 `--game=th12`。普通版执行 `ports:runtime -- --game=th12 --gamepad`；多人普通局执行 `ports:mp -- --game=th12 --challenge=normal --frames=600 --lifecycle --restart=both --recover --wait-end`；三人挑战执行 `--challenge=challenge --players=3 --route=relay --frames=600 --recover --stop-stream`。清单格式、报告目录参数与网络开关见[验证指南](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/docs/adaptation/validation.md)。
