#include "game/EclNative.hpp"
#include "game/Localization.hpp"
#include <cassert>
#include <cstring>
#include <string>

namespace th08 {
namespace Localization {
const char* translated = nullptr;
const char* StringById(const char* key, const char* fallback) {
    assert(std::strcmp(key, "th08 Spell Resurrection") == 0);
    return translated ? translated : fallback;
}
}

bool execute_ecl_native_projectiles(EclVm&, i32, const EclInstruction&, EclNativeServices&) {
    assert(false);
    return false;
}

struct Announcements final : EclNativeActions {
    std::string shown;
    bool accepted = true;
    bool spell_announcement(i32 portrait, const char* name, i32 style) override {
        assert(portrait == -1 && style == 1 && shown.empty());
        shown = name;
        return accepted;
    }
    void screen(i32, i32, i32, i32, i32, i32) override { assert(false); }
    bool spell_background(i32, const Vec3&) override { assert(false); return false; }
    void background_interrupt(i16) override { assert(false); }
    void tint(u32) override { assert(false); }
    void laser(const Vec2&, const Vec2&, const Vec3&, float, bool) override { assert(false); }
    void item(const Vec3&, i32, i32) override { assert(false); }
    bool bomb_active() override { assert(false); return false; }
};
}

int main() {
    using namespace th08;
    constexpr char original[] = "\x81\x75\x83\x8a\x83\x55\x83\x8c\x83\x4e\x83\x56\x83\x87\x83\x93\x81\x76";
    for (bool localized : {false, true}) for (bool accepted : {false, true}) {
        Localization::translated = localized ? "translated resurrection" : nullptr;
        Announcements actions;
        actions.accepted = accepted;
        EclNativeServices service;
        service.actions = &actions;
        EclGlobals globals;
        globals.native_services = &service;
        globals.spell_flags = 17 | 0x2000;
        EclVm vm;
        vm.environment = &globals;
        assert(execute_ecl_native(vm, 22, EclInstruction{}) == accepted);
        assert(vm.invalid == !accepted);
        assert(globals.spell_flags == (1024 | 0x2000));
        assert(actions.shown == (localized ? Localization::translated : original));
    }
}
