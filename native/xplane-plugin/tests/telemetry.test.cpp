#include "xmc/telemetry.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cmath>
#include <cstring>
#include <iostream>
#include <string>

namespace {
double x=100,y=30,z=50;float vx=80,vy=-3,vz=40;
float raw_roll = 0.2f;
float pilot_ias=155, copilot_ias=154, standby_ias=156, cg_mac=25, runway_friction=2;
float pilot_roll = 0.15f;
float pilot_altitude=10000, copilot_altitude=10020, standby_altitude=10010;
float pilot_baro=29.92f,copilot_baro=29.92f,standby_baro=29.92f;
float pitch_pilot=4,pitch_copilot=5,roll_pilot=6,roll_copilot=-7;
float elevators[12]={},ailerons[12]={},rudders[12]={};
int rudder_array_length=12;
float total_roll = 0.45f;
int engines=4;
float thrust[4]={200,300,400,500};
int override_roll = 1;
int generator_states[2] = {1, 0};
float hydraulic_fluid = 0.08f;
float speed_vs = 74.0f;
float normal_g = 1.17f;
float egt_pair[2] = {585.f, 598.f};
float selected_alt = 6000.0f;
int flap_detents = 9;
float flap_handle = 0.375f;
float flap_actual = 0.22f;
float gear_ratios[3] = {1.0f, 0.55f, 0.0f};
float wheel_radius[10]={.4f,.6f,.6f};
float wheel_x[10]={0,-3,3};
int wheel_ground[10]={0,1,1};
char aircraft_icao[] = "B738";
}
void XPLMLocalToWorld(double a,double b,double c,double* lat,double* lon,double* alt){
    *lat=22;*lon=113;*alt=b+.01*(a-100)+.005*(c-50);
}
XPLMDataRef XPLMFindDataRef(const char* name) {
    if (!std::strcmp(name,"sim/flightmodel/position/local_x"))return &x;
    if (!std::strcmp(name,"sim/flightmodel/position/local_y")||!std::strcmp(name,"sim/flightmodel/position/elevation"))return &y;
    if (!std::strcmp(name,"sim/flightmodel/position/local_z"))return &z;
    if (!std::strcmp(name,"sim/flightmodel/position/local_vx"))return &vx;
    if (!std::strcmp(name,"sim/flightmodel/position/local_vy"))return &vy;
    if (!std::strcmp(name,"sim/flightmodel/position/local_vz"))return &vz;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/airspeed_kts_pilot"))return &pilot_ias;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/airspeed_kts_copilot"))return &copilot_ias;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/airspeed_kts_stby"))return &standby_ias;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/altitude_ft_pilot"))return &pilot_altitude;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/altitude_ft_copilot"))return &copilot_altitude;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/altitude_ft_stby"))return &standby_altitude;
    if (!std::strcmp(name,"sim/cockpit2/gauges/actuators/barometer_setting_in_hg_pilot"))return &pilot_baro;
    if (!std::strcmp(name,"sim/cockpit2/gauges/actuators/barometer_setting_in_hg_copilot"))return &copilot_baro;
    if (!std::strcmp(name,"sim/cockpit2/gauges/actuators/barometer_setting_in_hg_stby"))return &standby_baro;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/pitch_electric_deg_pilot"))return &pitch_pilot;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/pitch_electric_deg_copilot"))return &pitch_copilot;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/roll_electric_deg_pilot"))return &roll_pilot;
    if (!std::strcmp(name,"sim/cockpit2/gauges/indicators/roll_electric_deg_copilot"))return &roll_copilot;
    if (!std::strcmp(name,"sim/flightmodel2/wing/elevator1_deg"))return elevators;
    if (!std::strcmp(name,"sim/flightmodel2/wing/aileron1_deg"))return ailerons;
    if (!std::strcmp(name,"sim/flightmodel2/wing/rudder1_deg"))return rudders;
    if (!std::strcmp(name,"sim/flightmodel2/misc/cg_offset_z_mac"))return &cg_mac;
    if (!std::strcmp(name,"sim/weather/region/runway_friction"))return &runway_friction;
    if (!std::strcmp(name, "sim/aircraft/engine/acf_num_engines")) return &engines;
    if (!std::strcmp(name, "sim/cockpit2/engine/indicators/thrust_n")) return thrust;
    if (std::strcmp(name, "sim/aircraft/view/acf_Vs") == 0) return &speed_vs;
    if (std::strcmp(name, "sim/flightmodel2/misc/gforce_normal") == 0) return &normal_g;
    if (std::strcmp(name, "sim/cockpit2/electrical/generator_on") == 0) return generator_states;
    if (std::strcmp(name, "sim/cockpit2/hydraulics/indicators/hydraulic_fluid_ratio_1") == 0) return &hydraulic_fluid;
    if (std::strcmp(name, "sim/flightmodel2/engines/EGT_deg_cel") == 0) return egt_pair;
    if (std::strcmp(name, "sim/cockpit2/autopilot/altitude_dial_ft") == 0) return &selected_alt;
    if (std::strcmp(name, "sim/aircraft/controls/acf_flap_detents") == 0) return &flap_detents;
    if (std::strcmp(name, "sim/cockpit2/controls/flap_handle_request_ratio") == 0) return &flap_handle;
    if (std::strcmp(name, "sim/cockpit2/controls/flap_system_deploy_ratio") == 0) return &flap_actual;
    if (std::strcmp(name, "sim/aircraft/view/acf_ICAO") == 0) return aircraft_icao;
    if (!std::strcmp(name,"sim/flightmodel2/gear/tire_radius_mtrs"))return wheel_radius;
    if (!std::strcmp(name,"sim/flightmodel/parts/tire_x_no_deflection"))return wheel_x;
    if (!std::strcmp(name,"sim/flightmodel2/gear/on_ground"))return wheel_ground;
    if (std::strcmp(name, "sim/flightmodel2/gear/deploy_ratio") == 0) return gear_ratios;
    if (std::strcmp(name, "sim/joystick/yoke_roll_ratio") == 0) return &raw_roll;
    if (std::strcmp(name, "sim/cockpit2/controls/yoke_roll_ratio") == 0) return &pilot_roll;
    if (std::strcmp(name, "sim/cockpit2/controls/total_roll_ratio") == 0) return &total_roll;
    if (std::strcmp(name, "sim/operation/override/override_joystick_roll") == 0) return &override_roll;
    return nullptr;
}
int XPLMGetDataRefTypes(XPLMDataRef ref) { if(ref==&x||ref==&y||ref==&z)return xplmType_Double; return (ref==thrust||ref==wheel_radius||ref==wheel_x) ? xplmType_FloatArray : ref==&engines ? xplmType_Int : ref == &override_roll || ref == &flap_detents ? xplmType_Int : (ref == generator_states||ref==wheel_ground) ? xplmType_IntArray : ref == aircraft_icao ? xplmType_Data : (ref == gear_ratios || ref == egt_pair || ref == elevators || ref == ailerons || ref == rudders) ? xplmType_FloatArray : xplmType_Float; }
int XPLMGetDatai(XPLMDataRef ref) { return *static_cast<int*>(ref); }
float XPLMGetDataf(XPLMDataRef ref) { return *static_cast<float*>(ref); }
double XPLMGetDatad(XPLMDataRef ref) { return *static_cast<double*>(ref); }
int XPLMGetDatavf(XPLMDataRef ref, float* out, int index, int count) {
    if(out&&index==0&&count==10&&(ref==wheel_radius||ref==wheel_x)){std::memcpy(out,ref,10*sizeof(float));return 10;}
    if (ref==thrust && count<=4 && !index) {std::memcpy(out,thrust,sizeof(float)*count);return count;}
    if (out && count==1 && index>=0 && index<12 && (ref==elevators||ref==ailerons||ref==rudders)) {
        if(ref==rudders&&index>=rudder_array_length)return 0;
        *out=static_cast<float*>(ref)[index];return 1;
    }
    if (!out || count != 1 || index < 0 || (ref != gear_ratios && ref != egt_pair)) return 0;
    if (ref == gear_ratios && index >= 3) return 0;
    if (ref == egt_pair && index >= 2) return 0;
    *out = ref == gear_ratios ? gear_ratios[index] : egt_pair[index];
    return 1;
}
int XPLMGetDatavi(XPLMDataRef ref, int* out, int index, int count) { if(ref==wheel_ground&&out&&index==0&&count==10){std::memcpy(out,ref,10*sizeof(int));return 10;} if (ref != generator_states || !out || index < 0 || index >= 2 || count != 1) return 0; *out = generator_states[index]; return 1; }
int XPLMGetDatab(XPLMDataRef ref, void* out, int offset, int max) { if (ref != aircraft_icao || offset != 0 || max < 5) return 0; std::memcpy(out, aircraft_icao, 5); return 5; }

