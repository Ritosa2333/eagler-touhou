#include "SoloReplay.hpp"
#include "SoloReplayProfile.hpp"
#include "multiplayer/State.hpp"
#include "Replay.hpp"
#include <eagler/io/Sha256.hpp>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <charconv>
#include <set>
#include <stdexcept>
#include <string>

namespace th01 {
namespace {
using Json = nlohmann::json;
using Bytes = std::vector<std::uint8_t>;
using namespace std::string_view_literals;

void Require(bool valid, const char* error = "Invalid TH01 replay") {
    if (!valid) throw std::runtime_error(error);
}

std::string_view Text(const Json& value) {
    return value.get_ref<const std::string&>();
}

unsigned Word(const Json& value) {
    Require(value.is_number_integer());
    if (value.is_number_unsigned()) Require(value.get<std::uint64_t>() <= UINT32_MAX);
    else Require(value.get<std::int64_t>() >= INT32_MIN && value.get<std::int64_t>() <= UINT32_MAX);
    return static_cast<unsigned>(value.get<std::int64_t>());
}

void CheckDigest(std::span<const std::uint8_t> data, std::string_view expected) {
    constexpr char hex[] = "0123456789abcdef";
    Require(expected.size()==64);
    unsigned i=0;
    for (auto byte : eagler::io::sha256(data)) {
        Require(expected[i]==hex[byte>>4] && expected[i+1]==hex[byte&15], "TH01 replay digest mismatch");
        i+=2;
    }
}

Bytes Payload(const std::filesystem::path& path) {
    auto file=eagler::pc98::ReadReplay(path,recording::maxBytes);
    Require(file.size()>72 && std::equal(file.begin(),file.begin()+8,"P98TAPE1"),"Invalid TH01 replay file");
    const auto stream=std::span(file).subspan(72);
    CheckDigest(stream,{reinterpret_cast<const char*>(file.data()+8),64});
    return eagler::pc98::GunzipReplay(stream,recording::maxBytes);
}

Bytes Decode(std::string_view text, std::size_t limit) {
    constexpr auto alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"sv;
    Require(!text.empty() && text.size()%4==0 && text.size()/4<=(limit+2)/3);
    const unsigned padding=text.ends_with("==")?2:text.ends_with("=")?1:0;
    const auto size=text.size()/4*3-padding;
    Require(size<=limit);
    Bytes bytes;
    bytes.reserve(size);
    unsigned bits=0, buffer=0;
    for (char letter : text.substr(0,text.size()-padding)) {
        const auto n=alphabet.find(letter);
        Require(n!=std::string_view::npos);
        buffer=(buffer<<6)|unsigned(n);
        bits+=6;
        if (bits>=8) {
            bits-=8;
            bytes.push_back(std::uint8_t(buffer>>bits));
        }
    }
    Require(bytes.size()==size && !(buffer & ((1u<<bits)-1)));
    return bytes;
}

void CheckPoints(const Json& points, unsigned frames) {
    Require(points.is_array() && points.size()<=128);
    int previous=-1;
    std::size_t budget=recording::maxPointBytes;
    for (const auto& p : points) {
        const auto frame=Word(p.at("frame"));
        Require(frame<=frames && (previous<0?frame==0:int(frame)>previous));
        auto data=Decode(Text(p.at("data")),budget);
        CheckDigest(data,Text(p.at("sha")));
        budget-=data.size();
        previous=int(frame);
    }
}

unsigned Proof(const Json& row, unsigned frame) {
    const auto proof=Text(row.at("proof"));
    const auto prefix=R"({"type":"hash","frame":)"+std::to_string(frame)+R"(,"hash":")";
    constexpr auto suffix=R"(","memory":true})"sv;
    Require(proof.size()==prefix.size()+8+suffix.size() && proof.starts_with(prefix) && proof.ends_with(suffix));
    const auto hex=proof.substr(prefix.size(),8);
    Require(hex.find_first_not_of("0123456789abcdef")==std::string_view::npos);
    unsigned hash=0;
    std::from_chars(hex.data(),hex.data()+8,hash,16);
    const auto& periodic=row.at("hash");
    if (frame%120) Require(periodic.is_null());
    else Require(periodic.size()==4 && periodic.at("type")=="hash" && Word(periodic.at("frame"))==frame &&
                 Text(periodic.at("hash"))==hex && periodic.at("memory")==true,"Incorrect TH01 replay checkpoint");
    return hash;
}

