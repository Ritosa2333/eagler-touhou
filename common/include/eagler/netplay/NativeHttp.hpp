#pragma once

#include <cstddef>
#include <string>
#include <string_view>
#include <vector>

namespace Netplay {
// Synchronous native POST. The caller retains body bytes until return and runs
// network work outside the game loop. HTTP is restricted to literal 127.0.0.1.
struct NativeHttpRequest {
    std::string url;
    const char *fixedPath = nullptr;
    std::string_view body;
    std::vector<std::string> headers;
    std::size_t responseLimit = 1024;
    bool useProxy = true;
    long connectTimeoutMs = 4000;
    long timeoutMs = 14000;
};

struct NativeHttpResponse {
    long status = 0;
    bool complete = false; // False on transfer failure or response overflow, even with a received HTTP status.
    std::string body;
};

NativeHttpResponse PostNativeHttp(const NativeHttpRequest &request);
}
