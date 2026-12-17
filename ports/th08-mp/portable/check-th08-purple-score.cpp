#include "thprac_th08.cpp"
#include <cassert>
#include <cstring>
using namespace th08;
int main(){
 THPrac::Sdl::enabled=true;
 SpellRecord base{};std::strcpy(base.name,"old");base.game.attempts[0]=12;base.game.captures[0]=8;base.unknown=spell_history_checksum(base);
 SpellRecord original=base,kept=base;std::strcpy(original.name,"changed");std::strcpy(kept.name,"changed");
 encounter_spell(original,0,false,1);THPrac::TH08::DOSWNC=true;encounter_spell(kept,0,false,1);
 assert(original.game.attempts[0]==1&&original.game.captures[0]==0);
 assert(kept.game.attempts[0]==13&&kept.game.captures[0]==8);
 original=base;kept=base;std::strcpy(original.name,"changed");std::strcpy(kept.name,"changed");
 THPrac::TH08::DOSWNC=false;capture_spell(original,0,false,1,100);
 THPrac::TH08::DOSWNC=true;capture_spell(kept,0,false,1,100);
 assert(original.game.attempts[0]==0&&original.game.captures[0]==1);
 assert(kept.game.attempts[0]==12&&kept.game.captures[0]==9);
 assert(kept.unknown==spell_history_checksum(kept));
}
