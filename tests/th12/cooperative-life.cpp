#include "game/GameSession.hpp"
#include "game/GameState.hpp"
#include "multiplayer/WorldState.hpp"
#include "../runtime/cooperative-life-cases.hpp"
#include <optional>

namespace {
using namespace th12;
namespace mp = th12::multiplayer;
using eagler::test::RequireLifeTransfer;

struct Fixture {
  void reset() {
    selectStage(1);
    mp::Options setup;
    setup.count = 3;
    setup.selections = {0, 3, 5};
    RequireLifeTransfer(mp::begin(setup), "Three-player start failed");
    itemManager.reset();
  }
  void place(unsigned seat, int lives, int offset, bool ghost) {
    auto& p = mp::pilots[seat];
    p.px = 128 * offset;
    p.py = 128 * 300;
    p.resources.lives = lives;
    p.ghost = ghost;
    p.playerState = ghost ? 3 : 1;
  }
  void step(unsigned mask) {
    // Collect earlier drops before this step's gestures. Stock observed on
    // the fifth press cannot come from collecting the new flight.
    tickItems(false);
    for (unsigned s = 0; s < 3; ++s)
      mp::pilots[s].input.held = (mask & (1u << s)) ? 8 : 0;
    mp::tickRules();
  }
  int lives(unsigned s) const { return mp::pilots[s].resources.lives; }
  bool ghost(unsigned s) const { return mp::pilots[s].ghost; }

  void beforeLastPress() {
    reset();
    place(0, 2, 0, false);
    place(1, 2, 17, false);
    place(2, 2, -80, false);
    for (int tap = 0; tap < 4; ++tap) { step(1); step(0); }
  }
};

void checkItemPool(Fixture& f) {
  f.beforeLastPress();
  for (size_t i = 0; i < itemManager.ordinaryCapacity; ++i)
    RequireLifeTransfer(itemManager.spawn(item_system::Kind::Point, {150, 200}) != nullptr,
                        "Could not fill ordinary item pool");
  f.step(1);
  RequireLifeTransfer(f.lives(0) == 2 && f.lives(1) == 2 && itemManager.poolMisses == 1,
                      "The fifth press charged for a failed allocation");
  itemManager.reset();
  f.step(0);
  f.step(1);
  RequireLifeTransfer(f.lives(0) == 2 && f.lives(1) == 2, "A failed attempt carried over the gesture");

  f.beforeLastPress();
  for (auto& p : mp::pilots) p.resources.rank = 0;
  f.step(1);
  for (const auto& p : mp::pilots)
    RequireLifeTransfer(p.resources.rank == 256, "A donated life must change shared rank on the same step");
  auto& flight = itemManager.entities[0];
  RequireLifeTransfer(flight.active() && flight.gift && flight.recipient == 1, "Missing life flight");
  f.place(1, 3, 17, true);
  f.step(0);
  RequireLifeTransfer(!flight.active() && f.lives(0) == 1 && f.lives(1) == 3 && f.lives(2) == 2,
                      "A departed recipient redirected an already settled award");
  for (const auto& p : mp::pilots)
    RequireLifeTransfer(p.resources.rank == 256, "Discarding a settled flight changed rank");

  f.reset();
  f.place(0, 2, 0, false);
  f.place(1, 2, 80, false);
  f.place(2, 2, -80, false);
  RequireLifeTransfer(itemManager.spawn(item_system::Kind::Life, {0, 300}) != nullptr, "Natural life spawn failed");
  f.step(0);
  RequireLifeTransfer(f.lives(0) == 3 && f.lives(1) == 3 && f.lives(2) == 3, "Natural life was not shared");
}
}

int main() {
  Fixture f;
  eagler::test::CheckLifeTransfers(f);
  std::optional<mp::WorldState> checkpoint;
  eagler::test::CheckCorrectedLifeTransfer(f, [&] { checkpoint.emplace(); }, [&] { checkpoint->restore(); });
  checkItemPool(f);
}
