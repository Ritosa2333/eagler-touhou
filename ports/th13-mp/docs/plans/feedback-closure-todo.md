# TH13 feedback closure

This file records the current product feedback and its owning repair item. A
case is closed only after its named hypothesis has source/original evidence, a
minimal reproduction, a production-path fix, and browser-visible regression
evidence. Unit-test success alone is not closure.

## Feedback to repair-item mapping

| Case | Feedback | Owner | Status | Closure evidence |
|---|---|---|---|---|
| H03-1 | Loading screen's “少女祈祷中” is absent | H03 | Closed | The multiplayer WebGL startup canvas shows the original prayer caption at loading animation frame 90. Live relay and WebRTC rooms resume rendering after a Miss restart. |
| H03-2 | Each stage's opening title text is absent | H03 | Closed | The multiplayer WebGL canvas drew the original title artwork in stages 1–7 after ECL opcode 554 created logo script 0. |
| H01-1 | Reimu disappears after entering any main-menu item and returning | H01 | Closed | The shared title animation lifecycle and menu return are covered by the single-player closure evidence. |
| H08-1 | In-game effects are broadly missing, including spirit absorption, Bomb, spirit-gauge gain, pause, and Power gain | H08 | Closed | The shared event timing, resource selection and PCM output are covered by the single-player closure evidence. |
| H11 | Selecting Manual crashes the game | H11 | Closed | The shared Manual viewer and repeated menu return are covered by the single-player closure evidence. |
| H12 | Music Room text is severely mojibaked | H12 | Closed | The shared Music Room text rendering is covered by the single-player closure evidence. |
| H13 | In-game BGM title is absent at the lower right, including stage opening and Boss BGM switches | H13 | Closed | The multiplayer WebGL runtime displays the original Stage 1 BGM title texture and the Boss BGM title after the track switch. |

The [single-player closure record](../../../th13/docs/plans/feedback-closure-todo.md)
covers the shared engine and the original v1.00c reference. The multiplayer
validation also covered paired replay simulation, two-seat relay and WebRTC
play, repeated Miss restart, and a spectator entering, seeking and returning
to the live timeline.
