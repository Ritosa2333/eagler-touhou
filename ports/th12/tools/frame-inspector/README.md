# th12 | 在 Windows 上逐帧对照原版

按[构建指南](../../docs/BUILD.md#内容与旧前端工具)准备旧网页前端与素材。原版目录应有日版 1.00b 的 `th12.exe`、`th12.dat`、`thbgm.dat` 和 `th12.cfg`。将要对照的录像放在原版 `replay` 目录。

在作品目录运行以下命令。将 `C:/Games/th12` 换成原版目录。独立导出时将 `../../common` 换成公用源码目录，服务会按[来源清单](common-pin.json)检查读取工具的内容。

```powershell
python tools/frame-inspector/server.py --original "C:/Games/th12" --common ../../common
```

打开 <http://127.0.0.1:8113/>。网页侧用旧版 `site/preview.html` 作对照。

1. 关闭已有原版游戏，在检查页点击「启动检查副本」。原版有单实例限制。
2. 在新打开的原版窗口正常选择录像与关卡；检查页填写相同录像和关卡，点击「网页版加载录像」。
3. 点击「原版停帧」，再点击「网页对齐原版当前帧」。双方使用录像输入游标对齐，不使用画面帧数或近似秒数。
4. 「两边前进一帧」将原版推进一次完整 Update/Draw/Present，再让网页消费到原版的真实录像游标。
5. 可填写目标帧点击「原版运行到此帧」。时间只是输入辅助，最终目标是整数录像帧。原版不能倒退；倒退需解除工具停帧并在原版重播该关。
6. 停帧自动保存原版窗口画面和同帧数据，也可点击「保存当前帧」。请保持原版窗口可见、不被覆盖；GDI 截图不是 GPU 回读，遮挡情况下的画面不作为渲染证明。

## 自动找分歧点

原版进入录像并用工具停帧，检查页选择相同录像和关卡，然后直接点击「自动找分歧点」。
工具会自动加载网页录像并对齐当前原版游标，再逐帧比较。网页每批预计算最多240帧，原版仍逐帧
运行完整的 Update/Draw/Present，并在硬件断点内检查每一帧；首次不同立即停住
真实原版，网页重建回同一分歧帧。浏览器只轮询进度，不靠低频轮询抽样判断。

比较包括原始得分、游戏RNG、最大得点、擦弹、灵力、自机固定坐标、Boss剩余
血量/阶段时钟和活动符卡编号/时钟。忽略显示分数滚动和原版符卡内部 bookkeeping
位40。标题覆盖仍是这些字段，未检查全部对象或画面像素。

两边关卡头、输入与FPS数据必须有相同SHA-256；选错录像、帧号跳跃、关卡切换、
字段缺失均停止并报告错误，不能判为一致。原版15秒不推进输入会停止，提示检查
游戏自身Esc菜单。「停止自动检查」会停住原版，并让网页回到它已到达的实际帧。
首次分歧数据保存在 `artifacts/frame-inspector/first-difference.json`。

检查范围从当前停帧位置开始；要检查整关，需在原版关卡开头启动。网页播放结束时
只报告已经核对的帧段和字段，不将局部一致当作完整游戏或全部状态通过。

不要用原版 Esc 菜单代替工具停帧。游戏菜单暂停仍会提交画面，但不会消费录像输入。切换窗口后若原版自动进入暂停菜单，解除游戏暂停，工具的目标帧仍然生效。

## 适配范围

上游 Presentation Lab 的网页工作台支持独立绘制采样；本适配器的原版使用
Windows 硬件调试断点，不实现原版 draw-only alpha sweep，也不宣称完整 Lab 合约支持。
上游 D3D8 原版采集器目前是 TH06/TH07，TH12 使用它自己的 D3D9 调度边界。

EXE 必须是 TH12 1.00b，SHA-256：
`99907258b44ea25be41fb4e607cbe7f64b79021148d9fb95a9a7ebf979095417`。
启动副本位于 `local/frame-inspector/retail`。EXE、DAT、RPY 不改变；设置和分数存档
属于独立副本。副本配置启用窗口和不跳帧，避免一个画面包含多次更新。

`0x44f8af` 是主循环三个 Update/Draw 分支汇合后的原版指令位置，完整的 Draw/
Present 已返回。只在主线程 DR0 设置执行断点。Windows 调试事件停住所有线程；
恢复时设置 CPU resume flag，让原指令执行一次。没有 WriteProcessMemory、INT3
补丁、游戏数据写入、键盘输入合成或随机数补偿。支持 64 位 Python 调试 WOW64
原版，正确处理 WOW64 的初始断点事件。

内部采集覆盖：原始分数、显示分数及滚动步长、游戏 RNG seed/calls、最大得点、
擦弹、灵力、自机固定坐标/状态/无敌时间、符卡编号/状态/年龄和真实录像游标。
未覆盖敌人、弹幕、激光、道具等全部对象；字段一致只能证明已采集字段一致。
不能据此判定整局所有行为或像素已经一致。

输出在 `artifacts/frame-inspector/`：`frames.jsonl`、`latest.json`、`latest.png`。
记录包含菜单画面和游戏画面；读取时检查 `replayActive` 和 `replayCursor`。
此流不是上游完整 `eagler/replay-trace/v1` golden，缺乏全对象覆盖和完整段落
生命周期，不可拿来替代整局 verifier 验收。

## 验证

```
python tools/frame-inspector/test_profile.py
python tools/frame-inspector/test_scan.py
node --test tests/frame-inspector-bridge.test.mjs tests/replay-seek.test.mjs
```

缺少 `site/replays/th12_17.rpy` 时，重建前两关状态的检查会跳过。

在 Windows 对照原版时，停帧期间画面帧/RNG 保持不变，单步画面帧只加一，
游戏未进入 Esc 暂停时录像游标也只加一；同帧截图可见并与原版窗口一致。
服务只绑定 127.0.0.1，写操作检查 Host 与 Origin；网页适配桥只在显式
`?frameInspector=1` 下加载，且仅接受同源父页面的串行检查请求。
