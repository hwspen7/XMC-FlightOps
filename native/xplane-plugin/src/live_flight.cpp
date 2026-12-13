#include "xmc/live_flight.hpp"
#include "XPLMGraphics.h"
#include "XPLMPlanes.h"
#include <cmath>
#include <cstring>
#include <numbers>

namespace xmc {
namespace {
constexpr double rad = std::numbers::pi / 180;
constexpr double e2 = 0.00669437999014;
constexpr auto moving_watchdog = std::chrono::milliseconds(500);
constexpr auto stationary_watchdog = std::chrono::milliseconds(2500);
constexpr auto command_freshness = std::chrono::milliseconds(450);
bool safe_preparation(const LiveFrame& f) {
    const auto& p=f.pilot;
    return f.physics && p.throttle==0 && p.brakes==1 && p.gear==1 &&
        p.spoiler==0 && !f.ops.engage && !f.ops.park &&
        f.ops.tow==0 && f.ops.moment==0;
}
std::uint32_t gap_ms(std::chrono::steady_clock::duration d) {
    return static_cast<std::uint32_t>(std::clamp<std::int64_t>(
        std::chrono::duration_cast<std::chrono::milliseconds>(d).count(),0,1000000000));
}
constexpr const char* names[] = {"local_x","local_y","local_z","local_vx","local_vy","local_vz","psi","theta","phi"};
}
void LiveFlight::resolve() {
    weather_.resolve();
    cockpit_.resolve();
    route_.resolve();
    path_ = XPLMFindDataRef("sim/operation/override/override_planepath");
    icao_ = XPLMFindDataRef("sim/aircraft/view/acf_ICAO");
    paused_ = XPLMFindDataRef("sim/time/paused");
    pause_ = XPLMFindCommand("sim/operation/pause_toggle");
    sim_speed_=XPLMFindDataRef("sim/time/sim_speed");
    ground_speed_=XPLMFindDataRef("sim/time/ground_speed");
    sim_clock_=XPLMFindDataRef("sim/time/total_flight_time_sec");
    clock_ready_=sim_speed_ && ground_speed_ && sim_clock_ &&
        (XPLMGetDataRefTypes(sim_speed_)&xplmType_Int) && XPLMCanWriteDataRef(sim_speed_) &&
        (XPLMGetDataRefTypes(ground_speed_)&xplmType_Int) && XPLMCanWriteDataRef(ground_speed_) &&
        (XPLMGetDataRefTypes(sim_clock_)&xplmType_Float);
    utc_day_=XPLMFindDataRef("sim/time/zulu_date_days");
    utc_seconds_=XPLMFindDataRef("sim/time/zulu_time_sec");
    system_time_=XPLMFindDataRef("sim/time/use_system_time");
    environment_ready_=utc_day_ && utc_seconds_ && system_time_ &&
        (XPLMGetDataRefTypes(utc_day_)&xplmType_Int) && (XPLMGetDataRefTypes(utc_seconds_)&xplmType_Float) &&
        (XPLMGetDataRefTypes(system_time_)&xplmType_Int) &&
        XPLMCanWriteDataRef(utc_day_) && XPLMCanWriteDataRef(utc_seconds_) && XPLMCanWriteDataRef(system_time_);
    latitude_ = XPLMFindDataRef("sim/flightmodel/position/latitude");
    longitude_ = XPLMFindDataRef("sim/flightmodel/position/longitude");
    available_ = path_ && icao_ && paused_ && pause_ && latitude_ && longitude_ &&
        XPLMCanWriteDataRef(path_) && (XPLMGetDataRefTypes(path_) & xplmType_IntArray);
    for (std::size_t i=0; i<refs_.size(); ++i) {
        refs_[i] = XPLMFindDataRef((std::string("sim/flightmodel/position/") + names[i]).c_str());
        if (!refs_[i] || !XPLMCanWriteDataRef(refs_[i]) ||
            !(XPLMGetDataRefTypes(refs_[i]) & (i<3 ? xplmType_Double : xplmType_Float))) available_ = false;
    }
}
LiveFlight::Player LiveFlight::player() const {
    char id[8]{};
    if (!icao_ || XPLMGetDatab(icao_,id,0,7)<4 || std::strcmp(id,"B738")!=0) return {};

    // Third-party aircraft can report B738 too. Compare against the simulator
    // installation root without sending any local file paths over the network.
    char name[1024]{}, path[2048]{}, root[2048]{};
    XPLMGetNthAircraftModel(0,name,path);
    XPLMGetSystemPath(root);
    const auto separators = [](std::string value) {
        for (char& c : value) if (c == '\\' || c == ':') c = '/';
        return value;
    };
    const auto lower = [](std::string value) {
        for (char& c : value) if (c >= 'A' && c <= 'Z') c = char(c-'A'+'a');
        return value;
    };
    std::string relative=separators(path);
    auto base=separators(root);
    if (!base.empty() && base.back()!='/') base+='/';
    if (!base.empty() && lower(relative).starts_with(lower(base))) relative.erase(0,base.size());
    const auto model=lower(relative);
    if (model=="aircraft/laminar research/boeing 737-800/b738.acf") return {relative,false};
    for (auto dir : {"aircraft/b737-800x/", "aircraft/extra aircraft/b737-800x/",
                     "aircraft/laminar research/b737-800x/"}) {
        if (model==std::string(dir)+"b738.acf" || model==std::string(dir)+"b738_4k.acf")
            return {relative,true};
    }
    return {};
}

// CMD A, CMD B and A/T arm are provided by the loaded aircraft plugin.
// Missing, orphaned or invalid channels are not evidence of disengagement.
unsigned LiveFlight::automation() {
    constexpr const char* names[]={"laminar/B738/autopilot/cmd_a_status",
        "laminar/B738/autopilot/cmd_b_status","laminar/B738/autopilot/autothrottle_status"};
    unsigned flags=0;
    for (unsigned i=0;i<std::size(names);++i) {
        const auto ref=XPLMFindDataRef(names[i]);
        if (!ref || !XPLMIsDataRefGood(ref)) return 8;
        const auto types=XPLMGetDataRefTypes(ref);
        double value;
        if (types & xplmType_Float) value=XPLMGetDataf(ref);
        else if (types & xplmType_Int) value=XPLMGetDatai(ref);
        else if (types & xplmType_Double) value=XPLMGetDatad(ref);
        else return 8;
        if (!std::isfinite(value) || value<0 || value>1) return 8;
        if (value>0) flags|=1u<<i;
    }
    return flags;
}
bool LiveFlight::compatible(const LiveFrame& f) const {
    // The stock FMS, servo commands and modeled indicator writes are not
    // valid interfaces to Zibo's custom avionics.
    return !player_.zibo || (!f.cockpit && !f.ops.count && !f.ops.engage && !f.ops.mcp);
}
int LiveFlight::override_value() const {
    int flag = -1;
    return path_ && XPLMGetDatavi(path_,&flag,0,1)==1 ? flag : -1;
}
bool LiveFlight::near_target() const {
    const double dlat = XPLMGetDatad(latitude_)-frame_.lat;
    const double dlon = std::remainder(XPLMGetDatad(longitude_)-frame_.lon,360.)*std::cos(frame_.lat*rad);
    return std::hypot(dlat,dlon) < 0.45;
}
bool LiveFlight::enforce_clock() {
    if (!clock_ready_) return false;
    const float clock=XPLMGetDataf(sim_clock_);
    if (!std::isfinite(clock) || clock<0) return false;
    bool changed=false;
    for(auto ref:{sim_speed_,ground_speed_}) {
        if(XPLMGetDatai(ref)!=1) {
            XPLMSetDatai(ref,1);
            changed=true;
        }
        if(XPLMGetDatai(ref)!=1) return false;
    }
    if(changed && clock_corrections_<1000000000u) ++clock_corrections_;
    return true;
}
bool LiveFlight::set_environment() {
    if (!frame_.historical_clock || environment_set_) return true;
    if (!environment_ready_) return false;
    saved_system_time_=XPLMGetDatai(system_time_);
    XPLMSetDatai(system_time_,0);
    XPLMSetDatai(utc_day_,frame_.utc_day);
    XPLMSetDataf(utc_seconds_,float(frame_.utc_seconds));
    environment_set_=true;
    return XPLMGetDatai(system_time_)==0 && XPLMGetDatai(utc_day_)==frame_.utc_day &&
        std::abs(XPLMGetDataf(utc_seconds_)-frame_.utc_seconds)<2;
}
void LiveFlight::sample_ground(Clock::time_point now) {
    if(ground_probe_at_.time_since_epoch().count() && now-ground_probe_at_<std::chrono::milliseconds(500)) return;
    ground_probe_at_=now;
    scenery_status_=0;
    if(!probe_)probe_=XPLMCreateProbe(xplm_ProbeY);
    if(!probe_)return;
    const auto x=XPLMGetDatad(refs_[0]), y=XPLMGetDatad(refs_[1]), z=XPLMGetDatad(refs_[2]);
    if(!std::isfinite(x+y+z))return;
    XPLMProbeInfo_t info{};
    info.structSize=sizeof(info);
    if(XPLMProbeTerrainXYZ(probe_,float(x),float(y+6000),float(z),&info)!=xplm_ProbeHitTerrain || !std::isfinite(info.locationY)) return;
    scenery_status_=info.is_wet?2:1;
}
bool LiveFlight::stationary_lease(Clock::time_point now) const {
    return preparing_ && owned_ && safe_preparation(frame_) &&
        player()==player_ && !XPLMGetDatai(paused_) && override_value()==0 &&
        now>=received_ && now-received_<stationary_watchdog && route_.stationary_hold_ready();
}
void LiveFlight::enter_hold() {
    if (!hold_) {
        hold_=true;
        if (hold_count_<1000000000u) ++hold_count_;
    }
}
void LiveFlight::accept(const Command& cmd, bool armed, std::uint64_t utc, Clock::time_point now) {
    const auto& f = cmd.live;
    if (cmd.operation == Operation::LiveStop) {
        if (f.session == frame_.session) stop();
        // Remember a stop that overtook its first position packet.
        if (!active() && f.session > frame_.session && f.session <= utc+1500) frame_.session = f.session;
        return;
    }
    if (cmd.operation != Operation::Live || f.issued+1500 < utc || f.issued > utc+1500) {
        if (cmd.operation==Operation::Live && active() && f.session==frame_.session && frame_.physics && stale_commands_<1000000000u) ++stale_commands_;
        return;
    }
    if (active()) {
        if (f.session != frame_.session || f.issued <= frame_.issued) return;
        if (armed || !compatible(f) || f.physics!=frame_.physics || (f.physics && (f.initialize!=frame_.initialize ||
            f.ops.enabled!=frame_.ops.enabled || f.ops.mcp!=frame_.ops.mcp || f.historical_clock!=frame_.historical_clock || f.utc_day!=frame_.utc_day || f.utc_seconds!=frame_.utc_seconds || f.ops.count!=frame_.ops.count || f.ops.ground!=frame_.ops.ground ||
            f.lat!=frame_.lat || f.lon!=frame_.lon || f.track!=frame_.track)) || f.cockpit!=frame_.cockpit || f.weather!=frame_.weather || f.pose!=frame_.pose) return fail(12);
        if (frame_.physics) {
            command_gap_ms_=std::max(command_gap_ms_,gap_ms(now-received_));
            if (!placing_ && (hold_ || now-received_>moving_watchdog)) {
                if (!stationary_lease(now)) return fail(7);
                enter_hold();
                // Motion may never restart a lapsed session. Require a new safe
                // stationary command to be applied before accepting motion.
                if (!safe_preparation(f)) { if(stale_commands_<1000000000u) ++stale_commands_; return; }
            }
            if (f.issued+command_freshness.count()<utc) {
                if(stale_commands_<1000000000u) ++stale_commands_;
                return;
            }
        }
        frame_ = f;
        received_ = now;
        return;
    }
    if (f.session <= frame_.session || f.session+2000 < utc) return;
    if (f.physics && f.issued+450<utc) return;
    frame_ = f;
    applied_=0; fault_=10;
    preparing_=false; hold_=false; hold_count_=stale_commands_=loop_gap_ms_=command_gap_ms_=0;
    route_tick_=now;
    clock_corrections_=blocked_commands_=0;
    environment_set_=false; scenery_status_=0; ground_probe_at_={};
    failed_ = true;
    player_=player();
    if (player_.path.empty() || !compatible(f) || (player_.zibo && automation())) return;
    if (armed || (f.weather && !weather_.available()) || !available_ || XPLMGetDatai(paused_) || override_value()!=0) return;
    if(f.physics && !enforce_clock()) { fault_=13; return; }
    last_tick_ = grace_ = started_ = received_ = now;
    failed_ = false;
    fault_=0;
    placing_ = true;
    if (f.physics) {
        if (!route_.initialize(f,player_.path)) { placing_=false; failed_=true; fault_=11; }
        return;
    }
    if (!near_target()) {
        // A large teleport needs X-Plane's scenery loader. Wait for a fresh
        // server frame after this call before acquiring the flight path.
        XPLMPlaceUserAtLocation(f.lat,f.lon,float(f.msl),float(f.track),float(f.speed));
    }
}
std::string LiveFlight::operations() const {
    const bool active=physics();
    const int flags=(override_value()==0?1:0) | route_.checks();
    return route_.telemetry(active,player().zibo)+"|routeChecks="+std::to_string(flags)+"|routeFault="+std::to_string(fault_)+
        "|routeHold="+std::to_string(hold_?1:0)+"|routeHoldCount="+std::to_string(hold_count_)+
        "|routeLoopGapMs="+std::to_string(loop_gap_ms_)+"|routeCommandGapMs="+std::to_string(command_gap_ms_)+
        "|routeStaleCommands="+std::to_string(stale_commands_)+
        "|routeEnvironmentReady="+std::to_string(environment_ready_?1:0)+
        "|routeEnvironmentSet="+std::to_string(environment_set_?1:0)+
        "|routeSceneryStatus="+std::to_string(scenery_status_)+
        "|routeClockReady="+std::to_string(clock_ready_?1:0)+
        "|routeClockCorrections="+std::to_string(clock_corrections_)+
        "|routeBlockedCommands="+std::to_string(blocked_commands_)+
        (clock_ready_? "|routeSimRateSet="+std::to_string(XPLMGetDatai(sim_speed_))+
         "|routeGroundRateSet="+std::to_string(XPLMGetDatai(ground_speed_)) : "")+
        (clock_ready_ && std::isfinite(XPLMGetDataf(sim_clock_)) && XPLMGetDataf(sim_clock_)>=0?
         "|routeSimTimeSec="+std::to_string(XPLMGetDataf(sim_clock_)) : "")+
        (active && clearance_!=-9999?"|routeClearance="+std::to_string(clearance_):"");
}

// Sparse scenery probes along the current velocity vector. Never write the
// position. A missing sample invalidates the entire look-ahead interval.
void LiveFlight::sample_terrain(Clock::time_point now) {
    if(now-sampled_<std::chrono::milliseconds(200))return;
    sampled_=now;
    clearance_=-9999;
    const double vx=XPLMGetDataf(refs_[3]),vy=XPLMGetDataf(refs_[4]),vz=XPLMGetDataf(refs_[5]);
    if(!std::isfinite(vx+vy+vz) || std::hypot(vx,vz)<35)return;
    if(!probe_)probe_=XPLMCreateProbe(xplm_ProbeY);
    if(!probe_)return;
    const double x=XPLMGetDatad(refs_[0]),y=XPLMGetDatad(refs_[1]),z=XPLMGetDatad(refs_[2]);
    if(!std::isfinite(x+y+z))return;
    double lowest=30000;
    for(int seconds=2;seconds<=12;seconds+=2){
        XPLMProbeInfo_t info{};
        info.structSize=sizeof(info);
        if(XPLMProbeTerrainXYZ(probe_,float(x+seconds*vx),float(y+6000),float(z+seconds*vz),&info)
           !=xplm_ProbeHitTerrain || !std::isfinite(info.locationY))return;
        lowest=std::min(lowest,y+seconds*vy-info.locationY);
    }
    clearance_=int(std::floor(std::clamp(lowest,-9000.,30000.)));
}

void LiveFlight::tick(Clock::time_point now) {
    using namespace std::chrono;
    if (!active()) return;
    const auto current=player();
    // Initialization may unload the ACF temporarily. Never actuate a
    // replacement aircraft, even if both report the same ICAO type.
    if (current!=player_ && !(placing_ && frame_.initialize && current.path.empty())) return fail(1);
    const auto flags=current.zibo ? automation() : 0;
    if (flags && !(placing_ && frame_.initialize && flags==8)) return fail(1);
    if (frame_.physics) {
        // This branch must never reach pose application or path ownership.
        loop_gap_ms_=std::max(loop_gap_ms_,gap_ms(now-route_tick_));
        route_tick_=now;
        if (override_value()!=0) return fail(2);
        if (current==player_ && !enforce_clock()) return fail(13);
        if (placing_) {
            if (now-started_>seconds(180)) return fail(3);
            if (now-last_tick_>seconds(1)) grace_=now+seconds(2);
            last_tick_=now;
            if (now-received_>seconds(3) && now>grace_) return fail(4);
            const double north=XPLMGetDatad(latitude_)-frame_.lat;
            const double east=std::remainder(XPLMGetDatad(longitude_)-frame_.lon,360.)*std::cos(rad*frame_.lat);
            if (current!=player_ || flags || XPLMGetDatai(paused_) || now-received_>milliseconds(350) ||
                std::hypot(north,east)>(frame_.ops.ground ? 8./111195. : .004) || !route_.aligned(frame_)) return;
            sample_ground(now);
            // A terrain hit is necessary, not proof of all airport objects being rendered.
            if (scenery_status_!=1) return;
            if (!set_environment()) return fail(14);
            if (!route_.acquire()) return fail(5);
            owned_=true;
            placing_=false;
        }
        if (XPLMGetDatai(paused_)) return fail(6);
        command_gap_ms_=std::max(command_gap_ms_,gap_ms(now-received_));
        if (now-received_>moving_watchdog || hold_) {
            if (!stationary_lease(now)) return fail(7);
            enter_hold();
            if (frame_.issued==applied_ || now-received_>moving_watchdog) {
                // Maintain only the verified idle/brakes. No synthetic ACK,
                // FMS step, weather update, trajectory write or pilot advance.
                if (!route_.hold_stationary()) return fail(9);
                return;
            }
            if (!safe_preparation(frame_)) return fail(7);
        }
        const bool first=applied_==0;
        if (!weather_.apply(frame_,now)) return fail(8);
        if (!route_.apply(frame_,now)) return fail(9);
        applied_=frame_.issued;
        // Once propulsion, movement or another non-preparation mode starts,
        // the extended lease is permanently disabled for this session.
        preparing_=(first || preparing_) && safe_preparation(frame_) && route_.stationary_hold_ready();
        hold_=false;
        sample_ground(now);
        sample_terrain(now);
        return;
    }
    if (XPLMGetDatai(paused_)) return stop(true);
    if (placing_) {
        // Scene loading can stall callbacks. Require fresh data after a stall,
        // giving the server time to observe that telemetry has resumed.
        if (now-last_tick_ > seconds(1)) grace_ = now + seconds(2);
        last_tick_ = now;
        if (now-started_ > seconds(180) || override_value()!=0) return stop(true);
        if (!near_target() || now-received_ > milliseconds(1250)) {
            if (now > grace_ && now-received_ > seconds(3)) stop(true);
            return;
        }
        int one=1;
        XPLMSetDatavi(path_,&one,0,1);
        if (override_value()!=1) return stop(true);
        owned_ = true;
        placing_ = false;
    }
    if (now-received_ > milliseconds(1250) || override_value()!=1 ||
        !weather_.apply(frame_,now) || !apply(duration<double>(now-received_).count())) stop(true);
    else applied_=frame_.issued;
}
bool LiveFlight::apply(double dt) {
    // Propagate only between bridge packets. Resolve both points in the
    // current scenery frame so a changed origin cannot corrupt velocity.
    const double t = frame_.track*rad;
    const double north = frame_.speed*std::cos(t), east = frame_.speed*std::sin(t);
    const double sin_lat = std::sin(frame_.lat*rad);
    const double w = 1-e2*sin_lat*sin_lat;
    const double n = 6378137./std::sqrt(w);
    const double m = n*(1-e2)/w;
    const auto project = [&](double seconds, double* p) {
        const double lat = frame_.lat + north*seconds/((m+frame_.msl)*rad);
        const double lon = std::remainder(frame_.lon + east*seconds/((n+frame_.msl)*rad*std::cos(frame_.lat*rad)),360.);
        XPLMWorldToLocal(lat,lon,frame_.msl+frame_.climb*seconds,p,p+1,p+2);
    };
    double p[3]{}, q[3]{};
    dt *= frame_.rate;
    project(dt,p);
    project(dt+(frame_.rate==0 ? 0 : 0.1),q);
    if (frame_.terrain>0) {
        if (!probe_) probe_=XPLMCreateProbe(xplm_ProbeY);
        XPLMProbeInfo_t info{};
        info.structSize=sizeof(info);
        if (!probe_ || XPLMProbeTerrainXYZ(probe_,float(p[0]),float(p[1]+6000),float(p[2]),&info)!=xplm_ProbeHitTerrain)
            return false;
        // Approximate 737-800 reference height above the runway.
        const double offset=(info.locationY+2.5-p[1])*frame_.terrain;
        p[1]+=offset;
        q[1]+=offset;
    }
    for (int i=0;i<3;i++) if (!std::isfinite(p[i]) || !std::isfinite(q[i]) || std::abs(q[i]-p[i])>50) return false;
    for (int i=0;i<3;i++) {
        XPLMSetDatad(refs_[i],p[i]);
        XPLMSetDataf(refs_[i+3],float((q[i]-p[i])*10));
    }
    for (int i=0;i<3;i++) {
        const double actual = XPLMGetDatad(refs_[i]);
        const double velocity = XPLMGetDataf(refs_[i+3]);
        if (!std::isfinite(actual) || !std::isfinite(velocity) ||
            std::abs(actual-p[i]) > 1.0 || std::abs(velocity-(q[i]-p[i])*10) > 1.0) return false;
    }
    XPLMSetDataf(refs_[6],float(frame_.pose?frame_.heading:frame_.track));
    XPLMSetDataf(refs_[7],float(frame_.pose?frame_.pitch:std::atan2(frame_.climb,frame_.speed)/rad));
    XPLMSetDataf(refs_[8],float(frame_.bank));
    if (frame_.cockpit) cockpit_.apply(frame_);
    return true;
}
void LiveFlight::stop(bool failed) {
    if (!active()) return;
    if (!XPLMGetDatai(paused_)) XPLMCommandOnce(pause_);
    weather_.restore();
    if(environment_set_ && system_time_) XPLMSetDatai(system_time_,saved_system_time_);
    environment_set_=false;
    if (frame_.physics) route_.release(player()==player_);
    else cockpit_.restore(owned_ && player()==player_ && override_value()==1);
    clearance_=-9999;sampled_={};
    if (probe_) { XPLMDestroyProbe(probe_); probe_=nullptr; }
    if (!frame_.physics && owned_ && override_value()==1) {
        int zero=0;
        XPLMSetDatavi(path_,&zero,0,1);
    }
    placing_ = owned_ = false;
    applied_=0;
    preparing_=false; hold_=false;
    failed_ = failed;
    if (!failed) fault_=0;
}
std::string LiveFlight::telemetry() const {
    const char* state = !available_ ? "unsupported" : owned_ ? "tracking" : placing_ ? "placing" :
        override_value()!=0 ? "busy" : failed_ ? "failed" : frame_.session ? "stopped" : "ready";
    const auto model=player();
    return std::string("|live=")+state+":"+std::to_string(frame_.session) +
        (model.zibo ? ":2" : model.path.empty() ? ":0" : ":1") + (weather_.available()?":1":":0") +
        (model.zibo ? ":"+std::to_string(automation()) : "");
}
}
