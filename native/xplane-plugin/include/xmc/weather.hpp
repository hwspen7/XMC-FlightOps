#pragma once
#include "xmc/protocol.hpp"
#include "XPLMDataAccess.h"
#include <array>
#include <chrono>
#include <vector>

namespace xmc {
class RegionalWeather {
public:
    void resolve();
    bool available() const { return ready_; }
    bool apply(const LiveFrame&,std::chrono::steady_clock::time_point);
    void restore();
private:
    bool snapshot();
    bool ready_=false, saved_=false;
    XPLMDataRef mode_{}, immediate_{}, levels_{};
    std::array<XPLMDataRef,3> scalars_{}, arrays_{};
    std::array<float,3> old_{};
    std::array<std::vector<float>,3> original_{};
    std::vector<float> layers_;
    int mode_before_=0, immediate_before_=0;
    std::chrono::steady_clock::time_point next_{};
};
}
