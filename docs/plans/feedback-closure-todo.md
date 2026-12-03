# TH13 feedback closure

This file records the current product feedback and its owning repair item. A
case is closed only after its named hypothesis has source/original evidence, a
minimal reproduction, a production-path fix, and browser-visible regression
evidence. Unit-test success alone is not closure.

## Feedback to repair-item mapping

Browser tests live in `web/tests/sdl/` and run against the production page.

| Case | Feedback | Owner | Status | Closure evidence |
|---|---|---|---|---|
| H01-1 | Reimu disappears after entering any main-menu item and returning | H01 | Closed | `menu-closure.test.mjs` enters Manual and Music Room, returns to the title and repeats, with audio output; native `title_start_retires_restore_logo_root_after_menu_return`, `title_option_entry_preserves_logo_and_version_bar` |
| H11 | Selecting Manual crashes the game | H11 | Closed | `menu-closure.test.mjs` opens the production Manual repeatedly without terminating the page |
| H12 | Music Room text is severely mojibaked | H12 | Closed | `music-room-text-identity.test.mjs` rasterizes the production catalog through the Japanese-text texture path |
| H08-1 | In-game effects are broadly missing (spirit absorption, Bomb, spirit-gauge gain, pause, Power gain) | H08 | Closed | `audio-events.test.mjs`: pause voice 14 at the frozen replay frame; stage-1 real replay spirit, big-power and spell matrix with PCM output |
| H03-1 | Loading screen's “少女祈祷中” is absent | H03 | Closed | The production WebGL startup canvas shows 少女祈祷中 at loading animation frame 90. The native loading-caption tests cover the original ASCII script 17, its spawn position, its RNG use, and retirement. |
| H03-2 | Each stage's opening title text is absent | H03 | Closed | The production WebGL canvas drew the original title artwork in stages 1–7 after each stage’s ECL opcode 554 created logo script 0. Native `hud_test.cpp` checks the original entry gates and unavailable-bank error. |
| H13 | In-game BGM title is absent at the lower right | H13 | Closed | Stage 1 displays 死霊の夜桜 at the opening and ゴーストリード after the Boss BGM switch. Browser audio observed the track switch and the WebGL canvas displayed the original script 2 texture. Native `hud_test.cpp` checks script 2 creation. |

## Replay verification

After the final gameplay change, single-player and multiplayer each played
five consecutive new public v1.00c replays for every difficulty and shot, for
100 complete replays per build with rendering disabled. The builds matched at
all stage boundaries and across 8,448,059 input frames in the simulation
comparison. The selection manifest SHA-256 is
`459d974dea2ad0d6cd41673c48ee7837ef76b9103c971161630c7563ea21ec7a`.

The original v1.00c executable verified two final scores whose replay headers
recorded different values. Hard Reimu `th13_ud003a.rpy` matched 17,818 final
stage frames, and Lunatic Marisa `th13_ud072b.rpy` matched 15,658 final stage
frames after playing from stage 1. Each frame matched the score, life stock and
gameplay RNG.
