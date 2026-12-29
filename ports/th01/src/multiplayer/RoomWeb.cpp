#include "State.hpp"

extern "C" {
#define TH01_IMPORT(name) __attribute__((import_module("th01"), import_name(#name)))
TH01_IMPORT(th_get) int th_get(int,int);
TH01_IMPORT(th_menu_input) int th_menu_input(int);
TH01_IMPORT(th_menu_open) void th_menu_open(int,int);
TH01_IMPORT(th_set_pause_overlay) void th_set_pause_overlay(int);
TH01_IMPORT(th_continue) void th_continue();
TH01_IMPORT(th_step) void th_step(unsigned,unsigned,unsigned);
TH01_IMPORT(th_net_checksum) unsigned th_net_checksum();
TH01_IMPORT(reset) void reset();
TH01_IMPORT(debug) void debug(unsigned,unsigned);
}

namespace {
struct WebGame {
    int Get(int field) { return th_get(field,0); }
    int Select(int key) { return th_menu_input(key); }
    void Open(int menu, bool compensation) { th_menu_open(menu,compensation); }
    void Overlay(bool enabled) { th_set_pause_overlay(enabled); }
    void Continue() { th_continue(); }
    void Step(unsigned a, unsigned b, unsigned c) { th_step(a,b,c); }
    void Reset() { reset(); }
    void Debug(unsigned edge, unsigned players) { debug(edge,players); }
};
th01::RoomState room;
th01::Rules rules;
}

extern "C" {
__attribute__((export_name("configure")))
void configure(unsigned players, unsigned host, int compensation, int vote, int qa) {
    rules={players,host,bool(compensation),bool(vote),bool(qa)};
}
__attribute__((export_name("advance")))
int advance(unsigned a, unsigned b, unsigned c) {
    WebGame game;
    return room.Step(game,rules,{a,b,c});
}
__attribute__((export_name("checksum")))
unsigned checksum() { return room.Checksum(th_net_checksum(),rules.players); }

// Save only the mutable simulation row. Room identity and imports are
// immutable throughout correction and stay with the instance.
__attribute__((export_name("state")))
th01::RoomState* state() { return &room; }
__attribute__((export_name("size")))
unsigned size() { return sizeof(room); }
}
