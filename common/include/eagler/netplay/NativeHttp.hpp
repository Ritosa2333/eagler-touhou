#pragma once

#include <cstddef>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace Netplay {
// Synchronous native HTTP. The caller retains POST bytes until return and runs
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

NativeHttpResponse GetNativeHttp(const NativeHttpRequest &request);
NativeHttpResponse PostNativeHttp(const NativeHttpRequest &request);

// One origin and one caller at a time. Cookies live in the HTTP handle only.
class NativeHttpSession {
public:
    explicit NativeHttpSession(std::string origin);
    ~NativeHttpSession();
    NativeHttpResponse Post(const NativeHttpRequest &request);
    bool HasCookie(std::string_view name) const;

private:
    struct State;
    std::unique_ptr<State> state;
};
}
