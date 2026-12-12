#pragma once
#include <eagler/netplay/RollbackJournal.hpp>
#include <array>
#include <memory>

namespace th16 {
class GameSession;

// 原址对象交给共享回滚日志，拥有动态数据的对象按类型保存。
class FrameState {
public:
    static constexpr unsigned limit = 12;
    FrameState();
    ~FrameState();
    static bool can_predict(const GameSession&);
    bool begin(GameSession&, unsigned frame);
    bool end(GameSession&);
    bool restore(GameSession&, unsigned frame);
    void confirm(unsigned frame);

private:
    struct Snapshot;
    std::array<std::unique_ptr<Snapshot>, limit> slots;
    Netplay::RollbackJournal journal;
};
}
