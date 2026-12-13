# th04-port

English | [简体中文](README_zh.md)

This is an unofficial port of the PC-98 game *東方幻想郷 〜 Lotus Land Story* (TH04) for Windows and web browsers.

The aim is to keep the game as close to the original as we can. We pay particular attention to whether the same inputs give the same results, down to the frame a bullet appears or a graze adds to the score. We also try to match the original graphics and sound.

We started with the TH05 port from [eagler-touhou](https://github.com/Ritosa2333/eagler-touhou). The two games have a lot in common, but [some details differ](docs/TH05_TO_TH04_DELTA.md). When we're unsure how something worked in TH04, we check the TH04 disassembly in [ReC98](https://github.com/nmlgc/ReC98) and run the original game in DOSBox-X.

Stages 1–6 and Extra are playable as Reimu or Marisa, each with shot types A and B. The port also lets you practice individual sections and save and watch replays.

## Run

Neither the repository nor the Windows package includes the original game data. You'll need these two files from your copy of TH04. Keep the original filenames.

- `東方幻想.郷`
- `幻想郷ED.DAT`

You can also include `MIKO.CFG` and `GENSOU.SCR` to import the original settings and high scores.

### Windows

If you're using a Windows x64 package from [Releases](https://github.com/the-hereafter/th04-port/releases), extract the whole ZIP to a writable directory. Put the game files in the included `GENSO` folder and run `th04-port.exe`. Leave both DLLs next to the executable.

You can also specify the game data directory at launch.

```powershell
.\th04-port.exe --assets "C:\path\to\GENSO"
```

### Browser

Select or drop the game files onto the game page, then start the game. Your browser stores the files and your progress locally. Return using the same browser profile and address, including the port number. Clearing site data also removes your saves. See the [browser guide](docs/web.md) for details.

### Controls

| Key | Action |
|---|---|
| Arrow keys / Numpad | Move or navigate menus |
| `Z` / `J` / `Enter` / `Space` | Shoot or confirm |
| `X` / `K` | Bomb or backspace during high score entry |
| `Shift` | Move slowly |
| `Esc` | Pause or go back |
| `P` / `R` on the title screen | Practice / Replays |
| `F11` | Toggle fullscreen on Windows |
| `F12` / `Tab` | Advanced practice settings / Practice information |

## Differences from the original

We give the original and the port the same starting conditions and inputs, then compare player position, bullets, scores, random number state and other values frame by frame. We compare the images separately.

In [one round of Windows tests](tools/audit/fix-results-r10.md), the values we tracked matched across 37 single-stage runs. Of those, 19 covered only the opening of a stage. Some visual differences remain. We haven't fully checked what carries over between stages or the ending sequences. The browser version shares the game logic, but it hasn't had the same level of frame-by-frame testing.

If you notice a difference, please [open an issue](https://github.com/the-hereafter/th04-port/issues). Include the build, platform, character, shot type, difficulty, stage and what you were doing when it happened. A screenshot or a `.rpy` replay helps. Please leave out the original game files.

## Build

Run the following commands from the repository root.

### Windows build

You'll need CMake 3.20 or later, Ninja, MinGW-w64 with C++17 support, Node.js and the SDL3 MinGW SDK. Replace the example path with your SDL3 installation directory.

```powershell
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DTH04_SDL3_ROOT="C:/path/to/SDL3/x86_64-w64-mingw32"
cmake --build build --target th04-port -j
```

Run `build/th04-port.exe`. If you use `run_th04_port.bat`, put the game files in `build/GENSO/`.

To make a Windows package, run `python scripts/package-windows.py` with Python 3.10 or later in a clean Git checkout. If you use an external SDL3 SDK, set the `TH04_SDL3_ROOT` environment variable first. The script writes the ZIP and its SHA-256 checksum to `dist/`.

### Browser build

You'll need Node.js, Python 3 and an activated Emscripten SDK.

```powershell
node scripts/build-eagler.mjs
python scripts/serve-web.py
```

Open [the local page](http://127.0.0.1:8044/).

## Tests and comparisons

With NumPy installed, run `python -B -m unittest discover -s tools`. The [runtime regression checks](tools/README_trace.md#runtime-regression-checks) also need the original files and a reference recording.

- [Frame comparisons and results](tools/audit/README.md)
- [Recording the original](tools/README_recorder.md) and [side-by-side comparison](tools/README_side_by_side.md)
- [Code review notes](docs/rec98-audit-status.md) and [second review](docs/rec98-audit-round2.md)

## Credits and licensing

Touhou Project and the original *Lotus Land Story* belong to ZUN. This project is unaffiliated with the original author.

Thanks to the authors and contributors of ReC98 and eagler-touhou. The practice interface draws on [thprac](https://github.com/touhouworldcup/thprac). The port uses [ymfm](https://github.com/aaronsgiles/ymfm) for sound synthesis, [Dear ImGui](https://github.com/ocornut/imgui) for the practice menu and [SDL3](https://github.com/libsdl-org/SDL) on Windows.

See [LICENSE](LICENSE) for the project license, [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) for third-party credits and terms, and the [license for the shared eagler-touhou headers](third_party/eagler-common/LICENSE).
