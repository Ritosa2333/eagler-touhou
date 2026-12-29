# th12 | 星莲船多人版开发指南

[源码说明](../README.md) | [Web 构建与验证](BUILD.md) | [内容准备](CONTENT_PREPARATION.md) | [启动器接入](LAUNCHER_INTEGRATION.md)

SDL 应用负责菜单、画面、声音和结算。房间等待期间停留在标题，开局时复用已加载的资源。多人版关闭 THPrac。单人练习录像的设置不适用于联机。

`src/multiplayer` 负责确认输入、回滚、换面和录像。浏览器通过 `site/game-sdl.mjs` 和 `src/multiplayer.mjs` 连接启动器、房间和存档。桌面端通过 `portable/sdl/DesktopRoom.cpp` 读取房间或录像。

<a id="windows-桌面构建"></a>

## 原生桌面构建

Windows 和 Linux 需要 SDL3、FreeType 及[原生房间依赖](../../../common/cmake/NativeRoomDependencies.cmake)。默认开启 WebRTC。可用 `TH12_LIBDATACHANNEL_SOURCE` 指定含子模块的 libdatachannel 源码目录。Windows x64 的验证环境使用 MinGW-w64 UCRT64 和 `TH12_STATIC_RUNTIME=OFF`。

在仓库根目录运行以下命令。将 `/path/to/native-sdk` 换成依赖安装目录。

```sh
cmake -S ports/th12-mp -B artifacts/native/th12-mp -DTH12_BUILD_SDL_HOST=ON -DCMAKE_PREFIX_PATH=/path/to/native-sdk -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF
cmake --build artifacts/native/th12-mp --config Release --target touhou12
cmake --install artifacts/native/th12-mp --config Release --component NativeRuntime --prefix artifacts/native/th12-mp/install
```

构建目标叫 `touhou12`。安装后在 `install/bin` 下运行 `th12-mp`，Windows 使用 `th12-mp.exe`。`--data-dir` 指向含 `th12.dat` 的自有原版目录。用 `--save-dir` 为多人版指定独立存档目录。

### 进房与回放

进房使用 `--room FILE`。房间 JSON 的 `setup` 使用 `multiplayerSetupWords` 生成的配置字。`relay` 提供本局地址。观战另传 `spectator` 客户端 ID。观战用空格暂停或继续，左右键跳转，End 回到直播，Esc 返回标题。

播放录像时用 `--replay FILE` 替换 `--room FILE`。回放专用参数 `--uncapped` 跳过等待，`--frame-times` 将耗时、输入游标和计分写入 CSV。

```powershell
& './artifacts/native/th12-mp/install/bin/th12-mp.exe' --data-dir 'C:/Games/th12' --save-dir 'C:/local-saves/th12-mp' --replay 'C:/replays/th12_mp_01.rpy' --uncapped --frame-times 'C:/reports/th12-mp.csv'
```

[Windows 房间与观战](../../../archive/th12-windows-native-20261128/README.md#双人房间与观战) | [跨平台回放与 Linux 房间](../../../archive/native-platform-audit-20261130/README.md#th12-linux-联机入口)

## 局次、旁观与结算

多人输入规则版本为 8。菜单按席位维护按下边沿与释放状态，队友持续射击时其他席位可以确认。R 经暂停菜单建立新局，普通游戏中的 R 沿本局继续。录像记录生效后的原生输入。Web 播放按录制程序的构建身份校验。原生离线播放校验多人录像格式、玩法版本和 ABI。

每次重开更新旁观局次与 seed，从新的原生 Replay 关头重建。玩家历史按连续确认前沿发布，发送受阻时延后发送，结算时由共用尾包保存器排空本局输入和结束标记。旁观暂停位置与玩家结算分别推进。

观众播完尾部并收到同局、同构建的完整录像后，进入本机原生选槽与署名流程。保存沿本作编码器写入多人录像，旁观过程及结算不计入玩家成绩。返回房间先清理会话输入与异步操作，再等待同一原生标题实际呈现。

在本目录运行 `npm run test:sdl` 检查多人版的浏览器边界与适配模块。两版共用的输入和协议检查见[开发入口](../../th12/docs/DEVELOPMENT.md#应用与平台边界)。原生 CTest 的 `th12_native_smoke`、`th12_multiplayer_menu_safety` 检查席位菜单、回滚和输入编码。共有 `ports:mp` 的 `--lifecycle --restart=both --recover --wait-end` 检查真实连接、重开、旁观恢复、尾帧和原生录像保存。

在主仓库内配置核心测试时加 `-DBUILD_TESTING=ON -DTH12_TEST_DATA=/absolute/path/th12.data`，构建 `th12_multiplayer_assets`，再运行 `ctest --test-dir <构建目录> -R ^th12_multiplayer_assets$ --no-tests=error --output-on-failure`。测试在临时目录读取所需的原作文件，核对一面和 Extra 的六种自机配置、回滚后的世界与随机数、三人共用 UFO 及换面。没有指定 DATA 时仍可使用普通版的 `site/assets` 目录。

飞向 UFO 的道具在移动后重新核对各席位的接触拾取范围。吸收期间释放先前的自机吸附归属，实际接触者取得道具；未接触时继续向 UFO 移动。`th12_native_smoke` 覆盖双人、三人、点道具与 P 点的接触拾取及随机数一致性。

## 浏览器状态与录像保存

浏览器同步读取 `th12_host_state_values()` 返回的 27 个值。字符串指针只在本次读取期间有效。Wasm 内存增长后要重新获取视图。旧包使用 `th12_host_state()` 返回的 JSON。桌面构建可启用 `TH12_BUILD_HOST_STATE_TEST=ON`，运行 `th12_host_state_test` 核对两种输出。

联机时每 15 秒请求保存已确认的录像，浏览器每 5 秒同步文件。两者各自计时。退出或重开时，先取出录像再清理本局记录。可在多人版目录单独检查状态读取和录像保存。

```sh
node --test tests/sdl-host-state.test.mjs tests/multiplayer-autosave.test.mjs
```

画布按实际边界换算触控坐标。联机等待时可复用画面，回滚恢复后需要重新捕获。对照样本见[浏览器输入](../../../archive/th12-sdl-input-20261029/README.md)、[动画](../../../archive/th12-sdl-performance-20261029/README.md)和[呈现性能](../../../archive/th12-sdl-render-perf-20261029/README.md)。

## 平台与许可

Switch 构建依赖 devkitPro 的 SDL3、FreeType、Mesa 和 libnx。发行时提供 NRO 图标和封装。可用 `TH12_SWITCH_SMALL_BLOCK_POOL=ON` 启用小块分配器。前端来源见[版本登记](../portable/sdl/source.json)和[许可](../portable/sdl/LICENSES.md)。
