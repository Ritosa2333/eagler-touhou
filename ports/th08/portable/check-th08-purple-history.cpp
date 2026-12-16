#include "thprac_th08.cpp"
#include <cassert>
int main(){
    auto& enabled=THPrac::g_adv_igi_options.disable_master_autoly;
    enabled=false;
    assert(THPrac::TH08::digits(3)==3);
    enabled=true;
    assert(THPrac::TH08::digits(3)==10);
    THPrac::TH08::DOSWNC=true;
    assert(THPrac::TH08::preserveHistory());
    THPrac::TH08::DOSWNC=false;
    assert(!THPrac::TH08::preserveHistory());
}
