# SoEW Native — 東方封魔録 for Windows and the Web

Native Win32 reimplementation of *Touhou Project 2: the Story of Eastern
Wonderland* (TH02, 1997, PC-98), written from scratch in C++23 against the
reverse-engineering research of [ReC98](https://github.com/nmlgc/ReC98).

This is IxinorTyan's fork of [Hydrangea-Z/SoEW-native](https://github.com/Hydrangea-Z/SoEW-native).
It brings the same single-player program to the browser via WebAssembly.
See the [Web build guide](#web-build) for setup and music sources.

> **二次創作について / Unofficial fan project**
> 本プロジェクトは東方Projectの二次創作です。原作およびその素材の権利は
> ZUN / 上海アリス幻樂団に帰属します。本リポジトリに原作のゲームデータは含まれません。
>
> This is an unofficial fan work. Touhou Project and all of its content belong
> to ZUN / Team Shanghai Alice. **No game data is included in this repository** —
> you must own the original game and extract its assets yourself.

## Quick start (Windows x64)

Clone this repository or use **Code → Download ZIP**. The source does not include
original game data. You need your **own Japanese TH02 `.HDI` image**. You do not
need the English patch, a PC-98 emulator, or a SoundFont for the basic FM build.

1. Install [Git for Windows](https://git-scm.com/download/win),
   [Python 3.11 or later](https://www.python.org/downloads/windows/), and
   [MSYS2](https://www.msys2.org/). In the **MSYS2 UCRT64** terminal, install the toolchain:

   ```sh
   pacman -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-cmake mingw-w64-ucrt-x86_64-ninja
   ```

2. In **Windows PowerShell**, change to the extracted source directory and
   run the dependency setup (Git for Windows must be on `PATH`):

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./bootstrap.ps1
   ```

   Then, in **MSYS2 UCRT64**, change to the same source directory and build:

   ```sh
   cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
   cmake --build build
   ```

   Bootstrap fetches the pinned `th98port` checkout; CMake fetches pinned zlib
   if no compatible installation is available. Neither step downloads TH02 data.

3. In PowerShell, from the same source directory, replace the example path with
   the location of your image:

   ```powershell
   py -3 tools/prepare_content.py "D:/Games/TH02/japanese.hdi" build/content
   New-Item -ItemType File build/portable.ini
   .\build\SoEW.exe
   ```

   Use a new `build/content` directory: the extractor will not overwrite one.
   It reads the HDI without modifying it. `portable.ini` keeps saves and replays
   beside the EXE. If it already exists, skip the `New-Item` line.

## What works

* Stages 1–5 and Extra, with the original stage scripts, enemy dispatch and
  bullet patterns.
* Bosses: Rika, Meira, the five magic stones (including the North stone's
  defeat effect), Marisa, Mima (both forms), and Sigma.
* Practice (per-section and per-chapter), Replay recording/browsing/playback,
  Options, music room, high scores, endings.
* Japanese, English, Simplified Chinese and Traditional Chinese settings.
  The English Touhou Wiki translation covers Stages 1–5, Extra, and all
  six regular endings.
* Original-style menus: two-column Options with the original fonts and colours,
  left/right value editing.
* MIDI (TinySoundFont) or FM (98fmplayer through libth03) audio.

The TH02 opening uses the original title transition artwork and timing, with
a softer flash instead of the rapid page flicker. The title finishes fading
in before the menu labels appear. The Stage 3 opening explosion keeps its
shake and sound with a gentler light pulse. To play the
TH05 ZUN Soft fireworks first, import the opening from your own TH05 archive:

```powershell
py -3 tools/extract_zunsoft.py "D:/Games/TH05/kaiki1.dat" build/content
```

The extractor also accepts an original Japanese TH04 HDI or HDI.GZ; TH04
shares this opening animation with TH05. No logo assets are bundled. Without
them, startup plays the TH02 opening alone. Z, Enter, Space or Esc skips the
current opening; `--skip-opening` skips both.

Smooth Background is on by default. Its terrain filter reduces shimmer during
scrolling without filtering the player, bullets, or HUD. The stage palette
cycles, weather particles, and expanding rings remain animated with either
setting. Stage 4's sun alternates visible and hidden on the original game
pages, independently of display refresh. The first three bosses retain their
stage effects, Marisa has her color-cycling starfield, and the Extra boss's
rings remain visible between updates. Mima's palette transitions also
interpolate in smooth mode.
Her Stage 4 and Stage 5 entrances share the original contracting disc,
two rings, and fade; Meira, Marisa, and the Extra boss keep their flash cues.
Shot-hit sparks are half-transparent in either mode.

Hold either Shift key during play to move at half speed and show a small dot
centered vertically on Reimu's small-pellet hit window. It marks the center,
not the shape or size of the window. Shift does not change the hit windows.
As in the original game, a bullet that hits is
removed before drawing. The Hitboxes option shows the actual collision
windows for inspection. Shift is recorded in new replays and is not needed
for playback.

Practice uses the same shot selection screen as the main game. Choose Reimu's
shot type with Left/Right, then use Up/Down or click a stage in the popup.
Z or Enter confirms; X or Esc returns to the previous selection. The setup
popup shows the starting point, difficulty, stocks and seed together. Drag the
horizontal sliders to set power, lives, bombs, respawn bombs and dynamic rank.
Left/Right still adjusts the selected value; click its number or press Enter
on the row to type an exact value.

Drag the top of any practice panel to move it. F12 opens or closes the
translucent Practice Tools panel and pauses live play while open. It includes
the Backspace assists, a game-speed slider (Apply, confirming the slider, or
closing F12 commits the change without changing display refresh or music speed),
last-life protection for F2, X/Shift/Z restrictions,
forced focus, F6 phase timing, and a reaction test. During live play Shift+D/A/S
toggles X/Shift/Z restrictions respectively. In Practice, Retry on Miss also
enables Shift+F; both restart after 15 frames and skip the stage intro.
Practice uses the same language as the game. Choose one of the four languages
in F12 to update both immediately. F12 also works from the title menu and
offers shortcuts to the same hitbox and autofire settings as Options.

During live Story, Extra, or Practice play, Backspace opens the assist overlay. Click a row or use
F1–F7 / U: invincibility, infinite lives, lock dynamic rank, infinite bombs,
keep power on a miss, prevent boss timeouts, auto-bomb, and enemy invincibility.
Tab toggles extra game info, including a key display above HiScore during live
play and replay playback. The direction, Shift, Z and X indicators turn purple
for active inputs and white otherwise. Tools start off and stay set across retries.
A run that uses a battle assist cannot save a replay, submit a score, or record
a clear unlock, even if the assist is turned off later. Opening the overlay or
toggling extra info does not affect any of these. Replay playback is unchanged.

This is a reimplementation, not a binary patch. The gameplay is based on the
PC-98 code, but the port has not been verified frame for frame. The Windows
scheduler, RNG initialization, and some rendering and gameplay edge cases
still differ from the original.

## Credits

Dr. Hydrangea Z ([Hydrangea-Z](https://github.com/Hydrangea-Z)) authored the original
SoEW Native port. [IxinorTyan](https://github.com/IxinorTyan) maintains this fork and
the Web port.

Thanks to Christian Azinn for [th98port (libth03)](https://github.com/christianazinn/th98port),
which this port uses for asset decoding and FM playback. His TH02 Practice Patch
was the reference for the chapter start points. [ReC98](https://github.com/nmlgc/ReC98)
was the main reference for the original gameplay code.
[TH05 native-practice](https://github.com/Goan114/th05/tree/native-practice)
was the reference for the stage popup layout.

## Build and test notes

The supported setup is Windows 10/11 x64 with CMake 3.25 or later, Ninja,
and MinGW-w64 GCC with C++23 support (GCC 14 or later recommended).

`bootstrap.ps1` clones [libth03](https://github.com/christianazinn/th98port) at a
pinned commit into `external/th98port` and applies the local compatibility and
audio patches in `patches/`. The upstream checkout is not vendored here, but
its decoder and audio code is compiled into the runtime. See [NOTICE](NOTICE)
for the pinned revision and separate distribution terms. Pass
`-DTH98PORT_DIR=<path>` to use your own checkout.

Replay compression uses a static zlib archive (1.4 or newer). If CMake
cannot find one, it downloads, verifies and builds the pinned zlib 1.4 source
archive. No system zlib package or zlib DLL is required. To use an existing
static installation, pass `-DZLIB_ROOT=<prefix>`. To build from source offline,
verify the zlib 1.4 archive against the SHA-256 in `CMakeLists.txt`, extract it,
and pass `-DFETCHCONTENT_SOURCE_DIR_ZLIB=<source-dir>`.

Tests:

```bash
cmake -S . -B build-tests -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON
cmake --build build-tests
ctest --test-dir build-tests --output-on-failure
python -B tests/test_baseline.py
```

The default build produces only `SoEW.exe` and its build dependencies. Set
`-DSOEW_BUILD_DEV_TOOLS=ON` to build the optional probes and exporters.

Asset-dependent contracts are only registered when you pass
`-DSOEW_ASSETS=<dir>`; without it the pure-logic suites still run.

If the MinGW toolchain path contains spaces and the linker cannot find
`default-manifest.o`, copy that file from the toolchain's
`x86_64-w64-mingw32/lib/` directory to a directory whose path has no spaces,
then point both compilers at the copy:

```bash
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  "-DCMAKE_CXX_FLAGS=-BC:/path/to/manifest-dir/" \
  "-DCMAKE_C_FLAGS=-BC:/path/to/manifest-dir/"
```

## Optional inputs

- **MIDI:** supply GeneralUser GS **1.44**, not 1.471, as
  `build/content/GeneralUser-GS-SoftSynth-1.44.sf2`. The audited full bank's
  SHA-256 is `00725296486f652ba42bdbf2098254762ca80239353d04b55a27454fc8edb8a8`.
  FM does not need this file. The private Practice audio checkpoint catalog
  is not included or required; without it Practice uses exact seeking.
- **English story:** choose English under Options → Language. The PC-98 text
  records still drive dialogue events and timing. A locally staged English
  overlay (`tools/stage_locale.py`) takes precedence.
- **Chinese story:** run `uv run tools/import_wiki_story.py build/content` from
  this repository, using your own extracted Japanese game data. Then choose
  Simplified or Traditional Chinese under Options → Language. The command
  creates a local `chinese-story-v1.pack` for Stages 1–5, Extra, and all six
  endings. It does not change the source text or require the English overlay.
  Without a Chinese pack the story falls back to the original text.
- **Separate data directory:** pass `--assets "D:/path/to/content"`. Extracted
  data, personal scores, and recordings belong outside Git.

See [translation credits and revision links](LICENSES.md) for story and Music Room translations.

## Running

Put the assets next to the executable and create an empty marker file:

```
SoEW.exe
portable.ini        <- empty file
content/            <- the directory you built above
save/               <- created on first run
rep/                <- replays
```

`portable.ini` makes the game keep settings, scores and replays beside the EXE
instead of a per-user profile. Without it the game uses its default profile
location.

## Repository layout

```
src/             gameplay, renderers, Windows host and icon
tests/           regression suites
tools/           asset preparation and local packaging
tools/dev/       diagnostic probes and exporters
cmake/           private checkpoint fingerprints (not checkpoint data)
patches/         patches applied by bootstrap.ps1
CMakeLists.txt   build entry point
```

## Packaging a single-file build

`tools/build_standalone.py` appends a compressed asset archive to the
executable and prepends a launcher. This is meant for **private** builds:
a package built that way contains original game data and must not be published.

## License

This fork distributes SoEW Native project code under [GPL-3.0-only](LICENSE).
The [original MIT notice](LICENSE-MIT-ORIGINAL) remains with the upstream code.
[NOTICE](NOTICE) records the separate terms and provenance of third-party
dependencies. The project's license does not cover original game assets or
third-party translations.

## Disclaimer

Not affiliated with or endorsed by ZUN or Team Shanghai Alice. Distributed
without any warranty. If you are a rights holder and want something changed,
please open an issue.

## Web build

网页与 Win32 版运行同一个 SoEW Native 单人程序。从原版标题进入 Story 1–5 面、Extra、练习、录像、排行榜和音乐室。Canvas 显示原生画面，Web Audio 播放原生合成器输出，IndexedDB 保存该网址下的设置、成绩和录像。新发布包使用原版默认成绩表，不携带磁盘镜像的 `HUUHI.DAT`。按原版规则，三种机体分别不续关打出好结局后解锁 Extra。

### 本地运行

从 SoEW Native 根目录运行（Eagler 源码树内为 `ports/th02/native-solo`）。使用 Emscripten 4.0.15、CMake、Ninja 与 Node.js；先激活 Emscripten 环境，并用 `bootstrap.ps1` 准备 SoEW 的 th98port 依赖，或用 `-DTH98PORT_DIR=<目录>` 指向已准备好的 checkout。

```sh
emcmake cmake -S . -B build-web -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-web --target soew-full soew-web
node web/stage-content.mjs <解包资源目录> build-web
uv run tools/import_wiki_story.py build-web/content
# 设置 EAGLER_TEST_FONT 和 EAGLER_TEST_UNICODE_FONT 指向本地字体文件
node web/serve.mjs build-web 18323
```

打开 [本地游戏](http://127.0.0.1:18323/)，按 Z 或 Enter 操作原生菜单；首次按键或点击启用音频。标题界面的 F8 打开本机 `.rep` 文件。

Boss 面板用一根蓝色总血条标出各阶段，保留 HP、判定限制和独立目标等信息。右上角以秒计时：`~27` 表示估计还剩 27 秒，`27` 表示按游戏帧换算的准确倒计时，`--` 表示当前没有倒计时。

单人按 Tab 可查看本局中弹和灵击次数。无敌时中弹也计入，同一逻辑帧最多计一次；灵击按实际发动次数统计。

网页战斗画面跟随浏览器重绘。单人逻辑仍按 56.423 Hz 的 PC-98 节拍推进，同一次重绘最多处理三个到期的 PC-98 节拍；多人输入在独立时钟上推进确认帧。卷轴在相邻逻辑位置之间移动，关卡素材、滚动速度、出敌和背景特效的触发条件不变。

滚动地形保留细纹和砖缝的对比度，仅对逐行交替、容易闪动的纹理加强垂直滤波。网页战斗画面在非整数放大时，只在边缘一列或一行屏幕像素内混色；整数放大、战斗区以外的 HUD 和菜单保留最近邻采样。

练习参数中把「种子模式」设为固定，点「输入种子」整行，或选中后直接打数字。Enter 保存，可用 Ctrl+V 粘贴十进制种子（0–4294967295）。同一套练习参数使用同一固定种子重开。

网页在启动时加载 MS Gothic 与 Unifont 字体文件，运行时按 8/16×16 字格绘字。更改文字无需导出或生成字形表。受管理入口使用启动器提供的共享字体，普通版、联机和观战使用同一套绘字流程。

资源目录可用 `python tools/prepare_content.py <自己的日文 TH02 HDI> <新的资源目录>` 生成，也可以直接使用已有 Win32 版的 `content`。浏览器沿用原生版对 `locale/`、`zunsoft/` 和 MIDI SoundFont 的资源约定。固定字格（包括 F12 练习工具和退格辅助面板）直接使用运行时加载的字体。原盘内置的菜单及 HUD 美术保留原样。SoEW 源码许可证见 [LICENSE](LICENSE)；WASM 编入的外部代码来源见 [NOTICE](NOTICE)。字体、原作素材和录音分别适用其自身条款。

### 音乐室与音源

在 `stage-content.mjs` 之后准备本地音乐资源：

```sh
node web/stage-midi.mjs "<GeneralUser GS SoftSynth v1.44.sf2>" build-web
node web/stage-akyu.mjs "<旧 TH02 分支的 web/bgm>" build-web
uv run tools/import_wiki_music.py build-web/content
```

MIDI 使用原生版指定的 GeneralUser GS SoftSynth 1.44，可从 [th98port 采用的上游镜像](https://github.com/CoderLine/alphaSynth/tree/7514e992fb8bf9840067ad447a4932f885fe82e2/Samples/Data) 取得。导入时校验文件哈希和 15 首原盘 `.MMD` 的清单。幺乐团使用旧版的 Vol. 3 录音和循环点，随游戏换曲、暂停和恢复，音效仍走原生引擎。游戏设置的音乐行可选关闭、FM、MIDI 或幺乐团；音乐室 F5 切换同一个音源设置，F4 试听或停止。幺乐团的练习曲从录音开头播放。

OPTION 的「音乐音量」和「音效音量」各自保存，左右键每次调整 5%，0% 静音。FM、MIDI 和幺乐团按同一套音乐音量控制，使用各自的响度校准，切换音源时无需重新调音量。

曲名与曲评的译文见[来源与许可](LICENSES.md)。长曲评可用滚轮或 Page Up / Page Down 翻阅。

### 跨平台录像校验

保留 `?stage1` 作为逐帧诊断入口。用 Windows MinGW 构建录像探针，从同一份资源生成原生 Story `.rep` 与每帧状态摘要，再在 Chromium 中回放并逐帧对比。使用 `npm install --no-save --no-package-lock puppeteer-core` 安装测试依赖，或将 `SOEW_BROWSER_DEPS` 指向已有安装的 `package.json`。将 `SOEW_CHROME_PATH` 设为本机 Chromium 的可执行文件路径。

```sh
cmake -S . -B build-probe -G Ninja -DCMAKE_BUILD_TYPE=Release -DSOEW_BUILD_DEV_TOOLS=ON
cmake --build build-probe --target soew-replay-probe SoEW-Native-Prototype
node web/browser.test.mjs build-web build-probe/soew-replay-probe.exe build-probe/SoEW.exe
```
