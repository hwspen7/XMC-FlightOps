#include "xmc/flight_phase.hpp"
#include <algorithm>
#include <cmath>
namespace xmc {
FlightPhase PhaseAnalysis::update(const PhaseInput& in, Clock::time_point now) {
    using P=FlightPhase;
    using namespace std::chrono_literals;
    if (last_ && (now<=*last_ || now-*last_>1s)) reset();
    last_=now;
    const auto valid=[](auto x){ return x && std::isfinite(*x); };
    auto candidate=P::Unknown;
    if (valid(in.on_ground) && *in.on_ground>.5) {
        // A high speed alone does not distinguish departure from rollout.
        const auto gs=in.ground_speed_knots;
        if (valid(gs)) {
            if (*gs<30) landed_=false;
            if (*gs<2) candidate=P::Ground;
            else if (*gs<30) candidate=P::Taxi;
            else if (landed_) candidate=P::Rollout;
            else if ((current_==P::Takeoff || current_==P::Rejected) &&
                     (current_==P::Rejected || *gs<peak_speed_-8)) candidate=P::Rejected;
            else if (current_==P::Takeoff || (*gs>=45 && departure_base_ && *gs>*departure_base_+5))
                candidate=P::Takeoff;
            else candidate=P::Ground;
            if (*gs<30 || !departure_base_) { departure_base_=*gs; peak_speed_=*gs; }
            peak_speed_=std::max(peak_speed_,*gs);
        } else candidate=P::Ground;
    } else if (valid(in.on_ground) && valid(in.agl_feet) && valid(in.vertical_speed_fpm)) {
        const auto agl=*in.agl_feet, vs=*in.vertical_speed_fpm;
        departure_base_.reset();
        if (agl<150 && vs< -100) candidate=P::Landing;
        else if (agl<1800 && vs< -150) candidate=P::Approach;
        else if (vs>300 && agl<1800 && (current_==P::Approach || current_==P::Landing || current_==P::GoAround))
            candidate=P::GoAround;
        else if (vs>300) candidate=P::Climb;
        else if (vs< -300) candidate=P::Descent;
        else candidate=agl>1800 ? P::Cruise : P::Level;
        if (agl>20 || current_==P::Landing || current_==P::Approach) landed_=true;
    }
    if (candidate==current_) { pending_=candidate; consecutive_=0; return current_; }
    if (candidate!=pending_) { pending_=candidate; candidate_since_=now; consecutive_=1; }
    else ++consecutive_;
    if (consecutive_>=3 && now-candidate_since_>=250ms) { current_=candidate; consecutive_=0; }
    return current_;
}
void PhaseAnalysis::reset() { *this=PhaseAnalysis{}; }
}
