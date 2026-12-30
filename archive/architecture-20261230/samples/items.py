"""R3–R8。编译实际玩家、道具和回滚日志，所有反例仅修改临时输入。"""

import os
import runpy
from pathlib import Path
from tempfile import TemporaryDirectory

from sample import ROOT, observe, read

tests = ROOT / "tests/runtime/callback"
fixture = read(tests / "cooperative-rules-test.cpp").split("int main()")[0]
source = (
    fixture
    + r"""
void items_run() {
 World world;
 for(int scenario=0;scenario<7;++scenario){
    const int source=scenario==2?1:0, recipient=1-source;
    world.reset(3);
#ifndef TEST_TH06
    shooter.itemCollectRadius=6;
#endif
    world.place(source,2,-96,false);world.place(recipient,2,scenario==3?36:84,false);
    world.place(2,2,-94,true);
    SetPlayerPower(2,0);SetPlayerPower(source,128);SetPlayerPower(recipient,scenario==0?128:64);
    ZunVec3 where=position(g_Players[source]);
    auto &m=g_ItemManager;
    m.SpawnSingleItem(&where,ITEM_POWER_BIG,0);
    auto &it=m.items[0];
    std::printf("case=%d source=%d target=%d n=%d red=%d",scenario,source,recipient,items(),items(ITEM_POWER_BIG));
#ifndef TEST_TH06
    std::printf(" cherry=%d",items(ITEM_CHERRY));
#endif
    std::puts("");
    if(scenario==0)continue;
    int prev=0;
    for(int i=1;i<=54;++i){
      if(i==4&&scenario==4) world.place(recipient,2,132,false);
      if(i==4&&scenario==5) world.place(recipient,2,84,true);
      if(i==4&&scenario==6) SetPlayerPower(recipient,128);
      int before=GetPlayerPower(recipient);
      const auto x=position(it).x;
      world.step(0);
      int after=GetPlayerPower(recipient);
      if (i==1||i==2||i==4||i==5||i==54||items()==0||before!=after||prev!=it.state){
       std::printf("step=%02d x=%.1f->%.1f state=%d",i,x,position(it).x,int(it.state));
#ifndef TEST_TH06
       std::printf(" track=%d",int(it.autoCollect));
#endif
       std::printf(" power=%d->%d source=%d ghost=%d active=%d\n",before,after,int(GetPlayerPower(source)),int(GetPlayerPower(2)),int(it.isInUse));
      }
      prev=it.state;
      if(!items())break;
    }
 }
}

"""
)
save = fixture[
    fixture.index("    Netplay::RollbackJournal journal;") : fixture.index(
        "    eagler::test::CheckCorrectedLifeTransfer"
    )
].replace("        assert(!g_ItemManager.items[0].isInUse);", "")
rewind = (
    r"""
void replay_run() {
 World world;
 for(int rewind : {2,23}) { int scenario=1;
    const int source=scenario==2?1:0, recipient=1-source;
    world.reset(3);
#ifndef TEST_TH06
    shooter.itemCollectRadius=6;
#endif
    world.place(source,2,-96,false);world.place(recipient,2,scenario==3?36:84,false);
    world.place(2,2,-94,true);
    SetPlayerPower(2,0);SetPlayerPower(source,128);SetPlayerPower(recipient,scenario==0?128:64);
    ZunVec3 where=position(g_Players[source]);
    auto &m=g_ItemManager;
    m.SpawnSingleItem(&where,ITEM_POWER_BIG,0);
    auto &it=m.items[0];
    std::printf("case=%d source=%d target=%d n=%d red=%d",scenario,source,recipient,items(),items(ITEM_POWER_BIG));
#ifndef TEST_TH06
    std::printf(" cherry=%d",items(ITEM_CHERRY));
#endif
    std::puts("");
    if(scenario==0)continue;

"""
    + save
    + r"""
    for (int i=1;i<=rewind;++i)world.step(0);
    auto beforePower=GetPlayerPower(recipient);
    auto beforeItems=items();
    auto beforeX=position(it).x;
    assert(beforePower==(rewind==2?64:72));
    assert(beforeItems==(rewind==2?1:0));
    capture();
    for(int run=0;run<2;++run) {
      assert(GetPlayerPower(recipient)==beforePower && items()==beforeItems && position(it).x==beforeX);
      int lastChange=0, changes=0, prior=beforePower;
      for(int i=rewind+1;i<=44;++i) {
        world.step(0);
        int next=GetPlayerPower(recipient);
        if(next!=prior) {++changes; lastChange=i; prior=next;}
      }
      std::printf("at=%d pass=%d startX=%.1f power=%d->%d changes=%d last=%d live=%d source=%d ghost=%d\n", rewind,run,beforeX,int(beforePower),int(GetPlayerPower(recipient)),changes,lastChange,items(),int(GetPlayerPower(source)),int(GetPlayerPower(2)));
      assert(GetPlayerPower(recipient)==72 && items()==0 && GetPlayerPower(source)==128 && GetPlayerPower(2)==0);
      assert(changes==(rewind==2?1:0) && lastChange==(rewind==2?22:0));
      if(!run)restore();
    }
  }
}

int main(){items_run(); replay_run();}
"""
)


def sample(folder, game, label, extra=(), replace=None):
    args = runpy.run_path(str(tests / "run-core.py"))["native_cases"](game)["cooperative-rules"]
    flags = ["-Isrc", "-I", str(tests), "-I", str(ROOT / "tests" / game), *extra]
    if os.environ.get("SDL3_ROOT"):
        flags.extend(["-I", str(Path(os.environ["SDL3_ROOT"]) / "include")])
    for f in args:
        if "cooperative-rules-test.cpp" not in str(f):
            flags.append(replace if replace and str(f) == "src/ItemManager.cpp" else f)
    code = source + (rewind if label == "base" else "int main(){items_run();}")
    return observe(folder, game + "-" + label, code, flags, cwd=ROOT / "ports" / game)


def change(original, before, after):
    if original.count(before) != 1:
        raise ValueError(before)
    return original.replace(before, after)


def compare(folder):
    header = Path("eagler/gameplay/CooperativeRules.hpp")
    original = read(ROOT / "common/include" / header)
    (folder / header).parent.mkdir(parents=True)
    start = original.index("NearestPowerRecipient")
    (folder / header).write_text(
        original[:start]
        + change(
            original[start:], "if (!eligible(seat)) continue;", "if (seat == 1 || !eligible(seat)) continue;"
        ),
        encoding="utf-8",
    )
    for game in ["th06", "th07"]:
        sample(folder, game, "base")
        sample(folder, game, "exclude-second", ["-I", str(folder)])
    item = read(ROOT / "ports/th07/src/ItemManager.cpp")
    for label, before, after in [
        ("amount", "AddItemPlayerPower(targetPlayer, 8);", "AddItemPlayerPower(targetPlayer, 7);"),
        ("first-only", "if (!NearestPowerTarget(nullptr,true))", "if (GetPlayerPower(0) >= 128)"),
    ]:
        target = folder / "ItemManager.cpp"
        target.write_text(change(item, before, after), encoding="utf-8")
        sample(folder, "th07", label, replace=str(target))


if __name__ == "__main__":
    with TemporaryDirectory() as d:
        compare(Path(d))
