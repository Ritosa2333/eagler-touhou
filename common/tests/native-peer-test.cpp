#include "NativePeerTransport.hpp"

#include <array>
#include <chrono>
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <thread>

namespace {
using Clock = std::chrono::steady_clock;
using Transport = Netplay::NativePeerTransport;
using namespace std::chrono_literals;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

void signal(Transport& source, Transport& destination, std::uint8_t player) {
    std::uint8_t target;
    rtc::variant<rtc::Description, rtc::Candidate> message{rtc::Candidate{}};
    while (source.PollSignal(target, message)) {
        if (auto* description = std::get_if<rtc::Description>(&message))
            destination.SetRemoteDescription(player, std::move(*description));
        else destination.AddRemoteCandidate(player, std::move(std::get<rtc::Candidate>(message)));
    }
}

void verifyCloseWithUnreadMessages(bool ordered = false) {
    auto sender = std::make_unique<Transport>("close-test", 0, 2, rtc::Configuration{}, ordered);
    auto receiver = std::make_unique<Transport>("close-test", 1, 2, rtc::Configuration{}, ordered);
    sender->AddPeer(1);
    receiver->AddPeer(0);
    auto deadline = Clock::now() + 10s;
    while (!sender->IsOpen() || !receiver->IsOpen()) {
        require(Clock::now() < deadline, "local RTC peers did not open");
        signal(*sender, *receiver, 0);
        signal(*receiver, *sender, 1);
        std::this_thread::sleep_for(1ms);
    }

    // Keep the application from reading its reliable lane, as on a results
    // screen. A full SDK receive queue must not prevent transport destruction.
    std::array<std::uint8_t, 64> packet{};
    unsigned accepted = 0;
    deadline = Clock::now() + 10s;
    while (accepted != 4096) {
        require(Clock::now() < deadline, "could not publish the unread-message fixture");
        packet[0] = std::uint8_t(accepted);
        packet[1] = std::uint8_t(accepted >> 8);
        const auto sent = ordered && !(accepted & 1)
            ? sender->SendTo(1, packet.data(), packet.size())
            : sender->SendControl(packet.data(), packet.size());
        if (sent) ++accepted;
        else std::this_thread::sleep_for(1ms);
    }
    std::this_thread::sleep_for(500ms);
    bool control = false;
    const auto message = receiver->PollMessage(control);
    const auto* bytes = message ? std::get_if<rtc::binary>(&*message) : nullptr;
    require(control && bytes && bytes->size() == packet.size() && (*bytes)[0] == rtc::byte{0} &&
            (*bytes)[1] == rtc::byte{0}, "receiver did not retain the first ordered packet");
    std::this_thread::sleep_for(100ms);
    std::printf("unread fixture sent=%u buffered=%zu\n", accepted, sender->BufferedAmount());

    const auto began = Clock::now();
    receiver.reset();
    sender.reset();
    const auto milliseconds = std::chrono::duration<double, std::milli>(Clock::now() - began).count();
    std::printf("unread fixture destroyed_ms=%.3f\n", milliseconds);
    require(milliseconds < 1000, "RTC teardown exceeded one second");
}
}

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    try { verifyCloseWithUnreadMessages(); verifyCloseWithUnreadMessages(true); }
    catch (const std::exception& error) { std::fprintf(stderr, "%s\n", error.what()); return 1; }
}
