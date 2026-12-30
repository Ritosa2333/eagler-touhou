#include "TitleOptionsMenu.hpp"

namespace {
struct Audio final : th15::TitleOptionsServices {
    int calls = 0;
    bool sound(th15::i32) override { return true; }
    bool volume(th15::i32, th15::i32, th15::i32) override {
        ++calls;
        return true;
    }
};
}

int main() {
    using namespace th15;
    TitleState state;
    TitleAudioSettings settings;
    AnmEnvironment environment;
    AnmResource bank;
    bank.textures.resize(1);
    bank.textures.front().width = bank.textures.front().height = 1;
    bank.sprites.resize(59);
    AnmManager animations(environment.game_rng, environment);
    auto& registry = animations.registry;
    auto* root = registry.allocate();
    state.handles[1] = registry.submit(*root);
    // Only the two volume rows are needed, including their highlighted digits.
    for (int script = 31; script < 47; ++script) {
        auto* child = registry.allocate();
        child->source_script = script;
        child->resource = &bank;
        if (!registry.attach(*child, *root)) return 1;
    }
    Audio audio;
    TitleOptionsMenu menu(state, settings, animations, audio);
    state.change_screen(TitleScreen::Options);
    state.change_substate(2);
    state.menu.count = 5;
    const auto digit = [&](int script) { return registry.find_child_script(*root, script, 0)->visual.sprite; };
    if (!menu.update(64, 0) || settings.music_volume != 95 || digit(32) != 47) return 2;

    // A native overlay commit changes the settings without a menu key press.
    const int initial = audio.calls;
    settings.music_volume = 35;
    settings.sound_volume = 70;
    if (!menu.update(0, 0) || digit(32) != 41 || digit(33) != 43 ||
        digit(44) != 56 || digit(45) != 49 || audio.calls != initial + 1) return 3;
    if (!menu.update(0, 0) || audio.calls != initial + 1) return 4;

    state.change_substate(1);
    settings.sound_volume = 5;
    if (!menu.update(0, 0) || digit(41) != 43 || audio.calls != initial + 2) return 5;
}
