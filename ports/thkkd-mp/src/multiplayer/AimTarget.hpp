// 联机自机目标的选择策略；敌人、弹幕与关卡段读取自机位置前统一查询。
#pragma once
#include <cstdint>
namespace kaikeidou::multiplayer {
enum class AimPolicy { Nearest, Average };
struct AimPoint {
    std::uint64_t x = 0, y = 0;
    bool valid = false;
};
// 一次替换的完整记录：被覆盖的原值、写入值，以及是否真的写过，
// 用于在原值被游戏逻辑改写时放弃恢复。
struct AimScopeState {
    std::uint64_t saved_x = 0, saved_y = 0, applied_x = 0, applied_y = 0;
    bool written = false;
};
// 只有五面关底缓慢跟随玩家的泡泡（行为75）使用全体存活玩家的平均位置；
// 其余自机相关弹幕一律取离发弹源最近的存活玩家。
inline AimPolicy aim_policy_for(std::uint32_t behavior) {
    return behavior == 75u ? AimPolicy::Average : AimPolicy::Nearest;
}
}
