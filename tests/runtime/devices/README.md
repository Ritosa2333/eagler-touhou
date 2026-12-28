# 原生输入和音频设备检查

从仓库根目录运行。需要 SDL3 开发包和支持 C++17 的编译器。Windows 运行测试时让 SDL3.dll 所在目录在 PATH 中。

```sh
cmake -S tests/runtime/devices -B build/devices
cmake --build build/devices --config Release
ctest --test-dir build/devices -C Release --output-on-failure
```

输入测试用 SDL 虚拟手柄检查插拔、失焦和再次按下，用改键后的回车检查全屏快捷键。音频测试通过 SDL 的 dummy 驱动和内存生成的短 PCM 样本运行，无需游戏包或音乐文件。TH11、TH15、TH16 和 TH17 从设备回调供数。Windows 另外使用系统 DirectSound 结构检查 TH20 主动补队列的路径。

Linux 上还可以把真实 C++ 子进程接入 Flutter 的音量测试。子进程仅在测试创建的临时存档目录内工作。

```sh
export TOUHOU_TEST_VOLUME_HOST="$PWD/build/devices/launcher-volume"
cd native
flutter test test/game/game_volume_session_test.dart
```

有 GLES 3 显示环境时，可以配置 `-DCHECK_TOUCH_DISPLAY=ON` 再运行上面的构建和 CTest。此项需要 FreeType、GLESv2 和项目的 JSON 依赖。测试重建 SDL 窗口和图形上下文，横屏和竖屏交换两个按钮的布局，在同一位置读取渲染像素并发送双指操作，检查松手与失焦后的输入。
