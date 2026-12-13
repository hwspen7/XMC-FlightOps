#pragma once
#include <string_view>
namespace xmc {
// Targeted simulator commands only. Never capture camera, view, pause or quit.
inline constexpr std::string_view guarded_flight_commands[] = {
    "sim/operation/flightmodel_speed_change", "sim/operation/ground_speed_change",
    "sim/operation/freeze_toggle", "sim/operation/toggle_ai_flies",
    "sim/replay/replay_toggle", "sim/replay/replay_off",
    "sim/operation/reset_flight", "sim/operation/reset_to_runway", "sim/operation/go_next_runway",
    "sim/engines/throttle_up", "sim/engines/throttle_down", "sim/engines/throttle_max", "sim/engines/throttle_min",
    "sim/engines/throttle_up_1", "sim/engines/throttle_down_1", "sim/engines/throttle_up_2", "sim/engines/throttle_down_2",
    "sim/engines/thrust_reverse_toggle", "sim/engines/thrust_reverse_toggle_1", "sim/engines/thrust_reverse_toggle_2",
    "sim/flight_controls/flaps_up", "sim/flight_controls/flaps_down", "sim/flight_controls/flaps_0", "sim/flight_controls/flaps_1",
    "sim/flight_controls/landing_gear_toggle", "sim/flight_controls/landing_gear_up", "sim/flight_controls/landing_gear_down",
    "sim/flight_controls/brakes_max", "sim/flight_controls/brakes_regular",
    "sim/flight_controls/brakes_toggle_max", "sim/flight_controls/brakes_toggle_regular",
    "sim/flight_controls/speed_brakes_up_one", "sim/flight_controls/speed_brakes_down_one",
    "sim/flight_controls/pitch_trim_up", "sim/flight_controls/pitch_trim_down", "sim/flight_controls/pitch_trim_takeoff",
    "sim/flight_controls/aileron_trim_left", "sim/flight_controls/aileron_trim_right", "sim/flight_controls/aileron_trim_center",
    "sim/flight_controls/rudder_trim_left", "sim/flight_controls/rudder_trim_right", "sim/flight_controls/rudder_trim_center",
    "sim/autopilot/servos_toggle", "sim/autopilot/servos_on", "sim/autopilot/servos_off",
    "sim/autopilot/autothrottle_toggle", "sim/autopilot/autothrottle_on", "sim/autopilot/autothrottle_off",
    "sim/autopilot/heading", "sim/autopilot/altitude_hold", "sim/autopilot/vertical_speed", "sim/autopilot/approach",
};
constexpr bool block_flight_command(std::string_view name, bool physics, bool internal) {
    if(!physics || internal) return false;
    for(auto command:guarded_flight_commands) if(command==name) return true;
    return false;
}
}
