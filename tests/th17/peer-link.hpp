#pragma once
#include "Session.hpp"
#include <array>
#include <deque>
#include <vector>

namespace {
struct Link final : Netplay::PeerTransport {
    std::array<Link*, Netplay::MAX_PLAYERS> links{};
    std::deque<std::vector<std::uint8_t>> inbox;
    bool mute_input = false;

    bool IsOpen() const override { return true; }
    bool Failed() const override { return false; }
    std::size_t BufferedAmount() const override { return 0; }
    bool SendTo(std::uint8_t peer, const std::uint8_t* data, std::size_t size) override {
        if (!links[peer]) return false;
        if (!mute_input) links[peer]->inbox.emplace_back(data, data + size);
        return true;
    }
    bool SendRepairTo(std::uint8_t peer, const std::uint8_t* data, std::size_t size) override {
        return SendTo(peer, data, size);
    }
    bool SendControl(const std::uint8_t* data, std::size_t size) override {
        for (auto* link : links) {
            if (link) link->inbox.emplace_back(data, data + size);
        }
        return true;
    }
    bool Poll(std::vector<std::uint8_t>* packet) override {
        if (inbox.empty()) return false;
        *packet = std::move(inbox.front());
        inbox.pop_front();
        return true;
    }
};
}
