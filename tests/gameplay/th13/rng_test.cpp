#include "game/Rng.hpp"
#include "harness/test_framework.hpp"

TEST(rng_matches_msvc_rand_stream_after_seed_and_reseed) {
    th13::Rng rng(1);
    for (int value : {41, 18467, 6334, 26500, 19169, 15724})
        CHECK_EQ(rng.next(), value);
    rng.reseed(1);
    CHECK_EQ(rng.next(), 41);
}

int main() { return th13test::run_all("Rng"); }
