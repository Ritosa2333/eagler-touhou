#include "Core.hpp"
#include <cstring>
#include <fstream>
#include <stdexcept>

namespace th01 {
namespace {
constexpr unsigned memorySize = 4194304;

void Store(std::uint8_t* memory, unsigned offset, unsigned value, int length=4) {
    for (int i=0; i<length; ++i) memory[offset+i] = std::uint8_t(value >> (8*i));
}
}

Core::Core(const std::filesystem::path& save, bool load) : scores_(save/"scores.dat") {
    wasm2c_th01_instantiate(&game_);
    wasm2c_th01_instantiate(&display_);
    try {
        if (w2c_th01_memory(&game_)->size!=memorySize) throw std::runtime_error("Unexpected TH01 memory layout");
        const auto bytes = Scores();
        if (load && std::filesystem::exists(scores_)) {
            if (std::filesystem::file_size(scores_)!=bytes.size()) throw std::runtime_error("Invalid TH01 score size");
            std::ifstream input(scores_,std::ios::binary);
            if (!input.read(reinterpret_cast<char*>(bytes.data()),bytes.size()) ||
                !w2c_th01_th_score_load(&game_,bytes.size())) throw std::runtime_error("Cannot load TH01 scores");
        }
        revision_=Get(110);
    } catch (...) {
        wasm2c_th01_free(&display_);
        wasm2c_th01_free(&game_);
        throw;
    }
}

Core::~Core() {
    wasm2c_th01_free(&display_);
    wasm2c_th01_free(&game_);
}

std::span<std::uint8_t> Core::Scores() {
    const auto at = w2c_th01_th_score_data(&game_), size = w2c_th01_th_score_size(&game_);
    if (at>=memorySize || size>memorySize-at) throw std::runtime_error("Invalid score table");
    return {w2c_th01_memory(&game_)->data+at,size};
}

void Core::Save() {
    if (Get(110)==revision_) return;
    const auto bytes = Scores();
    auto temporary=scores_;
    temporary += ".tmp";
    std::ofstream output(temporary,std::ios::binary | std::ios::trunc);
    output.exceptions(std::ios::badbit | std::ios::failbit);
    output.write(reinterpret_cast<const char*>(bytes.data()),bytes.size());
    output.close();
    std::filesystem::rename(temporary,scores_);
    revision_=Get(110);
}

void Core::Stocks(int spares, int bombs) {
    // web/netplay/runtime-core.js initializes the active bank and each
    // cooperative bank. The CMake digest pins this exact memory layout.
    auto* memory=w2c_th01_memory(&game_)->data;
    Store(memory,2537012,spares);
    Store(memory,2537000,bombs);
    Store(memory,2577512,spares);
    for (int i=0; i<Get(3); ++i) {
        Store(memory,2545592+i*52,spares);
        Store(memory,2545586+i*52,bombs,2);
    }
}

void Core::Start(unsigned players, unsigned balls, unsigned rank, bool compensation) {
    w2c_th01_th_init(&game_,players,balls,0x12345678,compensation);
    if (players>1) {
        w2c_th01_th_set_netplay_rules(&game_,1);
        Stocks(2,2);
    }
    w2c_th01_th_set_difficulty(&game_,rank);
    w2c_th01_th_start_stage_entrance(&game_);
}
void Core::Reset() { Start(2,2,1,false); }

void Core::Debug(unsigned edge, unsigned players) {
    if (edge&16384) w2c_th01_th_debug_invincible(&game_,!Get(43));
    constexpr unsigned hits[]{512,1024,8192};
    for (unsigned i=0; i<players; ++i) if (edge&hits[i]) w2c_th01_th_debug_hit(&game_,i,1);
    if (edge&2048) {
        if (Get(60)>=0) w2c_th01_th_stage_command(&game_,20,0,Get(61),0,0,0);
        else w2c_th01_th_stage_command(&game_,15,0,0,0,0,0);
    }
}

std::vector<std::uint8_t> Core::Capture() {
    const auto* memory=w2c_th01_memory(&game_)->data;
    return {memory,memory+memorySize};
}

void Core::Restore(std::span<const std::uint8_t> memory) {
    if (memory.size()!=memorySize) throw std::runtime_error("Invalid TH01 snapshot size");
    std::memcpy(w2c_th01_memory(&game_)->data,memory.data(),memorySize);
}

const std::uint32_t* Core::Render(int seat) {
    // Native drawing updates scratch storage. Keep those writes out of
    // the simulation, including when SDL recreates a lost texture.
    auto* dst = w2c_th01_memory(&display_)->data;
    const auto* src = w2c_th01_memory(&game_)->data;
    const auto offset = w2c_th01_th_pixels(&game_);
    constexpr auto size = 640u * 400 * 4;
    if (offset>memorySize-size) throw std::runtime_error("Invalid TH01 display buffer");
    if (w2c_th01_th_render_snapshot_info(&game_,0)==1 && w2c_th01_th_render_snapshot_info(&game_,1)==size) {
        std::memcpy(dst,src,offset);
        std::memcpy(dst+offset+size,src+offset+size,memorySize-offset-size);
    } else std::memcpy(dst,src,memorySize);
    if (seat<0) w2c_th01_th_render(&display_);
    else w2c_th01_th_render_for_slot(&display_,seat);
    return reinterpret_cast<const std::uint32_t*>(dst+offset);
}
}
