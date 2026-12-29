#include "game/ResultRecord.hpp"
#include "harness/test_framework.hpp"
#include <cstring>
using namespace th13;
static u32 bits(float f) {
    u32 b;
    std::memcpy(&b, &f, 4);
    return b;
}
TEST(result_record) {
    CHECK(result_slowdown_percent(0, 0) == 0);
    CHECK(result_slowdown_percent(60, 60) == 0);
    CHECK(result_slowdown_percent(30, 60) == 50);
    CHECK(bits(result_slowdown_percent(1, 3)) == 0x42855555u);
    CHECK(bits(result_slowdown_percent(59, 60)) == 0x3fd55548u);
}

TEST(result_record_stage_for_clear_and_extra) {
    CHECK(result_record_stage(true, 0) == 8);
    CHECK(result_record_stage(true, 6) == 8);
    CHECK(result_record_stage(false, 4) == 4);
    CHECK(result_record_stage(false, 0) == 0);
    CHECK(result_record_stage(false, true, 7) == 9);
    CHECK(result_record_stage(false, false, 7) == 7);
    CHECK(result_record_stage(false, true, 3) == 3);
    CHECK(result_record_stage(true, false, 6) == 8);
}

int main() { return th13test::run_all("result_record"); }
