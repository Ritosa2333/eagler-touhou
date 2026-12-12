#include "include/netplay/NetplayTransportConfig.hpp"
#include <eagler/netplay/BrowserPeerTransport.hpp>

#include <cstdint>
#include <cstring>
#include <vector>

namespace
{
Netplay::BrowserPeerTransport peer{Netplay::TransportConfig::Profile};
std::vector<std::uint8_t> incoming;
int seat = -1;
constexpr int maxPacket = 4096;
bool cooperative = false;

int OpenPeer(const char *url, int localPlayer, int players, bool coop)
{
    if (!url || !*url || seat != -1 || (players != 2 && players != 3) || localPlayer < 0 || localPlayer >= players) return 0;
    if (!peer.Connect(url, static_cast<std::uint8_t>(localPlayer), static_cast<std::uint8_t>(players), localPlayer == 0)) return 0;
    seat = localPlayer;
    cooperative = coop;
    return 1;
}
}

extern "C"
{
// The legacy two-player reader expects unframed RTC JSON. Both readers
// consume the relay's existing sender envelope verbatim.
int th128_mp_open(const char *url, int localPlayer)
{
    return OpenPeer(url, localPlayer, 2, false);
}

int th128_mp_open_coop(const char *url, int localPlayer, int players)
{
    return OpenPeer(url, localPlayer, players, true);
}

void th128_mp_close()
{
    peer.Close();
    incoming.clear();
    seat = -1;
    cooperative = false;
}

int th128_mp_state()
{
    if (peer.Failed() || peer.Disconnected()) return -1;
    return seat >= 0 && peer.IsOpen() ? 1 : 0;
}

const char *th128_mp_mode() { return peer.Mode(); }
const char *th128_mp_error() { return peer.LastError().c_str(); }
double th128_mp_buffered() { return static_cast<double>(peer.BufferedAmount()); }

int th128_mp_send(const std::uint8_t *data, int size)
{
    return seat >= 0 && size > 0 && size <= maxPacket && peer.SendControl(data, static_cast<std::size_t>(size));
}

int th128_mp_poll(std::uint8_t *target, int capacity)
{
    if (seat < 0 || !target || capacity < 1 || capacity > maxPacket + 2) return -1;
    int remote = -1;
    if (!peer.Poll(&incoming, cooperative ? &remote : nullptr)) return 0;
    const int header = remote < 0 ? 0 : 2;
    if (capacity < header || incoming.empty() || incoming.size() > static_cast<std::size_t>(capacity - header)) return -1;
    if (header) {
        target[0] = 0xec;
        target[1] = static_cast<std::uint8_t>(remote);
    }
    std::memcpy(target + header, incoming.data(), incoming.size());
    return static_cast<int>(incoming.size()) + header;
}

int th128_mp_spectator_begin(std::uint32_t low, std::uint32_t high, std::uint32_t seed)
{
    if (seat != 0 || !(low || high) || seed > 65535) return 0;
    peer.BeginSpectatorSession((std::uint64_t(high) << 32) | low, seed);
    return 1;
}

int th128_mp_spectator_send(const std::uint8_t *data, int size)
{
    return seat == 0 && data && size >= 32 && size <= 4136 && peer.SendSpectator(data, static_cast<std::size_t>(size));
}
}
