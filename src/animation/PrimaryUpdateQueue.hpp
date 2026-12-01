#pragma once

#include <functional>
#include <iterator>
#include <list>
#include <memory>
#include <string>
#include <utility>

namespace th128::anm {

// Registered primary VMs share one queue. A VM saves its successor before
// updating, so a tail append does not extend a pass already at the tail.
class PrimaryUpdateQueue {
public:
    using Update = std::function<bool(std::string&)>;
    using Registration = std::shared_ptr<Update>;

    Registration add(Update update, bool head) {
        auto entry = std::make_shared<Update>(std::move(update));
        if (head)
            updates_.push_front(entry);
        else
            updates_.push_back(entry);
        return entry;
    }

    bool tick(std::string& error) {
        removeExpired();
        for (auto current = updates_.begin(); current != updates_.end();) {
            auto next = std::next(current);
            if (const auto update = current->lock(); update && !(*update)(error))
                return false;
            current = next;
        }
        return true;
    }

private:
    std::list<std::weak_ptr<Update>> updates_;

    void removeExpired() {
        updates_.remove_if([](const auto& entry) { return entry.expired(); });
    }
};

}
