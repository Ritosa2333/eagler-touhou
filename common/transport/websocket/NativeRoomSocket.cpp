#include <eagler/netplay/NativeRoomSocket.hpp>
#include <rtc/websocket.hpp>

#if defined(_WIN32) && !defined(RTC_HAS_VERIFIED_WEBSOCKET_TLS)
#error "Windows room transport requires the TLS patch in common/third_party/libdatachannel"
#endif

#include <chrono>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <utility>

#ifdef _WIN32
#include <windows.h>
#include <wincrypt.h>
#endif

namespace Netplay
{
namespace
{
using Clock = std::chrono::steady_clock;

rtc::WebSocket::Configuration signalConfiguration(const std::string &url)
{
    rtc::WebSocket::Configuration config;
#ifdef _WIN32
    if (url.rfind("wss://", 0) == 0) {
        const auto roots = CertOpenSystemStoreW(0, L"ROOT");
        if (!roots) throw std::runtime_error("Cannot open the Windows root certificate store");
        std::string pem;
        for (PCCERT_CONTEXT certificate = nullptr; (certificate = CertEnumCertificatesInStore(roots, certificate));) {
            constexpr DWORD format = CRYPT_STRING_BASE64HEADER;
            DWORD size = 0;
            if (!CryptBinaryToStringA(certificate->pbCertEncoded, certificate->cbCertEncoded, format, nullptr, &size))
                continue;
            std::string encoded(size, '\0');
            if (CryptBinaryToStringA(certificate->pbCertEncoded, certificate->cbCertEncoded, format, encoded.data(), &size))
                pem.append(encoded.data(), size);
        }
        CertCloseStore(roots, 0);
        if (pem.empty()) throw std::runtime_error("No Windows root certificates are available");
        config.caCertificatePemFile = std::move(pem);
    }
#else
    (void)url;
#endif
    return config;
}

void closeWebSocket(rtc::WebSocket &socket)
{
    // onMessage drains pending messages and consumes further arrivals. Otherwise
    // forceClose can wait for a receive callback blocked on its full SDK queue.
    socket.onMessage([](rtc::message_variant) {});
    socket.forceClose();
}
}

struct NativeRoomSocket::Impl {
    explicit Impl(const std::string &url): url(url), config(signalConfiguration(url)) {
        connect(std::chrono::seconds(10));
    }
    void connect(std::chrono::milliseconds timeout) {
        config.connectionTimeout = timeout;
        auto next = std::make_unique<rtc::WebSocket>(config);
        next->open(url);
        socket = std::move(next);
    }
    ~Impl() {
        try { closeWebSocket(*socket); }
        catch (const std::exception &) {}
    }

    const std::string url;
    rtc::WebSocket::Configuration config;
    std::unique_ptr<rtc::WebSocket> socket;
};

NativeRoomSocket::NativeRoomSocket(const std::string &url): impl_(std::make_unique<Impl>(url)) {}
NativeRoomSocket::~NativeRoomSocket() = default;
void NativeRoomSocket::Reconnect() {
    if (!IsClosed()) throw std::logic_error("Room socket is still connected");
    impl_->connect(std::chrono::milliseconds(2500));
}
bool NativeRoomSocket::IsOpen() const { return impl_->socket->isOpen(); }
bool NativeRoomSocket::IsClosed() const { return impl_->socket->isClosed(); }
void NativeRoomSocket::Close() { impl_->socket->close(); }
void NativeRoomSocket::Send(std::string message) { impl_->socket->send(std::move(message)); }
void NativeRoomSocket::Send(const std::uint8_t *data, std::size_t size) {
    impl_->socket->send(reinterpret_cast<const rtc::byte *>(data), size);
}
std::optional<NativeRoomSocket::Message> NativeRoomSocket::Receive() { return impl_->socket->receive(); }
std::size_t NativeRoomSocket::BufferedAmount() const { return impl_->socket->bufferedAmount(); }
std::size_t NativeRoomSocket::AvailableAmount() const { return impl_->socket->availableAmount(); }

struct NativeSpectatorSender::Impl {
    using Bytes = std::vector<std::uint8_t>;
    using Packet = std::variant<Bytes, std::string>;
    static constexpr std::size_t maxBuffered = 65536, terminalReserve = 6;

    explicit Impl(NativeRoomSocket &socket): socket_(socket), thread_([this] { Run(); }) {}
    ~Impl() {
        {
            std::lock_guard lock(mutex_);
            closing_ = true;
        }
        wake_.notify_one();
        thread_.join();
    }

    template<class Payload> bool Enqueue(Payload &&payload, bool terminal) {
        const auto size = payload.size();
        {
            std::lock_guard lock(mutex_);
            const auto limit = maxBuffered + (terminal ? terminalReserve : 0);
            if (failed_ || queued_ > limit || size > limit - queued_) return false;
            queue_.emplace_back(std::forward<Payload>(payload));
            queued_ += size;
        }
        wake_.notify_one();
        return true;
    }

    bool Failed() const {
        std::lock_guard lock(mutex_);
        return failed_;
    }
    bool Pending() const {
        std::lock_guard lock(mutex_);
        return queued_ != 0;
    }

private:
    static std::size_t Size(const Packet &packet) {
        return std::visit([](const auto &data) { return data.size(); }, packet);
    }
    void Run() {
        std::unique_lock lock(mutex_);
        Clock::time_point blockedSince{};
        for (;;) {
            wake_.wait(lock, [this] { return closing_ || !queue_.empty(); });
            if (closing_) return;
            const auto size = Size(queue_.front());
            const auto buffered = socket_.BufferedAmount();
            if (!socket_.IsOpen() || (blockedSince != Clock::time_point{} && Clock::now() - blockedSince >= std::chrono::seconds(15))) {
                Fail();
                return;
            }
            if (buffered && size + buffered > maxBuffered) {
                if (blockedSince == Clock::time_point{}) blockedSince = Clock::now();
                wake_.wait_for(lock, std::chrono::milliseconds(2), [this] { return closing_; });
                continue;
            }
            blockedSince = {};
            auto packet = std::move(queue_.front());
            queue_.pop_front();
            lock.unlock();
            try {
                if (auto *text = std::get_if<std::string>(&packet)) socket_.Send(std::move(*text));
                else {
                    const auto &data = std::get<Bytes>(packet);
                    socket_.Send(data.data(), size);
                }
            } catch (const std::exception &) {
                lock.lock();
                Fail();
                return;
            }
            lock.lock();
            queued_ -= size;
        }
    }
    void Fail() {
        failed_ = true;
        queued_ = 0;
        queue_.clear();
    }

    NativeRoomSocket &socket_;
    mutable std::mutex mutex_;
    std::condition_variable wake_;
    std::deque<Packet> queue_;
    std::size_t queued_ = 0;
    bool closing_ = false, failed_ = false;
    std::thread thread_;
};

NativeSpectatorSender::NativeSpectatorSender(NativeRoomSocket &socket): impl_(std::make_unique<Impl>(socket)) {}
NativeSpectatorSender::~NativeSpectatorSender() = default;
bool NativeSpectatorSender::Enqueue(std::vector<std::uint8_t> &&packet, bool terminal) { return impl_->Enqueue(std::move(packet), terminal); }
bool NativeSpectatorSender::Enqueue(std::string &&message) { return impl_->Enqueue(std::move(message), false); }
bool NativeSpectatorSender::Failed() const { return impl_->Failed(); }
bool NativeSpectatorSender::Pending() const { return impl_->Pending(); }
}
