"""B4。用受击掩码比较普通、多人、只换函数和同时修正调用处。"""

from pathlib import Path
from tempfile import TemporaryDirectory

from sample import ROOT, observe, read

normal = ROOT / "ports/th11/web/cpp/game"
multi = ROOT / "ports/th11-mp/web/cpp/game"


def methods(folder):
    s = read(folder / "GameBattle.cpp")
    col = s[s.index("i32 GameBattle::collision(Vec3") :].split("\n}", 1)[0] + "\n}"
    if folder == normal:
        cb = s[s.index("bool GameBattle::callback_collision(Vec3") :].split("\n}", 1)[0] + "\n}"
    else:
        cb = next(
            x.strip() for x in read(folder / "GameBattle.hpp").splitlines() if "bool callback_collision(" in x
        )
        cb = cb.replace("bool callback_collision", "bool GameBattle::callback_collision").replace(
            "override", ""
        )
    return col, cb


def stage(folder, key):
    cdir = multi if key == "mp" else normal
    col, cb = methods(normal if key == "solo" else multi)
    if key == "wire":
        col = col.replace("float length) {", "float length,LaserCollisionMode mode) {").replace(
            "angle,width,length)", "angle,width,length,mode)"
        )
        cb = cb.replace("angle,width,length)", "angle,width,length,LaserCollisionMode::EnemyArc)")
    s = (
        r"""
#include "PlayerCollision.hpp"
#include <cstdio>
#include <array>
namespace th11 {
struct Actor{
  struct{Vec2 hit_half{1,1};}state;
  struct{struct{Vec2 position;}state;}motion;
  PlayerCollision collision()const{PlayerCollision r;r.state=1;r.position=motion.state.position;return r;}
};
struct Pilot{Actor* player;bool alive()const{return true;}};
struct LaserWorld{Vec2 player;};
struct GameBattle:LaserWorld{
 Actor* player=nullptr;Pilot* pilots[2];int mp_graze_mask=0,mask=0;bool mp_enabled=true;
 struct{unsigned seat_count=2;}mp_options;
 bool mp_hit(unsigned seat,PlayerCollisionResult c){if(c.trigger_hit)mask|=1<<seat;return true;}
 int apply_collision(PlayerCollisionResult c){if(c.trigger_hit)mask=1;return int(c.kind);}
 bool callback_collision(Vec3,float,float,float);
 i32 collision(Vec3,float,float,float"""
        + (",LaserCollisionMode mode=LaserCollisionMode::Beam" if key == "wire" else "")
        + ");\n};\n"
        + col
        + "\n"
        + cb
        + r"""
}
int main(){
 using namespace th11;
 for(int swap : {0,1})for(int arc : {0,1}){
  int hits=0;
  Actor p[2];
  Pilot ps[2]={{&p[0]},{&p[1]}};
  GameBattle b;b.pilots[0]=ps;b.pilots[1]=ps+1;
  p[swap].motion.state.position={-4.f,0.f};p[1-swap].motion.state.position={9.f,0.f};
  for(int j=0;j<"""
    )
    s += (
        ("2" if key == "solo" else "1")
        + r""";j++){
   b.player=&p[j];b.mask=0;
   if(arc){if(!b.callback_collision({0,0,0},0,2,12))return 2;}
   else if(b.collision({0,0,0},0,2,12)<0)return 2;
   hits|=b.mask<<j;
  }
  std::printf("swap=%d arc=%d seat0=%d seat1=%d\n",swap,arc,hits&1,(hits>>1)&1);
 }
}
"""
    )

    args = ["-I", str(cdir), str(cdir / "PlayerCollision.cpp")]
    if key != "solo":
        args += ["-DTH11_MULTIPLAYER"]
    observe(folder, key, s, args)


if __name__ == "__main__":
    with TemporaryDirectory() as d:
        for key in ["solo", "mp", "fn", "wire"]:
            stage(Path(d), key)
