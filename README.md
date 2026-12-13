# th04-port

English | [简体中文](README_zh.md)

A port of *東方幻想郷 〜 Lotus Land Story* (TH04) for Windows and web browsers.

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

### Optional Akyu soundtrack

Run `node scripts/stage-akyu.mjs "<TH04 web/bgm/akyu directory>" --desktop` with the Vol. 1 manifest and 22 numbered Opus files. This verifies and stages the recordings under `artifacts/runtime/akyu`. The optional `--desktop` flag uses FFmpeg to prepare `build/GENSO/akyu` for Windows. Keep that folder alongside the game archives.

Music Room: F5 or left/right switches between FM26, FM86 and Akyu (when installed); F4 previews or stops the selected track. The source is shared with Option → Sound.

### Controls

| Key | Action |
|---|---|
| Arrow keys / Numpad | Move or navigate menus |
| `Z` / `J` / `Enter` / `Space` | Shoot or confirm |
| `X` / `K` | Bomb or backspace during high score entry |
| `Shift` | Move slowly |
| `Esc` | Pause or go back |
| Title menu: `Practice` / `Replay` | Choose with the arrows and confirm with `Z` or `Enter`. `R` also opens Replay. |
| `Tab` in Option | Switch between Main, Display and Sound |
| `F11` | Toggle fullscreen on Windows |
| `F12` / `Tab` | Advanced practice settings / Practice information |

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
