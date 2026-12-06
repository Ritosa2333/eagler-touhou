#pragma once
#include <algorithm>

namespace th17::multiplayer {
class TouchPredictionBudget {
public:
    enum class Decision { Predict, Deadline, Credit };

    Decision reserve(double now, double deadline, double estimated_ms) {
        // Spend up to 100 ms per second on optional prediction and its
        // likely replay. A small reserve permits a brief burst.
        credit_ms_ = std::min(capacity_ms, credit_ms_ + (now - updated_at_) / 10);
        updated_at_ = now;
        if (estimated_ms > deadline - now) return Decision::Deadline;
        if (estimated_ms > credit_ms_) return Decision::Credit;
        credit_ms_ -= estimated_ms;
        return Decision::Predict;
    }

    void repair_overran(double now) { credit_ms_ = 0; updated_at_ = now; }

private:
    static constexpr double capacity_ms = 18;
    double credit_ms_ = capacity_ms, updated_at_ = 0;
};
}
