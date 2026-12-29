#pragma once

namespace soew {
// Z and X can be sampled more often than the PC-98 simulation runs. Preserve
// an edge until that tick has observed it. Menus consume key events directly.
struct VirtualInput {
    unsigned held = 0, actions = 0, action_frame = 0;

    template<class Key>
    bool sample(unsigned next, unsigned physical, int scene, unsigned frame, Key send) {
        constexpr unsigned keys[] = {38,40,37,39,'X','Z',160,27,13};
        constexpr unsigned sampled = 16 | 32;
        const unsigned pressed = next & ~held & sampled;
        const bool sampled_scene = scene == 1 || scene == 5;
        if (!sampled_scene || frame != action_frame) actions = 0;
        if (sampled_scene) {
            action_frame = frame;
            actions |= pressed;
            next |= actions;
        }
        const unsigned changed = (next ^ held) & ~physical;
        held = next;
        for (unsigned i = 0; i < 9; ++i) {
            const unsigned bit = 1u << i;
            if (changed & bit) send(keys[i], bool(next & bit));
        }
        return (next & changed) != 0;
    }
};
}
