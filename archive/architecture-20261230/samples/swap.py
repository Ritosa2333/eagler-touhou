"""G8。只取真实交换和计数分支。SDL 返回两次成功、一次失败。"""

from pathlib import Path
from tempfile import TemporaryDirectory

from sample import ROOT, observe, read

parts = [
    """#include <cstdio>
struct { int presentations; } stats;
int window = 0, calls=0;
const char *failure=nullptr;
bool SDL_GL_SwapWindow(int){return ++calls<3;}
const char *SDL_GetError(){return "injected";}
"""
]
names = []
for name in ["th09", "th10", "th10-mp", "th13", "th13-mp"]:
    f = ROOT / ("ports/" + name + "/portable/sdl/Renderer.cpp")
    s = read(f)
    j = s.rindex("stats.presentations++")
    tail = s[s.rindex("#ifdef __EMSCRIPTEN__", 0, j) : j + len("stats.presentations++;")]
    assert "SDL_GL_SwapWindow" in tail and "return false" in tail
    parts.append(
        "bool "
        + name.replace("-", "_")
        + "(){"
        + ("{\n" if name == "th09" else "\n")
        + tail
        + "\nreturn true;\n}\n"
    )
    names.append(name)
parts.append("int main(){")
for name in names:
    parts.append(
        "  stats.presentations=0;calls=0;failure=nullptr; for (int i=1;i<=3;++i){bool ok="
        + name.replace("-", "_")
        + '(); std::printf("'
        + name
        + ' swap=%d ok=%d counted=%d error=%s\\n",i,int(ok),stats.presentations,failure?failure:"-");}'
    )
parts.append("}")

with TemporaryDirectory() as d:
    for flavor in ["web", "desktop"]:
        observe(Path(d), flavor, "\n".join(parts), ["-D__EMSCRIPTEN__"] if flavor == "web" else [])
