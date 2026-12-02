#pragma once

namespace th13 {

class EclProgram;

struct PracticeTarget {
    int section = 0;
    int phase = 0;
    bool dialogue = false;
};

bool patch_practice_section(EclProgram&, PracticeTarget, int difficulty);

}
