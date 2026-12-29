#pragma once

#include <memory>
#include <string>

struct SDL_Joystick;

namespace th128::sdl {
struct Options {
    std::string archive, save = "save", content = ".", touch;
    bool noVsync = false;
};
class TitleSession {
  public:
    explicit TitleSession(const Options &);
    ~TitleSession();
    enum class Action { Continue, Play, Quit };
    void startStage();
    Action tick(unsigned held, unsigned pressed, unsigned buttons = 0);
    unsigned samplePad(SDL_Joystick *, int configured, unsigned &buttons) const;
    int drawCount() const;
    int page() const;
    int selection() const;
    bool ready() const;

  private:
    struct Impl;
    std::unique_ptr<Impl> impl;
};
int run(int argc, char **argv);
} // namespace th128::sdl
