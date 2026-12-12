#!/usr/bin/env python3
"""Guard the TH06/TH07 shared netplay authority convergence slices."""

from __future__ import annotations

from pathlib import Path
COMMON = Path(__file__).resolve().parents[1]
PORTS = COMMON.parent / "ports"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def check_consumer(name: str, source_var: str, magic: str, transport_tag: str) -> None:
    root = PORTS / name
    cmake = read(root / "CMakeLists.txt")
    require(not (root / "third_party/eagler-common").exists(), f"{name}: duplicate common checkout")
    require(
        "include(\"${EAGLER_COMMON_ROOT}/cmake/EaglerCommon.cmake\")" in cmake,
        f"{name}: common CMake component is not loaded",
    )
    require(
        "eagler_common_link_netplay_base(${TH_EXEC_NAME})" in cmake,
        f"{name}: common netplay target is not linked",
    )
    require(
        "eagler_common_link_browser_peer_transport(${TH_EXEC_NAME})" in cmake,
        f"{name}: common browser peer transport target is not linked",
    )
    require(
        "eagler_common_link_netplay_input(${TH_EXEC_NAME})" in cmake,
        f"{name}: common netplay input target is not linked",
    )
    require(
        f"eagler_common_append_netplay_base_sources({source_var})" not in cmake
        and "eagler_common_add_include_path(${TH_EXEC_NAME})" not in cmake,
        f"{name}: legacy source/include wiring remains",
    )
    config = read(root / "src/netplay/NetplayProtocolConfig.hpp")
    require(
        f"MagicGame = '{magic}'" in config,
        f"{name}: protocol capability seam changed unexpectedly",
    )
    transport_config = read(root / "src/netplay/NetplayTransportConfig.hpp")
    require(
        f'Tag[] = "{transport_tag}"' in transport_config,
        f"{name}: browser transport tag seam changed unexpectedly",
    )
    input_config = read(root / "src/netplay/NetplayInputConfig.hpp")
    require(
        "CommitGameInputs" in input_config
        and "Netplay::MAX_PLAYERS" in input_config
        and "g_LastFrameGameInputs" in input_config
        and "g_CurFrameGameInputs" in input_config,
        f"{name}: NetplayInput title-owned lane adapter is incomplete",
    )
    title = "Th06" if name.startswith("th06") else "Th07"
    driver = read(root / "src/netplay" / f"{title}LanStageProbe.cpp")
    for header in (
        "InputRepairBudget",
        "ConfirmedInputWatchdog",
        "FrameAdvantageWindow",
        "FramePacingPolicy",
    ):
        require(
            f"#include <eagler/netplay/{header}.hpp>" in driver,
            f"{name}: production netplay driver does not consume common {header} directly",
        )
    require(
        "std::uint32_t ConfirmedThroughAllRemotes()" not in driver
        and "g_Core.ConfirmedThroughAllRemotes()" in driver,
        f"{name}: confirmed-remote frontier authority leaked back into the title driver",
    )
    game_window = read(root / "src/GameWindow.cpp")
    require(
        "#include <eagler/netplay/FrameBudget.hpp>" in game_window
        and "FrameBudget::CanStartTick" in game_window,
        f"{name}: browser catch-up budget does not consume common FrameBudget directly",
    )
    require(
        not (root / "tests/rtc-input-impairment.cjs").exists()
        and not (root / "tests/rtc-input-impairment-test.cjs").exists(),
        f"{name}: RTC impairment testkit was copied back into the title repository",
    )
    require(
        (COMMON / "testkit/rtc-input-impairment.cjs").is_file(),
        f"{name}: common does not provide the shared RTC impairment testkit",
    )
    retired_paths = (
        "src/netplay/BrowserPeerTransport.hpp",
        "src/netplay/BrowserPeerTransport.cpp",
        "src/netplay/ConfirmedInputWatchdog.hpp",
        "src/netplay/DirectTouchEquivalence.hpp",
        "src/netplay/FrameAdvantageWindow.hpp",
        "src/netplay/FrameBudget.hpp",
        "src/netplay/FramePacingPolicy.hpp",
        "src/netplay/InputRepairBudget.hpp",
        "src/netplay/NetplayCore.hpp",
        "src/netplay/NetplayCore.cpp",
        "src/netplay/NetplayInput.hpp",
        "src/netplay/NetplayInput.cpp",
        "src/netplay/NetplayProtocol.hpp",
        "src/netplay/NetplayProtocol.cpp",
        "src/netplay/NetplaySession.hpp",
        "src/netplay/NetplaySession.cpp",
        "src/netplay/PartitionedPoolJournal.hpp",
        "src/netplay/RollbackJournal.hpp",
        "src/netplay/RollbackJournal.cpp",
        "src/netplay/SnapshotPolicy.hpp",
        "src/netplay/SparsePoolCapture.hpp",
        "src/netplay/WebSocketTransport.hpp",
        "src/netplay/WebSocketTransport.cpp",
    )
    for relative in retired_paths:
        require(
            not (root / relative).exists(),
            f"{name}: retired common-authority shim returned: {relative}",
        )
        require(
            relative not in cmake,
            f"{name}: CMake still references retired common authority: {relative}",
        )

    retired_headers = (
        "BrowserPeerTransport",
        "ConfirmedInputWatchdog",
        "DirectTouchEquivalence",
        "FrameAdvantageWindow",
        "FrameBudget",
        "FramePacingPolicy",
        "InputRepairBudget",
        "NetplayCore",
        "NetplayInput",
        "NetplayProtocol",
        "NetplaySession",
        "PartitionedPoolJournal",
        "RollbackJournal",
        "SnapshotPolicy",
        "SparsePoolCapture",
        "WebSocketTransport",
    )
    for tree in (root / "src", root / "tests"):
        for path in tree.rglob("*"):
            if path.suffix not in (".cpp", ".hpp"):
                continue
            source = read(path)
            for stem in retired_headers:
                require(
                    f'#include "netplay/{stem}.hpp"' not in source
                    and f'#include "{stem}.hpp"' not in source,
                    f"{name}: {path.relative_to(root)} uses retired local include for {stem}",
                )


