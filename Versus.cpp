#include "Versus.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <deque>
#include <map>
#include <optional>
#include <stdexcept>

// Consume the same Application checkpoint and rendering ABI as native-adapter.mjs.
namespace th19::native {
extern "C" {
Word th19_network_set_rules(int, int, int, int, int, int, int, int, int);
Word th19_network_select_begin(Word, int, int, int);
std::uintptr_t th19_network_select_info();
Word th19_network_begin(Word, int, int, int);
void th19_network_end();
Word th19_network_step(Word, Word, Word, float, float, float, float, Word, Word, Word);
Word th19_network_hash();
Word th19_played_frames();
Word th19_checkpoint_save();
Word th19_checkpoint_load(Word);
void th19_checkpoint_release(Word);
Word th19_rollback_can_predict(Word);
void th19_rollback_effect_begin();
Word th19_rollback_effect_end();
std::uintptr_t th19_rollback_effect_data();
void th19_rollback_effect_commit(int);
}
namespace {
using Json = nlohmann::ordered_json;
constexpr Word maxFrames = 216000;
using Choice = std::array<std::uint8_t, 4>;
void require(bool ok, const char *error) {
    if (!ok)
        throw std::runtime_error(error);
}
void validate(const Input &input) {
    require(input.keys <= 2047 && input.direct <= 1 && std::abs(input.x) <= 512 && std::abs(input.y) <= 512,
            "Invalid TH19 input");
}
void validate(const Match &match) {
    require(match.build.size() == 64 &&
                match.build.find_first_not_of("0123456789abcdef") == std::string::npos && match.seed &&
                match.difficulty <= 3 && match.delay <= 8 && match.characters[0] < 19 &&
                match.characters[1] < 19,
            "Invalid TH19 match");
    const auto &r = match.rules;
    constexpr Word limits[] = {7, 3, 4, 5, 5, 4, 4, 39, 39};
    for (int i = 0; i < 9; ++i)
        require(r[i] < limits[i], "Invalid TH19 rule");
    require(!r[0] && r[3] == r[4] && r[5] == 1 && r[6] == 1 && (r[2] != 2 || (r[7] < 2 && r[8] < 2)),
            "Invalid TH19 versus rules");
}
std::string config(const Match &match) {
    // Web checks JSON.stringify(config), including property order.
    return Json{{"rules", match.rules},           {"protocol", 1},
                {"build", match.build},           {"seed", match.seed},
                {"difficulty", match.difficulty}, {"characters", match.characters},
                {"delay", match.delay},           {"rollback", match.rollback}}
        .dump();
}
void begin(const Match &match, bool selection) {
    const auto &r = match.rules;
    require(th19_network_set_rules(r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8]),
            "TH19 rejected room rules");
    const auto start = selection ? th19_network_select_begin : th19_network_begin;
    require(start(match.seed, match.difficulty, match.characters[0], match.characters[1]),
            "TH19 could not open a network session");
}
Word play(Word frame, const Input &a, const Input &b, bool present) {
    return th19_network_step(frame, a.keys, b.keys, a.x, a.y, b.x, b.y, a.direct, b.direct, present);
}
void put(Packet &p, unsigned at, Word n, unsigned size = 4) {
    for (unsigned i = 0; i < size; ++i)
        p[at + i] = std::uint8_t(n >> (8 * i));
}
Word get(const Packet &p, unsigned at, unsigned size = 4) {
    Word n = 0;
    for (unsigned i = 0; i < size; ++i)
        n |= Word(p[at + i]) << (8 * i);
    return n;
}
Word bits(float value) {
    Word n;
    std::memcpy(&n, &value, sizeof n);
    return n;
}
float number(Word n) {
    float value;
    std::memcpy(&value, &n, sizeof value);
    return value;
}
Packet packet(unsigned type, unsigned size = 6) {
    Packet p = {'T', '1', '9', 'N', 1, std::uint8_t(type)};
    p.resize(size);
    return p;
}
Packet stream(unsigned type, unsigned size, Word frame = 0) {
    auto p = packet(type, size);
    p[3] = 'S';
    p[6] = 2;
    put(p, 8, frame);
    return p;
}
void encode(Packet &p, unsigned at, const Input &input, unsigned stride) {
    put(p, at, input.keys, 2);
    put(p, at + 2, input.direct, stride - 2);
    put(p, at + stride, bits(input.x));
    put(p, at + stride + 4, bits(input.y));
}
Input decode(const Packet &p, unsigned at, unsigned stride) {
    Input input{get(p, at, 2), get(p, at + 2, stride - 2), number(get(p, at + stride)),
                number(get(p, at + stride + 4))};
    validate(input);
    return input;
}
struct Record {
    std::array<Input, 2> inputs;
    Word result = 0, hash = 0;
    bool played = false;
    std::vector<int> sounds;
};
Packet recorded(Word frame, const Record &record) {
    auto p = stream(2, 44, frame);
    p[7] = ((frame + 1) % 120 == 0 ? 1 : 0) | (record.played ? 2 : 0);
    encode(p, 12, record.inputs[0], 4);
    encode(p, 24, record.inputs[1], 4);
    put(p, 36, record.hash);
    put(p, 40, record.result);
    return p;
}
} // namespace

