#include <eagler/netplay/NativeUdpTransport.hpp>

#include <enet/enet.h>

#include <algorithm>
#include <array>
#include <charconv>
#include <chrono>
#include <cstring>
#include <limits>
#include <stdexcept>
#include <utility>

namespace Netplay
{
namespace
{
constexpr std::uint8_t inputs = 0, control = 1;
constexpr std::uint32_t protocol = 0x45414701; // EAG, protocol 1
constexpr std::uint32_t incompatible = 1;
constexpr std::uint16_t defaultPort = 10800;
constexpr std::size_t packetLimit = 8192, queueLimit = 256, outgoingLimit = 256 * 1024;

unsigned parseNumber(std::string_view text, unsigned min, unsigned max, const char *error)
{
    unsigned value = 0;
    if (text.empty()) throw std::invalid_argument(error);
    const auto [end, status] = std::from_chars(text.data(), text.data() + text.size(), value);
    if (status != std::errc{} || end != text.data() + text.size() || value < min || value > max)
        throw std::invalid_argument(error);
    return value;
}

ENetAddress addressFor(bool host, std::string_view endpoint)
{
    const auto first = endpoint.find_first_not_of(" \t\r\n");
    if (first != std::string_view::npos)
        endpoint = endpoint.substr(first, endpoint.find_last_not_of(" \t\r\n") - first + 1);
    if (host) return {ENET_HOST_ANY, static_cast<std::uint16_t>(parseNumber(endpoint, 1, 65535, "UDP 端口无效"))};
    const auto colon = endpoint.find(':');
    const auto port = colon == std::string_view::npos ? defaultPort :
        parseNumber(endpoint.substr(colon + 1), 1, 65535, "UDP 端口无效");
    auto ip = endpoint.substr(0, colon);
    std::uint32_t value = 0;
    for (unsigned part = 0; part < 4; ++part) {
        const auto dot = ip.find('.');
        if ((part == 3) != (dot == std::string_view::npos))
            throw std::invalid_argument("请输入有效的 IPv4 地址");
        value = (value << 8) | parseNumber(ip.substr(0, dot), 0, 255, "请输入有效的 IPv4 地址");
        if (dot != std::string_view::npos) ip.remove_prefix(dot + 1);
    }
    if (!value || value >= 0xe0000000u) throw std::invalid_argument("请输入对手的 IPv4 地址");
    return {ENET_HOST_TO_NET_32(value), static_cast<std::uint16_t>(port)};
}
}

struct NativeUdpTransport::Punch
{
    using Clock = std::chrono::steady_clock;
    using Packet = std::array<std::uint8_t, 8>;
    static constexpr std::size_t socketCount = 25;
    static constexpr std::uint16_t portOffset = 20;
    enum class Phase { Connecting, Hello, Ready, Peer, Probing, Confirming };

    // N4 (MikeWang000000/n4, GPL-3.0): exchange the mapping of the first
    // socket, then probe the peer's predicted port from a pool of sockets.
    explicit Punch(std::string_view key)
    {
        if ((key.size() != 6 && key.size() != 22) ||
            !std::all_of(key.begin(), key.end(), [](unsigned char c) { return c > ' ' && c < 127; }))
            throw std::invalid_argument("N4 room key must be 6 or 22 printable ASCII characters");
        wireSize = 2 + key.size();
        std::copy(key.begin(), key.end(), packet.begin() + 2);
        sockets.fill(ENET_SOCKET_NULL);
    }

    ~Punch()
    {
        for (auto fd : sockets)
            if (fd != ENET_SOCKET_NULL) enet_socket_destroy(fd);
        if (signal != ENET_SOCKET_NULL) enet_socket_destroy(signal);
    }