def main() -> None:
    for relative in (
        "CMakeLists.txt",
        "include/eagler/netplay/NetplayProtocol.hpp",
        "core/netplay/NetplayProtocol.cpp",
        "include/eagler/netplay/NetplayCore.hpp",
        "core/netplay/NetplayCore.cpp",
        "include/eagler/netplay/NetplaySession.hpp",
        "core/netplay/NetplaySession.cpp",
        "include/eagler/netplay/WebSocketTransport.hpp",
        "transport/websocket/WebSocketTransport.cpp",
        "include/eagler/netplay/BrowserPeerTransport.hpp",
        "platform/web/netplay/BrowserPeerTransport.cpp",
        "include/eagler/netplay/ConfirmedInputWatchdog.hpp",
        "include/eagler/netplay/DirectTouchEquivalence.hpp",
        "include/eagler/netplay/FrameAdvantageWindow.hpp",
        "include/eagler/netplay/FrameBudget.hpp",
        "include/eagler/netplay/FramePacingPolicy.hpp",
        "include/eagler/netplay/InputRepairBudget.hpp",
        "include/eagler/netplay/NetplayInput.hpp",
        "core/netplay/NetplayInput.cpp",
        "testkit/rtc-input-impairment.cjs",
        "cmake/EaglerCommon.cmake",
    ):
        require((COMMON / relative).is_file(), f"missing common file: {relative}")

    common_cmake = read(COMMON / "CMakeLists.txt")
    require(
        "add_library(eagler::netplay_base ALIAS eagler_common_netplay_base)" in common_cmake,
        "common netplay component target is missing",
    )
    require(
        "eagler_netplay_library(browser_peer_transport platform/web/netplay/BrowserPeerTransport.cpp)" in common_cmake,
        "common browser peer transport component target is missing",
    )
    require(
        "add_library(eagler::netplay_input ALIAS eagler_common_netplay_input)" in common_cmake,
        "common netplay input component target is missing",
    )

    check_consumer("th06", "TH06_SOURCES", "6", "th06")
    check_consumer("th07", "SOURCES", "7", "th07")
    print("eagler-common consumer contract: PASS (TH06/TH07 shared netplay authority)")


if __name__ == "__main__":
    main()
