# A self-contained room only needs the native edits computed by the Web
# adapter. Ordinary and local multiplayer builds never run this generator.
find_program(EAGLER_NODE_EXECUTABLE NAMES node node.exe REQUIRED)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    scripts/challenge.mjs web/launch-config.js web/solo-fat12.js web/netplay/sha256.js
    web/netplay/challenge.mjs web/netplay/native-pause-overlay.json
    web/managed-dim-body.mjs web/th04-coop.hdi.gz web/th04-coop-jp.hdi.gz
    web/disk.json web/disk-jp.json web/patch.json web/patch-jp.json
    ../../common/browser/pc98-boss-resistance.mjs
    ../../common/browser/pc98-challenge-hud-install.mjs
    ../../common/browser/pc98-challenge-counters.mjs
    ../../common/browser/pc98-challenge-stocks.mjs)
execute_process(COMMAND "${EAGLER_NODE_EXECUTABLE}" "${CMAKE_CURRENT_LIST_DIR}/challenge.mjs"
    OUTPUT_VARIABLE header COMMAND_ERROR_IS_FATAL ANY)
file(CONFIGURE OUTPUT "${CMAKE_CURRENT_BINARY_DIR}/ChallengeLayout.hpp" CONTENT "${header}")
target_include_directories(th04-mp PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
