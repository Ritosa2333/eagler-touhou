#include <eagler/netplay/NativeUdpTransport.hpp>

#include <cassert>
#include <enet/enet.h>
#include <chrono>
#include <stdexcept>
#include <thread>

using Netplay::NativeUdpTransport;
using namespace std::chrono_literals;

template<class Done>
static bool pumpUntil(NativeUdpTransport &host, NativeUdpTransport &guest, Done done)
{
    const auto deadline = std::chrono::steady_clock::now() + 4s;
    while (std::chrono::steady_clock::now() < deadline) {
        host.Pump();
        guest.Pump();
        if (done()) return true;
        std::this_thread::sleep_for(1ms);
    }
    return false;
}

static void registeredPair(bool predicted)
{
    const auto registration = enet_socket_create(ENET_SOCKET_TYPE_DATAGRAM);
    ENetAddress server{};
    assert(registration != ENET_SOCKET_NULL && enet_address_set_host_ip(&server, "127.0.0.1") == 0);
    assert(enet_socket_bind(registration, &server) == 0 && enet_socket_get_address(registration, &server) == 0);
    assert(enet_socket_set_option(registration, ENET_SOCKOPT_NONBLOCK, 1) == 0);
    Netplay::NativeUdpPunchConfig config{"127.0.0.1:" + std::to_string(server.port), "123456", "127.0.0.2:1", {}, "A"};
    NativeUdpTransport host(true, config, "mock", 123);
    config.localAddress = "127.0.0.3:1";
    config.registration = "B";
    NativeUdpTransport guest(false, config, "mock", 123);
    std::string mapped[2];
    assert(pumpUntil(host, guest, [&] {
        ENetAddress from{};
        char id = 0;
        ENetBuffer data{};
        data.data = &id;
        data.dataLength = 1;
        if (enet_socket_receive(registration, &from, &data, 1) == 1 && (id == 'A' || id == 'B')) {
            // Simulate a NAT whose port is reachable only at the old +20 prediction.
            mapped[id-'A'] = std::string(id=='A' ? "127.0.0.2:" : "127.0.0.3:") + std::to_string(from.port - (predicted ? 20 : 0));
        }
        return !mapped[0].empty() && !mapped[1].empty();
    }));
    enet_socket_destroy(registration);
    host.SetPunchPeer(mapped[1]);
    guest.SetPunchPeer(mapped[0]);
    if (!pumpUntil(host, guest, [&] { return host.IsOpen() && guest.IsOpen(); }))
        throw std::runtime_error(std::string(predicted ? "predicted" : "mapped") + " pair failed " +
                                 host.LastError() + " / " + guest.LastError());
    assert(!host.UsesSwarm() && !guest.UsesSwarm());
}

static void silentRendezvous()
{
    const auto sink = enet_socket_create(ENET_SOCKET_TYPE_DATAGRAM);
    ENetAddress server{};
    assert(sink != ENET_SOCKET_NULL && enet_address_set_host_ip(&server, "127.0.0.1") == 0);
    assert(enet_socket_bind(sink, &server) == 0 && enet_socket_get_address(sink, &server) == 0);
    const auto address = "127.0.0.1:" + std::to_string(server.port);
    const Netplay::NativeUdpSwarmGrant grant{address, 14, address};
    Netplay::NativeUdpPunchConfig config{address, "123456", "127.0.0.1:1", {}, "A"};
    NativeUdpTransport direct(true, config, "mock", 123);
    config.swarm = grant;
    NativeUdpTransport fallback(true, config, "mock", 123);
    assert(!fallback.UsesSwarm() && !direct.Failed());
    const auto deadline = std::chrono::steady_clock::now() + 8s;
    while ((!direct.Failed() || !fallback.UsesSwarm()) && std::chrono::steady_clock::now() < deadline) {
        direct.Pump();
        fallback.Pump();
        std::this_thread::sleep_for(2ms);
    }
    assert(direct.Failed() && !direct.IsOpen() && !direct.UsesSwarm());
    assert(fallback.UsesSwarm() && !fallback.Failed() && !fallback.IsOpen());
    // An invalid grant must not publish a partly initialized relay or block a retry.
    direct.FallBackToSwarm({address, 14, "invalid"});
    assert(direct.Failed() && !direct.UsesSwarm());
    direct.FallBackToSwarm(grant);
    assert(!direct.Failed() && direct.UsesSwarm() && !direct.IsOpen());
    enet_socket_destroy(sink);
}

