#pragma once
#include "XPLMDataAccess.h"
#include "xmc/failure_catalog.hpp"
#include <chrono>
#include <string>

namespace xmc {
// The catalog is a closed list, never a simulator path provided by a client.
// Session masks address up to 30 immutable slots. Preserve legacy six-bit frames.
class Incidents {
    std::array<XPLMDataRef,failure_catalog.size()> refs_{};
    FailureMap slots_=default_failures;
    unsigned owned_{},dirty_{};
    mutable std::chrono::steady_clock::time_point refresh_{};
    mutable std::string catalog_;
    static bool writable(XPLMDataRef r) {
        return r && (XPLMGetDataRefTypes(r)&xplmType_Int) && XPLMCanWriteDataRef(r);
    }
    unsigned matching(int value,unsigned wanted,const FailureMap& slots) const {
        unsigned mask=0;
        for(unsigned i=0;i<slots.size() && wanted>>i;++i){
            if(!(wanted&(1u<<i)) || slots[i]>=refs_.size())continue;
            auto r=refs_[slots[i]];
            if(writable(r) && XPLMGetDatai(r)==value) mask|=1u<<i;
        }
        return mask;
    }
public:
    void resolve(){
        for(unsigned i=0;i<refs_.size();++i)
            refs_[i]=XPLMFindDataRef((std::string("sim/operation/failures/")+failure_catalog[i]).c_str());
        refresh_={};
    }
    bool ready(unsigned allowed,const FailureMap& slots=default_failures){
        if(dirty_ || owned_ || allowed!=matching(0,allowed,slots))return false;
        slots_=slots;
        return true;
    }
    bool apply(unsigned allowed,unsigned mask){
        if(!allowed)return !mask && !owned_;
        const unsigned pending=allowed & ~owned_;
        if(dirty_ || (mask & ~allowed) || (owned_ & ~mask) ||
           owned_!=matching(6,owned_,slots_) || pending!=matching(0,pending,slots_))return false;
        for(unsigned i=0;i<slots_.size() && mask>>i;++i){
            const auto bit=1u<<i;
            if(!(mask&bit) || (owned_&bit))continue;
            auto r=refs_[slots_[i]];
            if(XPLMGetDatai(r)!=0)return false;
            XPLMSetDatai(r,6);
            owned_|=bit;
            if(XPLMGetDatai(r)!=6)return false;
        }
        return true;
    }
    void release(bool same_player){
        for(unsigned i=0;i<slots_.size();++i){
            const auto bit=1u<<i;
            if(!(owned_&bit))continue;
            auto r=refs_[slots_[i]];
            if(!same_player || !writable(r)){dirty_|=bit;continue;}
            if(XPLMGetDatai(r)==6)XPLMSetDatai(r,0);
            if(XPLMGetDatai(r)!=0)dirty_|=bit;
        }
        owned_=0;
        refresh_={};
    }
    std::string telemetry() const {
        // Cache only discovery. All active channels are checked on every apply and report.
        const auto now=std::chrono::steady_clock::now();
        if(now>=refresh_){
            catalog_=failure_digest;
            for(unsigned i=0;i<refs_.size();i+=4){
                unsigned bits=0;
                for(unsigned j=0;j<4 && i+j<refs_.size();++j){
                    auto r=refs_[i+j];
                    if(writable(r)&&XPLMGetDatai(r)==0)bits|=1u<<j;
                }
                catalog_+="0123456789abcdef"[bits];
            }
            refresh_=now+std::chrono::seconds(1);
        }
        return "|incidentAvailable="+std::to_string(matching(0,63,default_failures))+
            "|incidentCatalog="+catalog_+
            "|incidentApplied="+std::to_string(matching(6,owned_,slots_))+
            "|incidentDirty="+std::to_string(dirty_);
    }
};
}