struct Versus::Impl {
    Match match;
    Word side;
    Send send, publish;
    std::string hello;
    Phase phase = Phase::Hello;
    bool started = false, peerReady = false;
    Word frame = 0, next = 0, confirmed = 0, remoteEnd = 0, repairs = 0, helloTicks = 0;
    std::optional<Choice> selected, other;
    std::map<Word, Input> local, remote;
    std::map<Word, Word> hashes, peerHashes, snapshots;
    std::map<Word, Record> records;
    Input prediction;
    Word directions = 0, directionStart = 0;
    std::deque<Word> taps;
    std::optional<Word> release;

    Impl(Match m, Word seat, Send output, Send observer)
        : match(std::move(m)), side(seat), send(std::move(output)), publish(std::move(observer)),
          hello(config(match)) {
        validate(match);
        require(side <= 1 && bool(send), "Invalid TH19 player");
    }
    ~Impl() {
        if (started)
            th19_network_end();
    }
    void sendHello() {
        auto p = packet(1);
        p.insert(p.end(), hello.begin(), hello.end());
        send(p);
    }
    void watch(const Packet &p) {
        if (!side && publish)
            publish(p);
    }
    void activate() {
        if (phase != Phase::Ready || !peerReady)
            return;
        phase = Phase::Battle;
        const auto text = config(match);
        auto p = stream(1, 12);
        p.insert(p.end(), text.begin(), text.end());
        watch(p);
    }
    void finishSelection() {
        if (!selected || !other || phase != Phase::Selection)
            return;
        require(selected == other, "TH19 character choices differ");
        match.characters = {(*selected)[0], (*selected)[1]};
        match.rules[7] = (*selected)[2];
        match.rules[8] = (*selected)[3];
        validate(match);
        th19_network_end();
        started = false;
        begin(match, false);
        started = true;
        phase = Phase::Ready;
        frame = 0;
        next = match.delay;
        remoteEnd = match.delay;
        local.clear();
        remote.clear();
        for (Word i = 0; i < next; ++i) {
            local[i] = {};
            remote[i] = {};
        }
        send(packet(2));
        activate();
    }
    void select(Input input, bool present) {
        if (selected)
            return;
        if (next < frame + 4) {
            auto p = packet(8, 12);
            put(p, 6, next);
            put(p, 10, input.keys, 2);
            local[next++] = {input.keys};
            send(p);
        }
        if (!remote.count(frame) || !local.count(frame))
            return;
        const auto a = local.at(frame), b = remote.at(frame);
        const auto status = play(frame, side ? b : a, side ? a : b, present);
        require(status == 1 || status == 3, "TH19 selection cursor diverged");
        local.erase(frame);
        remote.erase(frame++);
        if (status != 3)
            return;
        const auto *info = reinterpret_cast<const int *>(th19_network_select_info());
        selected.emplace();
        std::copy_n(info + 1, 4, selected->begin());
        auto p = packet(9);
        p.insert(p.end(), selected->begin(), selected->end());
        send(p);
        finishSelection();
    }
    // A direct movement, bomb or pause belongs to one sampled frame only.
    // Mirror the tap horizon of the browser's RollbackSession.
    void observe(const Input &input, Word tick) {
        const Word word = input.direct ? 0 : input.keys & 240;
        if (input.direct)
            taps.clear();
        else if (directions && word != directions) {
            if (tick - directionStart <= 3) {
                taps.push_back(directionStart);
                if (taps.size() > 3)
                    taps.pop_front();
            } else
                taps.clear();
        }
        if (word != directions) {
            directions = word;
            directionStart = tick;
        }
        prediction = {input.keys & ~(4u | 1024u)};
        release.reset();
        if (directions && tick - directionStart < 3 && taps.size() == 3 && tick - taps.front() < 32)
            release = directionStart + 3;
    }
    Input predicted(Word tick) const {
        const auto it = remote.find(tick);
        if (it != remote.end())
            return it->second;
        Input input = prediction;
        if (release && tick >= *release)
            input.keys &= ~240u;
        return input;
    }
    void compare(Word tick) {
        if (!hashes.count(tick) || !peerHashes.count(tick))
            return;
        require(hashes.at(tick) == peerHashes.at(tick), "TH19 network hash mismatch");
        peerHashes.erase(tick);
    }
    void receive(const Packet &p) {
        require(p.size() >= 6 && p.size() <= 2048 &&
                    std::equal(p.begin(), p.begin() + 5, packet(0).begin()),
                "Invalid T19N header");
        switch (p[5]) {
        case 1:
            require(std::string(p.begin() + 6, p.end()) == hello, "Different TH19 build or room");
            if (phase == Phase::Hello) {
                if (!helloTicks)
                    sendHello();
                begin(match, true);
                started = true;
                phase = Phase::Selection;
            }
            break;
        case 8: {
            require(p.size() == 12, "Invalid TH19 selection packet");
            if (phase != Phase::Selection || selected)
                break;
            const auto tick = get(p, 6);
            const Input input{get(p, 10, 2)};
            validate(input);
            require(tick <= frame + 120, "TH19 selection too far ahead");
            if (tick >= frame)
                require(remote.emplace(tick, input).first->second == input, "Conflicting TH19 selection");
            break;
        }
        case 9: {
            require(p.size() == 10 && phase == Phase::Selection, "Invalid TH19 choice");
            Choice choice{};
            std::copy_n(p.begin() + 6, 4, choice.begin());
            require(!other || *other == choice, "Conflicting TH19 choice");
            other = choice;
            finishSelection();
            break;
        }
        case 2:
            require(p.size() == 6 && other.has_value(), "Invalid TH19 ready packet");
            peerReady = true;
            activate();
            break;
        case 3: {
            require(p.size() == 21 && (phase == Phase::Ready || phase == Phase::Battle),
                    "Invalid TH19 input packet");
            const auto tick = get(p, 6);
            const auto input = decode(p, 10, 3);
            require(tick <= frame + 300, "TH19 input too far ahead");
            if (tick < confirmed)
                break;
            require(remote.emplace(tick, input).first->second == input, "Conflicting TH19 input");
            while (remote.count(remoteEnd)) {
                observe(remote.at(remoteEnd), remoteEnd);
                ++remoteEnd;
            }
            break;
        }
        case 4: {
            require(p.size() == 14 && phase == Phase::Battle, "Invalid TH19 hash packet");
            const auto tick = get(p, 6);
            require(tick && tick % 120 == 0 && tick <= frame + 300, "Invalid TH19 hash cursor");
            if (tick + 1200 < confirmed)
                break;
            const auto value = get(p, 10);
            require(peerHashes.emplace(tick, value).first->second == value, "Conflicting TH19 hashes");
            compare(tick);
            break;
        }
        case 5:
            require(p.size() == 6 && phase == Phase::Battle, "Invalid TH19 finish packet");
            break;
        case 6: {
            require(p.size() == 14, "Invalid TH19 ping");
            auto pong = p;
            pong[5] = 7;
            send(pong);
            break;
        }
        case 7:
            require(p.size() == 14, "Invalid TH19 pong");
            break;
        default:
            throw std::runtime_error("Unknown T19N packet");
        }
    }
    bool execute(bool present) {
        const bool tentative = frame >= remoteEnd;
        if (tentative && (!match.rollback || frame - confirmed >= 8))
            return false;
        Record r;
        r.inputs[side] = local.at(frame);
        r.inputs[1 - side] = predicted(frame);
        const auto &a = r.inputs[0];
        const auto &b = r.inputs[1];
        const bool safe = match.rollback && th19_rollback_can_predict(a.keys | b.keys);
        if (tentative && !safe)
            return false;
        if (tentative) {
            const auto id = th19_checkpoint_save();
            require(id != 0, "TH19 checkpoint unavailable");
            snapshots.emplace(frame, id);
        }
        if (safe)
            th19_rollback_effect_begin();
        r.result = play(frame, a, b, present);
        if (safe) {
            const auto count = th19_rollback_effect_end();
            const auto *effects = reinterpret_cast<const int *>(th19_rollback_effect_data());
            if (count)
                r.sounds.assign(effects, effects + count);
        }
        require(r.result == 1 || r.result == 2, "Invalid TH19 simulation cursor");
        r.played = th19_played_frames() != 0;
        if ((frame + 1) % 120 == 0)
            r.hash = th19_network_hash();
        records.emplace(frame++, std::move(r));
        return true;
    }
    void reconcile() {
        // Compare the entire bounded speculative suffix. Several receipts can
        // change the final predicted hold before the next host iteration.
        for (Word i = confirmed; i < frame; ++i) {
            if (records.at(i).inputs[1 - side] == predicted(i))
                continue;
            require(snapshots.count(i) && th19_checkpoint_load(snapshots.at(i)), "Expired TH19 checkpoint");
            for (auto it = snapshots.lower_bound(i); it != snapshots.end(); it = snapshots.erase(it))
                th19_checkpoint_release(it->second);
            records.erase(records.lower_bound(i), records.end());
            const Word end = frame;
            frame = i;
            while (frame < end && execute(false)) {
            }
            ++repairs;
            break;
        }
        while (confirmed < std::min(frame, remoteEnd)) {
            const auto &r = records.at(confirmed);
            for (const auto sound : r.sounds)
                th19_rollback_effect_commit(sound);
            watch(recorded(confirmed, r));
            if (snapshots.count(confirmed)) {
                th19_checkpoint_release(snapshots.at(confirmed));
                snapshots.erase(confirmed);
            }
            const bool done = r.result == 2;
            const auto hash = r.hash;
            records.erase(confirmed);
            local.erase(confirmed);
            remote.erase(confirmed++);
            if (confirmed % 120 == 0) {
                hashes[confirmed] = hash;
                compare(confirmed);
                auto p = packet(4, 14);
                put(p, 6, confirmed);
                put(p, 10, hash);
                send(p);
                if (confirmed > 1200)
                    hashes.erase(confirmed - 1320);
                while (!peerHashes.empty() && peerHashes.begin()->first + 1200 < confirmed)
                    peerHashes.erase(peerHashes.begin());
            }
            if (done) {
                phase = Phase::Complete;
                send(packet(5));
                auto end = stream(3, 16, confirmed);
                put(end, 12, 0xffffffff);
                watch(end);
                break;
            }
        }
    }
    void step(Input input, bool present) {
        validate(input);
        if (phase == Phase::Hello) {
            if (helloTicks++ % 30 == 0)
                sendHello();
            return;
        }
        if (phase == Phase::Selection) {
            select(input, present);
            return;
        }
        if (phase != Phase::Battle)
            return;
        reconcile();
        if (phase == Phase::Complete)
            return;
        if (next < frame + match.delay + 8) {
            auto p = packet(3, 21);
            put(p, 6, next);
            encode(p, 10, input, 3);
            local[next++] = input;
            send(p);
        }
        if (local.count(frame) && execute(present))
            reconcile();
    }
};

