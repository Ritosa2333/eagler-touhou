#include "../core/Th143Game.hpp"
#include <cstdint>
#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#define TH143_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define TH143_EXPORT
#endif
namespace { th143::Game game; }
extern "C" {
TH143_EXPORT void th143_init(){game.reset();}
TH143_EXPORT void th143_start(){game.start();}
TH143_EXPORT void th143_step(){game.step();}
TH143_EXPORT void th143_set_input(std::uint32_t bits){ th143::Input input; input.left=(bits>>0)&1u; input.right=(bits>>1)&1u; input.up=(bits>>2)&1u; input.down=(bits>>3)&1u; input.focus=(bits>>4)&1u; input.action=(bits>>5)&1u; input.bomb=(bits>>6)&1u; game.set_input(input); }
TH143_EXPORT const th143::State* th143_state(){return &game.state();}
TH143_EXPORT const th143::Bullet* th143_bullets(){return game.bullets();}
TH143_EXPORT std::uint32_t th143_state_size(){return sizeof(th143::State);}
TH143_EXPORT std::uint32_t th143_bullet_size(){return sizeof(th143::Bullet);}
}
