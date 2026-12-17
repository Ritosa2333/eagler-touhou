#include "thprac_th16.cpp"
#include <cassert>
#include <memory>

int main()
{
    namespace practice = THPrac::TH16;
    auto title = std::make_unique<th16::TitleScene>();
    th16::GameGlobals g{};
    for (int season = 0; season < 4; ++season) {
        for (int stage = 0; stage < 7; ++stage) {
            g.season = season;
            g.difficulty = g.last_difficulty = 2;
            title->cursor.count = 6;
            practice::thPracParam.stage = stage;
            practice::th16_prac_start(*title, g);
            assert(title->cursor.index == stage);
            assert(g.season == (stage == 6 ? 4 : season));
            assert(g.difficulty == (stage == 6 ? 4 : 2));
            practice::restoreSubSeason(g);
            assert(g.season == season && g.difficulty == 2);
            assert(practice::thSubSeasonB == -1);
        }
    }
}
