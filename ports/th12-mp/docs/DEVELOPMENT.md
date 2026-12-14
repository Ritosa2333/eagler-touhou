# 星莲船多人版开发入口

[源码说明](../README.md) · [适配项目](../ADAPTATION.md) · [SDL3 应用指南](../portable/sdl/README.md)

正式构建 `scripts/build-eagler.mjs` 生成 SDL3／GLES Runtime，输出 `build-eagler-multiplayer`。`portable/sdl/Application.cpp` 驱动菜单、逻辑回调及显示；`Multiplayer.cpp` 连接现有 C++ Session，`MultiplayerPresentation.cpp` 提供三席 HUD 和所有者显示策略。

`src/multiplayer` 保留输入确认、回滚、换面屏障与已确认录像。`site/game-sdl.mjs` 和 `src/multiplayer.mjs` 连接启动器、浏览器传输、观战控制和 IndexedDB。房间等待不进入普通版 Demo；开局复用资源与实例；暂停和重开沿原同步状态推进。结局、成绩排名、姓名输入、25 个 Replay 槽位在 C++ 应用中显示。

```sh
node ports/th12-mp/scripts/build-eagler.mjs
npm --prefix ports/th12-mp run test:sdl
node ports/th12-mp/scripts/check-sdl-multiplayer-browser.mjs
```

浏览器验证设置 `TH12_ASSETS` 和 `TH12_FONTS`，输出在本地 `artifacts/sdl-multiplayer-browser`。测试用真实 RTC 输入，并支持 `TH12_INPUT_LATENCY_MS` 与 `TH12_MULTIPLAYER_SCENARIOS`。旧 JS 宿主通过 `build-legacy-eagler.mjs` 单独构建，正式包的模块闭包不引用它或旧渲染器。

依赖与数据准备见 [SDL3 指南](../portable/sdl/README.md)，同步来源按 [目录维护流程](../../../docs/adaptation/port-sync.md) 登记。

<a id="windows-桌面构建"></a>

## 原生桌面构建

