#pragma once
#include "../OP/ScreenSupport.h"

namespace th5w {

class CMusicRoom : public CScheme {
    static constexpr int CommentLines = 20, CommentStride = 40;
    struct Polygon { int x, y16, vx, vy16, angle, turn; };
    C2DImage* m_background = nullptr;
    C2DImage* m_polygonBackground = nullptr;
    op::Palette m_palette{};
    std::array<Polygon, 16> m_polygons{};
    std::array<std::string, CommentLines> m_comment;
    int m_selection = 0, m_fade = 100, m_commentFadeStep = 8, m_pendingTrack = -1;
    bool m_quit = false, m_playFailed = false, m_exitFadeRequested = false;
    unsigned short m_lastKey = 0;
    bool m_lastF4=false, m_lastF5=false, m_preview=false;

    static unsigned Random();
    void ResetPolygon(Polygon& polygon, bool initial);
    void Input(unsigned short held);
    void LoadComment(int track);
    void StartTrackSwitch(int track);
    void Play(int track);
    void DrawPolygons();

public:
    ~CMusicRoom() override;
    static void BeginOP();
    static bool Available();
    bool Initialize();
    int Step() override;
    void Draw() override;
};

}
