#pragma once

#include <string>

namespace eagler::io::tha1 {
class Archive;
}
namespace th128::sdl {
class TitleRenderer;
class StageSession {
  public:
    ~StageSession();
    void start(eagler::io::tha1::Archive &, TitleRenderer &, const std::string &content, int route,
               int difficulty);
    void close();
    bool active() const { return running; }
    int tick(TitleRenderer &, unsigned held);

  private:
    bool running = false;
    unsigned previous = 0;
};
} // namespace th128::sdl
