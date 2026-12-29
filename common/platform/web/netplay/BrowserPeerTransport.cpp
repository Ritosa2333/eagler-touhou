#include <eagler/netplay/BrowserPeerTransport.hpp>

#include <limits>

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#define EAGLER_BROWSER_PEER
#elif defined(__wasi__) && defined(EAGLER_WASI_BROWSER_PEER)
// WASI reactors use the same JS bindings as the Emscripten host. Declare
// the imports here, and let the assembly script emit the matching JS bodies.
#define EAGLER_BROWSER_PEER
#define EM_JS(result,name,params,...) \
    __attribute__((import_module("browser_peer"),import_name(#name))) result name params
#endif

namespace Netplay
{
#ifdef EAGLER_BROWSER_PEER
#include "BrowserPeerBridge.inc"
#if defined(__wasi__) && defined(EAGLER_WASI_BROWSER_PEER)
#undef EM_JS
#endif
#endif

BrowserPeerTransport::~BrowserPeerTransport() { Close(); }

bool BrowserPeerTransport::Connect(const char *relayUrl, std::uint8_t localPlayer, std::uint8_t playerCount,
                                   bool stageSpectatorHistory)
{
    Close();
#ifdef EAGLER_BROWSER_PEER
    return relayUrl && relayUrl[0] &&
           eagler_peer_connect(relayUrl, profile_.tag, localPlayer, playerCount,
                               (stageSpectatorHistory ? 1 : 0) | (profile_.room.manualRouteConfirmation ? 2 : 0)) != 0;
#else
    (void)relayUrl; (void)localPlayer; (void)playerCount; (void)stageSpectatorHistory;
    lastError_ = "browser peer transport is Web-only";
    return false;
#endif
}

bool BrowserPeerTransport::ConnectSpectator(const char *relayUrl, const char *spectatorId,
                                            std::uint8_t playerCount, bool stageSpectatorHistory)
{
    Close();
#ifdef EAGLER_BROWSER_PEER
    return relayUrl && relayUrl[0] && spectatorId && spectatorId[0] &&
           eagler_spectator_connect(relayUrl, spectatorId, profile_.tag, playerCount, stageSpectatorHistory,
                                    profile_.replayPrefix) != 0;
#else
    (void)relayUrl; (void)spectatorId; (void)playerCount; (void)stageSpectatorHistory;
    return false;
#endif
}

bool BrowserPeerTransport::SendControl(const std::uint8_t *data, std::size_t size)
{
#ifdef EAGLER_BROWSER_PEER
    if (!data || size == 0 || size > static_cast<std::size_t>(std::numeric_limits<int>::max())) return false;
    return eagler_peer_send(data, static_cast<int>(size), 1) != 0;
#else
    (void)data; (void)size;
    return false;
#endif
}

void BrowserPeerTransport::Close()
{
#ifdef EAGLER_BROWSER_PEER
    eagler_peer_close();
#endif
}

void BrowserPeerTransport::ReleaseRelayPresence()
{
#ifdef EAGLER_BROWSER_PEER
    eagler_peer_release_relay();
#endif
}

bool BrowserPeerTransport::IsOpen() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_peer_is_open() != 0;
#else
    return false;
#endif
}

bool BrowserPeerTransport::Failed() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_peer_failed() != 0;
#else
    return true;
#endif
}

bool BrowserPeerTransport::Recovering() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_peer_recovering()!=0;
#else
    return false;
#endif
}
bool BrowserPeerTransport::Disconnected() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_peer_disconnected()!=0;
#else
    return false;
#endif
}
bool BrowserPeerTransport::CalibrationSuspended() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_calibration_suspended()!=0;
#else
    return false;
#endif
}

bool BrowserPeerTransport::Send(const std::uint8_t *data, std::size_t size)
{
#ifdef EAGLER_BROWSER_PEER
    if (!data || size == 0 || size > static_cast<std::size_t>(std::numeric_limits<int>::max())) return false;
    return eagler_peer_send(data, static_cast<int>(size), 0) != 0;
#else
    (void)data; (void)size;
    return false;
#endif
}

bool BrowserPeerTransport::SendTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size)
{
#ifdef EAGLER_BROWSER_PEER
    if (!data || size == 0 || size > static_cast<std::size_t>(std::numeric_limits<int>::max())) return false;
    return eagler_peer_send_to(peer, data, static_cast<int>(size)) != 0;
#else
    (void)peer; (void)data; (void)size;
    return false;
#endif
}

bool BrowserPeerTransport::SendRepairTo(std::uint8_t peer, const std::uint8_t *data,
                                        std::size_t size)
{
#ifdef EAGLER_BROWSER_PEER
    if (!data || size == 0 || size > 32768u) return false;
    return eagler_peer_send_repair_to(peer, data, static_cast<int>(size)) != 0;
#else
    (void)peer; (void)data; (void)size;
    return false;
#endif
}

