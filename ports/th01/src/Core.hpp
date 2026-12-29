#pragma once
#include "game.h"
#include <cstdint>
#include <filesystem>
#include <span>
#include <vector>

namespace th01 {
class Core {
    w2c_th01 game_{}, display_{};
    int revision_ = 0;
    std::filesystem::path scores_;
    std::span<std::uint8_t> Scores();
public:
    explicit Core(const std::filesystem::path& save, bool load);
    ~Core();
    Core(const Core&) = delete;
    Core& operator=(const Core&) = delete;
    void Start(unsigned players, unsigned balls, unsigned rank, bool compensation);
    void Stocks(int spares, int bombs);
    int Get(int field, int seat=0) { return int(w2c_th01_th_get(&game_,field,seat)); }
    int Select(int key) { return int(w2c_th01_th_menu_input(&game_,key)); }
    void Open(int menu, bool compensation) { w2c_th01_th_menu_open(&game_,menu,compensation); }
    void Overlay(bool value) { w2c_th01_th_set_pause_overlay(&game_,value); }
    void Continue() { w2c_th01_th_continue(&game_); }
    void Step(unsigned a, unsigned b, unsigned c) { w2c_th01_th_step(&game_,a,b,c); }
    void Reset();
    void Debug(unsigned edge, unsigned players);
    unsigned Checksum() { return w2c_th01_th_net_checksum(&game_); }
    unsigned Sound(unsigned index) { return w2c_th01_th_sound_event(&game_,index); }
    void Save();
    const std::uint32_t* Render(int seat=-1);
    std::vector<std::uint8_t> Capture();
    void Restore(std::span<const std::uint8_t> memory);
};
}
