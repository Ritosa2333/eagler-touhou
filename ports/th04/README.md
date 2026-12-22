# th04-port

English | [简体中文](README_zh.md) | [Adaptation](ADAPTATION.md)

A port of *東方幻想郷 〜 Lotus Land Story* (TH04) for Windows and web browsers.

Choose **Practice** on the title screen to start at a specific difficulty and boss phase, or **Replay** to watch a recorded stage. Select **Language** on the first **Option** page for Japanese, English, Simplified Chinese or Traditional Chinese.

This guide describes the current source tree. Older release packages may lack some of these features.

## Run

Neither the repository nor the Windows package includes the original game data. You'll need these two files from your copy of TH04. Keep the original filenames.

- `東方幻想.郷`
- `幻想郷ED.DAT`

For a local web build, pass `--assets=/path/to/GENSO` to `node scripts/build-eagler.mjs` or put both files in the ignored `resources/` directory. With neither input the build produces only the runtime.

You can also include `MIKO.CFG` and `GENSOU.SCR` to import the original settings and high scores.

### Windows

If you're using a Windows x64 package from [Releases](https://github.com/the-hereafter/th04-port/releases), extract the whole ZIP to a writable directory. Put the game files in the included `GENSO` folder and run `th04-port.exe`. Leave both DLLs next to the executable.

You can also specify the game data directory at launch.

```powershell
.\th04-port.exe --assets "C:\path\to\GENSO"
```

### Browser

Select or drop the game files onto the game page, then start the game. Your browser stores the files and your progress locally. Return using the same browser profile and address, including the port number. Clearing site data also removes your saves. See the [browser guide](docs/web.md) for details.

## Practice and replays

### Practice a phase

1. Choose **Practice**. Use up/down to select a stage and left/right to change difficulty. Extra has a fixed difficulty; switching back restores your selection.
2. Start at the beginning of a stage or jump to a midboss or boss phase. Adjust lives, bombs, power and Dream before starting. Dream ranges from 0 to 7 and defaults to 0.
3. The boss gauge shows phase boundaries and a countdown. Press `Tab` for inputs, timing and HP details, including individual bars for Marisa’s orbs in stage 4 and Yuuka’s crosses in stage 6.

In Practice, **MISS counts hits**, even if a deathbomb saves the life. Stage 2 boss practice includes Kurumi’s opening shot before the dialogue.

### Record and play back

Press `Esc` during a story run to resume, restart, save a replay and quit, or quit without saving. Open **Replay** from the title screen or press `R`. Use left/right to switch columns and up/down to pick a recording. Confirm with `Z` or `Enter`, then choose a recorded stage.

**Continuing or enabling a live assist disables replay saving and export for the rest of the run.** Turn off assists and start a new run to record again. Viewing the `Tab` readout or opening the assist panel alone does not affect recording. Story replays reset Dream at each stage, like live play. Practice replays retain their preset.

## Display and sound

Press `Tab` in **Option** to switch pages. Menus, dialogue, endings and Music Room text use the selected language. The score panel retains its Japanese labels. See [localization notes](docs/localization.md) for runtime fonts and language settings.

| Display option | Default | Behavior |
|---|---|---|
| Focus point | On | Shows the player’s center while holding `Shift` |
| Hitboxes | Off | Show just the player’s hitbox or all collision overlays |
| Smoothing | On | Interpolates movement and background scrolling between ticks while keeping sprite edges sharp |
| Flashes | Reduced | Blends white flashes and scattered sparks at 50% opacity. Bomb portraits, shot impacts and invincibility cues retain their original appearance |
| Web aspect ratio | 16:10 | Fits the original 640×400 proportions to the window. Also supports 4:3, 16:9 and stretch to fill |

Adjust music and effects independently on the Sound page. The Music Room shares the same music source and has clickable `F4` and `F5` controls at the bottom.

### Optional Akyu soundtrack

Run `node scripts/stage-akyu.mjs "<TH04 web/bgm/akyu directory>" --desktop` with the Vol. 1 manifest and 22 numbered Opus files. This verifies and stages the recordings under `artifacts/runtime/akyu`. The optional `--desktop` flag uses FFmpeg to prepare `build/GENSO/akyu` for Windows. Keep that folder alongside the game archives.

FM26 and FM86 work without additional recordings. The repository does not include the Akyu tracks.

## Controls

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
| `Tab` during play | Toggle detailed stats and input display |
| `Backspace` / `F12` | Toggle the upper-left assist panel / open advanced settings |
| `F1` to `F7`, then `U` during play | Toggle invincibility, infinite lives, Dream lock, bomb lock, power lock, timer lock, auto-bomb and enemy invincibility, respectively |
| `F4` / `F5` in the Music Room | Preview or stop / switch source. Left and right also switch sources |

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

For a direct launch after building, put the two game files in `build/GENSO/` and run `python scripts/play-local.py` (or `run_web_local.bat` on Windows). This uses port 8045 and has separate browser saves from port 8044.

## Tests and comparisons

With NumPy installed, run `python -B -m unittest discover -s tools`. The [runtime regression checks](tools/README_trace.md#runtime-regression-checks) also need the original files and a reference recording.

- [Frame comparisons and results](tools/audit/README.md)
- [Recording the original](tools/README_recorder.md) and [side-by-side comparison](tools/README_side_by_side.md)
- [Code review notes](docs/rec98-audit-status.md) and [second review](docs/rec98-audit-round2.md)

## Credits and licensing

Touhou Project and the original *Lotus Land Story* belong to ZUN. This project is unaffiliated with the original author.

Thanks to the authors and contributors of ReC98 and eagler-touhou. The practice interface draws on [thprac](https://github.com/touhouworldcup/thprac). The port uses [ymfm](https://github.com/aaronsgiles/ymfm) for sound synthesis, [Dear ImGui](https://github.com/ocornut/imgui) for the practice menu and [SDL3](https://github.com/libsdl-org/SDL) on Windows.

See [LICENSE](LICENSE) for the project license, [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) for third-party credits and terms, and the [license for the shared eagler-touhou headers](third_party/eagler-common/LICENSE).