int main()
{
    const std::uint32_t run = 8675309;
    const std::string build = "test:1";
    std::unique_ptr<NativeUdpTransport> host;
    unsigned port = 0;
    // Avoid racing another local process between reserving and listening.
    for (port = 39100; port < 39130; ++port) {
        try {
            host = std::make_unique<NativeUdpTransport>(true, std::to_string(port), build, run);
            break;
        } catch (const std::runtime_error &) {}
    }
    assert(host);
    const auto endpoint = "127.0.0.1:" + std::to_string(port);

    {
        NativeUdpTransport oldGuest(false, endpoint, "test:0", 0);
        assert(pumpUntil(*host, oldGuest, [&] { return oldGuest.Failed(); }));
        assert(!host->IsOpen() && !host->Failed());
    }
    {
        NativeUdpTransport guest(false, endpoint, build, 0);
        assert(pumpUntil(*host, guest, [&] { return host->IsOpen() && guest.IsOpen(); }));
        assert(guest.Run() == run && host->RoundTripMs().has_value());
        const std::vector<std::uint8_t> control{7, 11}, input{13, 17};
        assert(host->SendControl(control.data(), control.size()));
        assert(!guest.SendTo(1, input.data(), input.size()));
        assert(guest.SendTo(0, input.data(), input.size()));
        std::vector<std::uint8_t> hostPacket, guestPacket;
        assert(pumpUntil(*host, guest, [&] {
            if (hostPacket.empty()) host->Poll(&hostPacket);
            if (guestPacket.empty()) guest.Poll(&guestPacket);
            return !hostPacket.empty() && !guestPacket.empty() && !host->BufferedAmount();
        }));
        assert(hostPacket == input && guestPacket == control);
        host->RetainWhileWaiting();
        guest.RetainWhileWaiting();
        // Pause the guest's receive loop for longer than both ENet's
        // startup timeout and the room's input watchdog. Advance only the
        // test process's ENet clock. The sockets and packets are real.
        assert(host->SendRepairTo(1,control.data(),control.size()));
        const auto start = enet_time_get();
        for (unsigned ms = 100; ms <= 20'000; ms += 100) {
            enet_time_set(start + ms);
            host->Pump();
            assert(host->IsOpen() && !host->Disconnected());
        }
        guestPacket.clear();
        assert(pumpUntil(*host, guest, [&] {
            if (guestPacket.empty()) guest.Poll(&guestPacket);
            return !guestPacket.empty() && !host->BufferedAmount();
        }));
        assert(guestPacket == control && guest.Run() == run);
        assert(!guest.Poll(&guestPacket));
        assert(guest.SendTo(0,input.data(),input.size()));
        assert(pumpUntil(*host, guest, [&] { return host->PollInput(&hostPacket); }));
        assert(hostPacket == input);

        assert(host->SendRepairTo(1,control.data(),control.size()));
        assert(host->SendTo(1,input.data(),input.size()));
        assert(host->FinishSending());
        assert(pumpUntil(*host,guest,[&] { return guest.PeerFinished(); }));
        assert(!guest.FinishedReceiving());
        assert(guest.PollInput(&guestPacket) && guestPacket == input);
        assert(!guest.PollInput(&guestPacket));
        assert(guest.Poll(&guestPacket) && guestPacket == control);
        assert(guest.FinishedReceiving() && !guest.Poll(&guestPacket));
        // The guest closes before the host. A new listener can then reuse the port.
    }
    const auto deadline = std::chrono::steady_clock::now() + 4s;
    while (!host->Disconnected() && std::chrono::steady_clock::now() < deadline) {
        host->Pump();
        std::this_thread::sleep_for(1ms);
    }
    assert(host->Disconnected());
    host.reset();
    NativeUdpTransport reopened(true, std::to_string(port), build, run);
    assert(!reopened.IsOpen() && !reopened.Failed());
    registeredPair(false);
    registeredPair(true);
    silentRendezvous();
}
