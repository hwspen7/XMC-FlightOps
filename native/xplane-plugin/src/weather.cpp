#include "xmc/weather.hpp"
#include <algorithm>
#include <cmath>
#include <string>

namespace xmc {
namespace {
XPLMDataRef region(const char *name) {
    return XPLMFindDataRef((std::string("sim/weather/region/")+name).c_str());
}
bool writable(XPLMDataRef r,int type) {
    return r && (XPLMGetDataRefTypes(r)&type) && XPLMCanWriteDataRef(r);
}
bool read_array(XPLMDataRef r,std::vector<float>& v) {
    const int size=XPLMGetDatavf(r,nullptr,0,0);
    if (size<1 || size>128) return false;
    v.resize(size);
    return XPLMGetDatavf(r,v.data(),0,size)==size &&
        std::all_of(v.begin(),v.end(),[](float x){return std::isfinite(x);});
}
}
void RegionalWeather::resolve() {
    mode_=region("change_mode");
    immediate_=region("update_immediately");
    levels_=region("wind_altitude_msl_m");
    scalars_={region("sealevel_pressure_pas"),region("sealevel_temperature_c"),region("rain_percent")};
    arrays_={region("wind_speed_msc"),region("wind_direction_degt"),region("cloud_coverage_percent")};
    ready_=writable(mode_,xplmType_Int) && writable(immediate_,xplmType_Int)
        && levels_ && (XPLMGetDataRefTypes(levels_)&xplmType_FloatArray);
    for (auto r:scalars_) ready_=ready_ && writable(r,xplmType_Float);
    for (auto r:arrays_) ready_=ready_ && writable(r,xplmType_FloatArray);
}
bool RegionalWeather::snapshot() {
    if (!ready_ || !read_array(levels_,layers_)) return false;
    mode_before_=XPLMGetDatai(mode_);
    immediate_before_=XPLMGetDatai(immediate_);
    for (int i=0;i<3;i++) {
        old_[i]=XPLMGetDataf(scalars_[i]);
        if (!std::isfinite(old_[i]) || !read_array(arrays_[i],original_[i])) return false;
    }
    return original_[0].size()==layers_.size() && original_[1].size()==layers_.size();
}
bool RegionalWeather::apply(const LiveFrame& frame,std::chrono::steady_clock::time_point now) {
    if (!frame.weather) return !saved_;
    if (!saved_) {
        if (!snapshot()) return false;
        saved_=true;
        XPLMSetDatai(mode_,3);
        XPLMSetDatai(immediate_,1);
    } else if (now<next_) return true;
    next_=now+std::chrono::seconds(1);
    XPLMSetDataf(scalars_[0],float(frame.qnh*100));
    XPLMSetDataf(scalars_[1],float(frame.sea_c));
    XPLMSetDataf(scalars_[2],float(frame.rain));
    // Map pressure levels to approximate standard heights, retaining the
    // simulator's layer grid. Keep direction interpolation on the short arc.
    constexpr double z[]={0,1450,5575,10360};
    std::vector<float> speed(layers_.size()), direction(layers_.size());
    for (std::size_t i=0;i<layers_.size();++i) {
        int j=0;
        while (j<2 && layers_[i]>z[j+1]) ++j;
        const double f=std::clamp((layers_[i]-z[j])/(z[j+1]-z[j]),0.,1.);
        speed[i]=float(std::lerp(frame.wind[j],frame.wind[j+1],f));
        const double a=frame.direction[j];
        direction[i]=float(std::fmod(a+f*std::remainder(frame.direction[j+1]-a,360.)+360.,360.));
    }
    std::vector<float> cover(original_[2].size(),0.f);
    cover.front()=float(frame.cloud);
    XPLMSetDatavf(arrays_[0],speed.data(),0,int(speed.size()));
    XPLMSetDatavf(arrays_[1],direction.data(),0,int(direction.size()));
    XPLMSetDatavf(arrays_[2],cover.data(),0,int(cover.size()));
    return true;
}
void RegionalWeather::restore() {
    if (!saved_) return;
    for (int i=0;i<3;i++) {
        XPLMSetDataf(scalars_[i],old_[i]);
        XPLMSetDatavf(arrays_[i],original_[i].data(),0,int(original_[i].size()));
    }
    XPLMSetDatai(immediate_,immediate_before_);
    XPLMSetDatai(mode_,mode_before_);
    saved_=false;
}
}
