#include "sdl/Application.hpp"
#include <emscripten.h>
#include <algorithm>

namespace th075::sdl {
extern std::unique_ptr<Application> app;
BattleSystemInput sample();
static const u8* capture(GraphicsDevice& device){
 device.flush_vertices();
 device.renderer.read(device.screen);
 return device.images.at(device.screen).bytes.data();
}
}

extern "C" {
#if TH075_MULTIPLAYER
EMSCRIPTEN_KEEPALIVE unsigned th075_probe_physical_held(){return th075::sdl::sample().players[0].held();}
#endif
// Test-only source/control and decode checks for every compiled replacement.
EMSCRIPTEN_KEEPALIVE int th075_probe_language_resource(const char* path,unsigned edition,unsigned kind){
 using namespace th075;using namespace th075::sdl;if(!app||!path||edition>1||kind>2)return -1;
 std::vector<u8> translated,original;FileResources fresh;
 if(!app->resources.read(ResourceEdition(edition),path,translated))return -2;
 EM_ASM({Module.probePreviousLanguage=Module.th075Language;Module.th075Language=null;});
 const bool ok=fresh.read(ResourceEdition(edition),path,original);
 EM_ASM({Module.th075Language=Module.probePreviousLanguage;delete Module.probePreviousLanguage;});
 if(!ok)return -3;
 if(kind==0){TexturePack a,b;if(!a.load(original.data(),original.size())||!b.load(translated.data(),translated.size())||a.images.size()!=b.images.size())return -4;std::vector<u8> pixels;for(u32 i=0;i<a.images.size();i++)if(a.images[i].width!=b.images[i].width||a.images[i].height!=b.images[i].height||!b.images[i].decode(pixels))return -5;return int(b.images.size());}
 if(kind==2){MusicCatalog a,b;if(!a.load(original.data(),original.size())||!b.load(translated.data(),translated.size())||a.tracks.size()!=b.tracks.size())return -6;for(u32 i=0;i<a.tracks.size();i++)if(a.tracks[i].id!=b.tracks[i].id||a.tracks[i].author!=b.tracks[i].author)return -7;return int(b.tracks.size());}
 FighterScript a,b;if(!a.load(original.data(),original.size())||!b.load(translated.data(),translated.size())||a.labels!=b.labels||a.blocks.size()!=b.blocks.size())return -8;unsigned changed=0;
 for(u32 i=0;i<a.blocks.size();i++){if(a.blocks[i].size()!=b.blocks[i].size())return -9;for(u32 j=0;j<a.blocks[i].size();j++){const auto& x=a.blocks[i][j];const auto& y=b.blocks[i][j];if(x.kind!=y.kind||x.argument!=y.argument)return -10;if(x.text!=y.text){changed++;TextRasterOptions o;o.width=1024;o.height=1024;o.lineLimit=40;const auto texture=app->fonts.create(y.text,o);if(!texture)return -11;app->graphics.destroy(texture);}}}
 return int(changed);
}
EMSCRIPTEN_KEEPALIVE const float* th075_probe_camera(){using namespace th075::sdl;static float v[8]{};if(app){const auto& loaded=app->loading.story.camera;v[0]=loaded.fixed;v[1]=loaded.fixedY;if(app->battle){const auto& c=app->battle->simulation.story.camera;v[2]=c.fixed;v[3]=c.x;v[4]=c.y;v[5]=c.span;v[6]=c.fixedY;v[7]=c.smoothY;}}return v;}
// Verify the real shared renderer, including texture alpha times vertex alpha.
EMSCRIPTEN_KEEPALIVE unsigned th075_probe_alpha(unsigned color){using namespace th075;using namespace th075::sdl;if(!app)return 0;auto& d=app->graphics;auto& g=app->zun;const auto image=d.create_surface(1,1);const u32 white=0xffffffff;d.update_pixels(image,&white,4);d.clear(0xffff0000);g.blend(SpriteBlend::Alpha);g.depth(DepthMode::Disabled);g.textured_quad(rectangle_quad(0,0,64,64),{0,0,1,1},color,image);const auto* pixels=capture(d);u32 result=0;std::memcpy(&result,pixels+(32*640+32)*4,4);d.destroy(image);return result;}
EMSCRIPTEN_KEEPALIVE const unsigned char* th075_probe_pixels(){using namespace th075::sdl;return app?capture(app->graphics):nullptr;}
EMSCRIPTEN_KEEPALIVE const unsigned* th075_probe_replay_cursors(){using namespace th075::sdl;static unsigned state[6];if(app&&app->battle){const auto& r=app->battle->simulation.replay;state[0]=r.inputCursor;state[1]=r.randomCursor;state[2]=r.auxiliaryCursor;state[3]=r.eventCursor;state[4]=r.exhausted;state[5]=app->battle->session.replayExhausted;}return state;}

EMSCRIPTEN_KEEPALIVE const int* th075_probe_state(){using namespace th075::sdl;static std::array<int,48> v;v.fill(0);if(!app)return v.data();v[0]=app->current_scene();v[1]=app->selection.storyStage;if(auto* b=app->battle.get()){v[2]=int(b->simulation.rules.phase);v[3]=b->simulation.rules.countdown;v[4]=b->session.replayMode;v[5]=b->session.roundIndex;v[6]=b->session.replayRound;v[7]=b->simulation.rules.remainingLives;v[8]=int(b->simulation.replay.random.state);v[9]=b->timing.replayFrame;for(int s=0;s<2;s++){auto& a=b->simulation.characters[s]->actor;const auto o=10+s*16;v[o]=int(a.motion.x*1000);v[o+1]=int(a.motion.y*1000);v[o+2]=a.combat.health;v[o+3]=a.animation.cursor.action;v[o+4]=a.combat.spellPhase;v[o+5]=a.score;v[o+6]=int(b->simulation.objects[s].size(0)+b->simulation.objects[s].size(1)+b->simulation.objects[s].size(2)+b->simulation.objects[s].size(3));v[o+7]=a.confirmCount;v[o+8]=a.controls.current.held();v[o+9]=a.dialogue.label;v[o+10]=a.dialogue.record;v[o+11]=b->simulation.characters[s]->story_sequence().step;v[o+12]=int(a.animation.frame!=nullptr);v[o+13]=a.damageDisabled;v[o+14]=a.transitionReady;v[o+15]=a.combat.freeze;}v[42]=b->progress.paused;v[43]=b->progress.pauseFade;v[44]=b->progress.pauseChoice;}v[45]=int(app->graphics.pipeline().minFilter);v[46]=int(app->graphics.pipeline().magFilter);v[47]=int(app->graphics.render_scale());return v.data();}
EMSCRIPTEN_KEEPALIVE int th075_probe_knockout(unsigned side,unsigned phases){using namespace th075::sdl;if(!app||!app->battle||side>1)return 0;auto& b=*app->battle;b.simulation.characters[side]->actor.combat.health=0;b.simulation.characters[side]->actor.combat.spellPhase=th075::u8(std::clamp(phases,1u,12u));b.simulation.rules.detect_knockout(b.simulation.characters[0]->actor,b.simulation.characters[1]->actor,b.session.mode,b.session.replayMode);auto& a=b.simulation.characters[side]->actor;a.select_action(phases>1?97:99);if(phases>1){a.motion.y=40;a.motion.velocityX=0;a.motion.velocityY=-2;}return 1;}
EMSCRIPTEN_KEEPALIVE int th075_probe_auto(unsigned on){using namespace th075::sdl;if(!app||!app->battle)return 0;app->battle->controls.recordingFastForward=on!=0;return 1;}
EMSCRIPTEN_KEEPALIVE const float* th075_probe_audio(){using namespace th075::sdl;static float pcm[2048];return app&&app->audio.mix(pcm,1024)?pcm:nullptr;}
EMSCRIPTEN_KEEPALIVE int th075_probe_sound(unsigned bank,unsigned id){using namespace th075::sdl;if(!app)return 0;if(!bank)app->audio.sound(id);else app->audio.character_sound(bank-1,id);return 1;}

EMSCRIPTEN_KEEPALIVE int th075_probe_scene(unsigned scene){
 using namespace th075::sdl;
 if(!app)return 0;
 app->change(th075::u16(0xf000|th075::u8(scene)));
 return app->error.empty();
}
EMSCRIPTEN_KEEPALIVE int th075_probe_battle(unsigned mode,unsigned first,unsigned other,unsigned background){
 using namespace th075;
 using namespace th075::sdl;
 if(!app)return 0;
 app->release_battle(true);
 auto& selection=app->selection;
 selection.mode=GameMode(u8(mode));
 selection.activePlayer=0;
 selection.character={u8(first),u8(other)};
 selection.background=u8(background);
 selection.storyStage=selection.startingStage=0;
 app->pendingSession={};
 app->pendingRules={};
 app->pendingSession.replayMode=1;
 app->recording={};
 app->change(0x2001);
 return app->error.empty();
}
}
