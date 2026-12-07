#pragma once
// These records are populated from th143.dat at runtime. The remaining bullet
// constants below belong to the executable (004daf60), not to archive assets.
namespace stage_data {
struct EclIns {int offset,time,op,mask,refs,count;double args[12];};
struct EclSub {const EclIns* code;int count;};
struct BgObject {int script,layer;float x,y,z,w,h;};
struct BgInstance {int id;float x,y,z;};
struct StdIns {int offset,time,op;unsigned args[12];};
struct Shot {int interval,delay,damage;float x,y,w,h,angle,speed;int script;};
static std::vector<std::vector<EclIns>> storage;
static std::vector<EclSub> subs;
static int subCount=0,mainSub=0,deathSub=0,escapeSub=0,day=0,scene=0;
static std::vector<BgObject> bgObjects;
static std::vector<BgInstance> bgInstances;
static std::vector<StdIns> stdCode;
static std::vector<Shot> normalShots,focusShots,secondaryNormalShots,secondaryFocusShots;
static std::vector<int> normalShotSounds,focusShotSounds,secondaryNormalSounds,secondaryFocusSounds;
static float playerSpeed=0,focusSpeed=0,playerDiagonal=0,focusDiagonal=0;
constexpr float hitRadius=3.f,bulletRadius=2.4000000953674316f;
constexpr int bulletScript=43,bulletSprite=134,bulletSpriteMap[]={134,326,342,199};
static bool ready=false;
struct Reader {
 const u8* p;size_t left;bool ok=true;
 unsigned word(){if(left<4){ok=false;return 0;}unsigned n=rd(p);p+=4;left-=4;return n;}
 template<class T> bool records(std::vector<T>&out,unsigned limit){unsigned n=word();if(!ok||n>limit||size_t(n)*sizeof(T)>left){ok=false;return false;}out.resize(n);std::memcpy(out.data(),p,size_t(n)*sizeof(T));p+=size_t(n)*sizeof(T);left-=size_t(n)*sizeof(T);return true;}
};
static bool load(const u8*ptr,size_t size){
 Reader r{ptr,size};if(r.word()!=0x32475453)return false;unsigned count=r.word();if(count<1||count>256)return false;
 int main=r.word(),death=r.word(),escape=r.word(),d=r.word(),s=r.word();if(main<0||main>=int(count)||d<0||d>9||s<0||s>9)return false;
 std::vector<std::vector<EclIns>> codes(count);for(auto&code:codes){if(!r.records(code,100000))return false;for(auto&i:code)if(i.count<0||i.count>12)return false;}
 std::vector<BgObject> objects;std::vector<BgInstance> instances;std::vector<StdIns> std;std::vector<Shot> normal,focus;
 if(!r.records(objects,512)||objects.empty()||!r.records(instances,65536)||!r.records(std,4096)||!r.records(normal,256)||!r.records(focus,256))return false;
 for(auto&i:instances)if(i.id<0||i.id>=int(objects.size()))return false;
 // 0040ef90 is dispatched once per STD layer. Preserve file order inside
 // each layer; drawing consecutive instances first corrupts alpha/depth seams.
 std::stable_sort(instances.begin(),instances.end(),[&](const BgInstance&a,const BgInstance&b){return objects[a.id].layer<objects[b.id].layer;});
 for(auto&s:normal)if(s.interval<=0)return false;for(auto&s:focus)if(s.interval<=0)return false;
 float speeds[4];for(float&s:speeds){unsigned u=r.word();std::memcpy(&s,&u,4);if(!std::isfinite(s)||s<=0)return false;}
 // SND1 is an optional transport extension; old local fixtures default to
 // silence, while current packs retain signed SHT+24 sound IDs verbatim.
 std::vector<int> normalSounds(normal.size(),-1),focusSounds(focus.size(),-1);
 if(r.left){if(r.word()!=0x31444e53||!r.records(normalSounds,256)||!r.records(focusSounds,256)||normalSounds.size()!=normal.size()||focusSounds.size()!=focus.size())return false;}
 std::vector<Shot> secondaryNormal=normal,secondaryFocus=focus;std::vector<int> secondaryNS=normalSounds,secondaryFS=focusSounds;
 if(r.left){if(r.word()!=0x31425553||!r.records(secondaryNormal,256)||!r.records(secondaryFocus,256)||!r.records(secondaryNS,256)||!r.records(secondaryFS,256)||secondaryNS.size()!=secondaryNormal.size()||secondaryFS.size()!=secondaryFocus.size())return false;for(auto&s:secondaryNormal)if(s.interval<=0)return false;for(auto&s:secondaryFocus)if(s.interval<=0)return false;}
 if(!r.ok||r.left)return false;
 secondaryNormalShots=std::move(secondaryNormal);secondaryFocusShots=std::move(secondaryFocus);secondaryNormalSounds=std::move(secondaryNS);secondaryFocusSounds=std::move(secondaryFS);
 mainSub=main;deathSub=death;escapeSub=escape;day=d;scene=s;storage=std::move(codes);subs.clear();for(auto&code:storage)subs.push_back({code.data(),int(code.size())});subCount=subs.size();bgObjects=std::move(objects);bgInstances=std::move(instances);stdCode=std::move(std);normalShots=std::move(normal);focusShots=std::move(focus);normalShotSounds=std::move(normalSounds);focusShotSounds=std::move(focusSounds);playerSpeed=speeds[0];focusSpeed=speeds[1];playerDiagonal=speeds[2];focusDiagonal=speeds[3];ready=true;return true;
}
}
