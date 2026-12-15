#pragma once
#include "xmc/protocol.hpp"
#include "XPLMDataAccess.h"
#include "XPLMUtilities.h"
#include "XPLMNavigation.h"
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <string>

namespace xmc {
// The flight loop is the sole writer. Store a whole, acknowledged plan before
// replacing the active FMS. Never append an incomplete network transfer.
class FlightManagement {
    using Clock=std::chrono::steady_clock;
    struct Waypoint {float lat,lon;int feet;};
    std::array<Waypoint,96> fixes_{};
    std::array<Waypoint,96> pending_{};
    int received_{}, expected_{};
    unsigned staging_{}, committed_{};
    void reset_transfer(){received_=expected_=0;staging_=committed_=0;}
    // Buffer by recovery attempt. Duplicate packets may acknowledge a prior
    // fix only when all three values agree. The SDK remains untouched until
    // the entire replacement has arrived.
    bool transfer(const LiveFrame::Operations& o){
        if(!programmed_||coupled()||o.engage||o.ground||o.tow||o.moment||o.park||
           o.replan>4||o.replan<committed_||o.count<2||o.count>96||o.index<0||o.index>=o.count||
           !std::isfinite(o.lat)||!std::isfinite(o.lon)||std::abs(o.lat)>85||std::abs(o.lon)>180||
           o.altitude< -2000||o.altitude>51000)return fault(3,o.index);
        const Waypoint next{float(o.lat),float(o.lon),o.altitude};
        const auto equal=[&](const Waypoint& w){return w.lat==next.lat&&w.lon==next.lon&&w.feet==next.feet;};
        if(o.replan==committed_)return (!staging_&&o.count==loaded_&&equal(fixes_[o.index]))||fault(4,o.index);
        if(!staging_){
            if(o.index)return fault(4,o.index);
            staging_=o.replan;expected_=o.count;received_=0;
        }
        if(o.replan!=staging_||o.count!=expected_||o.index>received_)return fault(4,o.index);
        if(o.index<received_)return equal(pending_[o.index])||fault(4,o.index);
        pending_[received_++]=next;
        if(received_<expected_)return true;
        const int oldCount=loaded_,oldLeg=XPLMGetDestinationFMSEntry();
        if(XPLMCountFMSEntries()!=oldCount||oldLeg<0||oldLeg>=oldCount)return fault(1);
        auto old=fixes_;
        for(int i=0;i<oldCount;++i){
            int actual=0;
            if((differences(i,&actual)&6)||actual< -2000||actual>51000)return fault(2,i);
            old[i].feet=actual;
        }
        const auto program=[&](int leg){
            const int n=XPLMCountFMSEntries();
            if(n<0||n>100)return false;
            for(int i=n-1;i>=0;--i)XPLMClearFMSEntry(i);
            for(int i=0;i<loaded_;++i){
                const auto& w=fixes_[i];XPLMSetFMSEntryLatLon(i,w.lat,w.lon,w.feet);
            }
            if(XPLMCountFMSEntries()!=loaded_)return false;
            for(int i=0;i<loaded_;++i)if(!matches(i))return false;
            XPLMSetDisplayedFMSEntry(leg);XPLMSetDestinationFMSEntry(leg);
            return XPLMGetDestinationFMSEntry()==leg;
        };
        fixes_=pending_;loaded_=expected_;
        if(!program(1)){
            fixes_=old;loaded_=oldCount;
            const bool restored=program(oldLeg);
            programmed_=false;director_=4;
            return fault(restored?6:1,o.index);
        }
        committed_=staging_;staging_=0;received_=expected_=audit_=leg_sync_=0;
        leg_request_=commanded_leg_=-1;leg_write_={};
        // Preserve the session-wide vertical inhibition after any divergence.
        altitude_diff_.fill(false);observed_altitude_.fill(0);
        return true;
    }
    int loaded_{}, director_{}, reason_{}, audit_{};
    bool ready_{}, tug_{}, programmed_{}, mcp_ready_{};
    int mcp_status_{};
    int leg_sync_{}; // 0 not requested, 1 matched, 2 pending/unavailable
    int leg_request_=-1,commanded_leg_=-1;
    int detail_=0,detail_index_=-1,detail_count_=-1,detail_destination_=-1;
    int detail_fields_=0;
    // The immutable uploaded profile is distinct from the simulator's mutable display.
    // Native vertical navigation is never authorized on a diverged profile.
    std::array<bool,96> altitude_diff_{};
    std::array<int,96> observed_altitude_{};
    unsigned altitude_events_=0;
    int altitude_index_=-1,altitude_expected_=0,altitude_actual_=0;
    bool altitude_block_=false;
    void reset_altitudes(){altitude_diff_.fill(false);observed_altitude_.fill(0);altitude_events_=0;altitude_index_=-1;altitude_expected_=altitude_actual_=0;altitude_block_=false;}
    void reset_detail(){detail_=detail_fields_=0;detail_index_=detail_count_=detail_destination_=-1;}
    bool fault(int code,int index=-1,int fields=0){
        detail_=code;detail_index_=index;detail_fields_=fields;
        detail_count_=XPLMCountFMSEntries();detail_destination_=XPLMGetDestinationFMSEntry();return false;
    }
    Clock::time_point leg_write_{};
    XPLMDataRef hdg_{},vsi_{},true_heading_{},mag_heading_{};
    Clock::time_point requested_{};
    XPLMCommandRef gpss_{};
    XPLMDataRef fd_{},at_{},dial_{},speed_{},vnav_{},gps_{},vs_{},path_{},hold_{},force_{},moment_{},attached_{},agl_{};
    static XPLMDataRef writable(const char* name,int type) {
        auto ref=XPLMFindDataRef(name);
        return ref && (XPLMGetDataRefTypes(ref)&type) && XPLMCanWriteDataRef(ref)?ref:nullptr;
    }
    int differences(int i,int* actual=nullptr) const {
        const auto& f=fixes_[i];
        int alt=-100000;
        float lat=1000,lon=1000;
        XPLMGetFMSEntryInfo(i,nullptr,nullptr,nullptr,&alt,&lat,&lon);
        if(actual)*actual=alt;
        return (std::abs(double(alt)-f.feet)>1?1:0) | (!std::isfinite(lat)||std::abs(lat-f.lat)>=.0001f?2:0) | (!std::isfinite(lon)||std::abs(lon-f.lon)>=.0001f?4:0);
    }
    bool matches(int i) const {return differences(i)==0;}
    int inspect(int i,bool strict){
        int actual=0;const int diff=differences(i,&actual);
        // Unknown/invalid SDK altitude is not an ordinary FMC recomputation.
        if(actual< -2000 || actual>51000){if(diff&1){altitude_index_=i;altitude_expected_=fixes_[i].feet;altitude_actual_=actual;}return diff|1;}
        const bool changed=(diff&1)!=0;
        if(changed && (!altitude_diff_[i] || observed_altitude_[i]!=actual)){
            if(altitude_events_<1000000000u)++altitude_events_;
            altitude_index_=i;altitude_expected_=fixes_[i].feet;altitude_actual_=actual;
        }
        altitude_diff_[i]=changed;observed_altitude_[i]=actual;
        if(changed)altitude_block_=true;
        return strict?diff:(diff&6);
    }
    bool vertical_eligible(){
        if(altitude_block_ || XPLMCountFMSEntries()!=loaded_)return false;
        for(int i=0;i<loaded_;++i)if(inspect(i,true))return false;
        return !altitude_block_;
    }
public:
    void resolve() {
        fd_=writable("sim/cockpit2/autopilot/flight_director_mode",xplmType_Int);
        at_=writable("sim/cockpit2/autopilot/autothrottle_enabled",xplmType_Int);
        dial_=writable("sim/cockpit2/autopilot/altitude_dial_ft",xplmType_Float);
        speed_=writable("sim/cockpit2/autopilot/airspeed_dial_kts",xplmType_Float);
        hdg_=writable("sim/cockpit2/autopilot/heading_dial_deg_mag_pilot",xplmType_Float);
        vsi_=writable("sim/cockpit2/autopilot/vvi_dial_fpm",xplmType_Float);
        true_heading_=XPLMFindDataRef("sim/flightmodel/position/psi");
        mag_heading_=XPLMFindDataRef("sim/flightmodel/position/mag_psi");
        mcp_ready_=dial_ && speed_ && hdg_ && vsi_ && true_heading_ && mag_heading_ &&
            (XPLMGetDataRefTypes(true_heading_)&xplmType_Float) && (XPLMGetDataRefTypes(mag_heading_)&xplmType_Float);
        vnav_=writable("sim/cockpit2/autopilot/fms_vnav",xplmType_Int);
        gps_=XPLMFindDataRef("sim/cockpit2/autopilot/gpss_status");
        vs_=XPLMFindDataRef("sim/cockpit2/autopilot/vnav_speed_status");
        path_=XPLMFindDataRef("sim/cockpit2/autopilot/vnav_status");
        hold_=XPLMFindDataRef("sim/cockpit2/autopilot/altitude_hold_status");
        agl_=XPLMFindDataRef("sim/flightmodel/position/y_agl");
        gpss_=XPLMFindCommand("sim/autopilot/gpss");
        ready_=fd_ && at_ && dial_ && speed_ && vnav_ && gps_ && vs_ && path_ && gpss_ && agl_;
        force_=writable("sim/flightmodel/forces/faxil_plug_acf",xplmType_Float);
        moment_=writable("sim/flightmodel/forces/N_plug_acf",xplmType_Float);
        attached_=XPLMFindDataRef("sim/aircraft/overflow/pushback_attached");
        tug_=force_ && moment_ && attached_;
    }
    bool begin(const LiveFrame::Operations& o) {
        reset_detail();reset_altitudes();reset_transfer();loaded_=director_=reason_=audit_=0;
        programmed_=false; mcp_status_=leg_sync_=0;leg_request_=commanded_leg_=-1;leg_write_={};
        return !o.replan && (!o.mcp || mcp_ready_) && !o.engage && !o.index && !o.tow && !o.moment && !o.park;
    }
    bool load(const LiveFrame::Operations& o,bool stationary){
        if(o.replan){
            if(stationary||!transfer(o))return false;
        }else if(staging_||(programmed_&&o.count!=loaded_))return fault(4,o.index);
        if(!o.count) return true;
        if(programmed_){
            // Audit every entry in rotation, including the route ahead of the active leg.
            if(XPLMCountFMSEntries()!=loaded_){
                fault(1,audit_);disconnect(true);programmed_=false;director_=4;return false;
            }
            // For pending AP engagement, validate the full plan while the
            // direct controls are still held. Once coupled, the active fix
            // and rotating audit both require exact vertical compatibility.
            const auto check=[&](int i,bool strict){
                if(const int mismatch=inspect(i,strict);mismatch){
                    fault(2,i,mismatch);disconnect(true);programmed_=false;director_=4;return false;
                }
                return true;
            };
            if(!check(audit_,coupled()))return false;
            if(o.engage && !coupled() && director_!=3){
                for(int i=0;i<loaded_;++i)if(!check(i,false))return false;
            }
            if(coupled()){
                const int leg=XPLMGetDestinationFMSEntry();
                if(leg>=0 && leg<loaded_ && !check(leg,true))return false;
            }
            audit_=(audit_+1)%loaded_;
            return true;
        }
        if(!stationary || o.engage || o.tow || o.moment) return fault(3,o.index);
        if(o.index!=loaded_){
            if(o.index<0 || o.index>=loaded_)return fault(4,o.index);
            const auto& seen=fixes_[o.index];
            const int diff=(seen.feet!=o.altitude?1:0)|(seen.lat!=float(o.lat)?2:0)|(seen.lon!=float(o.lon)?4:0);
            return diff?fault(4,o.index,diff):true;
        }
        fixes_[loaded_++]={float(o.lat),float(o.lon),o.altitude};
        if(loaded_<o.count) return true;
        const auto original=XPLMCountFMSEntries();
        if(original<0 || original>100)return fault(5,o.index);
        for(int i=original-1;i>=0;--i)XPLMClearFMSEntry(i);
        for(int i=0;i<loaded_;++i){
            const auto& p=fixes_[i];
            XPLMSetFMSEntryLatLon(i,p.lat,p.lon,p.feet);
        }
        programmed_=XPLMCountFMSEntries()==loaded_;
        if(!programmed_){director_=4;return fault(1);}
        for(int i=0;i<loaded_;++i)if(const int mismatch=inspect(i,true);mismatch){programmed_=false;director_=4;return fault(2,i,mismatch);}
        XPLMSetDisplayedFMSEntry(1);
        XPLMSetDestinationFMSEntry(1);
        if(XPLMGetDestinationFMSEntry()!=1){programmed_=false;director_=4;return fault(6,1);}
        return true;
    }
    // Targets are real writable selector values, never fabricated PFD mode or servo status.
    bool sync_mcp(const LiveFrame::Operations& o,Clock::time_point now) {
        commanded_leg_=o.count?o.index:-1;
        if(!o.mcp) return true;
        if(!mcp_ready_) return fault(7,o.index);
        if(o.knots<100) {mcp_status_=0; return true;} // transfer/setup has no guidance yet
        const double truth=XPLMGetDataf(true_heading_), magnetic=XPLMGetDataf(mag_heading_);
        if(!std::isfinite(truth) || !std::isfinite(magnetic)) return fault(8,o.index);
        const float heading=float(std::fmod(o.heading_true+std::remainder(magnetic-truth,360.)+360.,360.));
        const auto write=[](XPLMDataRef ref,float target,float tolerance,bool angle=false){
            const auto diff=[&](float actual){return angle?std::abs(std::remainder(actual-target,360.f)):std::abs(actual-target);};
            if(!std::isfinite(XPLMGetDataf(ref)) || diff(XPLMGetDataf(ref))>tolerance) XPLMSetDataf(ref,target);
            const float actual=XPLMGetDataf(ref);
            return std::isfinite(actual) && diff(actual)<=tolerance;
        };
        mcp_status_=(write(speed_,float(o.knots),1.f)?1:0) |
            (write(dial_,float(o.selected),50.f)?2:0) |
            (write(hdg_,heading,1.f,true)?4:0) |
            (write(vsi_,float(o.vertical_fpm),50.f)?8:0);
        // Do not steal active-leg authority from the native autopilot.
        if(!o.replan && programmed_ && !coupled() && !o.engage && o.index>0 && o.index<loaded_) {
            if(const int mismatch=inspect(o.index,false);mismatch)return fault(9,o.index,mismatch);
            if(XPLMGetDestinationFMSEntry()!=o.index && (leg_request_!=o.index || now-leg_write_>=std::chrono::milliseconds(250))) {
                leg_request_=o.index;leg_write_=now;
                XPLMSetDestinationFMSEntry(o.index);
                XPLMSetDisplayedFMSEntry(o.index);
            }
            leg_sync_=XPLMGetDestinationFMSEntry()==o.index?1:2;
        }else {leg_sync_=0;leg_request_=-1;}
        // A selector can be inhibited by native avionics in a captured mode;
        // report actual readback rather than claiming success or interrupting safe feedback.
        return true;
    }
    bool confirmed() const { return programmed_; }
    int vertical() const {
        if(!ready_)return 0;
        if(XPLMGetDatai(vnav_)){
            if(XPLMGetDatai(path_)==2)return 1;
            if(XPLMGetDatai(vs_)==2)return 2;
        }
        return hold_ && XPLMGetDatai(hold_)==2 ? 3 : 0;
    }
    bool coupled() const {return director_==1 || director_==2;}
    int bits(bool throttle) const {
        if(!ready_)return 0;
        return (XPLMGetDatai(gps_)==2?1:0) |
            ((vertical()==1 || vertical()==2)?2:0) |
            (throttle?4:0);
    }
    void forget() {
        reset_transfer();programmed_=false;loaded_=director_=reason_=audit_=mcp_status_=leg_sync_=0;
    }
    void disconnect(bool failed) {
        if(!coupled())return;
        XPLMSetDatai(vnav_,0);
        XPLMSetDatai(fd_,0);
        XPLMSetDatai(at_,-1);
        if(failed && !reason_)reason_=4;
        director_=failed?3:0;
    }
    bool requestable(const LiveFrame::Operations& o,bool ground) {
        if(!(ready_ && programmed_ && director_!=3 && o.engage && !ground && XPLMGetDataf(agl_)>350))return false;
        // Check every entry before releasing the directly owned controls.
        // Once vertical divergence has been observed, refuse AP for this session.
        if(!coupled()&&!vertical_eligible()){reason_=3;director_=3;return false;}
        return true;
    }
    // Roll, pitch and throttle are released before engaging the native modes.
    void guide(const LiveFrame::Operations& o,Clock::time_point now,bool servos,bool throttle) {
        // Ground roll and initial climb can pass multiple archived fixes
        // before the native flight director is requested.
        if(!coupled() && o.index>0 && o.index<loaded_ && XPLMCountFMSEntries()==loaded_ && matches(o.index)){
            XPLMSetDestinationFMSEntry(o.index);
            XPLMSetDisplayedFMSEntry(o.index);
        }
        const auto leg=XPLMGetDestinationFMSEntry();
        if(leg<0 || leg>=loaded_ || (!coupled() && leg!=o.index) || XPLMCountFMSEntries()!=loaded_ || inspect(leg,true)){
            reason_=3;
            if(coupled())disconnect(true);
            director_=3;return;
        }
        XPLMSetDataf(dial_,float(o.selected));
        XPLMSetDataf(speed_,float(o.knots));
        if(!coupled()){
            requested_=now;director_=1;
            XPLMSetDatai(fd_,1);
            XPLMSetDatai(at_,1);
            if(!XPLMGetDatai(gps_))XPLMCommandOnce(gpss_);
            XPLMSetDatai(vnav_,1);
            XPLMSetDatai(fd_,2);
            return;
        }
        if(servos && bits(throttle)==7)director_=2;
        else if(director_==2 || now-requested_>std::chrono::seconds(4)){
            reason_=director_==2 ? 2 : 1;
            disconnect(true);
        }
    }
    bool attached() const {return attached_ && XPLMGetDatai(attached_);}
    bool tow(const LiveFrame::Operations& o,bool ground,float speed) const {
        if(!o.tow && !o.moment)return true;
        if(!tug_ || !ground || speed>3.5f || XPLMGetDatai(attached_))return false;
        XPLMSetDataf(force_,XPLMGetDataf(force_)+float(o.tow));
        XPLMSetDataf(moment_,XPLMGetDataf(moment_)+float(o.moment));
        return true;
    }
    std::string telemetry(bool active,bool throttle) const {
        int leg=active && programmed_ ? XPLMGetDestinationFMSEntry():-1;
        const auto field=[](const char* key,XPLMDataRef ref){const float v=XPLMGetDataf(ref); return std::isfinite(v)?std::string("|")+key+"="+std::to_string(v):std::string{};};
        return "|routeFeatures="+std::to_string((1+(ready_?2:0))+(tug_?4:0))+
            "|routeFmsEpoch="+std::to_string(active?committed_:0)+
            "|routeFmsStaging="+std::to_string(active?staging_:0)+
            "|routeFmsReceived="+std::to_string(active?received_:0)+
            "|routeLoaded="+std::to_string(active?loaded_:0)+
            "|routeDirector="+std::to_string(active?director_:0)+
            "|routeNavBits="+std::to_string(active?bits(throttle):0)+
            "|routeVertical="+std::to_string(active?vertical():0)+
            "|routeRelease="+std::to_string(active?reason_:0)+
            "|routeLeg="+std::to_string(leg>=0 && leg<loaded_?leg+1:0)+
            "|routeMcpReady="+std::to_string(mcp_ready_?1:0)+
            "|routeMcpStatus="+std::to_string(active ? mcp_status_:0)+
            "|routeFmsLegSync="+std::to_string(active?leg_sync_:0)+
            "|routeFmsRequestedLeg="+std::to_string(commanded_leg_>=0?commanded_leg_+1:0)+
            "|routeFmsFaultDetail="+std::to_string(detail_)+
            "|routeFmsFaultIndex="+std::to_string(detail_index_)+
            "|routeFmsFaultCount="+std::to_string(detail_count_)+
            "|routeFmsFaultDestination="+std::to_string(detail_destination_)+
            "|routeFmsFaultFields="+std::to_string(detail_fields_)+
            "|routeFmsAltitudeEvents="+std::to_string(altitude_events_)+
            "|routeFmsAltitudeMismatchCount="+std::to_string(std::count(altitude_diff_.begin(),altitude_diff_.end(),true))+
            "|routeFmsVerticalBlocked="+std::to_string(altitude_block_?1:0)+
            "|routeFmsAltitudeIndex="+std::to_string(altitude_index_)+
            (altitude_index_>=0?"|routeFmsAltitudeExpected="+std::to_string(altitude_expected_)+"|routeFmsAltitudeActual="+std::to_string(altitude_actual_)+"|routeFmsAltitudeDelta="+std::to_string(static_cast<long long>(altitude_actual_)-altitude_expected_):"")+
            (mcp_ready_ ? field("routeMcpSpeed",speed_)+field("routeMcpAltitude",dial_)+
              field("routeMcpHeading",hdg_)+field("routeMcpVertical",vsi_) : "");
    }
};
}
