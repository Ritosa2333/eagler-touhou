#pragma once
#include "BombController.hpp"
#include "hooks.hpp"
#include <optional>

namespace th15::multiplayer_hooks {

CANCELLABLE(BombController::begin, context)
std::optional<bool> check_bomb(const BombContext& context) {
    if (context.session.challenge) return false;
    return std::nullopt;
}

CANCELLABLE(BombController::allowed, context)
std::optional<bool> can_bomb(const BombContext& context) noexcept {
    return check_bomb(context);
}

}
