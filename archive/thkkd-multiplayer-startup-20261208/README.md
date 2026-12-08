# 海惠堂联机传输与生命周期验收

本记录覆盖 `common` 的 RTC 控制包解封装和拒收原因、合作旁观准入，以及海惠堂网页的首帧确认、连接失败与页面恢复。玩法与录像版本保持 `0.14`；运行身份与精简结果见 [validation.json](validation.json)。

## 定位与职责

`common/browser/adaptive-peer-route.mjs` 是自适应路由的唯一源码，通过已有同步工具嵌入 `BrowserPeerTransport.cpp`。接收控制包时先识别 `ETR1` 信封并恢复顺序、去重，再交给游戏协议；接收解包不依赖尚未完成的功能协商标志。发送协商、换路和重放策略沿用原实现。

受控输入使用完整的 32 字节海惠堂 HELLO。旧实现于协商标志为假时向游戏层泄漏 40 字节 `ETR1` 包，新实现只交付 32 字节原生包；同时验证序号 2 先于 1 到达、重复投递和原生未封装控制包。用户 Android Edge 的现场首个拒收包未取得，本记录区分这项受控复现和桌面浏览器的实际开局验收。

`SessionChannel` 保留错误枚举与协议验证，在首次失败时记录静态原因，区分包头／长度、会话编码、提前 READY、输入编码、输入窗口、越界 ACK 和错误包种类。临时原始包输出已移除。

等待首个旁观 checkpoint 的观众，原先收到 `spectator-start` 后缺少当前局次的准入与成员绑定，实测被 Relay 以 `run membership required` 拒绝。合作流现在先登记授权再发送启动消息，沿用已有作品的成员授权方式，并检查 checkpoint 所属局次。

海惠堂网页按 TH08 保持当前局次对网络与逻辑循环的所有权。`pagehide`／`pageshow` 处理输入、存档和音频；返回房间或退出负责关闭会话。开局首帧要求世界验证完成、至少推进一帧且有实际呈现，清屏不会提前确认；首帧前连接失败同步上报标准错误事件。

## 验证范围

公共路由、通道及 Relay 检查复用现有入口：`common/tests/adaptive-peer-route.test.mjs`、`browser-peer-channel-lifecycle.test.mjs`、`session-channel-test.cpp`，以及 Relay 的 `test-spectator-session-relay.mjs`、`test-relay-runtime-version.mjs`、`test-restart-vote.mjs`、`test-run-return-relay.mjs`、`test-lobby-seat-game-connection.mjs`。

正式站点使用独立临时 Relay 并改写测试清单地址。两名独立 Edge 玩家分别通过 localhost 与局域网非安全 HTTP 入房，Firefox 在满员后、开局前进入旁观；验证准备、同步开局、旁观初始化及页面恢复事件。另向首次握手注入损坏编码，检查明确拒收原因、标准错误事件及没有虚假首帧。页面恢复事件检查与浏览器真实 BFCache 命中、Android 真机体验分别计数。

旁观授权的最小实际验证在首个流建立前请求旁观，完成 120 帧后关闭流，比较两名玩家和观众在相同帧的完整摘要。房间功能复用 `ports/thkkd-mp/tests/launcher-room-browser.mjs --spectator --disconnect`，覆盖旁观时间轴、保存字节、原生返回、资源复用、同房再次开局、断线冻结和返回房间。

同一入口的 `--recovery` 覆盖无资源观众先入房后安装，以及玩家离线超过宽限后刷新、重新取得角色或旁观授权、定位至原确认帧并比较完整状态摘要。
