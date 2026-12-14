#include "PracticeConfig.hpp"
#include "PracticeSections.hpp"
#include "PracticeVersion.hpp"
#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
namespace th08 {
i32 practice_runtime_stage(const PracticeConfig& p){
    if(p.stage!=9)return p.stage;
    constexpr i32 stages[]{0,1,2,5,6,7,8,5,8,3,4,3,3,3,3,3,3};
    const i32 index=p.section-TH08_LW_1;return index>=0&&index<17?stages[index]:-1;
}
void PracticeConfig::reset(){std::memset(this,0,sizeof(*this));}
bool practice_last_word_matches(const PracticeConfig& p,i32 stage,i32 spell){
    return p.stage==9&&p.valid()&&practice_runtime_stage(p)==stage&&spell==p.section-TH08_LW_1+205;
}
bool PracticeConfig::valid()const {
    if(sp1_pts<0||sp1_pts>1||(sp1_pts&&(bsX< -160||bsX>160||bsY<48||bsY>128)))return false;
    if(mode<0||mode>1||stage<0||stage>9||warp<0||warp>7||phase<0||phase>6||frame<0||dlg<0||dlg>1)return false;
    if(stage==9&&practice_runtime_stage(*this)<0)return false;
    if(section>=10000){constexpr int portions[]{2,4,3,6,6,5,2,2,7};if(stage==9||(section-10000)/100!=stage+1||(section%100)<1||(section%100)>portions[stage])return false;}
    else if(section<0||u32(section)>=sizeof(practice_sections)/sizeof(*practice_sections)||(section&&practice_sections[section].stage!=stage))return false;
    if(score<0||score>9999999990LL||life<0||life>8||bomb<0||bomb>8||power<0||power>128||gauge< -10000||gauge>10000)return false;
    return graze>=0&&point>=0&&point<=9999&&point_total>=0&&point_total<=9999&&point_stage>=0&&point_stage<=9999&&time>=0&&value>=0&&value<=9999999&&night>=0&&night<=11&&familiar>=0&&familiar<=2000&&rank>=8&&rank<=99&&rankLock>=0&&rankLock<=1;
}
void PracticeConfig::encode(double* w)const {
    const double values[]{double(mode),double(stage),double(warp),double(section),double(phase),double(frame),double(dlg),double(score),double(life),double(bomb),double(power),double(gauge),double(graze),double(point),double(point_total),double(point_stage),double(time),double(value),double(night),double(familiar),double(rank),double(rankLock),1,double(sp1_pts),double(bsX),double(bsY)};
    std::copy(values,values+word_count,w);
}
bool PracticeConfig::decode(const double* w,u32 count){
    if(!w||(count!=word_count&&count!=23)||w[22]!=1)return false;
    for(u32 i=0;i<count;i++)if(!std::isfinite(w[i])||std::trunc(w[i])!=w[i]||(i!=7&&(w[i]<-2147483648.0||w[i]>2147483647.0)))return false;
    if(w[7]<0||w[7]>9999999990.0)return false;
    PracticeConfig p;p.mode=i32(w[0]);p.stage=i32(w[1]);p.warp=i32(w[2]);p.section=i32(w[3]);p.phase=i32(w[4]);p.frame=i32(w[5]);p.dlg=i32(w[6]);p.score=i64(w[7]);p.life=i32(w[8]);p.bomb=i32(w[9]);p.power=i32(w[10]);p.gauge=i32(w[11]);p.graze=i32(w[12]);p.point=i32(w[13]);p.point_total=i32(w[14]);p.point_stage=i32(w[15]);p.time=i32(w[16]);p.value=i32(w[17]);p.night=i32(w[18]);p.familiar=i32(w[19]);p.rank=i32(w[20]);p.rankLock=i32(w[21]);
    if(count==word_count){p.sp1_pts=i32(w[23]);p.bsX=i32(w[24]);p.bsY=i32(w[25]);}
    if(!p.valid())return false;*this=p;return true;
}
namespace {
u32 load32(const u8* p){u32 n;std::memcpy(&n,p,4);return n;}
void store32(u8* p,u32 n){std::memcpy(p,&n,4);}
double json_number(const std::string& json,const char* key,double fallback){
    const std::string needle=std::string("\"")+key+"\"";
    size_t position=json.find(needle);
    if(position==std::string::npos||(position=json.find(':',position+needle.size()))==std::string::npos)return fallback;
    const char* begin=json.c_str()+position+1;char* end=nullptr;
    const double value=std::strtod(begin,&end);
    return end==begin?fallback:value;
}
bool json_bool(const std::string& json,const char* key,bool fallback){
    const std::string needle=std::string("\"")+key+"\"";
    size_t position=json.find(needle);
    if(position==std::string::npos||(position=json.find(':',position+needle.size()))==std::string::npos)return fallback;
    position=json.find_first_not_of(" \t\r\n",position+1);
    if(position==std::string::npos)return fallback;
    if(json.compare(position,4,"true")==0)return true;
    if(json.compare(position,5,"false")==0)return false;
    return fallback;
}
}
std::string practice_replay_json(const PracticeConfig& p){
    // THPracParam::GetJson(): section/phase/frame/dlg are only written when
    // set; point is a live-only field and never serialized upstream.
    if(!p.valid())return {};
    char buffer[1024];
    int length=std::snprintf(buffer,sizeof(buffer),"{\"version\":\"%s\",\"game\":\"th08\",\"mode\":%d,\"stage\":%d",p.legacy_blue_replay?"2.3.0.3":practice_source_version,p.mode,p.stage);
    if(length<=0||static_cast<std::size_t>(length)>=sizeof(buffer))return {};
    auto append=[&](const char* fmt,auto... args){
        const int written=std::snprintf(buffer+length,sizeof(buffer)-static_cast<std::size_t>(length),fmt,args...);
        if(written<0||static_cast<std::size_t>(written)>=sizeof(buffer)-static_cast<std::size_t>(length))return false;
        length+=written;return true;
    };
    if(p.section&&!append(",\"section\":%d",p.section))return {};
    if(p.phase&&!append(",\"phase\":%d",p.phase))return {};
    if(p.frame&&!append(",\"frame\":%d",p.frame))return {};
    if(p.dlg&&!append("%s",",\"dlg\":true"))return {};
    if(p.sp1_pts&&!append(",\"sp1_pts\":true,\"bsX\":%d,\"bsY\":%d",p.bsX,p.bsY))return {};
    if(!append(",\"life\":%d,\"bomb\":%d,\"power\":%d,\"gauge\":%d,\"score\":%lld,\"graze\":%d,"
               "\"point_total\":%d,\"point_stage\":%d,\"time\":%d,\"value\":%d,\"night\":%d,"
               "\"familiar\":%d,\"rank\":%d,\"rankLock\":%s}",
               p.life,p.bomb,p.power,p.gauge,static_cast<long long>(p.score),p.graze,
               p.point_total,p.point_stage,p.time,p.value,p.night,p.familiar,p.rank,
               p.rankLock?"true":"false"))return {};
    return std::string(buffer,static_cast<std::size_t>(length));
}
bool practice_replay_parse(const char* json,u32 size,PracticeConfig& out){
    out=PracticeConfig{};
    if(!json||!size)return false;
    const std::string text(json,size);
    // ForceJsonValue(game, "th08") upstream; the version field marks the thprac
    // payload and distinguishes it from arbitrary USER block text.
    if(text.find("\"version\":")==std::string::npos||text.find("\"game\":\"th08\"")==std::string::npos)return false;
    PracticeConfig p;
    // THPracParam::ReadJson() Reset()s (memset) before parsing: missing keys
    // stay zero and never inherit Practice menu defaults.
    p.reset();
    p.legacy_blue_replay=text.find("\"version\":\"2.3.0.3\"")!=std::string::npos;
    p.mode=i32(json_number(text,"mode",0));
    p.stage=i32(json_number(text,"stage",0));
    p.section=i32(json_number(text,"section",0));
    p.phase=i32(json_number(text,"phase",0));
    p.dlg=json_bool(text,"dlg",false)?1:0;
    p.sp1_pts=json_bool(text,"sp1_pts",false)?1:0;
    p.bsX=i32(json_number(text,"bsX",0));p.bsY=i32(json_number(text,"bsY",0));
    p.frame=i32(json_number(text,"frame",0));
    p.life=i32(json_number(text,"life",0));
    p.bomb=i32(json_number(text,"bomb",0));
    p.power=i32(json_number(text,"power",0));
    p.gauge=i32(json_number(text,"gauge",0));
    p.score=i64(json_number(text,"score",0));
    p.graze=i32(json_number(text,"graze",0));
    p.point=i32(json_number(text,"point",0));
    p.point_total=i32(json_number(text,"point_total",0));
    p.point_stage=i32(json_number(text,"point_stage",0));
    p.time=i32(json_number(text,"time",0));
    p.value=i32(json_number(text,"value",0));
    p.night=i32(json_number(text,"night",0));
    p.familiar=i32(json_number(text,"familiar",0));
    p.rank=i32(json_number(text,"rank",0));
    p.rankLock=json_bool(text,"rankLock",false)?1:0;
    // Upstream applies whatever it parsed; this port can only apply configs
    // that pass the same validation the live menu enforces, so anything else
    // degrades to an Original replay instead of a broken startup.
    if(!p.valid()||(p.legacy_blue_replay&&(p.stage==9||p.sp1_pts)))return false;
    out=p;return true;
}
std::vector<u8> practice_replay_block(const PracticeConfig& p){
    const auto json=practice_replay_json(p);
    if(json.empty())return {};
    // Upstream ReplaySaveParam (the non-T6RP/T7RP branch): 'USER', total size
    // aligned to 4, 'PRAC', then the NUL-padded JSON payload.
    u32 paramSize=u32(json.size())+12;
    for(paramSize++;paramSize&3u;paramSize++);
    std::vector<u8> block(paramSize,0);
    std::memcpy(block.data(),"USER",4);
    store32(block.data()+4,paramSize);
    std::memcpy(block.data()+8,"PRAC",4);
    std::memcpy(block.data()+12,json.data(),json.size());
    return block;
}
bool practice_replay_read(const u8* data,u32 size,PracticeConfig& out){
    out=PracticeConfig{};
    if(!data||size<0x68||std::memcmp(data,"T8RP",4)!=0)return false;
    const u32 version=data[4]|(u32(data[5])<<8);
    if((version&0xfff)!=6)return false;
    // The encoded header's file_size (0x0c) is where the plain USER block area
    // starts; blocks are walked exactly like upstream ReplayLoadParam.
    u32 position=load32(data+0xc);
    if(position<0x68||position>size)return false;
    while(position+12<=size){
        if(std::memcmp(data+position,"USER",4)!=0)break;
        const u32 length=load32(data+position+4),number=load32(data+position+8);
        if(length<12||length>size-position)break;
        if(number==(u32(u8('P'))|(u32(u8('R'))<<8)|(u32(u8('A'))<<16)|(u32(u8('C'))<<24))){
            const char* json=reinterpret_cast<const char*>(data+position+12);
            u32 n=0;
            while(n<length-12&&json[n])++n;
            return n&&practice_replay_parse(json,n,out);
        }
        position+=length;
    }
    return false;
}
void practice_replay_menu_reset(PracticeState& p){
    // THGuiRep::State(1): thPracParam.Reset(), mRepStatus=false and
    // mParamStatus=false. mRepParam itself remains untouched.
    p.run.reset();
    p.replay_candidate_valid=false;
}
bool practice_replay_menu_check(PracticeState& p,const u8* replay,u32 size){
    // THGuiRep::State(2): inspect the opened replay into mRepParam without
    // mutating the live run.
    PracticeConfig candidate;
    if(!replay||!practice_replay_read(replay,size,candidate)){
        // CheckReplay() failure Reset()s mRepParam but leaves mParamStatus
        // untouched; the sticky flag is intentional source behavior. A Reset()
        // candidate means Original mode, so a later State(3) stays vanilla.
        p.replay_candidate.reset();
        return false;
    }
    p.replay_candidate=candidate;
    p.replay_candidate_valid=true;
    return true;
}
void practice_replay_menu_activate(PracticeState& p){
    // THGuiRep::State(3): only while mParamStatus holds is mRepParam copied
    // into the live parameters; a Reset() candidate copies as Original mode.
    if(p.replay_candidate_valid)p.run=p.replay_candidate;
}
}
