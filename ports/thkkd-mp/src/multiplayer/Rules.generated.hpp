#pragma once
#include <array>
// 由 rules.json 生成；修改规则后运行 scripts/generate-rules.mjs。
namespace kaikeidou::multiplayer::rules {
inline constexpr char Identity[]="dd3fd9eed547a1032b77216edbb0cbf7c8debeabc187b0cdee2e1d74a80d5fb3";
inline constexpr unsigned Version=1;
inline constexpr unsigned LogicHz=60;
inline constexpr unsigned PrecisionBits=24;
inline constexpr std::array<unsigned,2> Players{{2,3}};
inline constexpr unsigned Characters=3;
inline constexpr unsigned Weapons=3;
inline constexpr unsigned RollbackFrames=12;
inline constexpr unsigned LifeCap=8;
inline constexpr unsigned BombCap=8;
inline constexpr unsigned PowerCap=400;
inline constexpr unsigned PowerGift=100;
inline constexpr unsigned OxygenThreshold=64;
inline constexpr unsigned HydrogenThreshold=384;
inline constexpr std::array<unsigned,5> HydrogenRemainderByDifficulty{{160,128,96,64,96}};
inline constexpr unsigned DamageDenominator=12;
inline constexpr std::array<unsigned,3> DamageNumerators{{12,9,8}};
inline constexpr unsigned TransferTaps=5;
inline constexpr unsigned TransferWindow=24;
inline constexpr unsigned TransferRadius=20;
inline constexpr unsigned WipeWaitFrames=180;
inline constexpr unsigned DeathbombMultiplier=2;
inline constexpr unsigned RevivePower=200;
inline constexpr unsigned RescueInvulnerableFrames=280;
inline constexpr unsigned StageInvulnerableFrames=120;
inline constexpr unsigned GhostDirectionFrames=90;
inline constexpr bool ChallengeDefault=false;
}
