#include <cassert>
#include <initializer_list>

int main() {
  for (unsigned hz : {60u, 75u, 90u, 120u, 144u, 165u, 240u}) {
    PracticeCadence clock;
    unsigned ticks = 0;
    for (unsigned i = 0; i < hz * 10; ++i) ticks += clock.advance(1. / hz);
    assert(ticks == 600);
  }
  for (int fps : {1, 5, 9, 10, 15, 75, 120, 240, 6000}) {
    eagler::thprac::PracticeSpeed speed;
    if (fps < 60) speed.fps_replay_slow = fps;
    else speed.fps = fps;
    PracticeCadence clock;
    clock.period = speed.interval(true, false, fps < 60, false);
    unsigned ticks = 0;
    for (int i = 1; i <= 600; ++i) {
      ticks += clock.advance(1. / 60.);
      assert(ticks == unsigned(i * fps / 60));
    }
    clock.advance(clock.period * .5);
    clock.reset();
    assert(clock.advance(0) == 0);
    assert(clock.advance(-1) == 0);
    assert(clock.advance(clock.period * .5) == 0);
  }
  PracticeCadence fast;
  fast.period = 1. / 120.;
  assert(fast.advance(.1) == 12);
  assert(fast.advance(0) == 0);
}
