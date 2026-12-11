#include <eagler/netplay/NativeHttp.hpp>
#include <curl/curl.h>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <optional>
#include <utility>
#ifdef _WIN32
#include <windows.h>
#include <winhttp.h>
#endif

namespace Netplay {
namespace {
struct CurlRuntime {
    bool ready = curl_global_init(CURL_GLOBAL_ALL) == CURLE_OK;
    ~CurlRuntime() { if (ready) curl_global_cleanup(); }
};

using CurlText = std::unique_ptr<char, decltype(&curl_free)>;
using CurlHandle = std::unique_ptr<CURL, decltype(&curl_easy_cleanup)>;
CurlText urlPart(CURLU *url, CURLUPart part)
{
    char *value = nullptr;
    curl_url_get(url, part, &value, 0);
    return CurlText(value, curl_free);
}

#ifdef _WIN32
std::optional<std::string> systemProxy(const std::string &url)
{
    // HTTP transfer is portable. Windows remains responsible for selecting
    // the system proxy, including PAC and destination-specific bypass rules.
    using Handle = std::unique_ptr<void, decltype(&WinHttpCloseHandle)>;
    Handle session(WinHttpOpen(L"Eagler Touhou", WINHTTP_ACCESS_TYPE_NO_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0), WinHttpCloseHandle);
    if (!session || !WinHttpSetTimeouts(session.get(), 2000, 4000, 4000, 4000)) return std::nullopt;
    const auto count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, url.c_str(), -1, nullptr, 0);
    if (!count) return std::nullopt;
    std::wstring wide(count, L'\0');
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, url.c_str(), -1, wide.data(), count)) return std::nullopt;
    WINHTTP_AUTOPROXY_OPTIONS options{};
    options.dwFlags = WINHTTP_AUTOPROXY_ALLOW_STATIC | WINHTTP_AUTOPROXY_ALLOW_AUTOCONFIG | WINHTTP_AUTOPROXY_ALLOW_CM;
    WINHTTP_PROXY_INFO info{};
    if (!WinHttpGetProxyForUrl(session.get(), wide.c_str(), &options, &info)) return std::nullopt;
    const std::unique_ptr<void, decltype(&GlobalFree)> proxy(info.lpszProxy, GlobalFree), bypass(info.lpszProxyBypass, GlobalFree);
    if (info.dwAccessType == WINHTTP_ACCESS_TYPE_NO_PROXY) return std::string{};
    if (!info.lpszProxy) return std::nullopt;
    const std::wstring proxies(info.lpszProxy);
    const auto first = proxies.substr(0, proxies.find_first_of(L"; \t"));
    const auto size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, first.c_str(), -1, nullptr, 0, nullptr, nullptr);
    if (size <= 1) return std::nullopt;
    std::string result(size, '\0');
    if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, first.c_str(), -1, result.data(), size, nullptr, nullptr)) return std::nullopt;
    result.pop_back();
    return result;
}

bool environmentProxy(bool secure)
{
    for (const auto name : {secure ? "https_proxy" : "http_proxy", secure ? "HTTPS_PROXY" : "HTTP_PROXY", "all_proxy", "ALL_PROXY"}) {
        const auto value = std::getenv(name);
        if (value && *value) return true;
    }
    return false;
}
#endif

struct HttpResponseBuffer {
    explicit HttpResponseBuffer(std::size_t limit) : bytes(limit) {}
    std::vector<char> bytes;
    std::size_t used = 0;
    static std::size_t Write(char *data, std::size_t size, std::size_t count, void *context)
    {
        auto &body = *static_cast<HttpResponseBuffer *>(context);
        if (size && count > (body.bytes.size() - body.used) / size) return 0;
        const auto length = size * count;
        if (length) std::memcpy(body.bytes.data() + body.used, data, length);
        body.used += length;
        return length;
    }
};

