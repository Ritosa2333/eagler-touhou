#include "Menus.hpp"
namespace {
th01::Solo solo;
}
extern "C" {
__attribute__((export_name("begin")))
void begin(unsigned initial) { solo={initial,0,-1}; }
__attribute__((export_name("buttons")))
unsigned buttons(unsigned local) { return local & ~solo.blocked; }
__attribute__((export_name("ready")))
int ready(double now) { return solo.Ready(now); }
__attribute__((export_name("sample")))
int sample(int menu, int phase, unsigned input, unsigned local, int opening, int scene, int waiting, double now) {
    return solo.Sample(menu,phase,input,local,opening,scene,waiting,now);
}
}
