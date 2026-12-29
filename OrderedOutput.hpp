#pragma once
#include <eagler/netplay/NativeRoomTransport.hpp>
#include <deque>
#include <stdexcept>

namespace th19::native {
// A reliable channel can close between Pump and SendControl. The signaling
// notification identifying the leaving player may arrive on a later pump.
class OrderedOutput {
    using Bytes = std::vector<std::uint8_t>;
    std::deque<Bytes> pending;
    bool transmit(const Bytes &bytes) {
        if (transport.BufferedAmount() > 256 * 1024)
            throw std::runtime_error("TH19 ordered channel congested");
        if (transport.SendControl(bytes.data(), bytes.size()))
            return true;
        transport.Pump();
        if (transport.PeerDisconnected() || transport.Recovering())
            return false;
        throw std::runtime_error("TH19 ordered channel unavailable");
    }

  public:
    Netplay::NativeRoomTransport transport;
    bool pump() {
        transport.Pump();
        if (transport.PeerDisconnected())
            return false;
        if (transport.Failed() || transport.Disconnected())
            throw std::runtime_error("TH19 transport failed");
        if (transport.IsOpen()) {
            while (!pending.empty() && transmit(pending.front()))
                pending.pop_front();
        }
        return !transport.PeerDisconnected();
    }
    void send(const Bytes &bytes) {
        if (transport.PeerDisconnected())
            return;
        if (pending.empty() && transmit(bytes))
            return;
        if (pending.size() >= 64)
            throw std::runtime_error("TH19 outgoing queue full");
        pending.push_back(bytes);
    }
    bool ready() const { return pending.empty() && transport.IsOpen(); }
};
} // namespace th19::native
