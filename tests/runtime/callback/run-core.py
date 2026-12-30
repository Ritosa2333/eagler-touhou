#!/usr/bin/env python3
"""Run the TH06/07 callback games' core checks with a native compiler or WASM SAFE_HEAP."""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
COMMON = Path(os.environ.get("EAGLER_COMMON_ROOT", ROOT / "common")).resolve()
NET = COMMON / "core/netplay"
CORE = [NET / "NetplayCore.cpp", NET / "NetplayProtocol.cpp"]
JOURNAL = NET / "RollbackJournal.cpp"
INPUT = NET / "NetplayInput.cpp"
MULTIPLAYER = ["-DTH_ENABLE_MULTIPLAYER_GAMEPLAY", "-DTH_ENABLE_NETPLAY"]


def cases(game):
    """Use the same sources for selected checks and complete host verification."""
    tests = ROOT / "tests" / game
    shared = COMMON / "tests"
    result = {
        "bullet-live-prev": [tests / "bullet-live-prev-test.cpp"],
        "live-bullet-snapshot": [tests / "live-bullet-snapshot-test.cpp"],
        "coalesced-restore": [shared / "journal-coalesced-restore-test.cpp", JOURNAL],
        "copy-backends": [shared / "netplay-copy-backend-test.cpp", JOURNAL],
        "sparse-pool": [shared / "sparse-pool-test.cpp", JOURNAL],
        "confirmed-prefix": [shared / "netplay-confirmed-prefix-test.cpp", *CORE, JOURNAL],
        "netplay-delivery": [HERE / "netplay-delivery-test.cpp", *CORE],
        "netplay-core": [HERE / "netplay-core-test.cpp", *CORE, NET / "NetplaySession.cpp"],
        "rollback-journal": [shared / "rollback-journal-test.cpp", JOURNAL],
        "snapshot-policy": [shared / "snapshot-policy-test.cpp", JOURNAL],
    }
    if game == "th07":
        result.update({
            "dormant-bullet": [tests / "dormant-bullet-snapshot-test.cpp"],
            "partitioned-pool": [shared / "partitioned-pool-journal-test.cpp"],
            "rollback-replay-budget": [shared / "rollback-replay-budget-test.cpp"],
            "direct-touch-equivalence": [shared / "direct-touch-equivalence-test.cpp"],
            "compact-bullet-snapshot": [tests / "compact-bullet-snapshot-test.cpp"],
            "item-presentation": [tests / "item-presentation-test.cpp"],
            "stable-draw-order": [tests / "stable-draw-order-test.cpp"],
            "touch-pipeline": [shared / "direct-touch-pipeline-test.cpp", *CORE, INPUT, JOURNAL],
            "delay-prediction": [tests / "netplay-delay-prediction-test.cpp", *CORE],
            "frame-budget": [shared / "frame-budget-test.cpp"],
            "frame-advantage": [shared / "frame-advantage-window-test.cpp"],
        })
    return result