bool ValidStage(std::string_view name) {
    if (name=="normal") return true;
    if (name.size()<2 || name.size()>3 || name[1]=='0') return false;
    unsigned stage=0;
    const auto* end=name.data()+name.size();
    const auto result=std::from_chars(name.data()+1,end,stage);
    if (result.ec!=std::errc{} || result.ptr!=end) return false;
    return name[0]=='s'?stage>=1 && stage<=5:(name[0]=='m' || name[0]=='j') && stage>=6 && stage<=20;
}
}

struct SoloReplay::Command {
    enum Op { Init, Netplay, Entrance, Step, Difficulty, Overlay, Flash, Continue, Hit,
              Position, Invincible, Open, Select, Stage, Scores } op;
    unsigned args[6]{}, proof;
    Bytes scores;

    Command(const Json& row, unsigned frame, std::size_t scoreSize) : proof(Proof(row,frame)) {
        const auto& inputs=row.at("inputs");
        Require(inputs.is_array() && inputs.size()==1 && Word(row.at("offlineMask"))==0);
        const auto& input=inputs.front();
        const auto& values=input.at("args");
        const auto name=Text(input.at("name"));
        static constexpr struct { const char* name; Op op; unsigned arity; } calls[]{
            {"th_init",Init,4},{"th_set_netplay_rules",Netplay,1},{"th_start_stage_entrance",Entrance,0},
            {"th_step",Step,3},{"th_set_difficulty",Difficulty,1},{"th_set_pause_overlay",Overlay,1},
            {"th_set_bomb_reduced_flash",Flash,1},{"th_continue",Continue,0},{"th_debug_hit",Hit,2},
            {"th_debug_position",Position,2},{"th_debug_invincible",Invincible,1},{"th_menu_open",Open,2},
            {"th_menu_input",Select,1},{"th_stage_command",Stage,6},{"th_score_load",Scores,1}
        };
        const auto* call=std::find_if(std::begin(calls),std::end(calls),[&](auto& c){return c.name==name;});
        Require(call!=std::end(calls) && values.is_array() && values.size()==call->arity,
                "Invalid TH01 replay command");
        op=call->op;
        for (unsigned i=0; i<call->arity; ++i) args[i]=Word(values[i]);
        Require(input.contains("scores")==(op==Scores));
        if (op==Scores) {
            Require(args[0]==scoreSize);
            scores=Decode(Text(input.at("scores")),scoreSize);
            Require(scores.size()==scoreSize);
        }
    }
};

void SoloReplay::LoadScores(std::span<const std::uint8_t> data) {
    auto target=game_.Scores();
    Require(data.size()==target.size());
    std::copy(data.begin(),data.end(),target.begin());
    Require(w2c_th01_th_score_load(&game_.game_,unsigned(data.size()))!=0,"Invalid TH01 replay scores");
}

void SoloReplay::Execute(const Command& cmd) {
    auto* core=&game_.game_;
    const auto& a=cmd.args;
    switch (cmd.op) {
    case Command::Init:
        Require(a[0]==1 && a[1]>=1 && a[1]<=9 && a[3]<=1);
        w2c_th01_th_init(core,a[0],a[1],a[2],a[3]);
        break;
    case Command::Netplay: Require(a[0]==0); w2c_th01_th_set_netplay_rules(core,0); break;
    case Command::Entrance: w2c_th01_th_start_stage_entrance(core); break;
    case Command::Step:
        // Touch motion encodes signed X in 16..29, active in 30 and begin in 31.
        for (auto bits : a) {
            Require(!(bits & 0x7fc0u));
            if (bits & 0xbfff0000u) Require((bits & 0x40000000u)!=0);
        }
        game_.Step(a[0],a[1],a[2]);
        break;
    case Command::Difficulty: Require(a[0]<=3); w2c_th01_th_set_difficulty(core,a[0]); break;
    case Command::Overlay: Require(a[0]<=1); game_.Overlay(a[0]!=0); break;
    case Command::Flash: Require(a[0]<=1); w2c_th01_th_set_bomb_reduced_flash(core,a[0]); break;
    case Command::Continue: Require(game_.Get(0)==2); game_.Continue(); break;
    case Command::Hit: Require(a[0]==0 && a[1]<=1); w2c_th01_th_debug_hit(core,a[0],a[1]); break;
    case Command::Position: Require(a[0]==0 && a[1]<640); w2c_th01_th_debug_position(core,a[0],a[1]); break;
    case Command::Invincible: Require(a[0]<=1); w2c_th01_th_debug_invincible(core,a[0]); break;
    case Command::Open: Require(a[0]<=14 && a[1]<=1); game_.Open(a[0],a[1]!=0); break;
    case Command::Select: Require(a[0]<=6); game_.Select(a[0]); break;
    case Command::Stage:
        Require(!a[1] && !a[4] && !a[5] && a[3]<=1 &&
            ((a[0]==14 && a[2]>=1 && a[2]<=20) || (a[0]==29 && a[2]<=1)));
        w2c_th01_th_stage_command(core,a[0],a[1],a[2],a[3],a[4],a[5]);
        break;
    case Command::Scores: LoadScores(cmd.scores); break;
    }
}

