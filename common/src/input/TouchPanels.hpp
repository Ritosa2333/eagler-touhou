#pragma once
#include <imgui.h>
#include <deque>
#include <string>

namespace eagler::touch {
// ImGui owns layout and slider interaction. The touch router gives this view
// one contact and never sends it to the game.
class TouchPanels {
public:
    bool help=false,settings=false;
    int section=1,locale=0,music=100,effects=100;
    bool touchEnabled=false,replay=false;
    std::string focus="hold-button";
    void (*changed)(int,int)=nullptr;
    void (*preview)(int,int)=nullptr;
    ImFont* labelFont=nullptr;
    ImVec2 anchorPosition{},anchorSize{44,44};
    bool Open() const {return help||settings;}
    void ToggleHelp();
    void ToggleSettings();
    void Close();
    void Cancel();
    void Pointer(int type,int id,float x,float y);
    void Scroll(float distance){if(help)scroll+=distance;}
    void FrameInput();
    void Draw(float width,float height);
private:
    struct Event {ImVec2 point;bool down;};
    std::deque<Event> events;
    int owner=0;
    bool down=false,dragging=false;
    ImVec2 origin{},position{};
    float scroll=0;
    bool editingVolume=false;
    int savedMusic=100,savedEffects=100;
    const char* Text(const char*) const;
    void Paragraph(const char*);
    void Heading(const char*,bool first=false);
    void Bullet(const char*,bool last=false);
    void Keys();
    void Label(const char*,float size=14);
    void Help();
    void Settings();
};
}
