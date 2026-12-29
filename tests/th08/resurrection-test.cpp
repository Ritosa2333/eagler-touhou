#include "EclNative.hpp"
#include "Localization.hpp"
#include <cassert>
#include <cstring>
#include <string>

namespace th08 {
namespace Localization {
const char* translated;
const char* StringById(const char* key, const char* fallback) {
    assert(!std::strcmp(key, "th08 Spell Resurrection"));
    return translated ? translated : fallback;
}
}

bool execute_ecl_native_projectiles(EclVm&, i32, const EclInstruction&, EclNativeServices&) {
    std::abort();
}

struct Recorder final : EclNativeActions {
    std::string shown;
    bool spell_announcement(i32 portrait, const char* name, i32 style) override {
        assert(portrait == -1 && style == 1);
        shown = name;
        return true;
    }
    void screen(i32, i32, i32, i32, i32, i32) override { std::abort(); }
    bool spell_background(i32, const Vec3&) override { std::abort(); }
    void background_interrupt(i16) override { std::abort(); }
    void tint(u32) override { std::abort(); }
    void laser(const Vec2&, const Vec2&, const Vec3&, float, bool) override { std::abort(); }
    void item(const Vec3&, i32, i32) override { std::abort(); }
    bool bomb_active() override { std::abort(); }
};
}

int main() {
    using namespace th08;
    for (const char* translation : {static_cast<const char*>(nullptr), "translated resurrection"}) {
        Localization::translated = translation;
        Recorder recorder;
        EclNativeServices services;
        services.actions = &recorder;
        EclGlobals globals;
        globals.native_services = &services;
        globals.spell_flags = 17;
        EclVm vm;
        vm.environment = &globals;
        assert(execute_ecl_native(vm, 22, {}));
        assert(!vm.invalid && globals.spell_flags == 1024);
        if (translation) assert(recorder.shown == translation);
        else assert(recorder.shown == "\x81\x75\x83\x8a\x83\x55\x83\x8c\x83\x4e\x83\x56\x83\x87\x83\x93\x81\x76");
    }
}