    void Open(const NativeUdpPunchConfig &config)
    {
        rendezvous = addressFor(false, config.rendezvous);
        ENetAddress bind{ENET_HOST_ANY, 0};
        if (!config.localAddress.empty()) bind.host = addressFor(false, config.localAddress).host;
        registration = config.registration;
        if (registration.empty()) {
            signal = enet_socket_create(ENET_SOCKET_TYPE_STREAM);
            if (signal == ENET_SOCKET_NULL || enet_socket_bind(signal, &bind) < 0 ||
                enet_socket_set_option(signal, ENET_SOCKOPT_NONBLOCK, 1) < 0 ||
                enet_socket_connect(signal, &rendezvous) < 0)
                throw std::runtime_error("N4 rendezvous connection failed");
        } else {
            phase = Phase::Peer;
        }
        for (auto &fd : sockets) {
            fd = enet_socket_create(ENET_SOCKET_TYPE_DATAGRAM);
            if (fd == ENET_SOCKET_NULL || enet_socket_bind(fd, &bind) < 0 ||
                enet_socket_set_option(fd, ENET_SOCKOPT_NONBLOCK, 1) < 0)
                throw std::runtime_error("N4 UDP socket allocation failed");
        }
    }

    bool Send(ENetSocket fd, const ENetAddress &address, std::uint8_t command)
    {
        packet[0] = command;
        ENetBuffer buffer{};
        buffer.data = packet.data();
        buffer.dataLength = wireSize;
        return enet_socket_send(fd, &address, &buffer, 1) == static_cast<int>(wireSize);
    }

    int ReceiveSignal(std::uint8_t expected)
    {
        ENetBuffer buffer{};
        buffer.data = received.data() + transferred;
        buffer.dataLength = received.size() - transferred;
        const auto count = enet_socket_receive(signal, nullptr, &buffer, 1);
        if (count < 0) return -1;
        transferred += static_cast<std::size_t>(count);
        if (transferred != received.size()) return 0;
        transferred = 0;
        return received[0] == expected && received[1] == 0 ? 1 : -1;
    }

    Phase phase = Phase::Connecting;
    std::array<ENetSocket, socketCount> sockets;
    ENetSocket signal = ENET_SOCKET_NULL;
    ENetAddress rendezvous{}, target{}, peer{};
    std::array<std::uint8_t, 24> packet{};
    Packet received{};
    std::string registration;
    std::size_t wireSize = 0, transferred = 0, winner = 0;
    Clock::time_point deadline = Clock::now() + std::chrono::seconds(5);
    Clock::time_point sendAt{}, confirmedAt{}, predictAt{};
};

// The Swarm naive UDP relay wire format is shared with the earlier TURN
// adapter (services/turn/swarm/swarm.go at 4afeeb09f5e). Both seats register
// one allocation. A loopback socket delivers the raw ENet datagrams.
struct NativeUdpTransport::Swarm
{
    using Clock = Punch::Clock;
    static constexpr std::uint16_t registerKind = 0x2710, pingKind = 0x2711, dataKind = 0x2712;
    static constexpr std::size_t dataHeader = 12;

    ~Swarm()
    {
        if (outside != ENET_SOCKET_NULL) enet_socket_destroy(outside);
        if (inside != ENET_SOCKET_NULL) enet_socket_destroy(inside);
    }

    static void Write16(std::uint8_t *p, unsigned n)
    {
        p[0] = static_cast<std::uint8_t>(n);
        p[1] = static_cast<std::uint8_t>(n >> 8);
    }

    static unsigned Read16(const std::uint8_t *p) { return unsigned(p[0]) | (unsigned(p[1]) << 8); }

    static unsigned Checksum(const std::uint8_t *p, std::size_t size)
    {
        unsigned sum = p[0] + p[1];
        for (std::size_t i = 4; i < size; ++i) sum += p[i];
        return sum % 255;
    }

    static bool Same(ENetAddress a, ENetAddress b) { return a.host == b.host && a.port == b.port; }

    void Open(const NativeUdpSwarmGrant &grant, ENetAddress enet)
    {
        relay = addressFor(false, grant.address);
        peer = addressFor(false, grant.peer);
        code = grant.code;
        game = enet;
        local.host = ENET_HOST_TO_NET_32(0x7f000001);
        outside = enet_socket_create(ENET_SOCKET_TYPE_DATAGRAM);
        inside = enet_socket_create(ENET_SOCKET_TYPE_DATAGRAM);
        if (outside == ENET_SOCKET_NULL || inside == ENET_SOCKET_NULL ||
            enet_socket_set_option(outside, ENET_SOCKOPT_NONBLOCK, 1) < 0 ||
            enet_socket_set_option(inside, ENET_SOCKOPT_NONBLOCK, 1) < 0 ||
            enet_socket_bind(inside, &local) < 0 || enet_socket_get_address(inside, &local) < 0)
            throw std::runtime_error("Swarm UDP socket allocation failed");
    }

