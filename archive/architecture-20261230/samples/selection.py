"""D5、E3、E7。用正式标题场景观察 SDL 拖入的两份合成录像，止于世界接收字节前。"""

import argparse
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from sample import ROOT, observe, read

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("lib", type=Path, help="libth13_runtime.a")
args = parser.parse_args()
project = ROOT / "ports/th13"
sdl = Path(os.environ["SDL3_ROOT"]).resolve()
test = ROOT / "tests/th13/ui/title_replay_menu_test.cpp"
appfile = ROOT / "ports/th13/web/cpp/sdl/Application.cpp"
src = read(test)
src = src[: src.index("TEST(replay_menu_navigates")]
app = read(appfile)
imp = app[
    app.index("bool ApplicationState::import_replay_bytes(") : app.index(
        "bool ApplicationState::prepare_loading()"
    )
]
start = app[
    app.index("bool ApplicationState::start_replay(") : app.index(
        "bool ApplicationState::import_replay_bytes("
    )
]
assert "return true;" in imp and "pending_replay_file" in start
dispatch = app[
    app.index("if (pending_replay_file >= 0) {", app.index("if (next == i32(Destination::Run))")) :
]
dispatch = dispatch[: dispatch.index("if (replay_active) return begin_replay_stage")]
assert "begin_replay_run(slot.bytes.data()" in dispatch
start = start.replace("    if (title) transition_prayer = title->take_replay_prayer();", "")
src = src.replace("const u32 score = 24681357;", "const u32 score = (character ? 90002 : 90001);")
src = src.replace(
    "std::vector<u8> input(frames * 6, 0);",
    "std::vector<u8> input(frames * 6, 0); input[6*7] = character ? 8 : 4;",
)
a = src.index("    std::array<std::shared_ptr<ReplayFile>, 75> slots;")
b = src.index("\n", a)
symbols = (
    """    struct ReplayCatalogSlot {
        std::string name; std::vector<u8> bytes; std::shared_ptr<ReplayFile> decoded;
    };
    std::array<ReplayCatalogSlot,75> replay_slots{};
    TitleScene* title=nullptr;
    std::string replay_import_error_;
    int pending_replay_file=-1,pending_replay_stage_slot=-1,pending_destination=-1,replay_catalog_index=-1;
    enum class Destination { Run };
    bool begin_run_transition(){return true;}
    std::string refused;
    bool fail(std::string text){refused=text;return false;}
    ReplayFile readback;
    int actual_stage=-1;
    bool begin_replay_run(const u8* p, size_t n, u32 stage) {
        actual_stage=int(stage); return readback.decode(p,n) && stage<readback.stages.size();
    }
    bool begin_pending() {
"""
    + dispatch
    + """
      return false;
    }
"""
)
src = src[:a] + symbols + src[b:]
a = src.index("    i32 replay_count() const override")
b = src.index("    bool request_replay_file()", a)
src = (
    src[:a]
    + app[
        app.index("i32 ApplicationState::replay_count()") : app.index(
            "bool ApplicationState::request_replay_file()"
        )
    ].replace("ApplicationState::", "")
    + src[b:]
)
a = src.index("    bool start_replay(i32 file_index,")
b = src.index("\n};", a)
src = src[:a] + (start + imp).replace("ApplicationState::", "") + src[b:]
src += r"""
#include <algorithm>
#include <stdexcept>
static void need(bool ok, const char* what){if(!ok) throw std::runtime_error(what);}
TEST(selection) {
 for(int kind=0;kind<8;kind++){
  ReplayHarness h;
  h.host.title=h.scene.get();
  auto a=build_replay(0,1,8,0,kStamp,false,{{1,100},{2,200},{3,300},{4,400},{5,500},{6,600}});
  auto b=build_replay(1,1,8,0,kStamp+1,false,{{1,222}});
  auto load=[&](const std::vector<u8>& bytes){
    return h.host.import_replay_bytes(bytes.data(),bytes.size(),"th13_01.rpy");
  };
  need(load(a),"A import");
  ReplayFile A=decode_replay(a); ReplayFile B=decode_replay(b);
  need(A.stages.size()==6&&B.stages.size()==1,"fixture stages");
  need(A.stages.at(0).frame(7).state==4&&B.stages.at(0).frame(7).state==8,"fixture input");
  if(kind==1)need(load(b),"early B");
  h.reach_menu();h.enter_replay();
  h.frame(1);h.advance(32);
  h.host.texts.clear();h.frame();
  int visible=0;
  for(auto &text:h.host.texts) if(text.text.rfind("Stage ",0)==0&&text.text.find("---")==std::string::npos)visible++;
  need(visible==(kind==1?1:6),"visible rows");
  if(kind==4||kind==7){
    for(int i=0;i<5;i++) h.frame(0x20);
    need(h.scene->state.menu.cursor==5,"stage 6");
  }
  if(kind==2)need(load(b),"B after listing");
  h.frame(1);
  if(kind==3||kind==4)need(load(b),"B after confirmation");
  if(kind==5)need(!load({1,2,3,4}),"reject broken file");
  for(int i=0;i<34;++i){
   h.scene->controls({0,0,0,0});
   if(h.scheduler.update()<0) break;
   if(h.scheduler.draw()<0) break;
  }
  bool queued=h.host.pending_replay_file>=0;
  if(kind==6)need(load(b),"B after launch request");
  if(kind==7)h.host.replay_slots[0]=ReplayMenuHost::ReplayCatalogSlot{};
  bool ok=h.host.begin_pending();
  const auto& f=h.host.readback;
  int sample=ok?f.stages.at(h.host.actual_stage).frame(7).state:-1;
  std::printf("case=%d visible=%d queued=%d ok=%d stageIndex=%d frame7=%d scoreHeader=%d err=%s %s\n",kind,visible,(int)queued,(int)ok,h.host.actual_stage,sample,ok?f.score:-1,h.scene->error.c_str(),h.host.refused.c_str());
  if(kind==0||kind==5)need(ok&&sample==4,"original available");
  if(kind==1)need(ok&&sample==8,"early replace");
 }
}
int main(){return th13test::run_all("replacement at import, selection and handoff");}
"""

flags = [
    "-DNOMINMAX",
    "-DTH_NATIVE_PLATFORM=1",
    "-DWIN32_LEAN_AND_MEAN",
    "-fsigned-char",
    "-fno-char8_t",
    "-I" + str(project / "web/cpp"),
    "-I" + str(project / "web/cpp/game"),
    "-I" + str(ROOT / "tests/th13"),
    "-I" + str(ROOT / "tests/th13/ui"),
    str(args.lib.resolve(strict=True)),
    "-I" + str(sdl / "include"),
    "-L" + str(sdl / "lib"),
    "-lSDL3",
]
if os.name == "nt":
    flags.append("-Wl,--stack,8388608")
    os.environ["PATH"] = str(sdl / "bin") + os.pathsep + os.environ["PATH"]
with TemporaryDirectory() as d:
    raw = observe(Path(d), "selection", "#include <algorithm>\n" + src, flags)

mismatches = []
for line in raw.decode("utf-8", errors="replace").splitlines():
    if line.startswith("case="):
        fields = dict(part.split("=", 1) for part in line.split()[:6])
        if fields["visible"] == "6" and fields["frame7"] == "8":
            mismatches.append(fields["case"])
print("D5/E3/E7 显示 A 的六关却读到 B 的场景编号", ", ".join(mismatches) or "无")