NativeHttpResponse transfer(const NativeHttpRequest &config, CURL *request, bool session, bool post)
{
    if (!request) return {};
    const auto &origin = config.url;
    const std::unique_ptr<CURLU, decltype(&curl_url_cleanup)> url(curl_url(), curl_url_cleanup);
    if (!url) return {};
    if (curl_url_set(url.get(), CURLUPART_URL, origin.c_str(), CURLU_DISALLOW_USER) != CURLUE_OK) return {400};
    const auto scheme = urlPart(url.get(), CURLUPART_SCHEME), host = urlPart(url.get(), CURLUPART_HOST);
    if (!scheme || !host) return {400};
    const bool secure = std::strcmp(scheme.get(), "https") == 0;
    const auto authority = origin.find("://");
    if (!secure && (std::strcmp(scheme.get(), "http") || std::strcmp(host.get(), "127.0.0.1") ||
        authority == std::string::npos || origin.compare(authority + 3, 9, "127.0.0.1") != 0)) return {400};
    if (config.fixedPath && (curl_url_set(url.get(), CURLUPART_PATH, config.fixedPath, 0) != CURLUE_OK ||
        curl_url_set(url.get(), CURLUPART_QUERY, nullptr, 0) != CURLUE_OK ||
        curl_url_set(url.get(), CURLUPART_FRAGMENT, nullptr, 0) != CURLUE_OK)) return {400};
    const auto endpoint = urlPart(url.get(), CURLUPART_URL);
    std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headers(nullptr, curl_slist_free_all);
    const auto addHeader = [&](const char *value) {
        auto next = curl_slist_append(headers.get(), value);
        if (!next) return false;
        headers.release(); headers.reset(next);
        return true;
    };
    if (!endpoint || !request || !addHeader("Expect:")) return {};
    for (const auto &header : config.headers) if (!addHeader(header.c_str())) return {};
    HttpResponseBuffer body(config.responseLimit);
    const auto option = [&](auto name, auto value) { return curl_easy_setopt(request, name, value) == CURLE_OK; };
    if (!option(CURLOPT_URL, endpoint.get()) || !option(CURLOPT_PROTOCOLS_STR, "http,https") ||
        !option(CURLOPT_FOLLOWLOCATION, 0L) || !option(CURLOPT_NETRC, long(CURL_NETRC_IGNORED)) ||
        !option(CURLOPT_NOSIGNAL, 1L) || !option(CURLOPT_CONNECTTIMEOUT_MS, config.connectTimeoutMs) ||
        !option(CURLOPT_TIMEOUT_MS, config.timeoutMs) || !option(CURLOPT_LOW_SPEED_LIMIT, 1L) || !option(CURLOPT_LOW_SPEED_TIME, 4L) ||
        !option(CURLOPT_SSL_VERIFYPEER, 1L) || !option(CURLOPT_SSL_VERIFYHOST, 2L) ||
        !option(CURLOPT_USERAGENT, "Eagler Touhou") || !option(CURLOPT_HTTPHEADER, headers.get()) ||
        !option(CURLOPT_WRITEFUNCTION, &HttpResponseBuffer::Write) || !option(CURLOPT_WRITEDATA, &body)) return {};
    if (post && (!option(CURLOPT_POSTFIELDS, config.body.data()) ||
        !option(CURLOPT_POSTFIELDSIZE_LARGE, static_cast<curl_off_t>(config.body.size())))) return {};
    if (const auto ca = std::getenv("SSL_CERT_FILE"); ca && *ca && !option(CURLOPT_CAINFO, ca)) return {};
    if (session && !option(CURLOPT_COOKIEFILE, "")) return {};
    if (!config.useProxy && !option(CURLOPT_PROXY, "")) return {};
#ifdef _WIN32
    if (config.useProxy && !environmentProxy(secure)) {
        const auto proxy = systemProxy(endpoint.get());
        if (!proxy || !option(CURLOPT_PROXY, proxy->c_str())) return {};
    }
#endif
    const auto transferred = curl_easy_perform(request);
    long status = 0;
    if (curl_easy_getinfo(request, CURLINFO_RESPONSE_CODE, &status) != CURLE_OK) return {};
    NativeHttpResponse response;
    response.status = status;
    response.complete = transferred == CURLE_OK;
    if (response.complete && body.used) response.body.assign(body.bytes.data(), body.used);
    return response;
}
}

NativeHttpResponse GetNativeHttp(const NativeHttpRequest &config)
{
    const CurlRuntime runtime;
    const CurlHandle request(runtime.ready ? curl_easy_init() : nullptr, curl_easy_cleanup);
    return transfer(config, request.get(), false, false);
}

NativeHttpResponse PostNativeHttp(const NativeHttpRequest &config)
{
    const CurlRuntime runtime;
    const CurlHandle request(runtime.ready ? curl_easy_init() : nullptr, curl_easy_cleanup);
    return transfer(config, request.get(), false, true);
}

struct NativeHttpSession::State {
    explicit State(std::string address) : origin(std::move(address)) {}
    const std::string origin;
    const CurlRuntime runtime;
    const CurlHandle request{runtime.ready ? curl_easy_init() : nullptr, curl_easy_cleanup};
};

NativeHttpSession::NativeHttpSession(std::string origin) : state(std::make_unique<State>(std::move(origin))) {}
NativeHttpSession::~NativeHttpSession() = default;

NativeHttpResponse NativeHttpSession::Post(const NativeHttpRequest &config)
{
    if (config.url != state->origin || !config.fixedPath || !state->request) return {};
    curl_easy_reset(state->request.get());
    return transfer(config, state->request.get(), true, true);
}

bool NativeHttpSession::HasCookie(std::string_view name) const
{
    if (!state->request) return false;
    curl_slist *cookies = nullptr;
    if (curl_easy_getinfo(state->request.get(), CURLINFO_COOKIELIST, &cookies) != CURLE_OK) return false;
    const std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> owner(cookies, curl_slist_free_all);
    for (auto *item = cookies; item; item = item->next) {
        const std::string_view line(item->data);
        const auto value = line.rfind('\t');
        if (value == std::string_view::npos || value == 0 || value + 1 == line.size()) continue;
        const auto field = line.rfind('\t', value - 1);
        if (field != std::string_view::npos && line.substr(field + 1, value - field - 1) == name) return true;
    }
    return false;
}
}
