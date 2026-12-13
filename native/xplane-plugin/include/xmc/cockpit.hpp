#pragma once
#include "xmc/protocol.hpp"
#include "XPLMDataAccess.h"
#include <array>
#include <cmath>

namespace xmc {
// Optional visual channels. Unsupported channels stay in the web model.
class Cockpit {
    struct Channel {
        const char* name;
        int kind = xplmType_Float;
        int count = 1;
        XPLMDataRef ref{};
        bool saved{};
        std::array<float,3> original{};
        void resolve() {
            ref=XPLMFindDataRef(name);
            if (!ref || !XPLMCanWriteDataRef(ref) || !(XPLMGetDataRefTypes(ref)&kind)) ref=nullptr;
        }
        bool read(std::array<float,3>& values) const {
            if (kind==xplmType_Int) values[0]=float(XPLMGetDatai(ref));
            else if (kind==xplmType_Float) values[0]=XPLMGetDataf(ref);
            else if (XPLMGetDatavf(ref,values.data(),0,count)!=count) return false;
            for (int i=0;i<count;i++) if (!std::isfinite(values[i])) return false;
            return true;
        }
        void write(std::array<float,3>& values) const {
            if (kind==xplmType_Int) XPLMSetDatai(ref,int(values[0]));
            else if (kind==xplmType_Float) XPLMSetDataf(ref,values[0]);
            else XPLMSetDatavf(ref,values.data(),0,count);
        }
        bool apply(float value) {
            if (!ref || (!saved && !read(original))) return false;
            saved=true;
            std::array<float,3> buf{value,value,value};
            write(buf);
            if (!read(buf)) return false;
            for (int i=0;i<count;i++)
                if (std::abs(buf[i]-value)>0.001f*(1+std::abs(value))) return false;
            return true;
        }
    };
    std::array<Channel,22> channels_{{
        {"sim/cockpit2/controls/gear_handle_down",xplmType_Int},
        {"sim/aircraft/parts/acf_gear_deploy",xplmType_FloatArray,3},
        {"sim/cockpit2/controls/flap_handle_request_ratio"},
        {"sim/flightmodel2/controls/flap1_deploy_ratio"},
        {"sim/flightmodel2/controls/flap2_deploy_ratio"},
        {"sim/cockpit2/controls/speedbrake_ratio"},
        {"sim/flightmodel2/controls/speedbrake_ratio"},
        {"sim/cockpit2/switches/navigation_lights_on",xplmType_Int},
        {"sim/cockpit2/switches/beacon_on",xplmType_Int},
        {"sim/cockpit2/switches/strobe_lights_on",xplmType_Int},
        {"sim/cockpit2/switches/landing_lights_on",xplmType_Int},
        {"sim/cockpit2/switches/taxi_light_on",xplmType_Int},
        {"sim/cockpit2/engine/actuators/throttle_ratio_all"},
        {"sim/cockpit2/engine/indicators/N1_percent",xplmType_FloatArray,2},
        {"sim/cockpit2/engine/indicators/N2_percent",xplmType_FloatArray,2},
        {"sim/cockpit2/engine/indicators/thrust_n",xplmType_FloatArray,2},
        {"sim/cockpit2/engine/indicators/fuel_flow_kg_sec",xplmType_FloatArray,2},
        {"sim/flightmodel/position/indicated_airspeed"},
        {"sim/flightmodel/position/vh_ind_fpm"},
        {"sim/cockpit2/gauges/indicators/airspeed_kts_pilot"},
        {"sim/cockpit2/gauges/indicators/altitude_ft_pilot"},
        {"sim/cockpit2/gauges/indicators/vvi_fpm_pilot"}
    }};
    unsigned applied_{};
public:
    unsigned applied() const { return applied_; }
    void resolve() { for (auto& c:channels_) c.resolve(); }
    void apply(const LiveFrame& f) {
        const auto& s=f.systems;
        const int lights=int(s.lights);
        const double vs=f.climb*60/0.3048;
        const double values[]={double(s.gear>=0.5),s.gear,s.flap,s.flap,s.flap,s.brake,s.spoiler,
            double(lights&1),double((lights>>1)&1),double((lights>>2)&1),double((lights>>3)&1),
            double((lights>>4)&1),s.throttle,s.n1,s.n2,s.thrust*1000,s.flow/2,
            s.ias,vs,s.ias,f.msl/0.3048,vs};
        static_assert(std::size(values)==22);
        applied_=0;
        for (std::size_t i=0;i<channels_.size();i++)
            if (channels_[i].apply(float(values[i]))) applied_|=1u<<i;
    }
    void restore(bool same_aircraft) {
        for (auto& c:channels_) {
            if (same_aircraft && c.saved && XPLMCanWriteDataRef(c.ref)) c.write(c.original);
            c.saved=false;
        }
        applied_=0;
    }
};
}
