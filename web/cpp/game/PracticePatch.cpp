#include "PracticePatch.hpp"

#include "EclResource.hpp"

#include <utility>

namespace th13 {
namespace {

class PracticeEditor {
public:
    explicit PracticeEditor(EclProgram& program) : program_(program) {}

    void file(unsigned index) {
        file_ = index;
        position_ = 0;
    }

    void seek(unsigned position) { position_ = position; }
    unsigned position() const { return position_; }
    bool valid() const { return valid_; }

    template <class T> PracticeEditor& operator<<(T value) {
        if (file_ >= program_.files.size()) {
            valid_ = false;
            return *this;
        }
        auto& bytes = program_.files[file_]->bytes;
        if (position_ > bytes.size() || sizeof(T) > bytes.size() - position_) {
            valid_ = false;
            return *this;
        }
        std::memcpy(bytes.data() + position_, &value, sizeof(T));
        position_ += sizeof(T);
        return *this;
    }

    template <class Position, class T> PracticeEditor& operator<<(std::pair<Position, T> item) {
        seek(item.first);
        return *this << item.second;
    }

private:
    EclProgram& program_;
    unsigned file_ = 0;
    unsigned position_ = 0;
    bool valid_ = true;
};

void jump(PracticeEditor& ecl, unsigned start, unsigned destination, int frame, int time = 0) {
    if (start)
        ecl.seek(start);
    else
        start = ecl.position();
    ecl << time << u16(12) << u16(24) << u16(0) << u8(0xff) << u8(2) << u32(0) << u32(destination - start) << frame;
}

#include "PracticePatch.gen.hpp"

}

bool patch_practice_section(EclProgram& program, PracticeTarget target, int difficulty) {
    PracticeEditor editor(program);
    patch_section(editor, target.section, target.phase, target.dialogue, difficulty);
    return editor.valid();
}

}