def native_cases(game):
    tests = ROOT / "tests" / game
    # LTO discards the unused device and rendering entry points. Replay tests
    # still compile the game's real Replay owner in both gameplay modes.
    replay = ["-flto", tests / "replay-input-test.cpp", "src/ReplayManager.cpp", "src/Rng.cpp"]
    effects = "src/netplay/NetplaySideEffects.cpp"
    if game == "th06":
        replay.extend(["src/Gui.cpp", "src/ZunTimer.cpp", "src/Chain.cpp",
                       "src/LocalizationStub.cpp", "src/PracticeRuntimeStub.cpp"])
        local = {
            "homing-target": [*MULTIPLAYER, "-flto", ROOT / "tests/gameplay/th06/homing-target.cpp", "src/Chain.cpp", "src/ZunTimer.cpp"],
            "gameplay-session": [tests / "gameplay-session-test.cpp", "src/multiplayer/GameplaySession.cpp"],
            "multiplayer-resources": [*MULTIPLAYER, tests / "multiplayer-resources-test.cpp", "src/MultiplayerResources.cpp"],
        }
    else:
        replay.extend(["-Ivendored/SDL_image/include", "src/pbg4/Lzss.cpp", "src/GameManager.cpp",
                       "src/Supervisor.cpp", "src/Chain.cpp"])
        local = {
            "lzss": [tests / "lzss-test.cpp", "src/pbg4/Lzss.cpp"],
            "missile": [*MULTIPLAYER, "-flto", tests / "missile-test.cpp", "src/Player.cpp", "src/Rng.cpp"],
            "texture": [*MULTIPLAYER, "-flto", "-Ivendored/SDL_image/include", "-Ivendored/SDL_ttf/include",
                        tests / "texture-test.cpp", "src/AnmManager.cpp", "src/AnmVm.cpp",
                        "src/TextHelper.cpp", "src/Localization.cpp"],
        }
    replay_mp = [*MULTIPLAYER, *replay, effects, INPUT]
    if game == "th07":
        replay_mp.append("src/MultiplayerResources.cpp")
    practice = ROOT / "tests/practice"
    portable = ["-Iportable/include", "-Iportable/generated"]
    if game == "th06":
        for name in ("random", "sections", "save", "tools", "wall"):
            units = [*portable, practice / game / f"check-purple-{name}.cpp"]
            if name == "sections":
                units.extend(["portable/src/session.cpp", "portable/src/ecl_patch.cpp"])
            local["purple-" + name] = units
    return {
        **local,
        "touch-ownership": ["-flto", ROOT / "tests/input/callback-touch-native.cpp", "src/ReplayExtension.cpp",
                            *(["-DTEST_TH06"] if game == "th06" else [])],
        "practice-session": [*portable, practice / "session_test.cpp", "portable/src/session.cpp"],
        "practice-transaction": [*portable, practice / "ecl_patch_test.cpp", "portable/src/ecl_patch.cpp"],
        "cooperative-rules": [
            "-flto", "-DTH_ENABLE_MULTIPLAYER_GAMEPLAY", HERE / "cooperative-rules-test.cpp",
            "src/ItemManager.cpp", "src/MultiplayerResources.cpp", "src/GameManager.cpp",
            "src/Chain.cpp", "src/Rng.cpp", "src/ReplayExtension.cpp",
            "src/multiplayer/GameplaySession.cpp", JOURNAL, INPUT,
            *(["-DTEST_TH06", "src/ZunTimer.cpp", "src/PracticeRuntimeStub.cpp"] if game == "th06" else [
                "-I", COMMON / "third_party/imgui", "-Ivendored/SDL_image/include",
                tests / "practice-stocks.cpp", "src/ReplayManager.cpp",
            ]),
        ],
        "eagx-round-trip": ["-flto", ROOT / "tests/replay/eagx-round-trip.cpp",
                            ROOT / "tests/replay/eagx-stdio.cpp", *(["-DTEST_TH06"] if game == "th06" else [])],
        "replay-ordinary": replay,
        "replay-local": ["-DTH_ENABLE_MULTIPLAYER_GAMEPLAY", *replay,
                         *(["src/MultiplayerResources.cpp"] if game == "th07" else [])],
        "replay-multiplayer": replay_mp,
        "replay-compatibility": [*MULTIPLAYER, "-flto", HERE / "replay-compatibility-test.cpp", "src/ReplayExtension.cpp"],
        "netplay-input": [*MULTIPLAYER, tests / "netplay-input-test.cpp", INPUT],
        "netplay-side-effects": [tests / "netplay-side-effects-test.cpp", effects],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=("th06", "th07"))
    parser.add_argument("--toolchain", choices=("native", "wasm", "both"), default="native",
                        help="wasm and both run the portable performance suite only")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--cases", nargs="+")
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args()
    port = ROOT / "ports" / args.game
    suite = cases(args.game)
    if args.toolchain == "native":
        suite.update(native_cases(args.game))
    names = list(suite)
    if args.list:
        print(json.dumps(names))
        return
    selected = args.cases or names
    if not set(selected) <= set(names):
        parser.error("unknown or unsupported cases: " + ", ".join(sorted(set(selected) - set(names))))
    report = {"status": "PASS", "tests": []}
    try:
        with tempfile.TemporaryDirectory(prefix=args.game + "-core-") as directory:
            for toolchain in (("native", "wasm") if args.toolchain == "both" else (args.toolchain,)):
                compiler = [os.environ.get("CXX", "c++")]
                env = os.environ.copy()
                if toolchain == "wasm":
                    sys.path.insert(0, str(ROOT / "tools/build"))
                    from emscripten_sdk import cpp_command
                    compiler, env = cpp_command(ROOT)
                for name in selected:
                    executable = Path(directory) / (name + (".cjs" if toolchain == "wasm" else ".exe"))
                    command = [*compiler, "-std=c++20", "-O2", "-UNDEBUG", "-Isrc",
                               "-I", COMMON / "include", "-I", ROOT / "tests" / args.game,
                               "-Ivendored/SDL/include", *suite[name], "-o", executable]
                    if toolchain == "wasm":
                        # Several complete input histories live on the test stack.
                        command += ["-sASSERTIONS=2", "-sSAFE_HEAP=1", "-sSTACK_SIZE=1048576",
                                    "-sALLOW_MEMORY_GROWTH=1", "-sENVIRONMENT=node"]
                    subprocess.run(command, cwd=port, env=env, check=True, timeout=120)
                    run = ["node", executable] if toolchain == "wasm" else [executable]
                    text = subprocess.check_output(run, cwd=directory if name == "eagx-round-trip" else port, text=True, timeout=90).strip()
                    report["tests"].append({"toolchain": toolchain, "name": name, "result": text})
                    print(f"{toolchain}/{name}: {text}", flush=True)
    except (subprocess.SubprocessError, OSError) as error:
        report.update(status="FAIL", error=str(error))
        print(error, file=sys.stderr)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
