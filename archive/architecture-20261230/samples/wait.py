"""P4。保留超时判断与停止赋值，省去之后的通知，不模拟线路。"""

from pathlib import Path
from tempfile import TemporaryDirectory

from sample import ROOT, observe, read


def check():
    s = "#include <cstdio>\n#include <array>\n#include <eagler/netplay/ConfirmedInputWatchdog.hpp>\n"
    for g in ["th06", "th07"]:
        f = ROOT / f"ports/{g}/src/netplay/{g.title()}LanStageProbe.cpp"
        src = read(f)

        def fn(name):
            p = src.index(name + "\n{")
            return src[p : src.index("\n}", p) + 2]

        s += (
            "\nnamespace "
            + g
            + " {\n"
            + r"""
std::uint32_t g_SimFrame=11, through=10, INVALID_FRAME=0xffffffffu;
std::uint64_t tick=0;
std::uint64_t SDL_GetTicks(){return tick;}
std::uint8_t g_PlayerCount=2,g_LocalPlayer=0;
struct {std::uint32_t ConfirmedThrough(std::uint8_t){return through;}} g_Core;
struct {bool ready=true;bool CanStart(){return ready;}} g_Session;
std::array<Netplay::ConfirmedInputWatchdog,3> g_RemoteInputWatchdogs{};
bool g_Done=false;
void ClearTransientModes(){}
"""
        )
        s += fn("bool RemoteInputsTimedOut()") + "\n"
        fail = fn("void Fail(const char *reason)")
        s += fail.split("#ifdef __EMSCRIPTEN__")[0] + "\n}\n"
        p = src.index("    if (RemoteInputsTimedOut())")
        s += "int apply(){\n" + src[p : src.index("\n    }", p) + 6] + "\n    return 0;\n}\n"
        s += (
            'void test(){const char *game="'
            + g
            + '";\n'
            + r"""
 for(int scenario:{0,1,2,3}){
    g_Done=false;g_RemoteInputWatchdogs={};g_Session.ready=scenario!=3;
    g_SimFrame=11;through=scenario==2?20:10;
    for(int ms:{0,14999,15000,15001}) {
      tick=1000+ms;
      if(scenario==1&&ms==14999)through=11;
      int rc=apply();
      std::printf("%s case=%d elapsed=%d confirmed=%u rc=%d done=%d\n",game,scenario,ms,through,rc,int(g_Done));
      if(g_Done)break;
    }
 }
}
}
"""
        )

    with TemporaryDirectory() as d:
        observe(Path(d), "wait", s + "\nint main(){th06::test();th07::test();}\n")


if __name__ == "__main__":
    check()
