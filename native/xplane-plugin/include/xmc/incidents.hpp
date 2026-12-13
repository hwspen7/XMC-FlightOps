#pragma once
#include "XPLMDataAccess.h"
#include <array>
#include <string>

namespace xmc {
// Only these simulator failure selectors are permitted. Value 0 is healthy,
// 1..5 can belong to an existing schedule, 6 is failed. Never reset all.
class Incidents {
    std::array<XPLMDataRef,6> refs_{};
    unsigned owned_{},dirty_{};
    static bool writable(XPLMDataRef r) {
        return r && (XPLMGetDataRefTypes(r)&xplmType_Int) && XPLMCanWriteDataRef(r);
    }
    unsigned matching(int value) const {
        unsigned mask=0;
        for(unsigned i=0;i<refs_.size();++i)
            if(writable(refs_[i]) && XPLMGetDatai(refs_[i])==value) mask|=1u<<i;
        return mask;
    }
public:
    void resolve() {
        constexpr const char* names[]={"rel_engfai0","rel_engfai1","rel_genera0","rel_genera1","rel_hydpmp","rel_hydpmp2"};
        for(unsigned i=0;i<refs_.size();++i)
            refs_[i]=XPLMFindDataRef((std::string("sim/operation/failures/")+names[i]).c_str());
    }
    bool ready(unsigned allowed) const {
        return !dirty_ && !owned_ && !(allowed & ~matching(0));
    }
    bool apply(unsigned allowed,unsigned mask) {
        if(!allowed) return !mask && !owned_;
        if(dirty_ || (mask & ~allowed) || (owned_ & ~mask) || (owned_ & ~matching(6))
           || ((allowed & ~owned_) & ~matching(0))) return false;
        for(unsigned i=0;i<refs_.size();++i) {
            const auto bit=1u<<i;
            if(!(mask&bit) || (owned_&bit)) continue;
            XPLMSetDatai(refs_[i],6);
            owned_|=bit;
            if(XPLMGetDatai(refs_[i])!=6) return false;
        }
        return true;
    }
    void release(bool same_player) {
        for(unsigned i=0;i<refs_.size();++i) {
            const auto bit=1u<<i;
            if(!(owned_&bit)) continue;
            auto r=refs_[i];
            if(!same_player || !writable(r)) {dirty_|=bit;continue;}
            if(XPLMGetDatai(r)==6) XPLMSetDatai(r,0);
            if(XPLMGetDatai(r)!=0) dirty_|=bit;
        }
        owned_=0;
    }
    std::string telemetry() const {
        return "|incidentAvailable="+std::to_string(matching(0))+
            "|incidentApplied="+std::to_string(owned_ & matching(6))+
            "|incidentDirty="+std::to_string(dirty_);
    }
};
}
