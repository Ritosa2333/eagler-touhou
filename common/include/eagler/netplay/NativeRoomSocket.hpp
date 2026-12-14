#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <optional>
#include <string>
#include <variant>
#include <vector>

namespace Netplay
{
// Room signaling and spectator messages keep their application-owned format.
// Destruction releases polling, including a full unread receive queue.
class NativeRoomSocket final
{
public:
    using Binary = std::vector<std::byte>;
    using Message = std::variant<Binary, std::string>;

    explicit NativeRoomSocket(const std::string &url);
    ~NativeRoomSocket();
    bool IsOpen() const;
    bool IsClosed() const;
    // Request the close handshake. Destruction also releases unread messages.
    void Close();
    // Reopen a closed signaling socket with its verified trust roots.
    void Reconnect();
    void Send(std::string message);
    void Send(const std::uint8_t *data, std::size_t size);
    std::optional<Message> Receive();
    std::size_t BufferedAmount() const;
    std::size_t AvailableAmount() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

// The socket outlives this sender. Destruction cancels queued work and joins
// the worker before the caller closes the socket. A rejected enqueue leaves
// its argument intact so the caller can retry in the original order.
class NativeSpectatorSender final
{
public:
    explicit NativeSpectatorSender(NativeRoomSocket &socket);
    ~NativeSpectatorSender();
    bool Enqueue(std::vector<std::uint8_t> &&packet, bool terminal = false);
    bool Enqueue(std::string &&message);
    bool Failed() const;
    bool Pending() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
}