    void SendFrame(std::uint16_t kind, std::uint8_t *bytes, std::size_t size)
    {
        Write16(bytes, kind);
        Write16(bytes + 2, Checksum(bytes, size));
        ENetBuffer buffer{};
        buffer.data = bytes;
        buffer.dataLength = size;
        enet_socket_send(outside, &relay, &buffer, 1);
    }

    bool Pump()
    {
        using namespace std::chrono_literals;
        const auto now = Clock::now();
        if (!registered && now >= deadline) return false;
        if (now >= sendAt) {
            std::array<std::uint8_t, 8> bytes{};
            for (unsigned i = 0; i < 4; ++i) bytes[4+i] = static_cast<std::uint8_t>(code >> (i*8));
            SendFrame(registered ? pingKind : registerKind, bytes.data(), registered ? 4 : 8);
            sendAt = now + (registered ? 1000ms : 250ms);
        }
        std::array<std::uint8_t, 2048> bytes{};
        for (int i = 0; i < 32; ++i) {
            ENetAddress from{};
            ENetBuffer buffer{};
            buffer.data = bytes.data();
            buffer.dataLength = bytes.size();
            const auto n = enet_socket_receive(outside, &from, &buffer, 1);
            if (n <= 0) break;
            if (n < 4 || !Same(from, relay) || Read16(bytes.data() + 2) != Checksum(bytes.data(), n)) continue;
            const auto kind = Read16(bytes.data());
            if (kind == registerKind && n == 8) registered = true;
            if (!registered || kind != dataKind || n <= dataHeader || Read16(bytes.data()+10) != n-dataHeader) continue;
            ENetAddress source{};
            std::memcpy(&source.host, bytes.data()+4, sizeof(source.host));
            source.port = static_cast<std::uint16_t>(Read16(bytes.data()+8));
            if (!Same(source, peer)) continue;
            buffer.data = bytes.data()+dataHeader;
            buffer.dataLength = n-dataHeader;
            enet_socket_send(inside, &game, &buffer, 1);
        }
        if (!registered) return true;
        for (int i = 0; i < 32; ++i) {
            ENetAddress from{};
            ENetBuffer buffer{};
            buffer.data = bytes.data()+dataHeader;
            buffer.dataLength = bytes.size()-dataHeader;
            const auto n = enet_socket_receive(inside, &from, &buffer, 1);
            if (n <= 0) break;
            if (!Same(from, game)) continue;
            std::memcpy(bytes.data()+4, &peer.host, sizeof(peer.host));
            Write16(bytes.data()+8, peer.port);
            Write16(bytes.data()+10, n);
            SendFrame(dataKind, bytes.data(), dataHeader + n);
        }
        return true;
    }