int main() {
    elevators[8]=-11; elevators[9]=-12; ailerons[0]=13; ailerons[1]=-14; rudders[10]=15;
    xmc::Telemetry telemetry;
    telemetry.resolve();
    const std::string snapshot = telemetry.packet("aaaaaaaaaaaaaaaa", true);
    assert(snapshot.find("|localVy=-3")!=std::string::npos);
    assert(snapshot.find("|mslVelocityMps=-2.000000")!=std::string::npos);
    vx=-80;vz=-40;
    assert(telemetry.packet("test",false).find("|mslVelocityMps=-4.000000")!=std::string::npos);
    vx=NAN;
    assert(telemetry.packet("test",false).find("|mslVelocityMps=")==std::string::npos);
    vx=80;vz=40;
    assert(snapshot.find("|pilotIasKt=155")!=std::string::npos);
    assert(snapshot.find("|copilotIasKt=154")!=std::string::npos);
    assert(snapshot.find("|standbyIasKt=156")!=std::string::npos);
    assert(snapshot.find("|pilotAltitudeFt=10000")!=std::string::npos);
    assert(snapshot.find("|copilotAltitudeFt=10020")!=std::string::npos);
    assert(snapshot.find("|standbyAltitudeFt=10010")!=std::string::npos);
    assert(snapshot.find("|pilotBaroInHg=29.92")!=std::string::npos);
    assert(snapshot.find("|copilotBaroInHg=29.92")!=std::string::npos);
    assert(snapshot.find("|standbyBaroInHg=29.92")!=std::string::npos);
    assert(snapshot.find("|pilotPitchInstrumentDeg=4")!=std::string::npos);
    assert(snapshot.find("|copilotPitchInstrumentDeg=5")!=std::string::npos);
    assert(snapshot.find("|pilotRollInstrumentDeg=6")!=std::string::npos);
    assert(snapshot.find("|copilotRollInstrumentDeg=-7")!=std::string::npos);
    assert(snapshot.find("|elevatorLeftDeg=-11")!=std::string::npos);
    assert(snapshot.find("|elevatorRightDeg=-12")!=std::string::npos);
    assert(snapshot.find("|aileronLeftDeg=13")!=std::string::npos);
    assert(snapshot.find("|aileronRightDeg=-14")!=std::string::npos);
    assert(snapshot.find("|rudderDeflectionDeg=15")!=std::string::npos);
    rudder_array_length=10;
    const auto missing=telemetry.packet("test",false);
    assert(missing.find("|rudderDeflectionDeg=")==std::string::npos);
    assert(missing.find("|aileronLeftDeg=13")!=std::string::npos);
    assert(snapshot.find("|cgPercentMac=25")!=std::string::npos);
    assert(snapshot.find("|regionRunwayFrictionCode=2")!=std::string::npos);
    assert(snapshot.find("|generatorLeftOn=1") != std::string::npos);
    assert(snapshot.find("|generatorRightOn=0") != std::string::npos);
    assert(snapshot.find("|hydraulicFluid1Ratio=0.08") != std::string::npos);
    assert(snapshot.find("|normalLoadG=1.17") != std::string::npos);
    assert(snapshot.find("|egtLeftC=585") != std::string::npos);
    assert(snapshot.find("|egtRightC=598") != std::string::npos);
    assert(snapshot.find("|n2LeftPercent=") == std::string::npos);
    assert(snapshot.find("|aircraftIcao=B738") != std::string::npos);
    assert(snapshot.find("|speedVsKnots=74") != std::string::npos);
    assert(snapshot.find("|selectedAltitudeFeet=6000") != std::string::npos);
    assert(snapshot.find("|flapDetentCount=9") != std::string::npos);
    assert(snapshot.find("|flapHandleRatio=0.375") != std::string::npos);
    assert(snapshot.find("|flapDeployRatio=0.22") != std::string::npos);
    assert(snapshot.find("|wheelRadius0=0.4|")!=std::string::npos);
    assert(snapshot.find("|wheelRadius1=0.6|")!=std::string::npos);
    assert(snapshot.find("|wheelX1=-3|")!=std::string::npos);
    assert(snapshot.find("|wheelGround0=0|")!=std::string::npos);
    assert(snapshot.find("|wheelGround1=1|")!=std::string::npos);
    assert(snapshot.find("|gearDeploy0Ratio=1") != std::string::npos);
    assert(snapshot.find("|gearDeploy1Ratio=0.55") != std::string::npos);
    assert(snapshot.find("|gearDeploy2Ratio=0") != std::string::npos);
    assert(snapshot.find("|simJoystickRollRatio=0.2") != std::string::npos);
    assert(snapshot.find("|cockpitYokeRollRatio=0.15") != std::string::npos);
    assert(snapshot.find("|effectiveRollRatio=0.45") != std::string::npos);
    assert(snapshot.find("|rollOverrideState=1") != std::string::npos);
    assert(snapshot.find("|cockpitYokePitchRatio=") == std::string::npos);
    assert(snapshot.find("|engThrust3=500") != std::string::npos);
    engines=1;
    const auto single=telemetry.packet("test",false);
    assert(single.find("|engThrust0=200") != std::string::npos);
    assert(single.find("|engThrust1=") == std::string::npos);
    assert(single.find("|egtRightC=") == std::string::npos);
    std::cout << "Telemetry tests passed\n";
}
