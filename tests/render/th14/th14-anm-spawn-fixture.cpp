#include <eagler/wasm/Export.hpp>
#include "game/AnmManager.hpp"
#include "game/AnmOpcodes.hpp"

using namespace th11;

namespace {
void append(AnmScript& script, u16 opcode, std::initializer_list<u32> args = {}) {
    const auto length = u16(sizeof(AnmInstruction) + args.size() * sizeof(u32));
    const AnmInstruction instruction{i16(anm_canonical_opcode(opcode)), length, 0, 0};
    const auto offset = script.bytes.size();
    script.bytes.resize(offset + length);
    auto* destination = script.bytes.data() + offset;
    std::memcpy(destination, &instruction, sizeof instruction);
    if (args.size()) std::memcpy(destination + sizeof instruction, args.begin(), args.size() * sizeof(u32));
}
}

extern "C" EAGLER_WASM_EXPORT("check_nested_spawn") int check_nested_spawn(u32 depth) {
    if (!depth || depth > 128) return 1;
    AnmManager manager;
    AnmResource resource;
    resource.scripts.resize(depth);
    for (u32 i = 0; i < depth; ++i) {
        auto& script = resource.scripts[i];
        if (i + 1 < depth) append(script, 505, {i + 1, 0x40000000, 0x40400000}); // Attached, offset (2, 3).
        append(script, 400, {0x40800000, 0, 0}); // Position after the child returns.
        append(script, 2);
    }
    if (!manager.prepare_resource(resource, 0)) return 2;
    const auto* vm = manager.create(resource, 0, 0, 0);
    if (manager.active_count() != depth || manager.depth() != 0) return 3;
    for (u32 i = 0; i < depth; ++i) {
        if (!vm || vm->script_index != i || vm->script_position.x != 4 || vm->instruction) return 4;
        if (i && (vm->child_position.x != 2 || vm->child_position.y != 3)) return 5;
        const auto* next = vm->child.next ? vm->child.next->value : nullptr;
        if (next && (next->parent != vm || next->id >= vm->id)) return 6;
        vm = next;
    }
    return vm ? 7 : 0;
}

#ifndef __wasm__
int main() {
    for (auto depth : {1u, 2u, 32u, 128u}) {
        if (int error = check_nested_spawn(depth)) return error;
    }
}
#endif
