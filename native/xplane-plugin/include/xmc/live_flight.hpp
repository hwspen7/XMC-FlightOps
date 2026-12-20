#pragma once
#include "xmc/weather.hpp"
#include "xmc/route_controls.hpp"
#include "xmc/incidents.hpp"
#include "xmc/cockpit.hpp"
#include "XPLMScenery.h"
#include "XPLMDataAccess.h"
#include "XPLMUtilities.h"
#include <array>
#include <chrono>
#include <string>

namespace xmc {
// All XPLM access is confined to the simulator thread.
class LiveFlight {
public:
    using Clock = std::chrono::steady_clock;
    void resolve();
    int route_capability() const { return route_.capability(); }
    std::string operations() const;
    bool physics() const { return active() && frame_.physics; }
    bool guard_controls() const { return physics(); }
    void note_blocked_command() { if(blocked_commands_<1000000000u) ++blocked_commands_; }
    bool cockpit_supported() const { return !player().path.empty(); }
    unsigned systems_applied() const { return cockpit_.applied(); }
    void accept(const Command&, bool armed, std::uint64_t utc_ms, Clock::time_point now);
    void tick(Clock::time_point now);
    void stop(bool failed = false, bool handover = false);
    std::uint64_t applied_at() const { return owned_ ? applied_ : 0; }
    bool active() const { return placing_ || owned_; }
    std::string telemetry() const;
private:
    struct Player {
        std::string path;
        bool operator==(const Player&) const = default;
    };
    Player player_;
    Player player() const;
    Incidents incidents_;
    int override_value() const;
    bool near_target() const;
    bool apply(double dt);
    XPLMDataRef path_{}, icao_{}, paused_{}, latitude_{}, longitude_{};
    XPLMCommandRef pause_{};
    XPLMDataRef sim_speed_{}, ground_speed_{}, sim_clock_{};
    bool clock_ready_{};
    std::uint32_t clock_corrections_{}, blocked_commands_{};
    bool enforce_clock();
    XPLMDataRef utc_day_{},utc_seconds_{},system_time_{};
    bool environment_ready_{}, environment_set_{};
    int saved_system_time_{};
    int scenery_status_{};
    Clock::time_point ground_probe_at_{};
    void sample_ground(Clock::time_point);
    bool set_environment();
    std::array<XPLMDataRef, 9> refs_{};
    bool available_ = false, placing_ = false, owned_ = false, failed_ = false;
    LiveFrame frame_{};
    std::uint64_t applied_{};
    bool preparing_{}, hold_{};
    std::uint32_t hold_count_{}, stale_commands_{}, loop_gap_ms_{}, command_gap_ms_{};
    Clock::time_point route_tick_{}, stall_start_{}, last_stall_{};
    std::uint64_t stall_barrier_{}, stall_observed_utc_{};
    std::uint32_t stall_ms_{}, stall_count_{};
    float last_physics_clock_{}, stall_clock_{};
    bool enroute_{}, short_stall_{}, paired_stall_{};
    bool stall_valid(Clock::time_point now, bool in_transit=false) const;
    bool stall_delivery_{};
    std::uint32_t stall_observed_ms_{}, stall_window_ms_{};
    std::uint32_t stall_wait_ms_{}, stall_age_ms_{}, watchdog_detail_{};
    void watchdog(int detail) { watchdog_detail_=detail; fail(7); }
    bool stationary_lease(Clock::time_point now) const;
    void enter_hold();
    int fault_{};
    void fail(int reason) { fault_=reason; stop(true); }
    RegionalWeather weather_;
    Cockpit cockpit_;
    RouteControls route_;
    XPLMProbeRef probe_{};
    void sample_terrain(Clock::time_point);
    Clock::time_point sampled_{};
    int clearance_{-9999};
    unsigned terrain_misses_{},terrain_attempts_{};
    int terrain_missing_mask_{};
    // Retry the exact same horizontal probe location, not a fabricated height.
    bool terrain_hit(double x,double y,double z,XPLMProbeInfo_t& info);
    Clock::time_point received_{}, started_{}, last_tick_{}, grace_{};
};
}