SoloReplay::SoloReplay(const std::filesystem::path& path) {
    const auto data=Payload(path);
    const auto scoreSize=game_.Scores().size();
    // Compact each row during parsing. A long tape need not keep 216000 JSON
    // objects and their proof strings in memory beside the decoded commands.
    using Event=Json::parse_event_t;
    std::array<std::set<std::string>,10> keys;
    std::array<unsigned,10> children{};
    std::string field;
    auto tape=Json::parse(data,[&](int depth,Event event,Json& value) {
        Require(depth>=0 && unsigned(depth)<keys.size());
        if (depth && (event==Event::object_start || event==Event::array_start || event==Event::value)) {
            const unsigned limit=depth==2 && field=="rows"?recording::maxFrames:
                                 depth==2 && field=="points"?128:16;
            Require(++children[depth-1]<=limit);
        }
        if (event==Event::array_start || event==Event::object_start) children[depth]=0;
        if (event==Event::array_start) {
            Require((depth==1 && (field=="rows" || field=="points")) ||
                    (field=="rows" && (depth==3 || depth==5)));
        }
        if (event==Event::object_start) keys[depth].clear();
        if (event==Event::key) {
            auto& fields=keys[depth-1];
            const auto& key=value.get_ref<const std::string&>();
            Require(fields.size()<16 && fields.insert(key).second);
            if (depth==1) field=key;
        }
        if (field=="rows" && depth==2 && event==Event::object_end) {
            Require(commands_.size()<recording::maxFrames);
            commands_.emplace_back(value,unsigned(commands_.size()+1),scoreSize);
            value=nullptr;
        }
        return true;
    });
    const auto& header=tape.at("header");
    const auto& start=header.at("opening");
    const auto& settings=header.at("settings");
    const auto id=Text(header.at("identity"));
    Require(Text(header.at("version"))==recording::version && Text(header.at("game"))==recording::game &&
            header.at("adapter")=="native-local/1" && start.at("version")==header.at("adapter") &&
            Text(start.at("core"))==recording::core &&
            std::find(std::begin(recording::identities),std::end(recording::identities),id)!=std::end(recording::identities),
            "TH01 replay source mismatch");
    Require(Word(header.at("players"))==1 && Word(header.at("hostSlot"))==0 &&
            Word(settings.at("players"))==1 && Word(settings.at("rank"))<=3 &&
            settings.at("lifeCompensation").is_boolean() && ValidStage(Text(settings.at("startStage"))));
    const auto tick=header.at("tickMs").get<double>();
    Require(tick>=10 && tick<=30);
    interval_=tick/1000;
    const auto& end=tape.at("end");
    Require(!commands_.empty() && tape.at("rows").is_array() && tape.at("rows").size()==commands_.size() &&
            Word(end.at("frame"))==commands_.size() && Text(end.at("reason")).size()<=1000);
    const auto& first=commands_.front();
    Require(first.op==Command::Init && first.args[1]==Word(settings.at("count")) &&
            first.args[3]==unsigned(settings.at("lifeCompensation").get<bool>()));
    if (tape.contains("points")) CheckPoints(tape.at("points"),unsigned(commands_.size()));
    LoadScores(Decode(Text(start.at("scores")),scoreSize));
    // Verify every command against a scratch run, then rewind to the actual
    // opening. Neither replay pass owns a profile or publishes a score.
    const auto opening=game_.Capture();
    while (Advance()) {}
    if (end.at("reason")=="game-over") Require(game_.Get(0)==3);
    if (end.at("reason")=="clear") {
        const auto menu=game_.Get(50);
        Require(game_.Get(27)==20 && (game_.Get(0)==2 || (menu>=10 && menu<=13)));
    }
    game_.Restore(opening);
    frame_=0;
}

SoloReplay::~SoloReplay() = default;

unsigned SoloReplay::Checksum() {
    RoomState state;
    state.frame=frame_;
    return state.Checksum(game_.Checksum(),1);
}

bool SoloReplay::Advance() {
    if (frame_==commands_.size()) return false;
    const auto& command=commands_[frame_++];
    Execute(command);
    Require(Checksum()==command.proof,"TH01 replay simulation mismatch");
    return true;
}
}
