#include "harness/test_framework.hpp"
#include "multiplayer/NetplayRuntime.hpp"

#include <array>
#include <deque>
#include <memory>
#include <vector>

using th13::multiplayer::NetplayRuntime;
using th13::multiplayer::SessionSetup;

namespace {
using Packet = std::vector<std::uint8_t>;
struct Link {
    const Netplay::BrowserPeerTransport* endpoint = nullptr;
    std::deque<Packet> incoming;
    bool muted = false;
};
std::array<Link, 3> links;
}

// The native session test target builds the portable adapter. Supply its
// transport in this executable only, leaving the wire and clocks in the game.
namespace Netplay {
BrowserPeerTransport::~BrowserPeerTransport() { Close(); }
void BrowserPeerTransport::Close() {
    for (auto& link : links)
        if (link.endpoint == this) link = {};
}
bool BrowserPeerTransport::Connect(const char*, std::uint8_t seat, std::uint8_t, bool) {
    links.at(seat).endpoint = this;
    return true;
}
bool BrowserPeerTransport::ConnectSpectator(const char*, const char*, std::uint8_t, bool) { return false; }
bool BrowserPeerTransport::IsOpen() const {
    for (auto& link : links)
        if (link.endpoint == this) return true;
    return false;
}
bool BrowserPeerTransport::SendTo(std::uint8_t seat, const std::uint8_t* data, std::size_t size) {
    for (auto& source : links)
        if (source.endpoint == this && source.muted) return true;
    links.at(seat).incoming.emplace_back(data, data + size);
    return true;
}
bool BrowserPeerTransport::SendRepairTo(std::uint8_t seat, const std::uint8_t* data, std::size_t size) {
    return SendTo(seat, data, size);
}
bool BrowserPeerTransport::SendControl(const std::uint8_t* data, std::size_t size) {
    for (std::uint8_t seat = 0; seat < links.size(); ++seat)
        if (links[seat].endpoint && links[seat].endpoint != this) SendTo(seat, data, size);
    return true;
}
bool BrowserPeerTransport::Poll(Packet* packet) {
    for (auto& link : links) {
        if (link.endpoint != this || link.incoming.empty()) continue;
        *packet = std::move(link.incoming.front());
        link.incoming.pop_front();
        return true;
    }
    return false;
}
bool BrowserPeerTransport::Failed() const { return false; }
bool BrowserPeerTransport::Recovering() const { return false; }
bool BrowserPeerTransport::Disconnected() const { return false; }
bool BrowserPeerTransport::CalibrationSuspended() const { return false; }
std::size_t BrowserPeerTransport::BufferedAmount() const { return 0; }
void BrowserPeerTransport::ReleaseRelayPresence() {}
const std::string& BrowserPeerTransport::LastError() const { return lastError_; }
void BrowserPeerTransport::BeginSpectatorSession(std::uint64_t, std::uint32_t) {}
bool BrowserPeerTransport::TakeSpectatorSession(std::uint64_t*, std::uint32_t*) { return false; }
int BrowserPeerTransport::SpectatorState() const { return 0; }
bool BrowserPeerTransport::SendSpectator(const std::uint8_t*, std::size_t) { return false; }
void BrowserPeerTransport::StopSpectators(bool) {}
}

namespace {
enum class Room { Direct, Legacy, Managed, Malformed };

void run(unsigned seats, unsigned mode, Room room) {
    constexpr std::uint64_t id = 0x1234567800000064ULL;
    std::vector<std::unique_ptr<NetplayRuntime>> players;
    for (unsigned seat = 0; seat < seats; ++seat) {
        SessionSetup setup;
        setup.version = SessionSetup::Version;
        setup.mode = mode;
        setup.automatic = false;
        setup.player_count = seats;
        setup.local_player = seat;
        setup.session_id = id;
        setup.build[0] = 1;
        auto& player = *players.emplace_back(std::make_unique<NetplayRuntime>());
        CHECK(player.Reset(setup));
        CHECK(!player.PrepareRoomWaiting(id + 1));
        if (room != Room::Direct) CHECK(player.PrepareRoomWaiting(id));
        CHECK(player.Connect("memory"));
    }
    auto& host = *players[0];
    std::uint64_t now = 1000;
    const auto pump = [&](unsigned elapsed) {
        now += elapsed;
        for (auto& player : players) CHECK(player->Pump(true, now));
    };
    for (unsigned attempt = 0; attempt < 20; ++attempt) {
        pump(16);
        for (auto& player : players)
            if (player->AllPeersHello()) player->MarkLocalReady();
    }
    CHECK(host.CanStart());
    const auto capture = [&](unsigned frame) {
        for (auto& player : players) {
            CHECK(player->Capture(frame, Netplay::FrameInput(1u << (4 + player->LocalSeat())), now));
            player->AdvanceCapturePhase();
        }
        pump(16);
        pump(0);
    };
    const auto advance = [&](unsigned frame) {
        for (auto& player : players) {
            const auto input = player->Prepare(frame);
            CHECK(input.canAdvance && !input.predictedMask);
            for (unsigned seat = 0; seat < seats; ++seat) CHECK(input.inputs[seat].buttons == (1u << (4 + seat)));
            CHECK(player->MarkSimulated(frame, input));
        }
    };
    capture(0);
    advance(0);
    const auto last_progress = now;
    links[seats - 1].muted = true;
    capture(1);
    CHECK(host.ConfirmedThroughAll() == 0);
    now = last_progress + 14999;
    CHECK(host.Pump(true, now));
    CHECK(!host.WaitingForConfirmedInput());
    CHECK(!host.EnableRoomWaiting(id + 1));
    if (room == Room::Direct || room == Room::Legacy) {
        if (room == Room::Direct) CHECK(!host.EnableRoomWaiting(id));
        CHECK(!host.Pump(true, ++now));
        CHECK(!host.WaitingForConfirmedInput());
        return;
    }
    // The room hands over the local exit controls on the last possible tick.
    for (auto& player : players) CHECK(player->EnableRoomWaiting(id));
    pump(1);
    CHECK(host.WaitingForConfirmedInput());
    if (room == Room::Malformed) {
        links[0].incoming.push_back({1, 2, 3});
        CHECK(!host.Pump(true, ++now));
        CHECK(!host.WaitingForConfirmedInput());
        return;
    }
    pump(60000);
    CHECK(host.WaitingForConfirmedInput());
    CHECK(host.NextFrame() == 1 && host.CaptureFrame() == 2);
    links[seats - 1].muted = false;
    pump(250);
    pump(16);
    advance(1);
    capture(2);
    advance(2);
    CHECK(host.Setup().session_id == id);
    CHECK(host.ConfirmedThroughAll() == 2 && !host.WaitingForConfirmedInput());
}
}

TEST(room_wait_recovery) {
    for (unsigned seats : {2u, 3u})
        for (unsigned mode : {1u, 2u})
            for (auto room : {Room::Direct, Room::Legacy, Room::Managed, Room::Malformed}) run(seats, mode, room);
}
