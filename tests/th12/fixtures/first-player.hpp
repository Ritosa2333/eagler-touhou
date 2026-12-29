#pragma once
#include "game/GameState.hpp"

// The single-player world owns these fields directly. The same one-player
// inputs on the rollback core belong to its first seat.
#ifdef TH12_MULTIPLAYER
namespace th12 {
inline auto& bombs = multiplayer::pilots[0].resources.bombs;
inline auto& character = multiplayer::pilots[0].character;
inline auto& fireFrame = multiplayer::pilots[0].fireFrame;
inline auto& graze = multiplayer::pilots[0].graze;
inline auto& invuln = multiplayer::pilots[0].invuln;
inline auto& lives = multiplayer::pilots[0].resources.lives;
inline auto& playerBomb = multiplayer::pilots[0].playerBomb;
inline auto& playerDamageSources = multiplayer::pilots[0].playerDamageSources;
inline auto& playerFocused = multiplayer::pilots[0].playerFocused;
inline auto& playerInvulnerabilityTime = multiplayer::pilots[0].playerInvulnerabilityTime;
inline auto& playerMotion = multiplayer::pilots[0].playerMotion;
inline auto& playerPreviousStateTicks = multiplayer::pilots[0].playerPreviousStateTicks;
inline auto& playerState = multiplayer::pilots[0].playerState;
inline auto& playerStateTicks = multiplayer::pilots[0].playerStateTicks;
inline auto& playerStateTime = multiplayer::pilots[0].playerStateTime;
inline auto& playerTotalTime = multiplayer::pilots[0].playerTotalTime;
inline auto& power = multiplayer::pilots[0].resources.power;
inline auto& px = multiplayer::pilots[0].px;
inline auto& py = multiplayer::pilots[0].py;
inline auto& resources = multiplayer::pilots[0].resources;
inline auto& shot = multiplayer::pilots[0].shot;
inline auto& shotSchedule = multiplayer::pilots[0].shotSchedule;
}
#endif
