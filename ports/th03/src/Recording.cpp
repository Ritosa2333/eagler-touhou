#include "Recording.hpp"
#include "Classic.hpp"
#include "Replay.hpp"

#include <SDL3/SDL_iostream.h>
#include <eagler/io/Sha256.hpp>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <map>
#include <set>
#include <stdexcept>

namespace th03::host {
namespace {
using Bytes = std::vector<std::uint8_t>;
using Json = nlohmann::json;
using Event = Json::parse_event_t;
constexpr std::size_t maxBody = 24 * 1024 * 1024;
constexpr std::uint64_t maxInput = (1ull << 45) - 1;

void Require(bool valid, const char* error = "Invalid TH03 replay") {
    if (!valid) throw std::runtime_error(error);
}

std::uint64_t Number(const Json& value, std::uint64_t limit) {
    Require(value.is_number_integer() && value >= 0 && value.get<std::uint64_t>() <= limit);
    return value.get<std::uint64_t>();
}

// Keep the old JSON envelope readable. Consume byte arrays during parsing so
// even the largest allowed attachment never becomes a vector of JSON objects.
Bytes LegacyBody(const Bytes& file) {
    Bytes body;
    std::set<std::string> keys;
    auto envelope = Json::parse(file, [&](int depth, Event event, Json& value) {
        Require(depth <= 2);
        if (event == Event::object_start) Require(depth == 0);
        if (event == Event::key) {
            const auto& key = value.get_ref<const std::string&>();
            Require((key == "body" || key == "sha") && keys.insert(key).second);
        }
        if (event == Event::array_start) Require(depth == 1);
        if (depth == 2 && event == Event::value) {
            Require(body.size() < maxBody);
            body.push_back(std::uint8_t(Number(value, 255)));
            return false;
        }
        return true;
    });
    Require(envelope.at("body").is_array() && !body.empty());
    const auto& sha = envelope.at("sha").get_ref<const std::string&>();
    constexpr char hex[] = "0123456789abcdef";
    Require(sha.size() == 64);
    unsigned offset = 0;
    for (auto byte : eagler::io::sha256(body)) {
        Require(sha[offset] == hex[byte >> 4] && sha[offset+1] == hex[byte & 15], "TH03 replay digest mismatch");
        offset += 2;
    }
    return body;
}

Bytes Payload(const std::filesystem::path& path) {
    auto file = eagler::pc98::ReadReplay(path, 32 * 1024 * 1024);
    if (file.size() < 8 || !std::equal(file.begin(), file.begin()+8, "TH03R002"))
        return LegacyBody(file);
    Require(file.size() >= 58, "Truncated TH03 replay");
    auto body = eagler::pc98::GunzipReplay(std::span(file).subspan(40), maxBody);
    const auto sha = eagler::io::sha256(body);
    Require(std::equal(sha.begin(), sha.end(), file.begin()+8), "TH03 replay digest mismatch");
    return body;
}

std::array<int, 4> Charge(const Json& sample) {
    Require(sample.is_array() && sample.size() == 4);
    const auto amount = int(Number(sample[0], 4080)), ready = int(Number(sample[1], 255));
    const bool none = sample[2].type() == Json::value_t::number_integer && sample[2] == -1;
    const auto released = none ? -1 : int(Number(sample[2], 4080));
    const auto flags = int(Number(sample[3], 7));
    Require(bool(flags & 1) == (released >= 0) &&
            ((flags & 4) || (!amount && !ready && released == -1 && !flags)), "Invalid TH03 charge sample");
    return {amount, ready, released, flags};
}
}

struct Recording::Row {
    Input solo{};
    bool focus = false;
    std::array<std::uint64_t, 2> motion{};
    std::optional<std::array<std::array<int, 4>, 2>> charges;