Windows 与 Linux 使用[普通版的 SDL3 与 FreeType 构建参数](../../th12/docs/DEVELOPMENT.md#构建与输出)，将源码目录设为 `ports/th12-mp`。非 Web、非 Switch 的 SDL 宿主接入共用原生房间传输，另需 libdatachannel、nlohmann_json、OpenSSL 和支持 HTTPS、threadsafe 的 libcurl 8.12 以上版本。可用 `TH12_LIBDATACHANNEL_SOURCE` 指向含依赖子模块的 libdatachannel 源码目录。Windows x64 验证构建使用 MinGW-w64 UCRT64 和 `TH12_STATIC_RUNTIME=OFF`。两端通过 `NativeRuntime` 组件安装到 `bin/`。

依赖已安装或由 SDK 导出 CMake 包时，可通过 `CMAKE_PREFIX_PATH` 指定位置：

```sh
cmake -S ports/th12-mp -B /tmp/th12-mp-build -DTH12_BUILD_SDL_HOST=ON -DCMAKE_PREFIX_PATH=/path/to/native-sdk
cmake --build /tmp/th12-mp-build --target touhou12
```

Linux 程序名为 `touhou12`，Windows 为 `touhou12.exe`。`--room FILE` 接收房间会话文件。JSON 的 `setup` 使用 `multiplayerSetupWords` 生成的配置字，`relay` 提供本局地址，观战另传 `spectator` 客户端 ID。观战用 Space 暂停或继续，左右键跳转，End 回到直播，Esc 返回标题。[Windows 联机实测](../../../archive/th12-windows-native-20261128/README.md#双人房间与观战)

同一份真实多人录像在 Windows 与 Linux 的 2,751 个输入游标、关卡和分数逐项一致。Linux 还通过双人 RTC、迟加入观战、退房及进程退出，图形使用离屏软件渲染、音频使用 dummy。[跨平台回放与 Linux 房间](../../../archive/native-platform-audit-20261130/README.md#th12-linux-联机入口)

`--replay FILE` 从本地路径打开多人录像，默认按 60 Hz 播放，`--uncapped` 每次呈现推进一个逻辑步并跳过等待。可用 `--frame-times FILE` 将耗时、实战标记、输入游标及原始计分写入独立的 CSV。回放到末帧后核对实际计分与存档计分，并返回退出码。

```powershell
& 'C:/build/th12-mp/touhou12.exe' --data-dir 'C:/Games/th12' --save-dir 'C:/local-saves/th12-mp' --replay 'C:/replays/th12_mp_01.rpy' --uncapped --frame-times 'C:/reports/th12-mp.csv'
```

## 局次、旁观与结算

多人输入规则版本为 8。菜单按席位维护按下边沿与释放状态，队友持续射击时其他席位可以确认。R 经暂停菜单建立新局，普通游戏中的 R 沿本局继续。录像记录生效后的原生输入。Web 播放按录制程序的构建身份校验。原生离线播放校验多人录像格式、玩法版本和 ABI。

每次重开更新旁观局次与 seed，从新的原生 Replay 关头重建。玩家历史按连续确认前沿发布，发送受阻时延后发送，结算时由共用尾包保存器排空本局输入和结束标记。旁观暂停位置与玩家结算分别推进。

观众播完尾部并收到同局、同构建的完整录像后，进入本机原生选槽与署名流程。保存沿本作编码器写入多人录像，旁观过程及结算不计入玩家成绩。返回房间先清理会话输入与异步操作，再等待同一原生标题实际呈现。

`test:sdl` 检查浏览器边界与适配模块。原生 CTest 的 `th12_native_smoke`、`th12_multiplayer_menu_safety` 检查席位菜单、回滚和输入编码。共有 `ports:mp` 的 `--lifecycle --restart=both --recover --wait-end` 检查真实连接、重开、旁观恢复、尾帧和原生录像保存。

飞向 UFO 的道具在移动后重新核对各席位的接触拾取范围。吸收期间释放先前的自机吸附归属，实际接触者取得道具；未接触时继续向 UFO 移动。`th12_native_smoke` 覆盖双人、三人、点道具与 P 点的接触拾取及随机数一致性。

普通练习宿主的 THPrac 辅助录像沿 `TH12WEB1` 版本 2 逐帧恢复工具开关与 Boss 移动范围。标题确认返回保留 20 个菜单帧的音效与动画，Q 快速退出保留 12 帧。普通版与 MP 的 SDL 精灵按原版像素中心显示细激光预警，并用所有者位置修订号处理村纱瞬移残像。二面摇镜按余弦起步，对照原版采样。

## 呈现性能验证

多人前端与普通前端共用动画缓存代次、静止轨道年龄快进、背景裁剪缓冲复用的实现。轨道回退按原始绑定重算；优化不修改 Session、确认帧、输入预测或世界快照。稀疏年龄、移动中的停止 VM、中断和显示随机数通过 `tests/sdl-animation.test.mjs` 与原版 ANM 基准验证；延迟 RTC、观战及录像重建通过 `scripts/check-sdl-multiplayer-browser.mjs` 验证。方法与数据见[迁移版性能验证](../../../archive/th12-sdl-performance-20261029/README.md)。

## SDL 浏览器输入与输出

Web 画布沿用 640×480 离屏目标，窗口呈现负责缩放；背景复制在首次校验后复用纹理。桌面保持 2 倍离屏目标。启动器的 direct-touch 坐标按 iframe 归一化，thprac-mouse 坐标使用 CSS 像素，均通过画布实际边界换算。

SDL 输入保留触控 Esc 的 0x100 位。ImGui 鼠标与键盘、菜单手势、原生初始化和对局首帧分别遵守各自生命周期。正式代码包在入口内嵌布局样式，房间及观战使用同一页面布局。验证范围见[输入与呈现记录](../../../archive/th12-sdl-input-20261029/README.md)。

## SDL 呈现工作复用

绘制调度沿用 Web 适配器的优先级分桶：顺序已正确的桶直接拼接，只排序发生逆序的桶。同帧身份查询使用复用槽位和帧代次，重复身份保留首次登记，稀疏优先级和并列顺序维持原输出。

背景裁剪、圆形特效、标题、加载和结局缓冲随场景复用；背景深度排序以原插入次序处理并列深度。三个常用 HUD 中断指令内联存储，长序列完整保留。多人额外呈现与网络等待复用场景捕获，世界帧、关卡或回滚恢复序号变化时重建；实时 FPS 字段独立更新。

组件耗时、临时分配、原版动画输出及浏览器回归见[呈现性能记录](../../../archive/th12-sdl-render-perf-20261029/README.md)。
