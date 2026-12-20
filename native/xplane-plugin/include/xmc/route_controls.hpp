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
    XPLMDataRef landing_switch_{},landing_brightness_{},nav_brightness_{},taxi_brightness_{},steer_cmd_{},steer_actual_{};
    Input steer_override_{"sim/operation/override/override_wheel_steer",xplmType_Int};
    bool steer_owned_{},steer_conflict_{};int steer_slot_{-1},landing_switch_count_{},landing_switch_match_{};
    double steer_demand_{},steer_clock_{};
    std::array<XPLMDataRef,2> linked_yoke_{};
    unsigned cockpit_axis_mask_{};
    // X-Plane request register and independent physical reverser deployment.
    Input reverse_{"sim/cockpit2/engine/actuators/throttle_jet_rev_ratio_all"};
    XPLMDataRef reverse_deploy_{},wheel_ground_{},wheel_x_{},wheel_attach_x_{},wheel_radius_{},wheel_deploy_{};
    bool reverse_ready_{},reverse_owned_{},reverse_inhibited_{},reverse_cycle_used_{},reverse_stowing_{},reverse_deployed_{};
    std::chrono::steady_clock::time_point reverse_started_{},reverse_stow_started_{};
    bool reverse_stow_timeout_{},reverse_reducing_{};
    unsigned reverse_attempt_{};
    bool no_wheel_contact() const {
        int g[10]{};
        return wheel_ground_&&(XPLMGetDataRefTypes(wheel_ground_)&xplmType_IntArray)&&XPLMGetDatavi(wheel_ground_,g,0,10)==10&&std::all_of(g,g+10,[](int v){return v==0;});
    }
    void write_reverse_if_changed(float target){
        const float observed=XPLMGetDataf(reverse_.ref);
        if(!std::isfinite(observed)||std::abs(observed-target)>1e-6f)XPLMSetDataf(reverse_.ref,target);
    }
    int reverse_state_{};
    double reverse_demand_{};
    bool deployment(float (&v)[2]) const {
        return reverse_deploy_&&(XPLMGetDataRefTypes(reverse_deploy_)&xplmType_FloatArray)&&XPLMGetDatavf(reverse_deploy_,v,0,2)==2&&
            std::all_of(v,v+2,[](float x){return std::isfinite(x)&&x>=0&&x<=1;});
    }
    bool stowed_snapshot(float handle,const float (&v)[2]) const {
        return !(reverse_owned_&&!reverse_stowing_&&reverse_demand_>0)&&std::isfinite(handle)&&handle>=-.02f&&handle<=1.02f&&v[0]<=.02f&&v[1]<=.02f;
    }
    bool reverse_stowed() const {
        float v[2]{};
        return reverse_.ref&&deployment(v)&&stowed_snapshot(XPLMGetDataf(reverse_.ref),v);
    }
    // Actual tire coordinates relative to CG, not the obsolete extended-gear
    // configuration values (all zero in the recorded B738 field session).
    bool main_contact(bool require_nose=false,int* nose_slot=nullptr) const {
        int g[10]{};float r[10]{},d[10]{};
        const auto read=[](XPLMDataRef ref,float* out){return ref&&(XPLMGetDataRefTypes(ref)&xplmType_FloatArray)&&XPLMGetDatavf(ref,out,0,10)==10;};
        if(!wheel_ground_||!(XPLMGetDataRefTypes(wheel_ground_)&xplmType_IntArray)||
           XPLMGetDatavi(wheel_ground_,g,0,10)!=10||!read(wheel_radius_,r)||!read(wheel_deploy_,d))return false;
        std::array<int,3> slots{-1,-1,-1};int count=0;
        for(int i=0;i<10;++i){
            if(!std::isfinite(r[i])||r[i]<0)return false;
            if(r[i]<=.05f)continue;
            if(count==3||!std::isfinite(d[i])||d[i]<.95f||d[i]>1.01f||(g[i]!=0&&g[i]!=1))return false;
            slots[count++]=i;
        }
        if(count!=3)return false;
        const auto layout=[&](XPLMDataRef ref){
            std::array<int,3> ids{-1,-1,-1};float x[10]{};
            if(!read(ref,x))return ids;
            for(int i:slots){
                if(!std::isfinite(x[i]))return std::array<int,3>{-1,-1,-1};
                const int k=std::abs(x[i])<.3f?0:x[i]<-1?1:x[i]>1?2:-1;
                if(k<0||ids[k]>=0)return std::array<int,3>{-1,-1,-1};
                ids[k]=i;
            }
            if(ids[0]<0||ids[1]<0||ids[2]<0||std::abs(x[ids[1]]+x[ids[2]])>.2f*std::max(std::abs(x[ids[1]]),std::abs(x[ids[2]])))return std::array<int,3>{-1,-1,-1};
            return ids;
        };
        const auto a=layout(wheel_x_),b=layout(wheel_attach_x_);
        if(a[0]>=0&&b[0]>=0&&a!=b)return false;
        const auto ids=a[0]>=0?a:b;
        const bool valid=ids[0]>=0&&g[ids[1]]==1&&g[ids[2]]==1&&(!require_nose||g[ids[0]]==1);
        if(valid&&nose_slot)*nose_slot=ids[0];return valid;
    }
    void release_steering(bool same_aircraft){
        if(steer_owned_&&steer_override_.ref&&XPLMGetDatai(steer_override_.ref)==1){
            if(same_aircraft&&steer_cmd_&&steer_slot_>=0){float neutral=0;XPLMSetDatavf(steer_cmd_,&neutral,steer_slot_,1);}
            XPLMSetDatai(steer_override_.ref,0);
        }
        steer_owned_=false;steer_slot_=-1;steer_demand_=0;
    }
    void update_steering(bool ground,float speed,double yaw,double clock){
        int slot=-1;
        if(steer_owned_&&XPLMGetDatai(steer_override_.ref)!=1){steer_owned_=false;steer_conflict_=true;steer_slot_=-1;steer_demand_=0;return;}
        const bool eligible=!steer_conflict_&&steer_override_.ref&&steer_cmd_&&steer_actual_&&ownsAll()&&!flight_.coupled()&&ground&&std::isfinite(speed)&&speed>=0&&speed<8&&std::isfinite(clock)&&main_contact(true,&slot);
        if(!eligible){release_steering(true);return;}
        if(!steer_owned_){
            if(XPLMGetDatai(steer_override_.ref)!=0){steer_conflict_=true;return;}
            float actual=0;if(XPLMGetDatavf(steer_actual_,&actual,slot,1)!=1||!std::isfinite(actual))return;
            steer_demand_=std::clamp(double(actual),-25.,25.);
            XPLMSetDatai(steer_override_.ref,1);if(XPLMGetDatai(steer_override_.ref)!=1)return;
            steer_owned_=true;steer_slot_=slot;steer_clock_=clock;
        }
        if(slot!=steer_slot_||clock<steer_clock_||clock-steer_clock_>.2005){release_steering(true);steer_conflict_=true;return;}
        const double dt=std::clamp(clock-steer_clock_,0.,.2);
        const double limit=25*std::clamp((8.-speed)/6.,0.,1.);
        const double target=std::clamp(yaw,-1.,1.)*limit;
        steer_demand_+=std::clamp(target-steer_demand_,-35*dt,35*dt);
        float value=float(steer_demand_);XPLMSetDatavf(steer_cmd_,&value,slot,1);steer_clock_=clock;
    }
    static std::string scalar_observation(const char* name,XPLMDataRef ref){
        const float value=ref?XPLMGetDataf(ref):NAN;
        return std::isfinite(value)&&std::abs(value)<=1.01f?std::string("|")+name+"="+std::to_string(value):"";
    }
    static std::string brightness(const char* name,XPLMDataRef ref){
        float a[16]{};if(!ref)return "";
        const int count=XPLMGetDatavf(ref,nullptr,0,0);
        if(count<1||count>16||XPLMGetDatavf(ref,a,0,count)!=count||!std::all_of(a,a+count,[](float x){return std::isfinite(x)&&x>=0&&x<=1.01f;}))return "";
        return std::string("|")+name+"="+std::to_string(*std::max_element(a,a+count));
    }
    void update_landing_switch(int demand){
        landing_switch_match_=0;
        if(!landing_switch_||landing_switch_count_<=0)return;
        float a[16]{};
        if(XPLMGetDatavf(landing_switch_,a,0,landing_switch_count_)!=landing_switch_count_)return;
        for(int i=0;i<landing_switch_count_;++i){float value=float(demand);if(!std::isfinite(a[i])||std::abs(a[i]-value)>.025f)XPLMSetDatavf(landing_switch_,&value,i,1);}
        if(XPLMGetDatavf(landing_switch_,a,0,landing_switch_count_)!=landing_switch_count_)return;
        for(int i=0;i<landing_switch_count_;++i)if(std::isfinite(a[i])&&std::abs(a[i]-demand)<=.025f)++landing_switch_match_;
    }
    bool reverse_step(const LiveFrame& f,bool ground,float speed,std::chrono::steady_clock::time_point now){
        const auto& p=f.pilot;float actual[2]{};
        const bool sensed=reverse_ready_&&deployment(actual);
        const bool bilateral=sensed&&actual[0]>=.9f&&actual[1]>=.9f;
        if(reverse_owned_&&!reverse_stowing_&&(!sensed||(reverse_deployed_&&!bilateral)||(!bilateral&&now-reverse_started_>=std::chrono::seconds(4)))){reverse_inhibited_=true;reverse_state_=5;}
        const bool eligible=sensed&&!reverse_inhibited_&&!reverse_stowing_&&(!reverse_cycle_used_||reverse_owned_)&&ground&&std::isfinite(speed)&&speed>5&&p.gear==1&&main_contact()&&
            !flight_.coupled()&&ownsAll()&&!f.initialize&&!f.ops.engage&&!f.ops.park&&!f.ops.tow&&!f.ops.moment&&p.throttle==0;
        const double previous_demand=reverse_demand_;
        reverse_demand_=0;
        // A sub-resolution request at the start of the slew is not an
        // independently observable deployment. Wait for a measurable request.
        if(p.reverse>0&&p.reverse<=.025&&!reverse_owned_&&!reverse_cycle_used_&&eligible){reverse_state_=0;return false;}
        if(p.reverse>.025&&eligible){
            const float forward=XPLMGetDataf(inputs_[3].ref);
            if(reverse_owned_||(std::isfinite(forward)&&forward<=.025f)){
                if(!reverse_owned_){reverse_started_=now;reverse_cycle_used_=true;}
                reverse_owned_=true;
                // One rise and one reduction per attempt. A request that
                // rises again after reduction is contradictory, not a retry.
                if(reverse_reducing_&&p.reverse>previous_demand+1e-5){reverse_inhibited_=true;reverse_state_=5;}
                else {
                    if(p.reverse<previous_demand-1e-5)reverse_reducing_=true;
                    reverse_demand_=p.reverse;
                    write_reverse_if_changed(-float(p.reverse));
                    const float handle=XPLMGetDataf(reverse_.ref);
                    if(std::isfinite(handle)&&handle<0&&std::abs(handle+p.reverse)<=.025){reverse_deployed_=reverse_deployed_||bilateral;reverse_state_=bilateral?2:1;return true;}
                    reverse_inhibited_=true;reverse_state_=5;
                }
            }else reverse_state_=3;
        }else if(p.reverse>0&&!reverse_inhibited_&&!reverse_owned_)reverse_state_=3;
        if(reverse_owned_){
            if(!reverse_stowing_){reverse_stowing_=true;reverse_stow_started_=now;}
            write_reverse_if_changed(0);
            reverse_demand_=0;
            const float handle=XPLMGetDataf(reverse_.ref);
            if(!std::isfinite(handle)||std::abs(handle)>.025){reverse_stow_timeout_=reverse_inhibited_=true;reverse_state_=5;return true;}
            if(reverse_stowed()){reverse_owned_=false;if(!reverse_inhibited_)reverse_state_=p.reverse>0?3:0;}
            else if(now-reverse_stow_started_>=std::chrono::seconds(4)){reverse_stow_timeout_=reverse_inhibited_=true;reverse_state_=5;}
            else if(!reverse_inhibited_)reverse_state_=4;
            return true; // inhibit forward until a later frame confirms stow
        }
        if(p.reverse<=0&&!reverse_inhibited_)reverse_state_=0;
        return false; // caller writes the requested forward idle when reverse is blocked
    }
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
        const bool clean=s[1]>500 && s[2]>170 && s[2]<330 && s[6]<0.03 && p.gear==0 && p.flap==0;
        // Unload persistent approach elevator demand only well above flare.
        const bool approach=!f.incident_mask && s[1]>150 && s[1]<1200 && s[2]>140 && s[2]<205 && p.gear==1 && p.flap>=.375 && std::abs(s[6]-p.flap)<.05;
        const bool eligible=finite && !handoff_active_ && !ground && (clean||approach) &&
            std::abs(s[3])<1.2 && std::abs(s[4])<12 && std::abs(s[5])<12 &&
            p.spoiler==0 && std::abs(p.roll)<0.20 && p.throttle>0.1 && p.throttle<0.95;
        if(const auto next=trim_.step(s[0],owns,eligible,XPLMGetDataf(trim_ref_.ref),p.pitch,approach)){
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
        reverse_ready_=reverse_.resolve();
        reverse_deploy_=XPLMFindDataRef("sim/flightmodel2/engines/thrust_reverser_deploy_ratio");
        wheel_ground_=XPLMFindDataRef("sim/flightmodel2/gear/on_ground");wheel_x_=XPLMFindDataRef("sim/flightmodel/parts/tire_x_no_deflection");wheel_attach_x_=XPLMFindDataRef("sim/aircraft/parts/acf_gear_xnodef");
        wheel_radius_=XPLMFindDataRef("sim/flightmodel2/gear/tire_radius_mtrs");wheel_deploy_=XPLMFindDataRef("sim/flightmodel2/gear/deploy_ratio");
        reverse_ready_=reverse_ready_&&reverse_deploy_&&(XPLMGetDataRefTypes(reverse_deploy_)&xplmType_FloatArray);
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
        // Use the canonical writable pilot-side cockpit inputs when available,
        // otherwise retain the older joystick register. Never write both.
        const char* legacy[]={"sim/joystick/yoke_roll_ratio","sim/joystick/yoke_pitch_ratio","sim/joystick/yoke_heading_ratio"};
        const char* axes[]={"sim/cockpit2/controls/yoke_roll_ratio","sim/cockpit2/controls/yoke_pitch_ratio","sim/cockpit2/controls/yoke_heading_ratio"};
        cockpit_axis_mask_=0;
        for(unsigned i=0;i<3;i++){inputs_[i]=Input{legacy[i]};Input candidate{axes[i]};if(candidate.resolve()){inputs_[i]=candidate;cockpit_axis_mask_|=1u<<i;}}
        for (auto& c:inputs_) if (!c.resolve()) ready_=false;
        const auto array_ref=[](const char* name,bool writable){auto r=XPLMFindDataRef(name);return r&&(XPLMGetDataRefTypes(r)&xplmType_FloatArray)&&(!writable||XPLMCanWriteDataRef(r))?r:nullptr;};
        landing_switch_=array_ref("sim/cockpit2/switches/landing_lights_switch",true);
        landing_switch_count_=landing_switch_?XPLMGetDatavf(landing_switch_,nullptr,0,0):0;
        if(landing_switch_count_<1||landing_switch_count_>16){landing_switch_=nullptr;landing_switch_count_=0;}
        landing_brightness_=array_ref("sim/flightmodel2/lights/landing_lights_brightness_ratio",false);
        nav_brightness_=array_ref("sim/flightmodel2/lights/nav_lights_brightness_ratio",false);
        taxi_brightness_=array_ref("sim/flightmodel2/lights/taxi_lights_brightness_ratio",false);
        steer_override_.resolve();steer_cmd_=array_ref("sim/flightmodel/parts/tire_steer_cmd",true);steer_actual_=array_ref("sim/flightmodel/parts/tire_steer_act",false);
        linked_yoke_[0]=XPLMFindDataRef("sim/cockpit2/controls/total_roll_ratio");linked_yoke_[1]=XPLMFindDataRef("sim/cockpit2/controls/total_pitch_ratio");
        for(auto& ref:linked_yoke_)if(ref&&!(XPLMGetDataRefTypes(ref)&xplmType_Float))ref=nullptr;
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
        float v[2]{};const bool seen=deployment(v);
        const float handle=reverse_.ref?XPLMGetDataf(reverse_.ref):NAN;
        float steer_actual=NAN;int nose=-1;
        if(steer_actual_&&main_contact(true,&nose))if(XPLMGetDatavf(steer_actual_,&steer_actual,nose,1)!=1)steer_actual=NAN;
        return flight_.telemetry(active,autothrottle_ && XPLMGetDatai(autothrottle_))+
          systems_.telemetry(active)+
          "|routeTrimReady="+std::to_string(trim_ready_?1:0)+
          "|routeTrimState="+std::to_string(active?trim_.state():0)+
          "|routeTrimWrites="+std::to_string(trim_.writes())+
          "|routeCockpitAxisMask="+std::to_string(cockpit_axis_mask_)+
          scalar_observation("routeLinkedYokeRoll",linked_yoke_[0])+scalar_observation("routeLinkedYokePitch",linked_yoke_[1])+
          "|routeLandingSwitchCount="+std::to_string(landing_switch_count_)+"|routeLandingSwitchMatched="+std::to_string(active?landing_switch_match_:0)+
          brightness("routeLandingBrightness",landing_brightness_)+brightness("routeNavBrightness",nav_brightness_)+brightness("routeTaxiBrightness",taxi_brightness_)+
          "|routeTillerOwned="+std::to_string(steer_owned_?1:0)+"|routeTillerConflict="+std::to_string(steer_conflict_?1:0)+"|routeTillerDemand="+std::to_string(steer_demand_)+
          (std::isfinite(steer_actual)&&std::abs(steer_actual)<=90?"|routeTillerActual="+std::to_string(steer_actual):"")+
          "|routeControlFault="+std::to_string(apply_fault_)+
          "|routeOwnershipFault="+std::to_string(ownership_fault_)+
          "|routeControlExpected="+std::to_string(active?requested_:0)+
          "|routeControlMatched="+std::to_string(active?matched_:0)+
          "|routeControlMismatch="+std::to_string(active?mismatched_:0)+
          "|routeReverseReady="+std::to_string(reverse_ready_?1:0)+
          "|routeReverseState="+std::to_string(reverse_state_)+
          "|routeReverseDemand="+std::to_string(reverse_demand_)+
          "|routeReverseAttempt="+std::to_string(reverse_attempt_)+
          (std::isfinite(handle)&&std::abs(handle)<=1.02f?"|routeReverseHandle="+std::to_string(handle):"")+
          (seen?"|routeReverseStowed="+std::to_string(stowed_snapshot(handle,v)?1:0)+"|routeReverseLeft="+std::to_string(v[0])+"|routeReverseRight="+std::to_string(v[1]):"");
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
        release_steering(false);steer_conflict_=false;landing_switch_match_=0;
        reverse_owned_=reverse_inhibited_=reverse_cycle_used_=reverse_stowing_=reverse_deployed_=reverse_stow_timeout_=reverse_reducing_=false;reverse_started_={};reverse_stow_started_={};reverse_attempt_=0;reverse_state_=0;reverse_demand_=0;
        if(reverse_ready_&&!reverse_stowed())return false;
        systems_.reset(f.initialize);
        requested_=matched_=mismatched_=0;
        apply_fault_=ownership_fault_=0;
        handoff_active_=false;
        if(!flight_.begin(f.ops))return false;
        const auto& p=f.pilot;
        if (!clear() || !p.gear || p.throttle!=0 || p.brakes!=1 || p.roll!=0 ||
            p.pitch!=0 || p.yaw!=0 || p.spoiler!=0 || p.reverse!=0) return false;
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
    bool enroute_ready() const {
        const float agl=trim_sensors_[1]?XPLMGetDataf(trim_sensors_[1]):NAN;
        return ownsAll() && clear() && !XPLMGetDatai(servos_) && !XPLMGetDatai(autothrottle_) &&
            !XPLMGetDatai(ground_) && no_wheel_contact() && std::isfinite(agl) && agl>=1500 &&
            reverse_ready_ && !reverse_owned_ && reverse_stowed() && !reverse_attempt_ &&
            !XPLMGetDatai(inputs_[9].ref) && XPLMGetDataf(inputs_[7].ref)==0;
    }
    bool stationary_hold_ready() const {
        if (!ownsAll() || !clear() || XPLMGetDatai(servos_) || XPLMGetDatai(autothrottle_) ||
            !XPLMGetDatai(ground_)) return false;
        const float speed=XPLMGetDataf(speed_), thrust=XPLMGetDataf(inputs_[3].ref);
        return !reverse_owned_ && (!reverse_ready_||reverse_stowed()) && std::isfinite(speed) && speed>=0 && speed<2.1f &&
            std::isfinite(thrust) && thrust>=-0.01f && thrust<=0.02f &&
            XPLMGetDataf(inputs_[4].ref)>=0.95f && XPLMGetDataf(inputs_[5].ref)>=0.95f;
    }
    bool handover_ready() const {
        return stationary_hold_ready()&&main_contact(true)&&reverse_ready_&&reverse_stowed()&&XPLMGetDataf(speed_)<.35f&&XPLMGetDataf(inputs_[6].ref)>=.95f&&XPLMGetDataf(inputs_[8].ref)<=.05f;
    }
    bool moving_handover_ready() const {
        if(!ownsAll()||!clear()||!XPLMGetDatai(ground_)||!main_contact(true)||!reverse_ready_||reverse_owned_||!reverse_stowed())return false;
        const auto in=[&](unsigned i,float lo,float hi){const float x=XPLMGetDataf(inputs_[i].ref);return std::isfinite(x)&&x>=lo&&x<=hi;};
        const float speed=XPLMGetDataf(speed_);
        const float rate=trim_sensors_[3]?XPLMGetDataf(trim_sensors_[3]):NAN;
        return std::isfinite(speed)&&speed>=0&&speed<=15.f/1.94384449f&&std::isfinite(rate)&&std::abs(rate)<=2&&in(3,0,.025f)&&in(4,0,.12f)&&in(5,0,.12f)&&in(6,0,.05f)&&in(8,0,.05f);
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
        if(f.ops.replan){
            const float agl=trim_sensors_[1]?XPLMGetDataf(trim_sensors_[1]):NAN;
            if(f.ops.replan!=reverse_attempt_||p.reverse_attempt!=reverse_attempt_||ground||!ownsAll()||
               !no_wheel_contact()||!std::isfinite(agl)||agl<400||reverse_owned_||reverse_inhibited_||
               !reverse_stowed()||XPLMGetDatai(servos_)||XPLMGetDatai(autothrottle_))return reject_apply(2);
        }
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
                            ground?(p.spoiler>.5&&!main_contact()?0:p.spoiler):(p.reverse>0?0:std::min(.5,p.spoiler))};
        // Capture the actual user/servo and throttle requests before releasing AP.
        // Blend only after exclusive input ownership is reacquired.
        const double clock=trim_sensors_[0] ? XPLMGetDataf(trim_sensors_[0]) : NAN;
        if(ground || flight_.coupled())handoff_active_=false;
        else if(was_coupled){
            if(!ownsAll()||!std::isfinite(clock)||clock<0||
                !std::all_of(before.begin(),before.end(),[](double x){return std::isfinite(x);}))return reject_apply(9);
            handoff_=before;handoff_clock_=clock;handoff_active_=true;
        }
        if(handoff_active_){
            if(!ownsAll() || !std::isfinite(clock) || clock<handoff_clock_ || clock-handoff_clock_>0.2005)return reject_apply(9);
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
        // The server can request a new attempt only after the existing
        // recovery circuit has departed. Require independent native airborne
        // and stow observations; a bounce or regressed attempt cannot rearm.
        if(p.reverse_attempt!=reverse_attempt_){
            const float agl=trim_sensors_[1]?XPLMGetDataf(trim_sensors_[1]):NAN;
            if(p.reverse_attempt>4||p.reverse_attempt!=reverse_attempt_+1||ground||!no_wheel_contact()||!std::isfinite(agl)||agl<400||p.reverse!=0||reverse_owned_||reverse_inhibited_||!reverse_stowed())return reject_apply(12);
            reverse_attempt_=p.reverse_attempt;reverse_cycle_used_=reverse_stowing_=reverse_deployed_=reverse_reducing_=false;reverse_state_=0;reverse_demand_=0;reverse_started_={};reverse_stow_started_={};
        }
        // External reverse is not an owned request. Do not overwrite it or
        // apply forward power against observed deployed reversers.
        if(!reverse_owned_&&reverse_.ref){
            float doors[2]{};const auto handle=XPLMGetDataf(reverse_.ref);
            const bool seen=deployment(doors);
            if(!std::isfinite(handle)||handle<-.025f||(seen&&(doors[0]>.02f||doors[1]>.02f))||(!seen&&reverse_cycle_used_)){
                reverse_state_=5;return reject_apply(10);
            }
        }
        // A handle changed outside this exclusive route writer is a conflict,
        // not a reason to fight another writer by repeatedly reasserting it.
        if(reverse_owned_&&reverse_.ref){
            const float handle=XPLMGetDataf(reverse_.ref);
            const double expected=reverse_stowing_?0.:-reverse_demand_;
            if(!std::isfinite(handle)||std::abs(handle-expected)>.025){
                reverse_owned_=false;reverse_inhibited_=true;reverse_state_=5;reverse_demand_=0;return reject_apply(10);
            }
        }
        const bool inhibit_forward=reverse_step(f,ground,speed,now);
        if(reverse_stow_timeout_)return reject_apply(11);
        requested_=matched_=mismatched_=0;
        for (unsigned i=flight_.coupled()?7:0;i<std::size(values);i++) {
            if(i==3&&inhibit_forward)continue;
            XPLMSetDataf(inputs_[i].ref,float(values[i]));
            verify_request(i,inputs_[i],values[i]);
        }
        const int gear=ground?1:int(p.gear);
        XPLMSetDatai(inputs_[9].ref,gear);
        verify_request(9,inputs_[9],gear);
        update_trim(f,ground);
        update_steering(ground,speed,p.yaw,clock);
        for (unsigned i=0;i<lights_.size();i++) {
            const int demand=(int(p.lights)>>i)&1;
            if (lights_[i].ref) XPLMSetDatai(lights_[i].ref,demand);
            verify_request(10+i,lights_[i],demand);
        }
        update_landing_switch((int(p.lights)>>3)&1);
        return true;
    }
    void release(bool same_aircraft) {
        release_steering(same_aircraft);
        bool foreign_reverse=apply_fault_==10;
        if(same_aircraft&&reverse_owned_&&reverse_.ref&&XPLMCanWriteDataRef(reverse_.ref)){
            const float handle=XPLMGetDataf(reverse_.ref);
            const double expected=reverse_stowing_?0.:-reverse_demand_;
            if(!std::isfinite(handle)||std::abs(handle-expected)>.025){foreign_reverse=true;reverse_inhibited_=true;reverse_state_=5;reverse_demand_=0;}
            else {reverse_stowing_=true;write_reverse_if_changed(0);reverse_demand_=0;reverse_state_=reverse_stowed()?(reverse_inhibited_?5:0):(reverse_inhibited_?5:4);}
        }
        const bool throttle_release_safe=!foreign_reverse&&(!reverse_.ref||reverse_stowed());
        reverse_owned_=false;
        systems_.release();
        if(same_aircraft)flight_.disconnect(false);
        else flight_.forget();
        if (same_aircraft && owned_==overrides_.size() && clear()) {
            // Request pause before release. Never transfer the last power or
            // steering demand to a later session.
            for (unsigned i=0;i<6;i++) if(i!=3||throttle_release_safe)XPLMSetDataf(inputs_[i].ref,0);
            if (XPLMGetDatai(ground_) && XPLMGetDataf(speed_)<2) XPLMSetDataf(inputs_[6].ref,1);
        }
        handoff_active_=false;
        requested_=matched_=mismatched_=0;
        free_axes();
    }
};
}