bool BrowserPeerTransport::SendSpectator(const std::uint8_t *data, std::size_t size)
{
#ifdef EAGLER_BROWSER_PEER
    if (!data || size == 0 || size > static_cast<std::size_t>(std::numeric_limits<int>::max()))
        return false;
    return eagler_peer_send_spectator(data, static_cast<int>(size)) != 0;
#else
    (void)data; (void)size;
    return false;
#endif
}

void BrowserPeerTransport::BeginSpectatorSession(std::uint64_t sessionId, std::uint32_t seed)
{
#ifdef EAGLER_BROWSER_PEER
    if (sessionId && seed <= 65535)
        eagler_peer_begin_spectator_session(std::uint32_t(sessionId), std::uint32_t(sessionId >> 32), seed);
#else
    (void)sessionId; (void)seed;
#endif
}

bool BrowserPeerTransport::TakeSpectatorSession(std::uint64_t *sessionId, std::uint32_t *seed)
{
#ifdef EAGLER_BROWSER_PEER
    std::uint32_t words[3]{};
    if (!sessionId || !seed || !eagler_peer_take_spectator_session(words)) return false;
    *sessionId = words[0] | (std::uint64_t(words[1]) << 32); *seed = words[2]; return true;
#else
    (void)sessionId; (void)seed; return false;
#endif
}

bool BrowserPeerTransport::HasSpectators() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_peer_has_spectators() != 0;
#else
    return false;
#endif
}

int BrowserPeerTransport::SpectatorState() const
{
#ifdef EAGLER_BROWSER_PEER
    return eagler_peer_spectator_state();
#else
    return -1;
#endif
}

void BrowserPeerTransport::StopSpectators(bool graceful)
{
#ifdef EAGLER_BROWSER_PEER
    eagler_peer_stop_spectators(graceful ? 1 : 0);
#else
    (void)graceful;
#endif
}

void BrowserPeerTransport::ShareSpectatorReplay(const std::uint8_t* bytes,std::size_t size,bool extended){
#ifdef EAGLER_BROWSER_PEER
    if(bytes&&size<=8388608)eagler_peer_share_replay(bytes,int(size),extended?1:0);
#else
    (void)bytes;(void)size;(void)extended;
#endif
}

bool BrowserPeerTransport::Poll(std::vector<std::uint8_t> *packet)
{
    return Poll(packet, nullptr);
}

bool BrowserPeerTransport::Poll(std::vector<std::uint8_t> *packet, int *rtcPeer)
{
    if (rtcPeer) *rtcPeer = -1;
    if (!packet) return false;
#ifdef EAGLER_BROWSER_PEER
    const int size = eagler_peer_poll_size();
    if (size <= 0) return false;
    packet->resize(static_cast<std::size_t>(size));
    if (rtcPeer) *rtcPeer = eagler_peer_poll_source();
    const int copied = eagler_peer_poll_copy(packet->data(), size);
    if (copied != size) { packet->clear(); return false; }
    return true;
#else
    return false;
#endif
}

std::size_t BrowserPeerTransport::BufferedAmount() const
{
#ifdef EAGLER_BROWSER_PEER
    const double value = eagler_peer_buffered_amount(0);
    return value > 0 ? static_cast<std::size_t>(value) : 0;
#else
    return 0;
#endif
}

std::size_t BrowserPeerTransport::BufferedInputAmount() const
{
#ifdef EAGLER_BROWSER_PEER
    const double value = eagler_peer_buffered_amount(1);
    return value > 0 ? static_cast<std::size_t>(value) : 0;
#else
    return 0;
#endif
}

std::size_t BrowserPeerTransport::BufferedControlAmount() const
{
#ifdef EAGLER_BROWSER_PEER
    const double value = eagler_peer_buffered_amount(2);
    return value > 0 ? static_cast<std::size_t>(value) : 0;
#else
    return 0;
#endif
}

const std::string &BrowserPeerTransport::LastError() const
{
#ifdef EAGLER_BROWSER_PEER
    char buffer[256] = {};
    eagler_peer_copy_error(buffer, sizeof(buffer));
    lastError_ = buffer;
#endif
    return lastError_;
}

const char *BrowserPeerTransport::Mode() const
{
#ifdef EAGLER_BROWSER_PEER
    static char buffer[32];
    buffer[0] = '\0';
    eagler_peer_copy_mode(buffer, sizeof(buffer));
    return buffer;
#else
    return "unsupported";
#endif
}
} // namespace Netplay
