#pragma once
#include <imgui.h>
#include <deque>

namespace eagler::touch {
// ImGui owns layout and slider interaction. The touch router gives this view
// one contact and never sends it to the game.
class TouchPanels {
public:
    bool settings=false,replay=false;
    bool timingAvailable=false,timingVisible=true;
    int locale=0,music=100,effects=100;
    void (*changed)(int,int)=nullptr;
    void (*preview)(int,int)=nullptr;
    ImFont* labelFont=nullptr;
    ImVec2 anchorPosition{},anchorSize{44,44};
    bool Open() const {return settings;}
    void ToggleSettings();
    void Close();
    void Cancel();
    void CancelFinger(int id){if(owner==id)Cancel();}
    void Pointer(int type,int id,float x,float y);
    void FrameInput();
    void Draw(float width,float height);
    const char* Text(const char*) const;
private:
    struct Event {ImVec2 point;bool down;};
    std::deque<Event> events;
    int owner=0;
    bool down=false;
    bool editingVolume=false;
    int savedMusic=100,savedEffects=100;
    void Settings();
};
}