    ENetSocket outside = ENET_SOCKET_NULL, inside = ENET_SOCKET_NULL;
    ENetAddress relay{}, peer{}, game{}, local{};
    std::uint32_t code = 0;
    bool registered = false;
    Clock::time_point deadline = Clock::now() + std::chrono::seconds(4), sendAt{};
};

NativeUdpTransport::NativeUdpTransport(bool host, std::string_view endpoint, std::string identity, std::uint32_t run)
    : NativeUdpTransport(host, endpoint, std::move(identity), run, false)
{
}

NativeUdpTransport::NativeUdpTransport(
    bool host, std::string_view endpoint, std::string identity, std::uint32_t run, bool ephemeral)
    : socket_(nullptr, [](ENetHost *socket) {
          enet_host_destroy(socket);
          enet_deinitialize();
      }), identity_(std::move(identity)), run_(host ? run : 0), host_(host)
{
    const auto address = ephemeral ? ENetAddress{ENET_HOST_ANY, 0} : addressFor(host, endpoint);
    if (enet_initialize() != 0) throw std::runtime_error("无法初始化 UDP");
    socket_.reset(enet_host_create(host ? &address : nullptr, 1, 2, 0, 0));
    if (!socket_) {
        enet_deinitialize();
        throw std::runtime_error(host ? "无法监听 UDP 端口，可能已被占用" : "无法打开 UDP 套接字");
    }
    BeginEnet(address.host, address.port);
}

NativeUdpTransport::NativeUdpTransport(
    bool host, const NativeUdpPunchConfig &punch, std::string identity, std::uint32_t run)
    : NativeUdpTransport(true, std::string_view{}, std::move(identity), run, true)
{
    host_ = host;
    if (!host_) run_ = 0;
    standbySwarm_ = punch.swarm;
    punch_ = std::make_unique<Punch>(punch.roomKey);
    punchDeadline_ = punch_->deadline;
    try {
        punch_->Open(punch);
    } catch (const std::runtime_error &) {
        if (!standbySwarm_) throw;
        UseSwarm();
    }
}

NativeUdpTransport::NativeUdpTransport(
    bool host, NativeUdpSwarmGrant swarm, std::string identity, std::uint32_t run)
    : NativeUdpTransport(true, std::string_view{}, std::move(identity), run, true)
{
    host_ = host;
    if (!host_) run_ = 0;
    FallBackToSwarm(std::move(swarm));
}

void NativeUdpTransport::BeginEnet(std::uint32_t address, std::uint16_t port)
{
    socket_->maximumPacketSize = packetLimit;
    socket_->maximumWaitingData = queueLimit * packetLimit;
    if (!host_) {
        const ENetAddress peerAddress{address, port};
        peer_ = enet_host_connect(socket_.get(), &peerAddress, 2, protocol);
        if (!peer_) throw std::runtime_error("无法发起 UDP 连接");
        enet_host_flush(socket_.get());
    }
}

void NativeUdpTransport::PumpPunch()
{
    using namespace std::chrono_literals;
    using Phase = Punch::Phase;
    auto &p = *punch_;
    const auto now = Punch::Clock::now();
    auto fail = [&] {
        punch_.reset();
        if (standbySwarm_) UseSwarm();
        else error_ = "N4 打洞超时或连接失败";
    };
    if (now >= p.deadline) return fail();

    if (p.phase == Phase::Connecting) {
        enet_uint32 condition = ENET_SOCKET_WAIT_SEND;
        if (enet_socket_wait(p.signal, &condition, 0) < 0) return fail();
        if (!(condition & ENET_SOCKET_WAIT_SEND)) return;
        int error = 0;
        if (enet_socket_get_option(p.signal, ENET_SOCKOPT_ERROR, &error) < 0 || error) return fail();
        p.phase = Phase::Hello;
    }
    if (p.phase == Phase::Hello) {
        p.packet[0] = 1;
        ENetBuffer buffer{};
        buffer.data = p.packet.data() + p.transferred;
        buffer.dataLength = p.wireSize - p.transferred;
        const auto count = enet_socket_send(p.signal, nullptr, &buffer, 1);
        if (count < 0) return fail();
        p.transferred += static_cast<std::size_t>(count);
        if (p.transferred != p.wireSize) return;
        p.transferred = 0;
        p.phase = Phase::Ready;
    }
    if (p.phase == Phase::Ready) {
        const auto result = p.ReceiveSignal(2);
        if (result < 0) return fail();
        if (!result) return;
        p.phase = Phase::Peer;
    }
    if (p.phase == Phase::Peer) {
        if (now >= p.sendAt) {
            if (p.registration.empty()) {
                p.Send(p.sockets.front(), p.rendezvous, 3);
            } else {
                ENetBuffer buffer{};
                buffer.data = p.registration.data();
                buffer.dataLength = p.registration.size();
                enet_socket_send(p.sockets.front(), &p.rendezvous, &buffer, 1);
            }
            p.sendAt = now + 150ms;
        }
        if (!p.registration.empty()) return;
        const auto result = p.ReceiveSignal(4);
        if (result < 0) return fail();
        if (!result) return;
        std::memcpy(&p.target.host, p.received.data() + 2, sizeof(p.target.host));
        const unsigned port = unsigned(p.received[6]) * 256 + p.received[7];
        if (!p.target.host || !port || port + Punch::portOffset > 65535) return fail();
        p.target.port = static_cast<std::uint16_t>(port + Punch::portOffset);
        p.phase = Phase::Probing;
        p.sendAt = {};
    }
    if (p.phase == Phase::Probing && now >= p.sendAt) {
        // The registered socket already has a valid mapping on a LAN or
        // endpoint-independent NAT. Probe it first, before opening other paths.
        if (now < p.predictAt) {
            p.Send(p.sockets.front(), p.target, 5);
        } else {
            auto target = p.target;
            if (!p.registration.empty()) target.port += Punch::portOffset;
            for (const auto fd : p.sockets) p.Send(fd, target, 5);
        }
        p.sendAt = now + 60ms;
    }
    const auto first = p.phase == Phase::Confirming ? p.winner : 0;
    const auto last = p.phase == Phase::Confirming ? p.winner + 1 : p.sockets.size();
    for (auto i = first; i < last; ++i) {
        // Also accept a confirmation as the first packet if the initial probe was lost.
        std::array<std::uint8_t, 64> bytes{};
        ENetBuffer buffer{};
        buffer.data = bytes.data();
        buffer.dataLength = bytes.size();
        ENetAddress from{};
        const auto count = enet_socket_receive(p.sockets[i], &from, &buffer, 1);
        if (count != static_cast<int>(p.wireSize) || from.host != p.target.host ||
            bytes[1] != 0 || (bytes[0] != 5 && bytes[0] != 6) ||
            !std::equal(p.packet.begin() + 2, p.packet.begin() + p.wireSize, bytes.begin() + 2)) continue;
        if (p.phase == Phase::Confirming && from.port != p.peer.port) continue;
        if (p.phase == Phase::Probing) {
            p.phase = Phase::Confirming;
            p.winner = i;
            p.peer = from;
            p.sendAt = {};
        }
        if (bytes[0] == 6 && p.confirmedAt == Punch::Clock::time_point{}) p.confirmedAt = now;
        break;
    }
    if (p.phase != Phase::Confirming) return;
    if (now >= p.sendAt) {
        p.Send(p.sockets[p.winner], p.peer, 6);
        p.sendAt = now + 30ms;
    }
    if (p.confirmedAt == Punch::Clock::time_point{} || now - p.confirmedAt < 150ms) return;
    // ENet 1.3.18 exposes ENetHost::socket. Transfer ownership once, after
    // probing has stopped. The same bound OS socket retains the NAT mapping.
    const auto fd = std::exchange(p.sockets[p.winner], ENET_SOCKET_NULL);
    enet_socket_destroy(socket_->socket);
    socket_->socket = fd;
    enet_socket_set_option(fd, ENET_SOCKOPT_RCVBUF, ENET_HOST_RECEIVE_BUFFER_SIZE);
    enet_socket_set_option(fd, ENET_SOCKOPT_SNDBUF, ENET_HOST_SEND_BUFFER_SIZE);
    enet_socket_get_address(fd, &socket_->address);
    punchPeerAddress_ = p.peer.host;
    punchPeerPort_ = p.peer.port;
    punch_.reset();
    try {
        BeginEnet(punchPeerAddress_, punchPeerPort_);
    } catch (const std::exception &e) {
        error_ = e.what();
    }
}

void NativeUdpTransport::SetPunchPeer(std::string_view endpoint)
{
    if (!punch_ || punch_->registration.empty() || punch_->phase != Punch::Phase::Peer) return;
    punch_->target = addressFor(false, endpoint);
    punch_->predictAt = punch_->target.port > 65535 - Punch::portOffset
        ? punch_->deadline : Punch::Clock::now() + std::chrono::milliseconds(180);
    punch_->phase = Punch::Phase::Probing;
    punch_->sendAt = {};
}

void NativeUdpTransport::FallBackToSwarm(NativeUdpSwarmGrant grant)
{
    if (swarm_) return;
    standbySwarm_ = std::move(grant);
    UseSwarm();
}

void NativeUdpTransport::UseSwarm()
{
    punch_.reset();
    punchDeadline_ = {};
    ready_ = false;
    incoming_.clear();
    error_.clear();
    try {
        const auto loopback = ENET_HOST_TO_NET_32(0x7f000001);
        const ENetAddress local{loopback, 0};
        // The existing ENet initialization outlives the replaced host.
        auto *host = enet_host_create(&local, 1, 2, 0, 0);
        if (!host) throw std::runtime_error("Swarm ENet listener failed");
        enet_host_destroy(socket_.release());
        socket_.reset(host);
        peer_ = nullptr;
        auto candidate = std::make_unique<Swarm>();
        auto grant = std::exchange(standbySwarm_, std::nullopt);
        candidate->Open(*grant, host->address);
        punchPeerAddress_ = candidate->local.host;
        punchPeerPort_ = candidate->local.port;
        swarm_ = std::move(candidate);
    } catch (const std::exception &e) {
        error_ = e.what();
    }
}

NativeUdpTransport::~NativeUdpTransport()
{
    if (peer_) enet_peer_disconnect_now(peer_, 0);
}

void NativeUdpTransport::RejectPeer()
{
    enet_peer_disconnect_now(std::exchange(peer_, nullptr), incompatible);
    if (!host_) error_ = "双方游戏版本不一致";
}

void NativeUdpTransport::Pump()
{
    if (!ready_ && !punch_ && punchDeadline_ != Punch::Clock::time_point{} &&
        (Failed() || Punch::Clock::now() >= punchDeadline_)) {
        punchDeadline_ = {};
        if (standbySwarm_) UseSwarm();
        else if (!Failed()) error_ = "N4 ENet 握手超时";
    }
    if (Failed() || Disconnected()) return;
    if (punch_) return PumpPunch();
    if (swarm_) {
        if (!swarm_->Pump()) {
            error_ = "Swarm UDP 中继注册超时";
            return;
        }
        if (!swarm_->registered) return;
        if (!host_ && !peer_) {
            try {
                BeginEnet(punchPeerAddress_, punchPeerPort_);
            } catch (const std::exception &e) {
                error_ = e.what();
                return;
            }
        }
    }
    ENetEvent event;
    for (std::size_t count = 0; count < queueLimit; ++count) {
        const auto result = enet_host_service(socket_.get(), &event, 0);
        if (result < 0) {
            error_ = "UDP 连接出错";
            return;
        }
        if (!result) break;
        switch (event.type) {
        case ENET_EVENT_TYPE_CONNECT: {
            peer_ = event.peer;
            initialLossEpoch_ = peer_->packetLossEpoch;
            if (host_ && (event.data != protocol || (punchPeerPort_ &&
                (peer_->address.host != punchPeerAddress_ || peer_->address.port != punchPeerPort_)))) {
                RejectPeer();
                break;
            }
            enet_peer_ping_interval(peer_, 500);
            enet_peer_timeout(peer_, 8, 4000, 8000);
            helloSentAt_ = enet_time_get();
            std::vector<std::uint8_t> hello(identity_.begin(), identity_.end());
            for (unsigned shift = 0; shift < 32; shift += 8)
                hello.push_back(static_cast<std::uint8_t>(run_ >> shift));
            if (!Send(control, hello.data(), hello.size())) error_ = "未能发送 UDP 握手";
            break;
        }
        case ENET_EVENT_TYPE_DISCONNECT:
            peer_ = nullptr;
            if (!host_ && !ready_) error_ = event.data == incompatible ? "双方游戏版本不一致" : "房主已结束等待";
            break;
        case ENET_EVENT_TYPE_RECEIVE: {
            std::unique_ptr<ENetPacket, void (*)(ENetPacket *)> packet(event.packet, enet_packet_destroy);
            const auto *data = packet->data;
            const auto size = packet->dataLength;
            if (ready_) {
                if (!size && event.channelID == control) finished_ = true;
                else if (size && incoming_.size() < queueLimit)
                    incoming_.push_back({{data, data + size}, event.channelID == inputs});
                else if (event.channelID == control) error_ = "UDP 控制消息无效";
            } else if (event.channelID == control) {
                if (size != identity_.size() + 4 ||
                    std::string_view(reinterpret_cast<const char *>(data), identity_.size()) != identity_) {
                    RejectPeer();
                    break;
                }
                std::uint32_t remoteRun = 0;
                for (unsigned byte = 0; byte < 4; ++byte)
                    remoteRun |= std::uint32_t(data[identity_.size() + byte]) << (8 * byte);
                if (host_ ? remoteRun != 0 : remoteRun == 0) {
                    RejectPeer();
                    break;
                }
                if (!host_) run_ = remoteRun;
                ready_ = true;
            }
            break;
        }
        default:
            break;
        }
        if (Failed() || Disconnected()) break;
    }
    if (peer_ && !initialLossEpoch_) initialLossEpoch_ = peer_->packetLossEpoch;
    if (peer_ && !ready_ && peer_->state == ENET_PEER_STATE_CONNECTED &&
        enet_time_get() - helloSentAt_ >= 5000) {
        enet_peer_disconnect_now(std::exchange(peer_, nullptr), 0);
        if (!host_) error_ = "UDP 握手超时";
    }
}

void NativeUdpTransport::RetainWhileWaiting()
{
    if (!IsOpen()) return;
    // Once both seats have accepted this route, an ACK gap is not a leave.
    // Keep ENet retries, bounded send queues and explicit disconnect events.
    // Both elapsed-time cutoffs must be disabled, including the retry limit.
    constexpr auto noDeadline = (std::numeric_limits<enet_uint32>::max)();
    enet_peer_timeout(peer_, 8, noDeadline, noDeadline);
}

std::optional<unsigned> NativeUdpTransport::RoundTripMs() const
{
    if (!IsOpen()) return {};
    return peer_->roundTripTime;
}

std::optional<unsigned> NativeUdpTransport::PacketLossPermille() const
{
    if (!IsOpen() || !initialLossEpoch_ || peer_->packetLossEpoch == initialLossEpoch_) return {};
    // ENet's smoothed loss estimate covers reliable packets.
    return (peer_->packetLoss * 1000u + ENET_PEER_PACKET_LOSS_SCALE / 2) / ENET_PEER_PACKET_LOSS_SCALE;
}

bool NativeUdpTransport::Send(std::uint8_t channel, const std::uint8_t *data, std::size_t size)
{
    if (!peer_ || !size || size > packetLimit || outgoingBytes_ + size > outgoingLimit) return false;
    const auto flags = channel == control ? ENET_PACKET_FLAG_RELIABLE : ENET_PACKET_FLAG_UNRELIABLE_FRAGMENT;
    auto *packet = enet_packet_create(data, size, flags);
    if (!packet) return false;
    if (enet_peer_send(peer_, channel, packet) != 0) {
        enet_packet_destroy(packet);
        return false;
    }
    outgoingBytes_ += size;
    packet->userData = &outgoingBytes_;
    packet->freeCallback = [](ENetPacket *freed) {
        *static_cast<std::size_t *>(freed->userData) -= freed->dataLength;
    };
    enet_host_flush(socket_.get());
    return true;
}

bool NativeUdpTransport::SendTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size)
{
    return peer == (host_ ? 1 : 0) && IsOpen() && Send(inputs, data, size);
}

