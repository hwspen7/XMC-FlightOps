#pragma once
#include <array>
#include <string>
#include <string_view>
#include "XPLMDataAccess.h"
namespace xmc {
class Telemetry {
public:
    void resolve();
    std::string packet(std::string_view token, bool armed) const;
private:
    struct Field {
        const char* key;
        const char* path;
        double scale;
        int array_index;
        XPLMDataRef reference = nullptr;
    };
    static constexpr std::size_t field_count = 118;
    std::array<Field, 12> channels_{{
        {"engFlow", "sim/cockpit2/engine/indicators/fuel_flow_kg_sec", 1, -1},
        {"engEgt", "sim/flightmodel2/engines/EGT_deg_cel", 1, -1},
        {"engN1", "sim/cockpit2/engine/indicators/N1_percent", 1, -1},
        {"engRPM", "sim/flightmodel2/engines/engine_rotation_speed_rad_sec", 9.5492965855, -1},
        {"engPower", "sim/cockpit2/engine/indicators/power_watts", 1, -1},
        {"engThrust", "sim/cockpit2/engine/indicators/thrust_n", 1, -1},
        {"engThrottle", "sim/cockpit2/engine/actuators/throttle_ratio", 1, -1},
        {"wheelGround", "sim/flightmodel2/gear/on_ground", 1, -1},
        {"wheelX", "sim/aircraft/parts/acf_gear_latE", 1, -1},
        {"wheelRadius", "sim/aircraft/parts/acf_gear_tirrad", 1, -1},
        {"wheelForce", "sim/flightmodel2/gear/tire_vertical_force_n_mtr", 1, -1},
        {"wheelDeploy", "sim/flightmodel2/gear/deploy_ratio", 1, -1},
    }};
    XPLMDataRef wind_heights_ = nullptr;
    XPLMDataRef shear_ = nullptr;
    XPLMDataRef turbulence_ = nullptr;
    XPLMDataRef engine_count_ = nullptr;
    XPLMDataRef aircraft_icao_ = nullptr;
    std::array<Field, field_count> fields_{{
        {"generatorNominalV", "sim/aircraft/electrical/acf_nom_gen_volt", 1, -1},
        {"maxCabinDifferentialPa", "sim/aircraft/overflow/acf_max_press_diff", 1, -1},
        {"engineCount", "sim/aircraft/engine/acf_num_engines", 1, -1},
        {"gearRetractable", "sim/aircraft/gear/acf_gear_retract", 1, -1},
        {"gearSkids", "sim/aircraft/gear/acf_gear_is_skid", 1, -1},
        {"airDensity", "sim/weather/rho", 1, -1},
        {"ambientPa", "sim/weather/aircraft/barometer_current_pas", 1, -1},
        {"windVerticalMs", "sim/weather/aircraft/wind_now_y_msc", 1, -1},
        {"simRate", "sim/time/sim_speed_actual", 1, -1},
        {"liftN", "sim/flightmodel/forces/lift_path_axis", 1, -1},
        {"dragN", "sim/flightmodel/forces/drag_path_axis", 1, -1},
        {"sideN", "sim/flightmodel/forces/side_path_axis", 1, -1},
        {"navLateralValid", "sim/cockpit2/radios/indicators/nav1_display_horizontal", 1, -1},
        {"navVerticalValid", "sim/cockpit2/radios/indicators/nav1_display_vertical", 1, -1},
        {"navAidType", "sim/cockpit2/radios/indicators/nav1_type", 1, -1},
        {"localVx", "sim/flightmodel/position/local_vx", 1, -1},
        {"localAx", "sim/flightmodel/position/local_ax", 1, -1},
        {"localVy", "sim/flightmodel/position/local_vy", 1, -1},
        {"localAy", "sim/flightmodel/position/local_ay", 1, -1},
        {"localVz", "sim/flightmodel/position/local_vz", 1, -1},
        {"localAz", "sim/flightmodel/position/local_az", 1, -1},
        {"rollMomentNm", "sim/flightmodel/forces/L_aero", 1, -1},
        {"pitchMomentNm", "sim/flightmodel/forces/M_aero", 1, -1},
        {"yawMomentNm", "sim/flightmodel/forces/N_aero", 1, -1},

        {"windSpeedKnots", "sim/weather/aircraft/wind_now_speed_msc", 1.943844492, -1},
        {"windFromTrueDegrees", "sim/weather/aircraft/wind_now_direction_degt", 1, -1},
        {"normalLoadG", "sim/flightmodel2/misc/gforce_normal", 1, -1},
        {"outsideAirTempC", "sim/cockpit2/temperature/outside_air_temp_degc", 1, -1},
        {"n2LeftPercent", "sim/cockpit2/engine/indicators/N2_percent", 1, 0},
        {"n2RightPercent", "sim/cockpit2/engine/indicators/N2_percent", 1, 1},
        {"egtLeftC", "sim/flightmodel2/engines/EGT_deg_cel", 1, 0},
        {"egtRightC", "sim/flightmodel2/engines/EGT_deg_cel", 1, 1},
        {"fuelFlowLeftKgS", "sim/cockpit2/engine/indicators/fuel_flow_kg_sec", 1, 0},
        {"fuelFlowRightKgS", "sim/cockpit2/engine/indicators/fuel_flow_kg_sec", 1, 1},
        {"oilPressureLeftPsi", "sim/cockpit2/engine/indicators/oil_pressure_psi", 1, 0},
        {"oilPressureRightPsi", "sim/cockpit2/engine/indicators/oil_pressure_psi", 1, 1},
        {"grossWeightKg", "sim/flightmodel/weight/m_total", 1, -1},
        {"fuelWeightKg", "sim/flightmodel/weight/m_fuel_total", 1, -1},

        {"engineRunningLeft", "sim/flightmodel/engine/ENGN_running", 1, 0},
        {"engineRunningRight", "sim/flightmodel/engine/ENGN_running", 1, 1},
        {"selectedHeadingDegrees", "sim/cockpit2/autopilot/heading_dial_deg_mag_pilot", 1, -1},
        {"selectedVerticalSpeedFpm", "sim/cockpit2/autopilot/vvi_dial_fpm", 1, -1},
        {"flightDirectorMode", "sim/cockpit2/autopilot/flight_director_mode", 1, -1},
        {"autopilotHeadingMode", "sim/cockpit2/autopilot/heading_status", 1, -1},
        {"autopilotAltitudeMode", "sim/cockpit2/autopilot/altitude_hold_status", 1, -1},
        {"autopilotNavMode", "sim/cockpit2/autopilot/nav_status", 1, -1},
        {"autopilotApproachMode", "sim/cockpit2/autopilot/approach_status", 1, -1},
        {"navDeviationDots", "sim/cockpit2/radios/indicators/nav1_hdef_dots_pilot", 1, -1},
        {"glideslopeDeviationDots", "sim/cockpit2/radios/indicators/nav1_vdef_dots_pilot", 1, -1},
        {"electricalBusVolts", "sim/cockpit2/electrical/bus_volts", 1, 0},
        {"batteryVolts", "sim/cockpit2/electrical/battery_voltage_indicated_volts", 1, 0},
        {"generatorLeftOn", "sim/cockpit2/electrical/generator_on", 1, 0},
        {"generatorRightOn", "sim/cockpit2/electrical/generator_on", 1, 1},
        {"hydraulicPressure1Raw", "sim/cockpit2/hydraulics/indicators/hydraulic_pressure_1", 1, -1},
        {"hydraulicPressure2Raw", "sim/cockpit2/hydraulics/indicators/hydraulic_pressure_2", 1, -1},
        {"hydraulicFluid1Ratio", "sim/cockpit2/hydraulics/indicators/hydraulic_fluid_ratio_1", 1, -1},
        {"cabinAltitudeFeet", "sim/cockpit2/pressurization/indicators/cabin_altitude_ft", 1, -1},
        {"cabinDifferentialPsi", "sim/cockpit2/pressurization/indicators/pressure_diffential_psi", 1, -1},
        {"cabinVerticalSpeedFpm", "sim/cockpit2/pressurization/indicators/cabin_vvi_fpm", 1, -1},
        {"pitotHeatOn", "sim/cockpit2/ice/ice_pitot_heat_on_pilot", 1, -1},
        {"wingAntiIceOn", "sim/cockpit2/ice/ice_surface_hot_bleed_air_on", 1, -1},
        {"wingIceRatio", "sim/flightmodel/failures/frm_ice", 1, -1},
        {"rollDegrees", "sim/flightmodel/position/phi", 1, -1},
        {"pitchDegrees", "sim/flightmodel/position/theta", 1, -1},
        {"headingDegrees", "sim/flightmodel/position/psi", 1, -1},
        {"indicatedAirspeedKnots", "sim/flightmodel/position/indicated_airspeed", 1, -1},
        {"speedVsoKnots", "sim/aircraft/view/acf_Vso", 1, -1},
        {"speedVsKnots", "sim/aircraft/view/acf_Vs", 1, -1},
        {"speedVfeKnots", "sim/aircraft/view/acf_Vfe", 1, -1},
        {"speedVnoKnots", "sim/aircraft/view/acf_Vno", 1, -1},
        {"speedVneKnots", "sim/aircraft/view/acf_Vne", 1, -1},
        {"selectedAltitudeFeet", "sim/cockpit2/autopilot/altitude_dial_ft", 1, -1},
        {"groundTrackTrue", "sim/flightmodel/position/hpath", 1, -1},
        {"groundSpeedKnots", "sim/flightmodel/position/groundspeed", 1.943844492, -1},
        {"altitudeFeet", "sim/flightmodel/position/elevation", 3.280839895, -1},
        {"verticalSpeedFpm", "sim/flightmodel/position/vh_ind_fpm", 1, -1},
        {"magneticHeadingDegrees", "sim/flightmodel/position/magpsi", 1, -1},
        {"trueAirspeedKnots", "sim/flightmodel/position/true_airspeed", 1.943844492, -1},
        {"aglFeet", "sim/flightmodel/position/y_agl", 3.280839895, -1},
        {"angleOfAttackDegrees", "sim/flightmodel/position/alpha", 1, -1},
        {"sideslipDegrees", "sim/flightmodel/position/beta", 1, -1},
        {"rollRateDegreesPerSecond", "sim/flightmodel/position/P", 1, -1},
        {"pitchRateDegreesPerSecond", "sim/flightmodel/position/Q", 1, -1},
        {"yawRateDegreesPerSecond", "sim/flightmodel/position/R", 1, -1},
        {"latitudeDegrees", "sim/flightmodel/position/latitude", 1, -1},
        {"longitudeDegrees", "sim/flightmodel/position/longitude", 1, -1},
        {"flightPathDegrees", "sim/flightmodel/position/vpath", 1, -1},
        {"machNumber", "sim/flightmodel/misc/machno", 1, -1},
        {"throttleRatio", "sim/cockpit2/engine/actuators/throttle_ratio_all", 1, -1},
        {"flapRatio", "sim/cockpit2/controls/flap_ratio", 1, -1},
        {"flapHandleRatio", "sim/cockpit2/controls/flap_handle_request_ratio", 1, -1},
        {"flapDeployRatio", "sim/cockpit2/controls/flap_system_deploy_ratio", 1, -1},
        {"flapDetentCount", "sim/aircraft/controls/acf_flap_detents", 1, -1},
        {"speedbrakeRatio", "sim/cockpit2/controls/speedbrake_ratio", 1, -1},
        {"elevatorTrimRatio", "sim/cockpit2/controls/elevator_trim", 1, -1},
        {"gearHandleDown", "sim/cockpit2/controls/gear_handle_down", 1, -1},
        {"gearDeploy0Ratio", "sim/flightmodel2/gear/deploy_ratio", 1, 0},
        {"gearDeploy1Ratio", "sim/flightmodel2/gear/deploy_ratio", 1, 1},
        {"gearDeploy2Ratio", "sim/flightmodel2/gear/deploy_ratio", 1, 2},
        {"autopilotServosOn", "sim/cockpit2/autopilot/servos_on", 1, -1},
        {"n1LeftPercent", "sim/cockpit2/engine/indicators/N1_percent", 1, 0},
        {"n1RightPercent", "sim/cockpit2/engine/indicators/N1_percent", 1, 1},
        {"simJoystickRollRatio", "sim/joystick/yoke_roll_ratio", 1, -1},
        {"simJoystickPitchRatio", "sim/joystick/yoke_pitch_ratio", 1, -1},
        {"cockpitYokeRollRatio", "sim/cockpit2/controls/yoke_roll_ratio", 1, -1},
        {"cockpitYokePitchRatio", "sim/cockpit2/controls/yoke_pitch_ratio", 1, -1},
        {"effectiveRollRatio", "sim/cockpit2/controls/total_roll_ratio", 1, -1},
        {"effectivePitchRatio", "sim/cockpit2/controls/total_pitch_ratio", 1, -1},
        {"rollOverrideState", "sim/operation/override/override_joystick_roll", 1, -1},
        {"pitchOverrideState", "sim/operation/override/override_joystick_pitch", 1, -1},
        {"rudderRatio", "sim/joystick/yoke_heading_ratio", 1, -1},
        {"rudderOverrideState", "sim/operation/override/override_joystick_heading", 1, -1},
        {"leftBrakeRatio", "sim/cockpit2/controls/left_brake_ratio", 1, -1},
        {"rightBrakeRatio", "sim/cockpit2/controls/right_brake_ratio", 1, -1},
        {"reverseHandleRatio", "sim/cockpit2/engine/actuators/throttle_jet_rev_ratio_all", 1, -1},
        {"onGround", "sim/flightmodel/failures/onground_any", 1, -1},
        {"autothrottleOn", "sim/cockpit2/autopilot/autothrottle_on", 1, -1},
        {"wheelBrakeRatio", "sim/cockpit2/controls/wheel_brake_ratio", 1, -1},
    }};
};
}  // namespace xmc
