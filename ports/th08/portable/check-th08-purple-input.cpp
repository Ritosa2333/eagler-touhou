#include "thprac_th08.cpp"
#include <cassert>
int main(){
    auto& input=THPrac::g_input_opt;
    bool keys[256]{};
    keys['Z']=keys['X']=keys[THPrac::VK_LSHIFT]=keys[THPrac::VK_RSHIFT]=true;
    THPrac::GetKeyboardState_Changed(keys);
    assert(keys['Z']&&keys['X']&&keys[THPrac::VK_SHIFT]);
    input.disable_xkey=input.disable_zkey=input.disable_shiftkey=input.disable_Ckey_at_same_time=true;
    keys['C']=true;
    THPrac::GetKeyboardState_Changed(keys);
    assert(!keys['Z']&&!keys['X']&&!keys['C']&&!keys[THPrac::VK_SHIFT]);
    input.force_shiftkey=true;
    THPrac::GetKeyboardState_Changed(keys);
    assert(keys[THPrac::VK_SHIFT]);
}
