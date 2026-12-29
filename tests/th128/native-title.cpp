#include "TitleSession.hpp"
#include <cstdio>
#include <stdexcept>

int main(int argc, char **argv) try {
    using th128::sdl::TitleSession;
    if (argc != 3)
        return 2;
    th128::sdl::Options options;
    options.archive = argv[1];
    options.save = argv[2];
    options.content = argv[2];
    options.noVsync = true;
    TitleSession title(options);
    int frames = 0, draws = 0;
    auto advance = [&](unsigned keys = 0) {
        const auto action = title.tick(keys, keys);
        ++frames;
        draws += title.drawCount();
        return action;
    };
    auto ready = [&](int expected) {
        for (int i = 0; i < 150 && (!title.ready() || title.page() != expected); ++i)
            advance();
        if (!title.ready() || title.page() != expected || !title.drawCount())
            throw std::runtime_error("title page not ready");
    };
    ready(0);
    advance(1);
    ready(1);
    advance();
    advance(1);
    ready(2);
    advance();
    if (advance(1) != TitleSession::Action::Play)
        throw std::runtime_error("route not submitted");
    for (int route = 0; route < 3; ++route) {
        if (route) {
            advance();
            advance(128);
            advance();
            if (advance(1) != TitleSession::Action::Play)
                throw std::runtime_error("route change not submitted");
        }
        if (title.selection() != route)
            throw std::runtime_error("route selection not retained");
        try {
            title.startStage();
            throw std::runtime_error("accepted absent stage tables");
        } catch (const std::runtime_error &error) {
            if (std::string(error.what()).find("runtime/th128-tables.bin") == std::string::npos)
                throw;
        }
        ready(2);
    }
    advance();
    advance(2);
    ready(1);
    advance();
    advance(2);
    ready(0);
    advance();
    advance(2);
    if (title.selection() != 6)
        throw std::runtime_error("cancel did not select quit");
    advance();
    if (advance(1) != TitleSession::Action::Quit)
        throw std::runtime_error("quit not acknowledged");
    std::printf("TH128: %d presented frames, %d draw records, route and quit accepted\n", frames, draws);
    return 0;
} catch (const std::exception &e) {
    std::fprintf(stderr, "%s\n", e.what());
    return 1;
}
