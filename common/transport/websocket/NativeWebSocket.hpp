#pragma once

#include <rtc/websocket.hpp>
#include <string>

namespace Netplay::native
{
rtc::WebSocket::Configuration signalConfiguration(const std::string &url);
void closeWebSocket(rtc::WebSocket &socket);
}