bool NativeUdpTransport::SendRepairTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size)
{
    return peer == (host_ ? 1 : 0) && SendControl(data, size);
}

bool NativeUdpTransport::SendControl(const std::uint8_t *data, std::size_t size)
{
    return IsOpen() && Send(control, data, size);
}

// Gameplay rejects empty payloads. A reliable empty packet on the old
// ordered channel marks its last control/repair before a negotiated switch.
bool NativeUdpTransport::FinishSending()
{
    if (!IsOpen()) return false;
    auto *packet = enet_packet_create(nullptr, 0, ENET_PACKET_FLAG_RELIABLE);
    if (!packet) return false;
    if (enet_peer_send(peer_, control, packet) != 0) {
        enet_packet_destroy(packet);
        return false;
    }
    enet_host_flush(socket_.get());
    return true;
}

bool NativeUdpTransport::PollInput(std::vector<std::uint8_t> *packet)
{
    const auto next = std::find_if(incoming_.begin(),incoming_.end(),[](const Packet &p) { return p.input; });
    if (next == incoming_.end()) return false;
    *packet = std::move(next->bytes);
    incoming_.erase(next);
    return true;
}

bool NativeUdpTransport::Poll(std::vector<std::uint8_t> *packet)
{
    if (!IsOpen() || incoming_.empty()) return false;
    *packet = std::move(incoming_.front().bytes);
    incoming_.pop_front();
    return true;
}
}
