# 网页架构

游戏由 C++ 核心、原生直接渲染与浏览器平台组成。`src/core` 中的 GameState 持有菜单、关卡、录像和资源状态，CombinedGameHost 按固定 60 Hz 推进。`src/platform/web` 中的 `NativeDisplayRuntime.hpp`、`NativeHotRender.hpp`、`RenderQueue.hpp` 与生成表（`NativeDisplayData.cpp`、`NativeRenderLowered.cpp`、`NativeRenderDialogue.cpp`）直接读取核心状态生成绘制命令、文本队列与实体高刷插值增量；`web` 负责 WebGL2 实例化渲染、音频、输入直写、存储和启动器协议。

## 数值与状态

`GameMath` 返回原调用方继续使用的有效数。`BinaryFloat.hpp`、`BinaryFloat32.hpp`、`FiniteDivide.hpp` 与 `FiniteSqrt.hpp` 以整数实现原精度和最近偶数舍入；常规角度的 `sin/cos` 沿用 CRT SSE2 查表路径，FPATAN 与大角度 FSIN/FCOS 使用 `OriginalFpu.hpp` 的软件 x87 内核。内部舍入、象限调整和扩展精度写回按原程序执行，浮点编译固定关闭 fast-math 与 FMA 融合。第三方版本和许可见 [依赖说明](../THIRD_PARTY.md)。

游戏计算遵循原程序的 24/53/64 位有效数、字段别名、随机顺序与写入顺序。`WebMemory.hpp` 和 `IndexedGameMemory.hpp` 为原地址访问提供索引，跨区间访问继续遵守原有边界和别名行为。数学、随机数、状态布局或调度调整时运行相关原版录像回归。

`src/platform/web/NativeDisplayRuntime.hpp`、`NativeDisplayData.cpp`、`NativeRenderLowered.cpp` 与 `NativeRenderDialogue.cpp` 保存弹型、机体武器、Bomb 与剧情显示分支的只读数据并由原生 C++ 渲染路径直接读取。

## 图形与媒体

逻辑画布为 640×480，浏览器按 4:3 比例适配窗口。WebGL2 通过 `glDrawArraysInstanced` 实例化与 SDF 圆形批次绘制，保留原绘制顺序、双线性过滤、透明及加减混合；原生 alpha 与独立遮罩按原规则组合，开启 `desynchronized: true` 并关闭 `preserveDrawingBuffer`。高刷新呈现由 C++ 在邻近逻辑帧之间记录实体增量坐标并线性外推，额外画面不推进逻辑状态。

字体由 `text.mjs` 维护基于常驻 `2048x2048` 字形图集与 GBK/UTF-8 双解码的测量和栅格缓存，随程序携带 GNU Unifont 字形；非抗锯齿字体最低按 `400` 字重栅格化并平滑保留小字笔画覆盖率与 `edge + 4` 边距，防止移动端 10px 小字残缺或裁边；`WebHost.cpp` 与文本命令队列支持默认字号透传。背景视频在 `loadeddata`／`seeked` 及渲染时按真实视频宽高（`videoWidth`/`videoHeight`）同步元信息与纹理；音乐与音效使用独立增益与句柄，暂停、失焦、录像定位、重播定位与退出通过统一生命周期挂起或释放媒体。

## 导入与用户数据

启动器接受同时选择的 `dat.dxa`、`bgm.dxa`，或包含它们的 ZIP。DXA 解码后核对 327 项资源的哈希，图片与视频在本机转换，原版 MP3 和 WAV 保留字节。安装结果进入共用 Package Store，后续启动直接读取本地缓存。

五份原版 DAT 存档、`config.txt` 和 Replay 位于独立的 `/savesthkkd`。原生文件关闭后排队同步 IndexedDB，导入、退出和备份使用显式同步屏障。测试使用独立浏览器配置与合成用户数据。

键盘、触控与手柄通过 `DirectInput.hpp` 直写 WASM 固定输入槽。直触拖动（含对局与对话期间）按移动区域 `[8, 376] × [16, 432]` 钳制目标坐标以消除贴边死区，`clearTouch()`／`touch-cancel` 仅清瞬态状态并保留「切换」开火等持久开关，自动开火与双击 Bomb 仅在非对话局内生效。原版 `.rpy` 与触控自由坐标扩展操作统一保存为 `.rpy`：决死窗口期间保持记录低速键位（bit 7）；有扩展坐标时由 `WebHost.cpp` 在原版输入流与 62 字节尾部之间同步写入 `THKKDM1\0` 二进制扩展块，并在游戏内 Replay 菜单与启动器工作台共同加载回放（兼容旧 8 向 `.rpy`），局内不额外渲染处理落率文字提示。录像播放器共用原生状态机，支持播放、暂停、快进、重播定位和结束状态。回放期间实时操作输入与录像输入分离。

构建与测试入口见 [DEVELOPMENT.md](DEVELOPMENT.md)，显示细节见 [RENDERING.md](RENDERING.md)，资源和交付规则见 [packaging.md](packaging.md)。
