#include <eagler/netplay/WebSocketTransport.hpp>
#include <eagler/netplay/BrowserPeerTransport.hpp>

#include <cassert>
#include <cstring>
#include <vector>

void TestNativeWebSocketStub()
{
#ifndef __EMSCRIPTEN__
    Netplay::WebSocketTransport transport;
    assert(!transport.Connect("ws://127.0.0.1/unused"));
    assert(transport.Failed());
    assert(!transport.IsOpen());
    assert(transport.LastError() == "WebSocket transport is only implemented for Web/Emscripten");

    const std::uint8_t byte = 1;
    assert(!transport.Send(&byte, 1));
    std::vector<std::uint8_t> packet;
    assert(!transport.Poll(&packet));
    assert(transport.BufferedAmount() == 0);
#endif
}

int main()
{
    TestNativeWebSocketStub();
    Netplay::BrowserPeerTransport transport({"mock", "native", "file", {true, false}});
    std::vector<std::uint8_t> packet;

    assert(!transport.IsOpen());
    assert(transport.Failed());
    assert(transport.BufferedAmount() == 0);
    assert(transport.BufferedInputAmount() == 0);
    assert(transport.BufferedControlAmount() == 0);
    assert(std::strcmp(transport.Mode(), "unsupported") == 0);
    assert(!transport.Poll(&packet));
    assert(!transport.Send(nullptr, 0));
    assert(!transport.SendTo(1, nullptr, 0));
    assert(!transport.SendRepairTo(1, nullptr, 0));
    assert(!transport.SendControl(nullptr, 0));
    assert(!transport.SendSpectator(nullptr, 0));
    assert(!transport.HasSpectators());
    assert(!transport.Connect("wss://example.invalid/relay", 0, 2));
    assert(transport.LastError() == "browser peer transport is Web-only");
    assert(!transport.ConnectSpectator("wss://example.invalid/relay", "spectator", 2));
}
