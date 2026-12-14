#pragma once

#include <functional>
#include <nlohmann/json_fwd.hpp>

namespace Netplay {

// One instance per connection. The worker owns negotiation until Pump adopts
// the route. All later callbacks run on the pumping thread.
struct RoomService {
    using Send = std::function<bool(const nlohmann::json&)>;
    virtual ~RoomService() = default;
    virtual void Negotiated(const nlohmann::json&) = 0;
    virtual void Receive(const nlohmann::json&) = 0;
    virtual void Flush(const Send&) = 0;
};

} // namespace Netplay
