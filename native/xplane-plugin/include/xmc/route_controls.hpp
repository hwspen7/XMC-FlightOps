#pragma once
#include "xmc/flight_management.hpp"
#include "xmc/trim_controller.hpp"
#include "xmc/subsystem_manager.hpp"
#include "XPLMDataAccess.h"
#include "XPLMUtilities.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <locale>
#include <sstream>

namespace xmc {
// Manage pilot inputs separately from FMS, servo and virtual tug requests.
// The aircraft position, velocity and engine indications are read-only.
class RouteControls {
    using Init = int (*)(const char*);
    Init init_{};
    struct Input {
        const char* name;
        int kind=xplmType_Float;
        XPLMDataRef ref{};
        bool resolve() {
            ref=XPLMFindDataRef(name);
            if (!ref || !(XPLMGetDataRefTypes(ref)&kind) || !XPLMCanWriteDataRef(ref)) ref=nullptr;
            return ref!=nullptr;
        }
    };
    std::array<Input,4> overrides_{{
        {"sim/operation/override/override_joystick_roll",xplmType_Int},
        {"sim/operation/override/override_joystick_pitch",xplmType_Int},
        {"sim/operation/override/override_joystick_heading",xplmType_Int},
        {"sim/operation/override/override_toe_brakes",xplmType_Int}
    }};
    std::array<Input,10> inputs_{{
        {"sim/joystick/yoke_roll_ratio"},
        {"sim/joystick/yoke_pitch_ratio"},
        {"sim/joystick/yoke_heading_ratio"},
        {"sim/cockpit2/engine/actuators/throttle_ratio_all"},
        {"sim/cockpit2/controls/left_brake_ratio"},
        {"sim/cockpit2/controls/right_brake_ratio"},
        {"sim/cockpit2/controls/parking_brake_ratio"},
        {"sim/cockpit2/controls/flap_handle_request_ratio"},
        {"sim/cockpit2/controls/speedbrake_ratio"},
        {"sim/cockpit2/controls/gear_handle_down",xplmType_Int}
    }};
    std::array<Input,5> lights_{{
        {"sim/cockpit2/switches/navigation_lights_on",xplmType_Int},
        {"sim/cockpit2/switches/beacon_on",xplmType_Int},
        {"sim/cockpit2/switches/strobe_lights_on",xplmType_Int},
        {"sim/cockpit2/switches/landing_lights_on",xplmType_Int},
        {"sim/cockpit2/switches/taxi_light_on",xplmType_Int}
    }};
    XPLMDataRef servos_{},autothrottle_{},global_{},power_{},ground_{},speed_{},heading_{};
    FlightManagement flight_;
    TrimController trim_;
    SubsystemManager systems_;
    Input trim_ref_{"sim/cockpit2/controls/elevator_trim"};
    std::array<XPLMDataRef,7> trim_sensors_{};
    bool trim_ready_{};
    std::array<XPLMDataRef,3> servo_refs_{};
    std::array<double,4> handoff_{};
    double handoff_clock_{};
    bool handoff_active_{};
    // Simulator request-register readback, not actual aerodynamic surface motion.
    // Bits 0..9 correspond to inputs_, bits 10..14 to lights_.
    unsigned requested_{}, matched_{}, mismatched_{};
    int apply_fault_{},ownership_fault_{};
    // Capture the conflicting values before release changes ownership.
    bool reject_apply(int reason){
        apply_fault_=reason;ownership_fault_=0;
        if(!ready_)ownership_fault_|=1;
        else {
            if(!flight_.coupled()&&XPLMGetDatai(servos_))ownership_fault_|=2;
            if(!flight_.coupled()&&XPLMGetDatai(autothrottle_))ownership_fault_|=4;
            if(XPLMGetDatai(global_))ownership_fault_|=8;
            if(XPLMGetDatai(power_))ownership_fault_|=16;
            for(unsigned i=0;i<overrides_.size();i++)if(XPLMGetDatai(overrides_[i].ref)!=int(i<owned_))ownership_fault_|=32<<i;
        }
        return false;
    }
    void verify_request(unsigned bit,const Input& input,double demand) {
        const unsigned mask=1u<<bit;
        requested_|=mask;
        if(!input.ref || !XPLMIsDataRefGood(input.ref))return;
        const double actual=input.kind==xplmType_Int?double(XPLMGetDatai(input.ref)):double(XPLMGetDataf(input.ref));
        if(!std::isfinite(actual))return;
        if(std::abs(actual-demand)<=(input.kind==xplmType_Int?0.:.025))matched_|=mask;
        else mismatched_|=mask;
    }
    void update_trim(const LiveFrame& f,bool ground){
        if(!trim_ready_)return;
        // Leave the elevator trim to the simulator during trim faults.
        for (unsigned i=0; i<f.slots.size() && (f.incident_mask>>i); ++i) {
            if (!(f.incident_mask & (1u<<i)) || f.slots[i]>=failure_catalog.size()) continue;
            const std::string_view selector=failure_catalog[f.slots[i]];
            if (selector=="rel_trim_elv" || selector=="rel_elv_trim_run") return;
        }
        const bool owns=f.ops.mcp && !f.ops.engage && !flight_.coupled() && ownsAll() &&
            !XPLMGetDatai(servos_) && !XPLMGetDatai(autothrottle_);
        std::array<double,7> s{};
        for(unsigned i=0;i<s.size();i++)s[i]=XPLMGetDataf(trim_sensors_[i]);
        const bool finite=std::all_of(s.begin(),s.end(),[](double x){return std::isfinite(x);});
        const auto& p=f.pilot;
        const bool eligible=finite && !handoff_active_ && !ground && s[1]>500 && s[2]>170 && s[2]<330 &&
            std::abs(s[3])<1.2 && std::abs(s[4])<12 && std::abs(s[5])<12 && s[6]<0.03 &&
            p.gear==0 && p.flap==0 && p.spoiler==0 && std::abs(p.roll)<0.20 && p.throttle>0.1 && p.throttle<0.95;
        if(const auto next=trim_.step(s[0],owns,eligible,XPLMGetDataf(trim_ref_.ref),p.pitch)){
            XPLMSetDataf(trim_ref_.ref,float(*next));
            trim_.acknowledge(*next,XPLMGetDataf(trim_ref_.ref));
        }
    }
    void free_axes() {
        while(owned_) {
            auto ref=overrides_[--owned_].ref;
            if(XPLMGetDatai(ref)==1)XPLMSetDatai(ref,0);
        }
    }
    bool ready_{};
    unsigned owned_{};
public:
    void resolve() {
        flight_.resolve();
        systems_.resolve();
        init_=reinterpret_cast<Init>(XPLMFindSymbol("XPLMInitFlight"));
        servos_=XPLMFindDataRef("sim/cockpit2/autopilot/servos_on");
        autothrottle_=XPLMFindDataRef("sim/cockpit2/autopilot/autothrottle_on");
        global_=XPLMFindDataRef("sim/operation/override/override_joystick");
        power_=XPLMFindDataRef("sim/operation/override/override_throttles");
        ground_=XPLMFindDataRef("sim/flightmodel/failures/onground_any");
        speed_=XPLMFindDataRef("sim/flightmodel/position/groundspeed");
        heading_=XPLMFindDataRef("sim/flightmodel/position/psi");
        ready_=servos_ && autothrottle_ && global_ && power_ && ground_ && speed_ && heading_;
        for (auto& c:overrides_) if (!c.resolve()) ready_=false;
        for (auto& c:inputs_) if (!c.resolve()) ready_=false;
        for (auto& c:lights_) c.resolve();
        const char* names[]={"sim/time/total_flight_time_sec","sim/flightmodel/position/y_agl",
            "sim/flightmodel/position/indicated_airspeed","sim/flightmodel/position/Q",
            "sim/flightmodel/position/phi","sim/flightmodel/position/theta","sim/cockpit2/controls/flap_system_deploy_ratio"};
        trim_ready_=trim_ref_.resolve();
        const char* servo_names[]={"sim/joystick/servo_roll_ratio","sim/joystick/servo_pitch_ratio","sim/joystick/servo_heading_ratio"};
        for(unsigned i=0;i<servo_refs_.size();i++){
            auto ref=XPLMFindDataRef(servo_names[i]);
            if(ref && (XPLMGetDataRefTypes(ref)&xplmType_Float))servo_refs_[i]=ref;
        }
        for(unsigned i=0;i<trim_sensors_.size();i++){
            trim_sensors_[i]=XPLMFindDataRef(names[i]);
            if(!trim_sensors_[i] || !(XPLMGetDataRefTypes(trim_sensors_[i])&xplmType_Float))trim_ready_=false;
        }
    }
    bool ownsAll() const {
        if(!ready_ || owned_!=overrides_.size())return false;
        for(const auto& item:overrides_)if(XPLMGetDatai(item.ref)!=1)return false;
        return true;
    }
    int checks() const {
        if(!ready_)return 0;
        return (flight_.confirmed()?2:0) | (XPLMGetDataf(inputs_[6].ref)>.95f?4:0) |
            (ownsAll()?8:0) | ((!owned_ && clear())?16:0);
    }
    std::string telemetry(bool active) const {
        return flight_.telemetry(active,autothrottle_ && XPLMGetDatai(autothrottle_))+
          systems_.telemetry(active)+
          "|routeTrimReady="+std::to_string(trim_ready_?1:0)+
          "|routeTrimState="+std::to_string(active?trim_.state():0)+
          "|routeTrimWrites="+std::to_string(trim_.writes())+
          "|routeControlFault="+std::to_string(apply_fault_)+
          "|routeOwnershipFault="+std::to_string(ownership_fault_)+
          "|routeControlExpected="+std::to_string(active?requested_:0)+
          "|routeControlMatched="+std::to_string(active?matched_:0)+
          "|routeControlMismatch="+std::to_string(active?mismatched_:0);
    }
    int capability() const { return ready_ ? (init_?2:1) : 0; }
    bool clear() const {
        if (!ready_ || (!flight_.coupled() && (XPLMGetDatai(servos_) || XPLMGetDatai(autothrottle_))) ||
            XPLMGetDatai(global_) || XPLMGetDatai(power_)) return false;
        for (unsigned i=0;i<overrides_.size();i++)
            if (XPLMGetDatai(overrides_[i].ref)!=int(i<owned_)) return false;
        return true;
    }
    bool initialize(const LiveFrame& f,const std::string& aircraft) {
        trim_.reset();
        systems_.reset(f.initialize);
        requested_=matched_=mismatched_=0;
        apply_fault_=ownership_fault_=0;
        handoff_active_=false;
        if(!flight_.begin(f.ops))return false;
        const auto& p=f.pilot;
        if (!clear() || !p.gear || p.throttle!=0 || p.brakes!=1 || p.roll!=0 ||
            p.pitch!=0 || p.yaw!=0 || p.spoiler!=0) return false;
        if (!f.initialize) return true;
        if (!init_) return false;
        std::ostringstream json;
        json.imbue(std::locale::classic());
        json.precision(13);
        // Only the local allowlisted ACF path reaches this call. No paths come from UDP.
        json << R"({"aircraft":{"path":")" << aircraft << R"("},)"
             << R"("engine_status":{"all_engines":{"running":true}},"lle_ground_start":{"latitude":)"
             << f.lat << R"(,"longitude":)" << f.lon << R"(,"heading_true":)" << f.track << "}}";
        return init_(json.str().c_str())==0;
    }
    bool aligned(const LiveFrame& f) const {
        return XPLMGetDatai(ground_) && XPLMGetDataf(speed_)<2.1f &&
          std::abs(std::remainder(XPLMGetDataf(heading_)-f.track,360.))<8.;
    }
    // A lease is possible only with verified physical brake/idle readback and exclusive inputs.
    bool stationary_hold_ready() const {
        if (!ownsAll() || !clear() || XPLMGetDatai(servos_) || XPLMGetDatai(autothrottle_) ||
            !XPLMGetDatai(ground_)) return false;
        const float speed=XPLMGetDataf(speed_), thrust=XPLMGetDataf(inputs_[3].ref);
        return std::isfinite(speed) && speed>=0 && speed<2.1f &&
            std::isfinite(thrust) && thrust>=-0.01f && thrust<=0.02f &&
            XPLMGetDataf(inputs_[4].ref)>=0.95f && XPLMGetDataf(inputs_[5].ref)>=0.95f;
    }
    bool hold_stationary() {
        if (!stationary_hold_ready()) return false;
        for(unsigned i=0;i<4;i++) XPLMSetDataf(inputs_[i].ref,0);
        XPLMSetDataf(inputs_[4].ref,1); XPLMSetDataf(inputs_[5].ref,1);
        return stationary_hold_ready();
    }
    bool acquire() {
        if (!clear()) return false;
        for (const auto& item:overrides_) {
            XPLMSetDatai(item.ref,1);
            if (XPLMGetDatai(item.ref)!=1) return false;
            ++owned_;
        }
        return clear();
    }
    bool apply(const LiveFrame& f,std::chrono::steady_clock::time_point now) {
        apply_fault_=ownership_fault_=0;
        if (!clear()) return reject_apply(1);
        const auto& p=f.pilot;
        const bool ground=XPLMGetDatai(ground_)!=0;
        const auto speed=XPLMGetDataf(speed_);
        if(!flight_.load(f.ops,ground && speed<2.1f && p.brakes==1 && p.throttle==0))return reject_apply(2);
        if(!flight_.sync_mcp(f.ops,now))return reject_apply(3);
        const bool was_coupled=flight_.coupled();
        std::array<double,4> before{};
        if(was_coupled){
            for(unsigned i=0;i<4;i++){
                before[i]=XPLMGetDataf(inputs_[i].ref);
                if(i<3 && servo_refs_[i])before[i]+=XPLMGetDataf(servo_refs_[i]);
                before[i]=std::clamp(before[i],i==3?0.:-1.,1.);
            }
        }
        if(flight_.requestable(f.ops,ground)){
            if(owned_){
                for(unsigned i=0;i<3;i++)XPLMSetDataf(inputs_[i].ref,0);
                free_axes();
            }
            flight_.guide(f.ops,now,XPLMGetDatai(servos_),XPLMGetDatai(autothrottle_));
        } else flight_.disconnect(f.ops.engage);
        if(!flight_.coupled() && !owned_ && !acquire())return reject_apply(4);
        if(!clear())return reject_apply(5);
        if(!flight_.tow(f.ops,ground,speed))return reject_apply(6);
        systems_.step(ground,speed,p.throttle,p.brakes,f.incident_allowed!=0);
        if(f.ops.park && (!ground || speed>1))return reject_apply(7);
        if(f.ops.ground && ground && flight_.attached())return reject_apply(8);
        const double brakes=ground?p.brakes:0;
        double values[]={p.roll,p.pitch,p.yaw,p.throttle,brakes,brakes,double(f.ops.park),p.flap,
                            ground?p.spoiler:std::min(.5,p.spoiler)};
        // Capture the actual user/servo and throttle requests before releasing AP.
        // Blend only after exclusive input ownership is reacquired.
        const double clock=trim_sensors_[0] ? XPLMGetDataf(trim_sensors_[0]) : NAN;
        if(ground || flight_.coupled())handoff_active_=false;
        else if(was_coupled && ownsAll() && std::isfinite(clock) &&
                std::all_of(before.begin(),before.end(),[](double x){return std::isfinite(x);})){
            handoff_=before;handoff_clock_=clock;handoff_active_=true;
        }
        if(handoff_active_){
            if(!ownsAll() || !std::isfinite(clock) || clock<handoff_clock_)return reject_apply(9);
            const double dt=std::clamp(clock-handoff_clock_,0.,0.2);
            handoff_clock_=clock;
            const double rate[]={1.2,0.8,1.6,0.4};
            bool complete=true;
            for(unsigned i=0;i<4;i++){
                handoff_[i]+=std::clamp(values[i]-handoff_[i],-rate[i]*dt,rate[i]*dt);
                complete=complete&&std::abs(values[i]-handoff_[i])<1e-6;
                values[i]=handoff_[i];
            }
            handoff_active_=!complete;
        }
        requested_=matched_=mismatched_=0;
        for (unsigned i=flight_.coupled()?7:0;i<std::size(values);i++) {
            XPLMSetDataf(inputs_[i].ref,float(values[i]));
            verify_request(i,inputs_[i],values[i]);
        }
        const int gear=ground?1:int(p.gear);
        XPLMSetDatai(inputs_[9].ref,gear);
        verify_request(9,inputs_[9],gear);
        update_trim(f,ground);
        for (unsigned i=0;i<lights_.size();i++) {
            const int demand=(int(p.lights)>>i)&1;
            if (lights_[i].ref) XPLMSetDatai(lights_[i].ref,demand);
            verify_request(10+i,lights_[i],demand);
        }
        return true;
    }
    void release(bool same_aircraft) {
        systems_.release();
        if(same_aircraft)flight_.disconnect(false);
        else flight_.forget();
        if (same_aircraft && owned_==overrides_.size() && clear()) {
            // Request pause before release. Never transfer the last power or
            // steering demand to a later session.
            for (unsigned i=0;i<6;i++) XPLMSetDataf(inputs_[i].ref,0);
            if (XPLMGetDatai(ground_) && XPLMGetDataf(speed_)<2) XPLMSetDataf(inputs_[6].ref,1);
        }
        handoff_active_=false;
        requested_=matched_=mismatched_=0;
        free_axes();
    }
};
}
