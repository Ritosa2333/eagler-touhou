#include "Game/Coop/Coop.h"
#include "Game/Coop/Rollback.h"
#include <cassert>
#include <cstdio>
#include <vector>

#define EMSCRIPTEN_KEEPALIVE
// One historical tick exhausts each callback's wall-clock budget.
double emscripten_get_now()
{
    static double now = 0;
    return now += 10;
}

static std::vector<int> delivered;
namespace th5w {
namespace web {
void ReportError(const char *message) { std::fprintf(stderr, "%s\n", message); }
void PlaySound(int sound) { delivered.push_back(sound); }
void MusicTrack(const char *) { delivered.push_back(-1); }
void MusicAction(int action, double value) { delivered.push_back(-action - int(value)); }
}
namespace coop {
Session &Run() { static Session session; return session; }
}
struct CStage {
    unsigned state = 0;
    bool predictable = true;
    bool RollbackPredictable() const { return predictable; }
    void CaptureRollback(coop::CaptureSink &sink) { sink.Object(&state); }
} stage;
struct CGame {
    static CGame *s_pCurGame;
    int m_curSchemeID = 4;
    CStage *m_pCurScheme = &stage;
} game;
CGame *CGame::s_pCurGame = &game;
}

#include "portable/Netplay.cpp"

using namespace th5w;
using namespace th5w::coop;

extern "C" unsigned th05_coop_checksum() { return stage.state; }
extern "C" int th05_tick(int render)
{
    assert(!render);
    for (int i = 0; i < Run().count; ++i) {
        const auto &input = Run().input[i];
        stage.state = stage.state * 65537 + input.buttons + int(16 * input.x - 8 * input.y) + input.motionMode;
    }
    assert(QueueSound(int(stage.state & 65535)));
    assert(QueueMusic("stage"));
    assert(QueueMusicAction(2, 3));
    return 1;
}

static void start(int count, int limit = 8)
{
    stage = {};
    delivered.clear();
    Run().count = count;
    Run().local = 0;
    assert(th05_net_reset(0, limit));
    assert(th05_net_confirmed() == -1);
}

static void input(int seat, int frame)
{
    assert(th05_net_input(seat, frame, frame ? (seat + 1) * 32 : 0,
                          frame * .25f, -seat * .5f, (seat + frame) % 4));
}

static void play(int count, bool late)
{
    start(count);
    for (int frame = 0; frame < 6; ++frame) {
        for (int seat = 0; seat < count; ++seat)
            if (!late || seat != 1 || frame == 0) input(seat, frame);
        assert(th05_net_advance() == 1);
    }
    if (late) {
        assert(th05_net_confirmed() == 0 && delivered.size() == 3);
        for (int frame = 5; frame > 0; --frame) input(1, frame);
        for (unsigned next = 2; next < 6; ++next) {
            assert(!th05_net_advance());
            assert(th05_net_stat(5) == next && th05_net_stat(6) == 6);
            assert(delivered.size() == 3);
            assert(th05_net_confirmed() == 0);
        }
        assert(!th05_net_advance());
        assert(th05_net_stat(0) == 1 && th05_net_stat(1) == 5);
        assert(th05_net_stat(8) == 11);
    }
    input(1, 5);
    assert(!th05_net_advance());
    assert(th05_net_confirmed() == 5 && th05_net_stat(5) == 6 && th05_net_stat(6) == 6);
    assert(!th05_net_stat(4) && !th05_net_stat(7) && delivered.size() == 18);
}

static void correctTwice()
{
    start(3);
    for (int frame = 0; frame < 6; ++frame) {
        input(0, frame);
        if (!frame) { input(1, frame); input(2, frame); }
        assert(th05_net_advance() == 1);
    }
    input(1, 3);
    assert(!th05_net_advance() && th05_net_stat(5) == 4);
    // A second seat corrects an earlier prediction during the first replay.
    for (int frame = 1; frame < 6; ++frame) {
        input(1, frame);
        input(2, frame);
    }
    for (unsigned next = 2; next <= 6; ++next) {
        assert(!th05_net_advance());
        assert(th05_net_stat(5) == next && th05_net_stat(6) == 6);
        assert(th05_net_confirmed() == (next == 6 ? 5 : 0));
    }
    assert(th05_net_stat(0) == 2 && th05_net_stat(1) == 6);
}

int main()
{
    for (int count : {2, 3}) {
        play(count, false);
        const auto audio = delivered;
        const auto world = stage.state;
        play(count, true);
        assert(delivered == audio && stage.state == world);
        if (count == 3) {
            correctTwice();
            assert(delivered == audio && stage.state == world);
        }
        th05_net_close();
        assert(!th05_net_advance() && th05_net_confirmed() == -1);
    }
    for (int button : {0, 4096, 8192, 16384, 32768}) {
        start(2);
        stage.predictable = button != 0;
        assert(th05_net_input(0, 0, button, 0, 0, 0));
        assert(!th05_net_advance() && delivered.empty());
        input(1, 0);
        assert(th05_net_advance() == 1 && delivered.size() == 3);
    }
    // A ready packet is not a simulated frame. Flush exactly one tick of audio
    // per advance even when the relay delivers the whole input run at once.
    start(2);
    for (int frame = 0; frame < 6; ++frame) {
        input(0, frame);
        input(1, frame);
    }
    assert(th05_net_confirmed() == -1 && delivered.empty());
    for (int frame = 0; frame < 6; ++frame) {
        assert(th05_net_advance() == 1);
        assert(th05_net_confirmed() == frame);
        assert(delivered.size() == 3u * (frame + 1));
    }
    start(2, 0);
    input(0, 0);
    assert(!th05_net_advance());
    input(1, 0);
    assert(th05_net_advance() == 1);
}
