"""G2。100 毫秒、同刻重调、再过一拍。仅测普通速度的计时分支。"""

from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from sample import ROOT, observe

run(
    [
        "node",
        "--input-type=module",
        "-e",
        """
import {FrameClock} from './ports/th05/web/clock.mjs';
import {advanceFrame} from './ports/thsss/THSSS.Browser/wwwroot/host/presentation/frame-step.mjs';
const clock=new FrameClock();
let time=100,acc=0;
for(const dt of [0,100,0,1000/60]){
 clock.add(time+=dt);
 let steps=0;
 while(clock.consume(1/56))steps++;
 const s=advanceFrame({acc,deltaMs:dt,unlocked:false});
 acc=s.acc;
 console.log({dt,th05:steps,thsss:s.steps});
}
""",
    ],
    cwd=ROOT,
    check=True,
)
with TemporaryDirectory() as d:
    for game, header, call in [
        ("th075", "ports/th075/portable/sdl/FrameCadence.hpp", "c.advance(dt)"),
        ("th14", "ports/th14/runtimes/th12/portable/sdl/FrameCadence.hpp", "c.advance_display(dt, true, 2)"),
    ]:
        code = """#include <cstdio>
#include <cmath>
#include <algorithm>
#include "HEADER"
int main() {
    touhou::sdl::FrameCadence c{};
    for (double dt : {0., .1, 0., 1./60.}) {
        const auto ticks = CALL;
        std::printf("dt=%.6f steps=%u\\n",dt,unsigned(ticks));
    }
}
""".replace("HEADER", header).replace("CALL", call)
        observe(Path(d), game, code, ["-I", str(ROOT)] + (["-DPORT_TITLE=14"] if game == "th14" else []))
