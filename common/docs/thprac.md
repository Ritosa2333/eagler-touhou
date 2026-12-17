# 在运行时接入 thprac

练习窗口、选段、资源修改和录像参数由 [thprac 子模块](../third_party/thprac) 中对应作品的源码维护。主仓负责宿主、输入事件、字体和渲染。联机模式按 [运行时配方](../../launcher/config/runtime-builds.json) 决定是否编入练习功能。

## 1. 构建

在主仓根目录初始化固定版本的子模块，再按照 [cpp-hooks 构建说明](../../tools/cpp-hooks/README.md) 编译绑定工具。工具需要在构建机器上运行。交叉编译时仍使用宿主工具，解析参数使用目标平台的宏、头文件和 sysroot。

```sh
git submodule update --init --recursive common/third_party/thprac
export THPRAC_HOOK_BINDER="$PWD/tools/cpp-hooks/build/cpp-hooks"
node ports/th08/portable/build.mjs --th08 --print-inputs
node ports/th08/portable/build.mjs --th08
```

Web 构建需要 Emscripten。上面的第一条 Node 命令只列输入。完整构建会读取 `thprac/src/thprac/portable/sources.json`，由子模块内的 `portable/thprac.mjs` 选择并绑定编译单元。[主仓入口](../../tools/build/thprac.mjs) 提供工具路径、依赖扫描和 Python 调用接口。CMake 的 `eagler_practice` 读取同一清单。可用作品专属环境变量（如 `TH08_HOOK_BINDER`）覆盖工具路径。TH143 的 Python 引导程序使用 `TH143_HOOK_BINDER` 或 PATH 中的 `cpp-hooks`。

## 2. 增加或调整挂点

以 TH08 为例，先查看 `thprac/src/thprac/thprac_th08.cpp` 中的 `THGuiPrac::State` 和 `THSectionPatch`。修改挂点时，用宿主函数名、操作和出现次数定位具体语句。在清单里把宿主编译单元映射到声明其类型的头文件。构建会生成 `bound/source_hooks.hpp` 和替代编译单元。确认目标只链接一份实现，特别留意普通版与联机版中同名函数的控制流差异。

| 范围 | 对照位置 |
| --- | --- |
| TH06、TH07 | CMake 开关 `TH_ENABLE_THPRAC`，原有 T6RP、T7RP 尾块和校验 |
| TH08 | `BrowserRuntime::write_replay` 先追加练习参数，再写入触控轨迹。联机房间启用时关闭本地练习 |
| TH10、TH11、TH13、TH14、TH16、TH17 | 作品目录的 SDL 应用接收输入，子模块中的对应作品源管理菜单、关卡和录像 |
| TH12 | [ImGui 绘制与内存字体](../../ports/th12/src/practice/INTEGRATION.md) |
| TH128 | `src/practice/PracticeUi.cpp` 传递输入和绘制数据，`THGuiPractice` 负责练习选择 |
| TH143 | `tools/build_boot.py` 绑定道具和场景，浏览器消费绘制数据 |
| TH15 | 延用子模块中的 `portable/th15` 入口 |
| TH05、THSSS | 保留各自的练习实现。当前子模块没有这两部作品的对应源码 |

## 3. 输入和界面

SDL 宿主调用子模块的 `portable/sdl.hpp` 接口。输入采样、推进游戏逻辑和绘制可以处在不同频率。每个逻辑帧只记录一次按键。失焦、触摸取消和会话重置时清理手势。

移动端使用 [PracticeMobilePanels.hpp](../include/eagler/thprac/PracticeMobilePanels.hpp) 同步面板状态。使用 [PracticePointer.hpp](../include/eagler/thprac/PracticePointer.hpp) 的宿主在按下时决定手势归属，拖动跨过面板边界后保持原归属。使用 [PracticeNavigation.hpp](../include/eagler/thprac/PracticeNavigation.hpp) 的宿主在文本编辑和弹出列表期间将输入留给控件。

## 4. 小范围回归

- TH07 在 Linux 上启用 `TH_ENABLE_THPRAC`，运行 `node ports/th07/tests/test-purple-portable.mjs <构建目录>`。同一目标使用游戏的绑定源和紫版控件，覆盖菜单、输入和 T7RP。设置 `TH07_RETAIL_DAT` 为本机零售版 DAT 路径并追加 `--retail`，要求从 PBG4 解出八关 ECL，逐区段比对补丁、时间轴与显示效果参数。未设置路径时默认明确跳过零售数据部分。仅查菜单时使用 `test-purple-menu.mjs`。
- TH08 的 `node ports/th08/portable/check-th08-practice.mjs` 检查浏览器参数与打包接口。
- 在 Linux 上安装 Clang 和 SDL3 后，设置 `TH08_BOUND` 指向原生构建的 `bound` 目录，运行 `node ports/th08/portable/check-th08-purple.mjs`。也可以在命令后指定 `config replay ecl`，这三项可直接从源码运行。非系统安装的 SDL3 可以通过 `SDL3_INCLUDE_DIR` 和 `LIBRARY_PATH` 指定。
- TH16 的 Linux 原生构建启用 `BUILD_TESTING` 和 `TH16_THPRAC_SOURCE` 后，构建并运行 `th16-practice-selection`，覆盖四种季节和七个选关入口。

维护依赖时先推送子模块并确认可按提交号取得，再更新主仓指针。授权、提交顺序和适配依据见[替换手册](../../docs/adaptation/thprac.md)。沿用 [MIT 许可](../include/eagler/thprac/THPRAC-LICENSE.txt)。