Versus::Versus(Match match, Word side, Send send, Send publish)
    : session(std::make_unique<Impl>(std::move(match), side, std::move(send), std::move(publish))) {}
Versus::~Versus() = default;
void Versus::receive(const Packet &packet) { session->receive(packet); }
void Versus::step(Input input, bool present) { session->step(input, present); }
Word Versus::confirmed() const { return session->confirmed; }
Word Versus::repairs() const { return session->repairs; }
Versus::Phase Versus::phase() const { return session->phase; }

struct Observer::Impl {
    Match match;
    bool started = false, ended = false;
    Word current = 0, received = 0;
    std::deque<Record> queue;

    explicit Impl(Match initial) : match(std::move(initial)) { validate(match); }
    ~Impl() {
        if (started)
            th19_network_end();
    }
    void receive(const Packet &p) {
        const auto prefix = stream(0, 12);
        require(!ended && p.size() >= 12 && p.size() <= 2060 &&
                    std::equal(p.begin(), p.begin() + 5, prefix.begin()) && p[6] == 2 && p[7] <= 3 &&
                    get(p, 8) == received,
                "Invalid T19S sequence");
        if (p[5] == 1) {
            require(!started && !p[7], "Duplicate TH19 stream start");
            auto actual = Json::parse(p.begin() + 12, p.end());
            const auto &characters = actual.at("characters");
            const auto &rules = actual.at("rules");
            require(characters.is_array() && characters.size() == 2 && rules.is_array() &&
                        rules.size() == 9,
                    "Invalid TH19 spectator selection");
            Match resolved = match;
            resolved.characters = characters.get<decltype(match.characters)>();
            resolved.rules[7] = rules[7];
            resolved.rules[8] = rules[8];
            validate(resolved);
            require(config(resolved) == actual.dump(), "Different TH19 spectator build or settings");
            begin(resolved, false);
            started = true;
            return;
        }
        require(started, "No TH19 stream start");
        if (p[5] == 3) {
            require(p.size() == 16 && !p[7] && received && (get(p, 12) == 0xffffffff || get(p, 12) < 2),
                    "Invalid TH19 stream end");
            ended = true;
            return;
        }
        require(p[5] == 2 && p.size() == 44 && received < maxFrames && get(p, 40) >= 1 && get(p, 40) <= 2,
                "Invalid TH19 spectator frame");
        Record record;
        record.inputs = {decode(p, 12, 4), decode(p, 24, 4)};
        record.hash = get(p, 36);
        record.result = get(p, 40);
        record.played = p[7] & 2;
        require((p[7] & 1) == ((received + 1) % 120 == 0), "Invalid TH19 hash interval");
        queue.push_back(std::move(record));
        ++received;
    }
    bool step(bool present) {
        if (queue.empty())
            return !ended;
        const auto &record = queue.front();
        require(play(current, record.inputs[0], record.inputs[1], present) == record.result,
                "TH19 spectator cursor diverged");
        if (++current % 120 == 0)
            require(th19_network_hash() == record.hash, "TH19 spectator hash mismatch");
        queue.pop_front();
        return !ended || !queue.empty();
    }
};
Observer::Observer(Match match) : session(std::make_unique<Impl>(std::move(match))) {}
Observer::~Observer() = default;
void Observer::receive(const Packet &p) { session->receive(p); }
bool Observer::step(bool present) { return session->step(present); }
Word Observer::received() const { return session->received; }
Word Observer::frame() const { return session->current; }
} // namespace th19::native