    Row(const Json& row, bool versus) {
        if (versus) {
            Require(row.size() == 2 || row.size() == 4, "Invalid TH03 match row");
            motion = {Number(row[0], maxInput), Number(row[1], maxInput)};
            if (row.size() == 4) charges = std::array{Charge(row[2]), Charge(row[3])};
        } else {
            Require(row.size() == 5, "Invalid TH03 solo row");
            solo.first = std::uint16_t(Number(row[0], 63));
            solo.system = std::uint16_t(Number(row[1], 65535));
            solo.charge = std::uint8_t(Number(row[2], 1));
            motion[0] = Number(row[3], maxInput);
            focus = Number(row[4], 1) != 0;
        }
    }
};

Recording::Recording(const std::filesystem::path& path, bool versus) : versus_(versus) {
    std::map<std::string, std::string> files;
    std::string field;
    std::string* file = nullptr;
    std::size_t native = 0;
    std::array<std::set<std::string>, 2> keys;
    std::array<unsigned, 5> lengths{};
    const auto tape = Json::parse(Payload(path), [&](int depth, Event event, Json& value) {
        Require(depth >= 0 && unsigned(depth) < lengths.size());
        if (event == Event::object_start)
            Require(depth == 0 || (depth == 1 && (field == "match" || field == "files")));
        if (event == Event::key) {
            const auto& key = value.get_ref<const std::string&>();
            auto& seen = keys.at(depth-1);
            Require(seen.size() < 16 && seen.insert(key).second);
            if (depth == 1) {
                field = key;
                keys[1].clear();
            } else if (field == "files") {
                Require(!versus && (key == "YUME.CFG" || key == "YUME.NEM" || key == "PODD.CFG"));
                file = &files[key];
            }
        }
        if (event == Event::value || event == Event::array_start) {
            if (depth == 2 && field == "native") {
                Require(event == Event::value && ++native <= 16 * 1024 * 1024);
                Number(value, 255);
                return false;
            }
            if (depth == 3 && field == "files") {
                Require(event == Event::value && file && file->size() < 1024 * 1024);
                file->push_back(char(Number(value, 255)));
                return false;
            }
            if (depth == 2 && (field == "rows" || field == "files")) Require(event == Event::array_start);
            if (depth >= 3) Require(++lengths[depth] <= 5);
            if (event == Event::array_start) {
                Require(depth > 0 && depth < 4 &&
                        (field == "rows" || (field == "files" && depth == 2) ||
                         (field == "native" && depth == 1) || (field == "match" && depth == 2)));
                lengths[depth+1] = 0;
            }
        }
        if (field == "rows" && depth == 2 && event == Event::array_end) {
            Require(rows_.size() < 216000);
            rows_.emplace_back(value, versus);
            return false;
        }
        return true;
    });
    Require(tape.at("schema") == "eagler-th03-native/1" && tape.at("focus").is_boolean() &&
            tape.at("rows").is_array() && !rows_.empty() && tape.at("native").is_array() && native);
    Require(versus ? !tape.contains("mode") : tape.at("mode") == "solo" && tape.at("files").is_object(),
            "Wrong TH03 replay mode");
    focus_ = tape.at("focus").get<bool>();
    restartVote_ = tape.value("restartVote", false);
    if (tape.contains("difficulty")) difficulty_ = unsigned(Number(tape.at("difficulty"), 3));
    if (tape.contains("seed")) seed_ = unsigned(Number(tape.at("seed"), UINT32_MAX));

    // The classic runner owns real file paths. Only seed the private workspace
    // with the three original basenames captured by managed-native-solo.mjs.
    for (const auto& [name, bytes] : files) {
        const auto target = (scratch_.Workspace() / name).u8string();
        Require(SDL_SaveFile(reinterpret_cast<const char*>(target.c_str()), bytes.data(), bytes.size()),
                "Cannot stage TH03 replay data");
    }
}

Recording::~Recording() = default;
std::size_t Recording::Size() const { return rows_.size(); }

std::optional<Input> Recording::Prepare(std::size_t frame, int scene, bool canSurrender,
                                        std::array<bool, 2>& focused) const {
    const auto& row = rows_.at(frame);
    if (!versus_) {
        focused[0] = row.focus;
        th03_classic_assist(row.focus);
        ApplyTouch(0, row.motion[0]);
        return row.solo;
    }
    auto& controls = Match();
    const auto [input, menu] = controls.Prepare({unsigned(row.motion[0] & 4095), unsigned(row.motion[1] & 4095)},
                                               frame, scene, canSurrender, restartVote_);
    if (controls.pause.owner >= 0) {
        focused = {};
        return std::nullopt;
    }
    focused = ApplyMatchControls(row.motion[0], row.motion[1], menu, focus_);
    th03_classic_charge_enable(row.charges.has_value());
    if (row.charges) {
        for (int seat = 0; seat < 2; ++seat) {
            const auto& [amount, ready, released, flags] = (*row.charges)[seat];
            th03_classic_charge_set(seat, 1, amount, ready, released, flags);
        }
    }
    return input;
}
}
