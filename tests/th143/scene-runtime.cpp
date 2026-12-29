// The same translation unit as the game exposes the scene's state here only.
#include "../../ports/th143/cpp/core/BootRuntime.cpp"

extern "C" {
EMSCRIPTEN_KEEPALIVE int scene_restore_progress() {
    auto save = progress::data;
    save[progress::Day] = 9;
    save[progress::Tier] = 2;
    save[progress::Secondary] = save[progress::Tutorial] = 1;
    save[progress::Story] = 15;
    save[progress::Music] = 511;
    std::fill_n(save.begin() + progress::Awards, 70, 1);
    return boot_progress_restore(save.data(), save.size());
}

// The first 20 steps precede the item manager's invulnerability refresh.
// These movement-only scenes never activate an item.
EMSCRIPTEN_KEEPALIVE void scene_protect_player() {
    stage::skillPlayerFlags |= 0x20;
    stage::ui.invulnerable = 1;
}

EMSCRIPTEN_KEEPALIVE const float* stage_parity_vms(){static std::vector<float> out;out.clear();out.push_back(0);for(int k=0;k<used;k++){auto&v=vms[k];if(!v.alive)continue;float row[]{float(k),float(v.bank),float(v.script),float(v.parent),float(v.time),float(v.sprite),float(v.layer),float(v.renderMode),float(v.visible),float(v.scriptVisible),float(v.flag316),v.x,v.y,v.z,v.rx,v.ry,v.rot,v.sx,v.sy,v.alpha,v.r,v.g,v.b,v.offsetX,v.offsetY,v.motionX,v.motionY,v.motionZ,float(v.colorMode),v.alpha2,float(v.nativeEffect),float(v.tickDomain)};out.insert(out.end(),row,row+32);out[0]++;}return out.data();}
EMSCRIPTEN_KEEPALIVE const float* stage_parity_background(){static float out[21];int n=0;out[n++]=stage::stdTime;out[n++]=float(stage::cameraEffect);out[n++]=stage::cameraEffectAge;for(auto v:{stage::camera,stage::direction,stage::up,stage::cameraOffset,stage::targetOffset}){out[n++]=v.x;out[n++]=v.y;out[n++]=v.z;}out[n++]=stage::fov;out[n++]=stage::fogNear;out[n++]=stage::fogFar;return out;}
EMSCRIPTEN_KEEPALIVE int stage_parity_player_state(){return stage::status.phase==2?(stage::deadStage?2:4):1;}
EMSCRIPTEN_KEEPALIVE const float* stage_parity_contacts(){static std::vector<float> out;out.clear();out.push_back(0);for(int n=stage::enemyHead;n>=0;n=stage::enemies[n].next){auto&e=stage::enemies[n];if(!e.alive)continue;const int vm=e.anims[0];float row[10]{float(e.id),e.x+e.rx,e.y+e.ry,e.contact[0],e.contact[1],e.rotation,vm>=0?vms[vm].rot:0,float(e.flags),float(e.age),0};out.insert(out.end(),row,row+10);out[0]++;}return out.data();}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_hud(){static int out[3];out[0]=stage::hudScore;out[1]=stage::hudScoreStep;out[2]=stage::hudHighScore;return out;}
EMSCRIPTEN_KEEPALIVE uint32_t stage_parity_rng_calls(){return stage::mainRngCalls;}
EMSCRIPTEN_KEEPALIVE int stage_parity_seed(){return stage::randomSeed;}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_bullets(){
 static std::vector<int> out;out.clear();out.push_back(int(stage::bullets.size()));
 for(size_t n=stage::bullets.size();n-->0;){auto&b=stage::bullets[n];int row[13]{b.poolSlot,0,0,0,0,b.type,b.color,b.alive?(b.appearing?2:1):0,int(b.transformFlags),0,0,int(b.grazed),b.age};std::memcpy(row+9,&b.w,4);std::memcpy(row+10,&b.bulletScale,4);std::memcpy(row+1,&b.x,4);std::memcpy(row+2,&b.y,4);std::memcpy(row+3,&b.angle,4);std::memcpy(row+4,&b.speed,4);out.insert(out.end(),row,row+13);}return out.data();
}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_lasers(){
 static std::vector<int> out;out.clear();out.push_back(int(stage::lasers.size()));
 for(auto&l:stage::lasers){int row[13]{l.id,l.kind,l.age,l.phase,0,0,0,0,0,0,0,int(l.body.transformFlags),int(l.nodes.size())};const float values[]{l.body.x,l.body.y,l.body.angle,l.body.speed,l.length,l.width,l.travel};std::memcpy(row+4,values,sizeof(values));out.insert(out.end(),row,row+13);for(auto&p:l.nodes){int bits[4];const float v[]{p.x,p.y,p.angle,p.speed};std::memcpy(bits,v,sizeof(v));out.insert(out.end(),bits,bits+4);}}
 return out.data();
}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_entities(){
 static int out[1+512*9];int count=0;
 for(int n=stage::enemyHead;n>=0;n=stage::enemies[n].next){auto&e=stage::enemies[n];if(!e.alive)continue;int*row=out+1+count*9;float x=e.x+e.rx,y=e.y+e.ry;row[0]=e.id;row[1]=e.hp;row[2]=e.totalDamage;std::memcpy(row+3,&x,4);std::memcpy(row+4,&y,4);row[5]=e.flags;row[6]=e.phaseClock.current;row[7]=e.spellDamagePool;row[8]=e.age;++count;}
 out[0]=count;return out;
}

EMSCRIPTEN_KEEPALIVE void stage_test_story_request(int id){story::request(id);}
EMSCRIPTEN_KEEPALIVE int stage_test_cancel_lasers(int shape,float x,float y,float a,float b,float angle,int respect){return shape?stage::skillCancelLasersRect(x,y,a,b,angle,respect!=0):stage::skillCancelLasersCircle(x,y,a,respect!=0);}
EMSCRIPTEN_KEEPALIVE void stage_test_time_scale(float v){if(std::isfinite(v)&&v>=0&&v<=4)gameTimeScale=v;}
}
