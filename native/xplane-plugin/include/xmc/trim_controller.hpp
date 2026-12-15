#pragma once
#include <algorithm>
#include <cmath>
#include <optional>
namespace xmc {
// Conservative simulator-only trim unloading. No direct surface or pose writes.
class TrimController {
    double clock_=-1, stable_=0, filtered_=0, anchor_=0, expected_=0;
    bool anchored_=false, fault_=false;
    unsigned writes_=0;
    int state_=0;
public:
    void reset(){*this=TrimController{};}
    int state() const {return state_;}
    unsigned writes() const {return writes_;}
    void reject(){fault_=true;state_=4;}
    void acknowledge(double requested,double actual){
        if(!std::isfinite(requested)||!std::isfinite(actual)||std::abs(requested)>1||std::abs(actual)>1||std::abs(actual-requested)>0.00015){reject();return;}
        expected_=actual;
        if(writes_<1000000000u)++writes_;
        state_=2;
    }
    std::optional<double> step(double clock,bool owns,bool eligible,double trim,double elevator,bool approach=false){
        if(fault_)return {};
        // Loss of authority invalidates the time origin and dwell.
        if(!owns){clock_=-1;anchored_=false;stable_=filtered_=0;state_=0;return {};}
        if(!std::isfinite(trim)||std::abs(trim)>1||!std::isfinite(elevator)||!std::isfinite(clock)||clock<0){
            reject();return {};
        }
        const double dt=clock_>=0?clock-clock_:0;
        clock_=clock;
        if(anchored_ && std::abs(trim-expected_)>0.015){reject();return {};}
        if(!eligible||dt<=0||dt>0.2||std::abs(elevator)>0.45){
            stable_=filtered_=0;state_=0;return {};
        }
        if(!anchored_){anchor_=expected_=trim;anchored_=true;}
        if(std::abs(elevator)<0.025){stable_=filtered_=0;state_=1;return {};}
        // Reset dwell on sign reversal; trim never chases short-term corrections.
        if(filtered_*elevator<0){stable_=0;filtered_=0;}
        filtered_+=dt/(1.5+dt)*(elevator-filtered_);
        stable_+=dt;state_=1;
        if(stable_<5||std::abs(filtered_)<0.035)return {};
        // Never force a pre-existing trim value into our operating band.
        const double travel=approach?.20:.12;
        if(std::abs(trim)>0.8||std::abs(trim-anchor_)>=travel-1e-7){state_=3;return {};}
        const double low=std::max(-0.8,anchor_-travel), high=std::min(0.8,anchor_+travel);
        const double next=std::clamp(trim+std::clamp(filtered_*0.012,-0.003,0.003)*dt,low,high);
        if(std::abs(next-trim)<1e-7){state_=3;return {};}
        return next;
    }
};
}
