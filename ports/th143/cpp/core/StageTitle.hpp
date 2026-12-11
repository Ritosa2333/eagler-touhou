// 0042c690: Front activation creates the current sceneXX.anm directory slot
// on the World ANM list. The native owner retains no separate VM handle.
#pragma once
static void sceneTitleStart(bool firstTutorial){
 // Original flags400+800 suppress only the first tutorial's scene banner.
 // Animation timings/geometry remain in the unmodified th143.dat script.
 if(firstTutorial)return;
 // 00474710 layer23 -> coordinate mode2; 00431af0 adds the physical
 // viewport origin (640,32), then ANM resolution2 reduces it by half.
 create(14,stage_data::scene,640.f,32.f,1);
}
