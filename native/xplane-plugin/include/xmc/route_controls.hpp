#pragma once
#include "xmc/protocol.hpp"
#include "XPLMDataAccess.h"
#include "XPLMUtilities.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <locale>
#include <sstream>

namespace xmc {
// Exclusive control of pilot axes only. No motion, engine state or gauge
// DataRef is writable through this interface.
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
    bool ready_{};
    unsigned owned_{};
public:
    void resolve() {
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
    }
    int capability() const { return ready_ ? (init_?2:1) : 0; }
    bool clear() const {
        if (!ready_ || XPLMGetDatai(servos_) || XPLMGetDatai(autothrottle_) ||
            XPLMGetDatai(global_) || XPLMGetDatai(power_)) return false;
        for (unsigned i=0;i<overrides_.size();i++)
            if (XPLMGetDatai(overrides_[i].ref)!=int(i<owned_)) return false;
        return true;
    }
    bool initialize(const LiveFrame& f) const {
        const auto& p=f.pilot;
        if (!clear() || !p.gear || p.throttle!=0 || p.brakes!=1 || p.roll!=0 ||
            p.pitch!=0 || p.yaw!=0 || p.spoiler!=0) return false;
        if (!f.initialize) return true;
        if (!init_) return false;
        std::ostringstream json;
        json.imbue(std::locale::classic());
        json.precision(13);
        json << R"({"aircraft":{"path":"Aircraft/Laminar Research/Boeing 737-800/b738.acf"},)"
             << R"("engine_status":{"all_engines":{"running":true}},"lle_ground_start":{"latitude":)"
             << f.lat << R"(,"longitude":)" << f.lon << R"(,"heading_true":)" << f.track << "}}";
        return init_(json.str().c_str())==0;
    }
    bool aligned(const LiveFrame& f) const {
        return XPLMGetDatai(ground_) && XPLMGetDataf(speed_)<2.1f &&
          std::abs(std::remainder(XPLMGetDataf(heading_)-f.track,360.))<8.;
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
    bool apply(const LiveFrame& f) const {
        if (owned_!=overrides_.size() || !clear()) return false;
        const auto& p=f.pilot;
        const bool ground=XPLMGetDatai(ground_)!=0;
        const double brakes=ground?p.brakes:0;
        const double values[]={p.roll,p.pitch,p.yaw,p.throttle,brakes,brakes,0,p.flap,
                            ground?p.spoiler:std::min(.5,p.spoiler)};
        for (unsigned i=0;i<std::size(values);i++) XPLMSetDataf(inputs_[i].ref,float(values[i]));
        XPLMSetDatai(inputs_[9].ref,ground?1:int(p.gear));
        for (unsigned i=0;i<lights_.size();i++)
            if (lights_[i].ref) XPLMSetDatai(lights_[i].ref,(int(p.lights)>>i)&1);
        return true;
    }
    void release(bool same_aircraft) {
        if (same_aircraft && owned_==overrides_.size() && clear()) {
            // Request pause before release. Never transfer the last power or
            // steering demand to a later session.
            for (unsigned i=0;i<6;i++) XPLMSetDataf(inputs_[i].ref,0);
            if (XPLMGetDatai(ground_) && XPLMGetDataf(speed_)<2) XPLMSetDataf(inputs_[6].ref,1);
        }
        while (owned_) {
            auto ref=overrides_[--owned_].ref;
            if (XPLMGetDatai(ref)==1) XPLMSetDatai(ref,0);
        }
    }
};
}
