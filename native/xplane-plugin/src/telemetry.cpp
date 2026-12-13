#include "xmc/telemetry.hpp"
#include <cmath>
#include <cctype>
#include <cstring>
#include <algorithm>
#include <cstdio>
#include <string>
namespace xmc {
void Telemetry::resolve() {
    for (auto& field : fields_) field.reference = XPLMFindDataRef(field.path);
    for (auto& field : channels_) field.reference = XPLMFindDataRef(field.path);
    wind_heights_ = XPLMFindDataRef("sim/weather/aircraft/wind_altitude_msl_m");
    shear_ = XPLMFindDataRef("sim/weather/aircraft/shear_speed_kts");
    turbulence_ = XPLMFindDataRef("sim/weather/aircraft/turbulence");
    engine_count_ = XPLMFindDataRef("sim/aircraft/engine/acf_num_engines");
    aircraft_icao_ = XPLMFindDataRef("sim/aircraft/view/acf_ICAO");
}
std::string Telemetry::packet(std::string_view token, bool armed) const {
    std::string result = "XMT1|" + std::string(token) + "|armed=" + (armed ? "1" : "0");
    const int engines = engine_count_ ? XPLMGetDatai(engine_count_) : -1;
    double altitude = NAN;
    for (const auto& field : fields_) {
        const std::string_view key(field.key);
        if (engines >= 0 && field.array_index >= engines &&
            (key.starts_with("n1") || key.starts_with("n2") || key.starts_with("fuelFlow") ||
             key.starts_with("egt") || key.starts_with("oilPressure") || key.starts_with("engineRunning"))) continue;
        if (!field.reference) continue;
        const int types = XPLMGetDataRefTypes(field.reference);
        double value = 0;
        if (field.array_index >= 0) {
            if (types & xplmType_FloatArray) {
                float item = 0;
                if (XPLMGetDatavf(field.reference, &item, field.array_index, 1) != 1) continue;
                value = item;
            } else if (types & xplmType_IntArray) {
                int item = 0;
                if (XPLMGetDatavi(field.reference, &item, field.array_index, 1) != 1) continue;
                value = item;
            } else continue;
        } else if (types & xplmType_Double) value = XPLMGetDatad(field.reference);
        else if (types & xplmType_Float) value = XPLMGetDataf(field.reference);
        else if (types & xplmType_Int) value = XPLMGetDatai(field.reference);
        else continue;
        if (key=="altitudeFeet") altitude=value;
        value *= field.scale;
        if (!std::isfinite(value)) continue;
        char number[48];
        std::snprintf(number, sizeof(number), (types & xplmType_Double) ? "%.12g" : "%.7g", value);
        result += "|";
        result += field.key;
        result += "=";
        result += number;
    }
    // The nearest weather layer is contextual data, distinct from local measured wind.
    if (wind_heights_ && std::isfinite(altitude)) {
        float levels[13]{};
        const int n=std::min(13,XPLMGetDatavf(wind_heights_,levels,0,13));
        int best=-1;
        for(int i=0;i<n;i++) {
            if(!std::isfinite(levels[i])) continue;
            if(best<0 || std::abs(altitude-levels[i])<std::abs(altitude-levels[best])) best=i;
        }
        if(best>=0) {
            result+="|windLayerM="+std::to_string(levels[best]);
            float value=0;
            if(shear_ && XPLMGetDatavf(shear_,&value,best,1)==1 && std::isfinite(value) && value>=0)
                result+="|layerShearKt="+std::to_string(value);
            if(turbulence_ && XPLMGetDatavf(turbulence_,&value,best,1)==1 && std::isfinite(value) && value>=0 && value<=10)
                result+="|layerTurbulence="+std::to_string(value);
        }
    }
    // Keep the original engine slots for old clients. Never pad absent array data.
    for (const auto& field : channels_) {
        if (!field.reference) continue;
        const bool engine = std::string_view(field.key).starts_with("eng");
        const int count = engine ? std::clamp(engines, 0, 16) : 10;
        if (!count) continue;
        const auto type = XPLMGetDataRefTypes(field.reference);
        float f[16]{};
        int d[16]{};
        const bool floats = type & xplmType_FloatArray;
        const int n = floats ? XPLMGetDatavf(field.reference, f, 0, count)
                    : (type & xplmType_IntArray) ? XPLMGetDatavi(field.reference, d, 0, count) : 0;
        for (int i=0; i<std::min(n,count); ++i) {
            const double v = (floats ? static_cast<double>(f[i]) : d[i])*field.scale;
            if (!std::isfinite(v)) continue;
            char number[48];
            std::snprintf(number, sizeof(number), "%.7g", v);
            result += "|" + std::string(field.key) + std::to_string(i) + "=" + number;
        }
    }
    // The ICAO code is an aircraft property, not an inferred flap profile.
    // Only accept a small ASCII identifier, so no DataRef content can inject
    // protocol delimiters into the authenticated UDP telemetry packet.
    if (aircraft_icao_ && (XPLMGetDataRefTypes(aircraft_icao_) & xplmType_Data)) {
        char icao[41] = {};
        const int copied = XPLMGetDatab(aircraft_icao_, icao, 0, 40);
        if (copied > 0 && copied <= 40) {
            std::string code(icao, static_cast<std::size_t>(copied));
            code.resize(std::strlen(code.c_str()));
            const bool safe = code.size() >= 2 && code.size() <= 8 &&
                std::all_of(code.begin(), code.end(), [](unsigned char c) {
                    return std::isalnum(c) != 0 || c == '-';
                });
            if (safe) result += "|aircraftIcao=" + code;
        }
    }
    return result;
}
}  // namespace xmc
