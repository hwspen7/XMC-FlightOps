#ifdef NDEBUG
#undef NDEBUG
#endif
#include "xmc/live_flight.hpp"
#include "xmc/flight_input_guard.hpp"
#include <cassert>
#include <cmath>
#include <cstring>
#include <map>
#include <algorithm>
#include <string>
#include <iostream>
using namespace xmc;
using namespace std::chrono_literals;
namespace {
std::map<std::string,double> values;
int paused=0, path=0, writes=0, loads=0, path_sets=0, initializations=0;
std::string type="B738";
const std::string stock = R"(C:\X-Plane 12\Aircraft\Laminar Research\Boeing 737-800\b738.acf)";
std::string model=stock;
std::string initialized;
bool writable=true;
bool ignore_pitch_write=false;
bool ignore_reverse_write=false,ignore_reverse_stow=false;
int reverse_writes=0,forward_writes=0;
std::array<float,2> reverse_doors{};
std::array<float,10> wheel_radii{.4f,.6f,.6f},wheel_lateral{0,-3,3},wheel_attach{0,-3,3},wheel_deploy{1,1,1};
bool ignore_system_write=false;
std::map<void*,std::array<int,16>> system_arrays;
double& position(std::string name) {return values["sim/flightmodel/position/"+name];}
}
std::array<std::array<float,3>,100> fixes{};
int size_fms=0,destination=-1;
bool defer_fms_destination=false;
int destination_writes=0;
int XPLMCountFMSEntries(){return size_fms;}
int XPLMGetDestinationFMSEntry(){return destination;}
void XPLMClearFMSEntry(int i){assert(i==size_fms-1);--size_fms;}
void XPLMSetFMSEntryLatLon(int i,float lat,float lon,int altitude){
    assert(i==size_fms);fixes[size_fms++]={lat,lon,float(altitude)};
}
void XPLMGetFMSEntryInfo(int i,int*,char*,int*,int* alt,float* lat,float* lon){
    *alt=int(fixes[i][2]);*lat=fixes[i][0];*lon=fixes[i][1];
}
void XPLMSetDestinationFMSEntry(int i){++destination_writes;if(!defer_fms_destination)destination=i;}
void XPLMSetDisplayedFMSEntry(int){}
int init_flight(const char* json){
    initialized=json; assert(std::strstr(json,"lle_ground_start") && std::strstr(json,".acf"));
    initializations++;return 0;
}
void* XPLMFindSymbol(const char*){return reinterpret_cast<void*>(&init_flight);}
XPLMDataRef XPLMFindDataRef(const char* name) {
    // SDK aliases share the same pilot-input register in this mock.
    for(auto axis:{"roll","pitch","heading"})if(std::string(name)==std::string("sim/cockpit2/controls/yoke_")+axis+"_ratio")return &values[std::string("sim/joystick/yoke_")+axis+"_ratio"];
    return &values[name];
}
double& region(std::string name){return values["sim/weather/region/"+name];}
std::map<void*,std::array<float,3>> weather;
std::map<void*,std::array<float,16>> cockpit_arrays;
bool cockpit_array(XPLMDataRef r){for(auto name:{"sim/cockpit2/switches/landing_lights_switch","sim/flightmodel2/lights/landing_lights_brightness_ratio","sim/flightmodel2/lights/nav_lights_brightness_ratio","sim/flightmodel2/lights/taxi_lights_brightness_ratio","sim/flightmodel/parts/tire_steer_cmd","sim/flightmodel/parts/tire_steer_act"})if(r==&values[name])return true;return false;}
int probes=0;
int transient_probe_misses=0;
XPLMProbeRef XPLMCreateProbe(int){probes++;return &probes;}
void XPLMDestroyProbe(XPLMProbeRef){probes--;}
int XPLMProbeTerrainXYZ(XPLMProbeRef,float,float,float,XPLMProbeInfo_t* p){if(transient_probe_misses>0){--transient_probe_misses;return 1; /* non-hit result in SDK test stub */}p->locationY=90;return 0;}
void XPLMSetDatai(XPLMDataRef r,int v){
    if(r==&values["sim/cockpit2/autopilot/flight_director_mode"]) values["sim/cockpit2/autopilot/servos_on"]=v==2;
    if(r==&values["sim/cockpit2/autopilot/autothrottle_enabled"]) values["sim/cockpit2/autopilot/autothrottle_on"]=v>0;
    if(ignore_system_write && r==&values["sim/cockpit2/hydraulics/actuators/electric_hydraulic_pump_on"])return;
    *static_cast<double*>(r)=v;}
int XPLMGetDatavf(XPLMDataRef r,float* dst,int offset,int n){
    if(cockpit_array(r)){if(!dst)return 16;assert(offset>=0&&n>=0&&offset+n<=16);std::copy_n(cockpit_arrays[r].begin()+offset,n,dst);return n;}
    if(r==&values["sim/flightmodel2/engines/thrust_reverser_deploy_ratio"]&&dst&&n==2){std::copy_n(reverse_doors.begin(),n,dst);return n;}
    if(dst&&n==10){
        if(r==&values["sim/flightmodel2/gear/tire_radius_mtrs"]){std::copy_n(wheel_radii.begin(),n,dst);return n;}
        if(r==&values["sim/flightmodel/parts/tire_x_no_deflection"]){std::copy_n(wheel_lateral.begin(),n,dst);return n;}
        if(r==&values["sim/aircraft/parts/acf_gear_xnodef"]){std::copy_n(wheel_attach.begin(),n,dst);return n;}
        if(r==&values["sim/flightmodel2/gear/deploy_ratio"]){std::copy_n(wheel_deploy.begin(),n,dst);return n;}
    }
    if (!dst) return 3;
    assert(n==3||n==2);
    std::copy_n(weather[r].data(),n,dst);
    return n;
}
void XPLMSetDatavf(XPLMDataRef r,float* src,int offset,int n){
    if(cockpit_array(r)){assert(offset>=0&&n>=0&&offset+n<=16);std::copy_n(src,n,cockpit_arrays[r].begin()+offset);return;}
    assert(n==3||n==2);
    std::copy_n(src,n,weather[r].data());
}
int XPLMIsDataRefGood(XPLMDataRef) {return 1;}
int XPLMCanWriteDataRef(XPLMDataRef) {return writable;}
int XPLMGetDataRefTypes(XPLMDataRef ref) {
    if(cockpit_array(ref))return xplmType_FloatArray;
    if(ref==&values["sim/operation/override/override_wheel_steer"])return xplmType_Int;
    for(auto& [key,v]:values) if(ref==&v && key.starts_with("sim/operation/failures/")) return xplmType_Int;
    if(ref==&values["sim/time/sim_speed"]||ref==&values["sim/time/ground_speed"]||ref==&values["sim/time/zulu_date_days"]||ref==&values["sim/time/use_system_time"])return xplmType_Int;
    if(ref==&values["sim/cockpit2/controls/gear_handle_down"]||ref==&values["sim/cockpit2/switches/beacon_on"])return xplmType_Int;
    if(ref==&values["sim/flightmodel2/engines/thrust_reverser_deploy_ratio"]||ref==&values["sim/flightmodel2/gear/tire_radius_mtrs"]||ref==&values["sim/flightmodel/parts/tire_x_no_deflection"]||ref==&values["sim/aircraft/parts/acf_gear_xnodef"]||ref==&values["sim/flightmodel2/gear/deploy_ratio"])return xplmType_FloatArray;
    if(ref==&values["sim/flightmodel2/gear/on_ground"])return xplmType_IntArray;
    if(ref==&values["sim/cockpit2/engine/indicators/N1_percent"]||ref==&values["sim/aircraft/parts/acf_gear_deploy"])return xplmType_FloatArray;
    for(auto key:{"flight_director_mode","autothrottle_enabled","fms_vnav"})
        if(ref==&values[std::string("sim/cockpit2/autopilot/")+key])return xplmType_Int;
    for (auto key:{"override_joystick_roll","override_joystick_pitch","override_joystick_heading","override_toe_brakes"})
        if(ref==&values[std::string("sim/operation/override/")+key])return xplmType_Int;
    if(ref==&region("change_mode") || ref==&region("update_immediately"))return xplmType_Int;
    for (auto name:{"wind_speed_msc","wind_direction_degt","wind_altitude_msl_m","cloud_coverage_percent"})
        if(ref==&region(name))return xplmType_FloatArray;
    for(auto name:{"sim/cockpit2/electrical/battery_on","sim/cockpit2/electrical/generator_on","sim/cockpit2/hydraulics/actuators/engine_pump","sim/cockpit2/engine/actuators/fuel_pump_on","sim/flightmodel/engine/ENGN_running","sim/cockpit2/bleedair/actuators/engine_bleed_sov","sim/cockpit2/ice/cowling_thermal_anti_ice_per_engine"})if(ref==&values[name])return xplmType_IntArray;
    for(auto name:{"sim/cockpit2/hydraulics/actuators/electric_hydraulic_pump_on","sim/cockpit2/hydraulics/actuators/electric_hydraulic_pump2_on","sim/cockpit2/ice/ice_pitot_heat_on_pilot","sim/cockpit2/ice/ice_pitot_heat_on_copilot","sim/cockpit2/ice/ice_pitot_heat_on_standby","sim/cockpit2/ice/ice_surface_hot_bleed_air_on","sim/cockpit2/bleedair/actuators/pack_left","sim/cockpit2/bleedair/actuators/pack_right","sim/cockpit2/bleedair/actuators/pack_center"})if(ref==&values[name])return xplmType_Int;
    if(ref==&values["sim/operation/override/override_planepath"])return xplmType_IntArray;
    return ref==&position("local_x")||ref==&position("local_y")||ref==&position("local_z") ? xplmType_Double : xplmType_Float;
}
int XPLMGetDatab(XPLMDataRef,void* out,int,int) {std::memcpy(out,type.c_str(),5);return 5;}
int XPLMGetDatai(XPLMDataRef r){return r==&values["sim/time/paused"]?paused:int(*static_cast<double*>(r));}
float XPLMGetDataf(XPLMDataRef ref){return float(*static_cast<double*>(ref));}
double XPLMGetDatad(XPLMDataRef ref){return *static_cast<double*>(ref);}
int XPLMGetDatavi(XPLMDataRef r,int* out,int i,int n){
 if(r==&values["sim/operation/override/override_planepath"]){assert(!i && n==1);*out=path;return 1;}
 if(!out)return 16;assert(i>=0&&n>=0&&i+n<=16);std::copy_n(system_arrays[r].begin()+i,n,out);return n;
}
void XPLMSetDatavi(XPLMDataRef r,int* in,int i,int n){
 if(r==&values["sim/operation/override/override_planepath"]){assert(!i && n==1);path=*in;path_sets++;return;}
 assert(i>=0&&n>=0&&i+n<=16);std::copy_n(in,n,system_arrays[r].begin()+i);
}
void XPLMSetDatad(XPLMDataRef ref,double v){assert(path==1);*static_cast<double*>(ref)=v;writes++;}
void XPLMSetDataf(XPLMDataRef ref,float v){
    if(path==0){
        for(auto& [name,value]:values) if(&value==ref){
            assert(name.starts_with("sim/flightmodel/forces/") || name.starts_with("sim/cockpit2/autopilot/") || name.starts_with("sim/joystick/") || name.starts_with("sim/cockpit2/controls/") ||
              name=="sim/cockpit2/engine/actuators/throttle_ratio_all" || name=="sim/cockpit2/engine/actuators/throttle_jet_rev_ratio_all" || name=="sim/time/zulu_time_sec");
            if(ignore_pitch_write && name=="sim/joystick/yoke_pitch_ratio")return;
            if(name=="sim/cockpit2/engine/actuators/throttle_jet_rev_ratio_all"){++reverse_writes;if((ignore_reverse_write&&v<0)||(ignore_reverse_stow&&v==0))return;}
            if(name=="sim/cockpit2/engine/actuators/throttle_ratio_all")++forward_writes;
            value=v;return;
        }
        assert(false);
    }
    XPLMSetDatad(ref,v);
}
int gpss=0;
XPLMCommandRef XPLMFindCommand(const char* name){return !std::strcmp(name,"sim/autopilot/gpss")?&gpss:&paused;}
void XPLMCommandOnce(XPLMCommandRef cmd){
    if(cmd==&gpss){values["sim/cockpit2/autopilot/gpss_status"]=2;return;}
    assert(!paused);paused=1;}
void XPLMGetSystemPath(char* out){std::strcpy(out,"C:/X-Plane 12/");}
void XPLMGetNthAircraftModel(int index,char* name,char* out){
    assert(index==0);
    std::strcpy(name,"b738.acf");
    std::strcpy(out,model.c_str());
}
void XPLMPlaceUserAtLocation(double lat,double lon,float,float,float){
    loads++;position("latitude")=lat;position("longitude")=lon;
}
void XPLMWorldToLocal(double lat,double lon,double alt,double* x,double* y,double* z){
    *x=lon*111320;*y=alt;*z=-lat*110574;
}
// Feed the production decoder and control loop with archived server commands.
// SDK state comes from the test plant. This verifies the wire boundary only.
int replay_stream(){
    LiveFlight f; f.resolve();
    std::string packet;
    double speed, heading;
    int ground, rows=0;
    bool air=false,landed=false;
    const auto start=LiveFlight::Clock::now();
    while(std::cin>>ground>>speed>>heading>>packet){
        const auto c=parse_command(packet,"OfflineRouteCheck123");
        if(!c || !c->live.physics){std::cerr<<"Invalid packet "<<rows;return 1;}
        const auto& v=c->live;
        if(!rows){position("latitude")=v.lat; position("longitude")=v.lon;}
        position("psi")=heading;position("groundspeed")=speed;
        values["sim/flightmodel/failures/onground_any"]=ground;
        values["sim/flightmodel/forces/faxil_plug_acf"]=0;
        values["sim/flightmodel/forces/N_plug_acf"]=0;
        const auto now=start+std::chrono::milliseconds(v.issued-v.session);
        f.accept(*c,false,v.issued,now);
        f.tick(now);
        if(!f.physics() || f.applied_at()!=v.issued || path || writes || path_sets ||
           (v.ops.park && values["sim/cockpit2/controls/parking_brake_ratio"]<.95) ||
           std::abs(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]-v.pilot.throttle)>.00001){
             std::cerr<<"Native tracking failed on sample "<<rows;
             return 2;
        }
        if(!ground)air=true;
        if(ground && air)landed=true;
        ++rows;
    }
    f.stop();
    if(!landed || !paused || path || values["sim/operation/override/override_joystick_roll"])return 3;
    std::cout<<rows;
    return 0;
}
int main(int argc,char** argv){
    {
        SubsystemManager s;s.resolve();s.reset(true);
        auto running=&values["sim/flightmodel/engine/ENGN_running"];
        system_arrays[running][0]=system_arrays[running][1]=1;
        values["sim/cockpit2/bleedair/actuators/pack_center"]=1;
        ignore_system_write=true;
        s.step(true,0,0,1,false);
        assert(s.telemetry(true).find("routeSystemsExpected=258047")!=std::string::npos);
        assert(s.telemetry(true).find("routeSystemsMismatch=32")!=std::string::npos);
        ignore_system_write=false;
        // No repeated startup writes after mismatch; do not hide a failure.
        s.step(true,0,0,1,false);
        assert(s.telemetry(true).find("routeSystemsMismatch=32")!=std::string::npos);
        values["sim/flightmodel/failures/frm_ice"]=.1;
        s.step(false,120,.5,0,false);
        assert(s.telemetry(true).find("routeSystemsExpected=1048575")!=std::string::npos);
        assert(values["sim/cockpit2/ice/ice_surface_hot_bleed_air_on"]==1);
        assert(values["sim/cockpit2/bleedair/actuators/pack_center"]==0);
        assert(system_arrays[&values["sim/cockpit2/bleedair/actuators/engine_bleed_sov"]][1]==1);
        s.reset(true);s.step(true,0,0,1,true);
        assert(s.telemetry(true).find("routeSystemsExpected=0")!=std::string::npos);
        assert(s.telemetry(true).find("routeSystemsInhibited=1")!=std::string::npos);
        s.release();system_arrays.clear();values["sim/flightmodel/failures/frm_ice"]=0;
    }

    if(argc==2 && std::string(argv[1])=="--route-stream")return replay_stream();
    // Check the actual native trim algorithm, including dwell, readback and authority.
    {
        TrimController trim;
        double actual=0.15,clock=0;
        for(int i=0;i<49;i++){clock+=.1;assert(!trim.step(clock,true,true,actual,.25));}
        for(int i=0;i<200;i++){clock+=.1;if(auto next=trim.step(clock,true,true,actual,.25)){
            assert(*next>=actual && *next-actual<=.000301);actual=*next;trim.acknowledge(*next,actual);
        }}
        assert(actual>.16 && actual<=.27 && trim.writes()>0);
        auto count=trim.writes();clock+=.1;assert(!trim.step(clock,true,false,actual,.25));
        for(int i=0;i<60;i++){clock+=.1;assert(!trim.step(clock,false,true,actual,.25));}
        assert(trim.writes()==count);
        for(int i=0;i<70;i++){clock+=.1;if(auto next=trim.step(clock,true,true,actual,-.25)){
            assert(*next<=actual);trim.acknowledge(*next,actual+.02);break;
        }}
        assert(trim.state()==4);
        clock+=.1;assert(!trim.step(clock,true,true,actual,.25));
    }
    // A distinct stable approach can unload additional persistent demand,
    // but never moves beyond the original anchor or writes below the gate.
    {
        TrimController trim;double actual=-.42,clock=0;
        for(int i=0;i<1200;i++){clock+=.1;if(auto next=trim.step(clock,true,true,actual,.3)){actual=*next;trim.acknowledge(*next,actual);}}
        assert(actual<=-.30+1e-7 && actual>-.301);
        for(int i=0;i<1200;i++){clock+=.1;if(auto next=trim.step(clock,true,true,actual,.3,true)){actual=*next;trim.acknowledge(*next,actual);}}
        assert(actual>-.24 && actual<=-.22+1e-7);
        const auto count=trim.writes();for(int i=0;i<100;i++){clock+=.1;assert(!trim.step(clock,true,false,actual,.3,true));}assert(count==trim.writes());
    }
    // Irregular time, authority loss and invalid readbacks.
    {
        TrimController trim;
        double clock=100,actual=.1;
        const double gaps[]={.025,.05,.075,.125,.19};
        for(unsigned i=0;i<12000;++i){
            clock+=gaps[i%5];
            if(auto next=trim.step(clock,true,true,actual,.22)){
                assert(std::isfinite(*next)&&*next>=actual&&*next-actual<=.003*gaps[i%5]+1e-8);
                actual=*next;trim.acknowledge(*next,actual);
            }
        }
        assert(actual<=.22+1e-8&&trim.writes()>0);
        const auto count=trim.writes();
        assert(!trim.step(NAN,false,true,actual,.22));
        clock+=3;assert(!trim.step(clock,true,true,actual,-.22));
        for(int i=0;i<40;++i){clock+=.1;assert(!trim.step(clock,true,true,actual,-.22));}
        assert(trim.writes()==count);
        clock+=.4;assert(!trim.step(clock,true,true,actual,-.22));
        for(int i=0;i<40;++i){clock+=.1;assert(!trim.step(clock,true,true,actual,-.22));}
        trim.acknowledge(NAN,actual);assert(trim.state()==4);
        trim.reset();assert(!trim.step(NAN,true,true,actual,.22));assert(trim.state()==4);
    }
    const std::string token="A_ValidPrivateToken123";
    auto parse=[&](std::string s){return parse_command("XMC1|"+token+"|"+s,token);};
    const auto packet="LIVE|10000|10000|0|0|9000|230|5|90";
    auto cmd=parse(packet);
    assert(cmd && !parse(std::string(packet)+"|extra"));
    assert(!parse("LIVE|10000|10000|NaN|0|9000|230|5|90"));
    assert(!parse("LIVE|10000|10000|90|0|9000|230|5|90"));
    assert(!parse("LIVE|10000|10000|0|0|9000|999|5|90"));
    assert(!parse("LIVE|10000|9000|0|0|9000|230|5|90"));
    assert(!parse("LSTOP|0"));
    assert(!parse_command("XMC1|A_WrongPrivateToken123|"+std::string(packet),token));
    const auto now=LiveFlight::Clock::now();
    const auto reject=[&](bool armed=false){
        LiveFlight f;f.resolve();f.accept(*cmd,armed,10000,now);f.tick(now);assert(!f.active()&&!writes);
    };
    path=1;reject();assert(path==1);path=0;
    type="A320";reject();type="B738";
    model="C:/X-Plane 12/Aircraft/Custom737/b738.acf";reject();
    model="C:/Other/Aircraft/Custom737/b738.acf";reject();
    model="Aircraft/Custom737/../other/b738.acf";reject();
    model="Aircraft/other/b738.acf";reject();
    model="Aircraft/Custom737/b738.acf.bak";reject();
    model="C:/Other/Aircraft/Laminar Research/Boeing 737-800/b738.acf";reject();
    model="";reject();
    model=stock;
    paused=1;reject();paused=0;
    writable=false;reject();writable=true;
    reject(true);
    LiveFlight f;f.resolve();
    f.accept(*cmd,false,13000,now);assert(!f.active());
    f.accept(*cmd,false,10000,now);f.tick(now+50ms);
    assert(path==1 && writes==9 && f.telemetry()=="|live=tracking:10000:1:1");
    assert(std::abs(position("local_vx")-230)<1 && std::abs(position("local_vz"))<0.01);
    assert(std::abs(position("local_x")-11.5)<0.05 && position("local_vy")==5 && position("psi")==90);
    f.accept(*cmd,false,11000,now+1s); // duplicate cannot keep the watchdog alive
    f.tick(now+1300ms);assert(!path && paused && !f.active());
    paused=0;f.accept(*cmd,false,11000,now+1400ms);assert(!f.active());
    f.accept(*parse("LSTOP|12000"),false,12000,now);
    f.accept(*parse("LIVE|12000|12000|0|0|9000|230|5|90"),false,12000,now);
    assert(!f.active());
    auto far=*parse("LIVE|20000|20000|0|10|10000|250|-2|0");
    f.accept(far,false,20000,now);assert(loads==1 && f.active());
    f.tick(now+30s);assert(!path && !paused);
    far.live.issued=50010;f.accept(far,false,50010,now+30010ms);f.tick(now+30010ms);
    assert(path && position("local_vz") < -248);
    f.accept(*parse("LSTOP|10000"),false,50010,now);assert(path);
    f.accept(*parse("LSTOP|20000"),false,50010,now);assert(!path && paused);
    f.stop();assert(paused);
    paused=0;
    model="Aircraft/Laminar Research/Boeing 737-800/b738.acf";
    far.live.session=far.live.issued=60000;
    f.accept(far,false,60000,now);f.tick(now);assert(path);
    model="Aircraft/Custom737/b738.acf";
    f.tick(now+10ms);
    assert(!path && paused && f.telemetry()=="|live=failed:60000:0:1");
    model=stock;paused=0;
    const std::string replay="PATH|80000|80000|0|10|150|3|0|90|93|2|9|0|1";
    assert(!parse(replay+"|10") && !parse(replay+"|900|10|2|0|3|20|5|10|10|5|8|0"));
    assert(!parse("PATH|80000|80000|0|10|150|3|0|90|93|2|9|7|1"));
    auto frame=parse(replay+"|999|15|0.8|0.4|3|355|5|5|10|5|8|0");
    assert(frame && frame->live.weather);
    region("change_mode")=7;
    region("sealevel_pressure_pas")=101325;
    weather[&region("wind_altitude_msl_m")]={0,725,5575};
    weather[&region("wind_speed_msc")]={12,13,14};
    f.accept(*frame,false,80000,now);f.tick(now+100ms);
    assert(path && probes==1 && region("change_mode")==3 && region("update_immediately")==1);
    assert(region("sealevel_pressure_pas")==99900 && weather[&region("wind_speed_msc")][1]==4);
    assert(weather[&region("wind_direction_degt")][1]==0);
    assert(position("local_y")==92.5 && position("local_vx")==0);
    assert(position("psi")==93 && position("theta")==2 && position("phi")==9);
    f.tick(now+2s);
    assert(!path && !probes && paused && region("change_mode")==7 && region("update_immediately")==0);
    assert(region("sealevel_pressure_pas")==101325 && weather[&region("wind_speed_msc")][1]==13);
    paused=0;
    const std::string aux="|1|0.875|0|1|15|0.4|62|84|39|0.8|141";
    assert(parse(replay+"|999|15|0.8|0.4|3|355|5|5|10|5|8|0"+aux)->live.cockpit);
    assert(!parse(replay+aux+"|1") && !parse(replay+"|1|0.5|0|1|32|0.5|62|84|39|1|141"));
    auto visual=parse("PATH|90000|90000|0|10|150|72|-2|90|93|2|9|1|0"+aux);
    auto& n1=weather[&values["sim/cockpit2/engine/indicators/N1_percent"]];
    auto& flap=values["sim/cockpit2/controls/flap_handle_request_ratio"];
    n1={30,31,32};flap=.25;
    f.accept(*visual,false,90000,now);f.tick(now);
    assert(path && flap==.875 && n1[0]==62 && n1[1]==62 && n1[2]==32);
    assert(values["sim/cockpit2/switches/beacon_on"]==1 && (f.systems_applied()&(1<<13)));
    assert(position("indicated_airspeed")==141);
    f.tick(now+2s);
    assert(!path && paused && flap==.25 && n1[0]==30 && n1[1]==31 && f.systems_applied()==0);
    paused=0;
    const auto prior=path_sets, prior_writes=writes, prior_loads=loads;
    const std::string pilot="FLY|100000|100000|0|10|90|1|0|0|0|0|1|1|0.375|0|15";
    assert(!parse(pilot+"|1") && !parse("FLY|100000|100000|0|10|90|1|2|0|0|0|1|1|0|0|15"));
    assert(parse(pilot+"|999|15|0.8|0.4|3|355|5|5|10|5|8|0")->live.weather);
    for(auto suffix:{"|INC|1|2","|INC|64|0","|INC|0|0","|INC|1|-1","|INC|1|1|0"})
        assert(!parse(pilot+suffix));
    Incidents checks;checks.resolve();
    auto& left=values["sim/operation/failures/rel_engfai0"];
    auto& right=values["sim/operation/failures/rel_engfai1"];
    right=3;assert(!checks.ready(3) && checks.ready(1));
    assert(checks.apply(1,1) && left==6);
    left=2;assert(!checks.apply(1,1));checks.release(true);
    assert(left==2 && right==3 && !checks.ready(4));
    right=left=0;
    Incidents replacement;replacement.resolve();
    assert(replacement.apply(3,1) && replacement.apply(3,3));
    replacement.release(false);assert(left==6 && right==6);left=right=0;
    const std::string prefix=pilot+"|INC:"+std::string(failure_digest)+":";
    assert(!parse(prefix+"1,1|3|0") && !parse(prefix+"3,2|3|0") && !parse(prefix+"500|1|1"));
    assert(!parse(prefix+"1,2|1|1") && !parse(pilot+"|INC:bad:6|1|1") && !parse(prefix+"6,|1|0"));
    Incidents extended;extended.resolve();
    for(unsigned i=0;i<failure_catalog.size();++i){
        auto packet=parse(prefix+std::to_string(i)+"|1|0");assert(packet);
        assert(extended.ready(1,packet->live.slots));
        auto& value=values[std::string("sim/operation/failures/")+failure_catalog[i]];
        assert(extended.apply(1,1) && value==6);
        extended.release(true);assert(value==0);
    }
    auto many=parse(prefix+"2,6,220,373|15|5");assert(many);
    assert(extended.ready(15,many->live.slots) && extended.apply(15,5) && extended.apply(15,15));
    assert(extended.telemetry().find("|incidentApplied=15|")!=std::string::npos);
    assert(!extended.apply(15,7));extended.release(true);
    auto launch=*parse(pilot+"|INC|1|0");
    position("psi")=90;values["sim/flightmodel/failures/onground_any"]=1;
    assert(f.route_capability()==2);
    f.accept(launch,false,100000,now);f.tick(now);
    assert(f.physics() && f.applied_at()==100000 && initializations==1);
    assert(values["sim/time/sim_speed"]==1 && values["sim/time/ground_speed"]==1);
    assert(f.operations().find("|routeClockReady=1|")!=std::string::npos);
    values["sim/time/sim_speed"]=4;values["sim/time/ground_speed"]=2;
    values["sim/time/total_flight_time_sec"]=17.5;
    f.tick(now+10ms);
    assert(values["sim/time/sim_speed"]==1 && values["sim/time/ground_speed"]==1);
    assert(f.operations().find("|routeSimTimeSec=17.500000")!=std::string::npos);
    assert(f.operations().find("|routeClockCorrections=2|")!=std::string::npos);
    assert(block_flight_command("sim/operation/flightmodel_speed_change",true,false));
    assert(block_flight_command("sim/flight_controls/flaps_down",true,false));
    assert(!block_flight_command("sim/view/free_camera",true,false));
    assert(!block_flight_command("sim/operation/pause_toggle",true,false));
    assert(!block_flight_command("sim/engines/throttle_up",false,false));
    assert(!block_flight_command("sim/engines/throttle_up",true,true));
    assert(values["sim/operation/override/override_joystick_pitch"]==1 && !path);
    // Setup is retired only after an applied/acquired initial frame.
    // A session may never re-enter setup or change runway identity.
    launch.live.initialize=false;
    launch.live.incident_mask=1;
    launch.live.issued+=50; launch.live.pilot.throttle=.9;launch.live.pilot.pitch=.25;
    f.accept(launch,false,100050,now+50ms);
    assert(f.applied_at()==100000); // receipt alone is not application
    f.tick(now+50ms);
    assert(f.applied_at()==100050 && left==6 && f.operations().find("|incidentApplied=1|")!=std::string::npos);
    assert(values["sim/joystick/yoke_pitch_ratio"]==.25 && initializations==1);
    assert(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]>.89);
    // Every owned input is read back; the SDK mock resolves only the beacon
    // light as an integer, so the other optional light refs are unavailable.
    assert(f.operations().find("|routeControlExpected=32767|")!=std::string::npos);
    assert(f.operations().find("|routeControlMatched=3071|")!=std::string::npos);
    assert(f.operations().find("|routeControlMismatch=0")!=std::string::npos);
    ignore_pitch_write=true;
    launch.live.pilot.pitch=.5;
    launch.live.issued=100100;
    f.accept(launch,false,100100,now+100ms);f.tick(now+100ms);
    assert(f.applied_at()==100100);
    assert(f.operations().find("|routeControlMismatch=2")!=std::string::npos);
    ignore_pitch_write=false;
    launch.live.pilot.pitch=.25;
    // A fresh datagram after the independent watchdog deadline cannot revive the run.
    launch.live.issued=100650;
    f.accept(launch,false,100650,now+650ms);f.tick(now+650ms);
    assert(!f.active() && paused && !values["sim/operation/override/override_joystick_pitch"]);
    assert(f.operations().find("|routeFault=7")!=std::string::npos && f.applied_at()==0);
    assert(path_sets==prior && writes==prior_writes && prior_loads==loads && !path);
    assert(left==0);launch.live.incident_mask=launch.live.incident_allowed=0;
    launch.live.initialize=true;
    paused=0;launch.live.session=launch.live.issued=101000;launch.live.pilot.throttle=0;launch.live.pilot.pitch=0;
    values["sim/operation/override/override_toe_brakes"]=1;
    f.accept(launch,false,101000,now+1s);f.tick(now+1s);
    assert(!f.active() && initializations==1 && values["sim/operation/override/override_toe_brakes"]==1);
    // Manual setup must never initialize a new flight. A change of
    // authority or of the immutable runway must release every owned axis.
    values["sim/operation/override/override_toe_brakes"]=0;
    launch.live.initialize=false;
    launch.live.session=launch.live.issued=102000;
    f.accept(launch,false,102000,now+2s);f.tick(now+2s);
    assert(f.physics() && f.applied_at()==102000 && initializations==1);
    values["sim/cockpit2/autopilot/servos_on"]=1;
    f.tick(now+2050ms);
    assert(!f.active() && paused && !values["sim/operation/override/override_toe_brakes"]);
    assert(f.operations().find("|routeControlFault=1|")!=std::string::npos);
    assert(f.operations().find("|routeOwnershipFault=2|")!=std::string::npos);
    paused=0;
    values["sim/cockpit2/autopilot/servos_on"]=0;
    launch.live.session=launch.live.issued=103000;
    f.accept(launch,false,103000,now+3s);f.tick(now+3s);
    assert(f.applied_at()==103000);
    launch.live.issued+=50;
    launch.live.lon+=.01;
    f.accept(launch,false,103050,now+3050ms);
    assert(!f.active() && paused && !values["sim/operation/override/override_joystick_roll"]);
    assert(path_sets==prior && writes==prior_writes && prior_loads==loads && !path);
    paused=0;
    // A manually acquired session cannot re-enter automatic initialization.
    launch.live.lon-=.01;launch.live.session=launch.live.issued=103100;
    f.accept(launch,false,103100,now+3100ms);f.tick(now+3100ms);
    assert(f.applied_at()==103100);
    launch.live.initialize=true;launch.live.issued+=50;
    f.accept(launch,false,103150,now+3150ms);
    assert(!f.active() && paused && f.operations().find("|routeFault=12")!=std::string::npos);
    assert(initializations==1);launch.live.initialize=false;paused=0;
    // Recreate the callback silence separately from a live loop losing commands.
    for(int scenario=0;scenario<24;++scenario){
        paused=0;
        position("psi")=90;position("groundspeed")=0;
        values["sim/flightmodel/failures/onground_any"]=1;
        LiveFlight cruise;cruise.resolve();
        auto h=*parse("FLY|104000|104000|0|10|90|0|0|0|0|0|1|1|0.375|0|15");
        auto& sim=values["sim/time/total_flight_time_sec"];
        sim=120;
        cruise.accept(h,false,104000,now);cruise.tick(now);
        assert(cruise.applied_at()==104000);
        position("y_agl")=10000;position("groundspeed")=234;
        values["sim/flightmodel/failures/onground_any"]=0;
        h.live.pilot.gear=h.live.pilot.flap=h.live.pilot.brakes=0;
        h.live.pilot.throttle=.5;h.live.issued=104050;
        cruise.accept(h,false,104050,now+50ms);cruise.tick(now+50ms);
        assert(cruise.applied_at()==104050);
        if(scenario>=14){
            // 1797796927316: 414 ms, 50.171 ms simulated; server stopped
            // at +206 ms. Subsequent callbacks below are constructed.
            const auto post=now+464ms;
            sim+=scenario==22?.12:.050171;
            const auto base=std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::system_clock::now().time_since_epoch()).count();
            cruise.tick(post);
            assert(cruise.active() && cruise.applied_at()==104050);
            if(scenario!=22)assert(cruise.operations().find("|routeStallWindowMs=636|")!=std::string::npos);
            if(scenario==20){sim+=.05;cruise.tick(post+80ms);}
            if(scenario==21)values["sim/cockpit2/autopilot/servos_on"]=1;
            if(scenario!=17)sim+=scenario==18?.11:.050171;
            const auto wait=scenario==16?636ms:scenario==15?207ms:300ms;
            cruise.tick(post+wait);
            if(scenario==14||scenario==15||scenario==19||scenario==23){
                assert(cruise.active() && cruise.applied_at()==104050);
                assert(cruise.operations().find("|routeStallWindowMs=636|")!=std::string::npos);
                const auto delivery=wait+(scenario==19?200ms:60ms);
                h.live.issued=base+wait.count()+(scenario==23?-20:0);
                sim+=.05;
                cruise.accept(h,false,base+delivery.count(),post+delivery);
                cruise.tick(post+delivery);
                if(scenario==14||scenario==15){
                    assert(cruise.active() && cruise.applied_at()==h.live.issued);
                    assert(cruise.operations().find("|routeStallMs=0|")!=std::string::npos);
                    cruise.stop();continue;
                }
                if(scenario==23){
                    assert(cruise.applied_at()==104050);
                    cruise.tick(post+wait+200ms);
                }
            }
        }else if(scenario>=12){
            // 1797740147644: the server polled the same anchor at +38 and
            // +163 ms. A second observation and its delivery are synthetic.
            const auto post=now+351ms;
            sim+=.050171;cruise.tick(post);
            assert(cruise.active() && cruise.applied_at()==104050);
            assert(cruise.operations().find("|routeStallMs=301|")!=std::string::npos);
            if(scenario==12){
                sim+=.05;cruise.tick(post+180ms);
                assert(cruise.active() && cruise.applied_at()==104050);
                const auto base=std::chrono::duration_cast<std::chrono::milliseconds>(
                    std::chrono::system_clock::now().time_since_epoch()).count();
                h.live.issued=base+180;
                sim+=.05;
                cruise.accept(h,false,base+240,post+240ms);
                cruise.tick(post+240ms);
                assert(cruise.active() && cruise.applied_at()==h.live.issued);
                assert(cruise.operations().find("|routeStallMs=0|")!=std::string::npos);
                cruise.stop();continue;
            }
            cruise.tick(post+200ms);
        }else if(scenario>=7){
            // Archive 1797733420056: 425 ms callback gap, another sample
            // 89.661 ms later, dispatch at +113 ms, failure at +290 ms.
            // The third clock and arrival time are simulated bounds.
            const auto post=now+475ms;
            sim+=.050171;cruise.tick(post);
            assert(cruise.active() && cruise.applied_at()==104050);
            sim+=.050293;cruise.tick(post+90ms);
            const auto base=std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::system_clock::now().time_since_epoch()).count();
            h.live.issued=base+(scenario==8?90:scenario==9?220:113);
            h.live.pilot.pitch=.25;
            sim+=scenario==10?.25:.05;
            if(scenario!=11)cruise.accept(h,false,base+290,post+290ms);
            cruise.tick(post+290ms);
            if(scenario==7){
                assert(cruise.active() && cruise.applied_at()==h.live.issued);
                assert(cruise.operations().find("|routeStallMs=0|")!=std::string::npos);
                cruise.stop();continue;
            }
        }else if(scenario==1){
            for(int i=1;i<=11;++i)cruise.tick(now+50ms+i*50ms);
        }else{
            sim+=scenario==2?.50:.04;
            const auto post=now+(scenario==6?450ms:1014ms);
            h.live.issued=104100;h.live.pilot.pitch=.5;
            cruise.accept(h,false,105014,post);
            cruise.tick(post);
            if(scenario!=2){
                assert(cruise.active() && cruise.applied_at()==104050);
                assert(cruise.operations().find(scenario==6?"|routeStallMs=400|":"|routeStallMs=964|")!=std::string::npos);
                assert(values["sim/joystick/yoke_pitch_ratio"]!=.5);
                sim+=.06;
                if(scenario==3)cruise.tick(post+200ms);
                else{
                    if(scenario==4)values["sim/cockpit2/autopilot/servos_on"]=1;
                    const auto utc=std::chrono::duration_cast<std::chrono::milliseconds>(
                        std::chrono::system_clock::now().time_since_epoch()).count()+80;
                    h.live.issued=utc;
                    cruise.accept(h,false,utc,post+80ms);cruise.tick(post+80ms);
                    if(scenario!=4){
                        assert(cruise.applied_at()==h.live.issued);
                        assert(cruise.operations().find("|routeStallMs=0|")!=std::string::npos);
                        if(scenario==5)cruise.tick(post+700ms);
                        else if(scenario==6){
                            for(int j=1;j<=12;++j){
                                sim+=.05;h.live.issued+=50;
                                cruise.accept(h,false,h.live.issued,post+80ms+j*50ms);
                                cruise.tick(post+80ms+j*50ms);
                            }
                            const auto second=post+680ms+964ms;
                            sim+=.04;cruise.tick(second);
                            assert(cruise.active() && cruise.operations().find("|routeStallMs=964|")!=std::string::npos);
                            sim+=.06;h.live.issued+=1044;
                            cruise.accept(h,false,h.live.issued,second+80ms);cruise.tick(second+80ms);
                            assert(cruise.applied_at()==h.live.issued);
                            cruise.tick(second+700ms); // No third recovery in the pair.
                        }else { cruise.stop();assert(!cruise.active());continue; }
                    }
                }
            }
        }
        assert(!cruise.active() && paused && cruise.operations().find("|routeFault=7|")!=std::string::npos);
        values["sim/cockpit2/autopilot/servos_on"]=0;
    }
    position("y_agl")=0;position("groundspeed")=0;paused=0;
    values["sim/flightmodel/failures/onground_any"]=1;
    // Real reported stalls: no new packet for 563 ms and 1430 ms while
    // stationary. Maintain the brakes without acknowledging a phantom frame.
    {
        LiveFlight held; held.resolve();
        auto h=*parse("FLY|104000|104000|0|10|90|0|0|0|0|0|1|1|0.375|0|15");
        position("psi")=90; position("groundspeed")=0;
        values["sim/flightmodel/failures/onground_any"]=1;
        held.accept(h,false,104000,now+4s);held.tick(now+4s);
        assert(held.applied_at()==104000);
        held.tick(now+4563ms);
        assert(held.active() && !paused && held.applied_at()==104000);
        assert(held.operations().find("|routeHold=1|routeHoldCount=1|")!=std::string::npos);
        assert(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]==0);
        assert(values["sim/cockpit2/controls/left_brake_ratio"]==1);
        auto unsafe=h;unsafe.live.issued=104600;unsafe.live.pilot.throttle=.9;unsafe.live.pilot.brakes=0;
        held.accept(unsafe,false,104600,now+4600ms);held.tick(now+4600ms);
        assert(held.applied_at()==104000 && held.active() && !paused);
        h.live.issued=104650;
        held.accept(h,false,104650,now+4650ms);held.tick(now+4650ms);
        assert(held.applied_at()==104650 && held.operations().find("|routeHold=0|routeHoldCount=1|")!=std::string::npos);
        held.tick(now+6080ms);
        assert(held.active() && !paused && held.applied_at()==104650);
        assert(held.operations().find("|routeHold=1|routeHoldCount=2|")!=std::string::npos);
        // A stale queued safe packet cannot renew the native lease.
        h.live.issued=104700;
        held.accept(h,false,106080,now+6080ms);
        assert(held.applied_at()==104650);
        held.tick(now+7150ms);
        assert(!held.active() && paused && held.operations().find("|routeFault=7")!=std::string::npos);
        paused=0;
        h.live.session=h.live.issued=108000;
        held.accept(h,false,108000,now+8s);held.tick(now+8s);
        held.tick(now+8563ms);
        assert(held.active());
        position("groundspeed")=5;
        held.tick(now+8600ms);
        assert(!held.active() && paused);
        position("groundspeed")=0;paused=0;
        assert(path_sets==prior && writes==prior_writes && initializations==1);
    }
    {
        LiveFlight release;release.resolve();
        auto h=*parse("FLY|108900|108900|0|10|90|0|0|0|0|0|1|1|0.375|0|15");
        position("psi")=90;position("groundspeed")=0;paused=0;
        auto& wheels=system_arrays[&values["sim/flightmodel2/gear/on_ground"]];const auto saved_wheels=wheels;wheels[0]=wheels[1]=wheels[2]=1;
        release.accept(h,false,108900,now+8900ms);release.tick(now+8900ms);assert(release.active());
        release.accept(*parse("LRELEASE|108899"),false,108900,now+8900ms);assert(release.active());
        position("groundspeed")=5;release.accept(*parse("LRELEASE|108900"),false,108900,now+8900ms);assert(release.active());
        position("groundspeed")=0;values["sim/cockpit2/controls/parking_brake_ratio"]=1;
        wheels[0]=0;release.accept(*parse("LRELEASE|108900"),false,108900,now+8900ms);assert(release.active());
        wheels[0]=1;release.accept(*parse("LRELEASE|108900"),false,108900,now+8900ms);
        assert(!release.active()&&!paused&&!values["sim/operation/override/override_joystick_pitch"]);
        assert(release.telemetry().find("|live=stopped:108900:")!=std::string::npos);
        values["sim/cockpit2/controls/parking_brake_ratio"]=0;wheels=saved_wheels;
    }
    {
        LiveFlight moving;moving.resolve();auto h=*parse("FLY|108950|108950|0|10|90|0|0|0|0|0|1|1|0.375|0|15");
        position("psi")=90;position("groundspeed")=0;position("Q")=0;paused=0;
        auto& wheels=system_arrays[&values["sim/flightmodel2/gear/on_ground"]];const auto saved=wheels;wheels[0]=wheels[1]=wheels[2]=1;
        moving.accept(h,false,108950,now+8950ms);moving.tick(now+8950ms);assert(moving.active());
        auto cmd=*parse("LRELEASE|108950");
        assert(cockpit_arrays[&values["sim/cockpit2/switches/landing_lights_switch"]][0]==1.f);
        assert(values["sim/operation/override/override_wheel_steer"]==1);
        position("groundspeed")=6;moving.accept(cmd,false,108950,now+8950ms);assert(moving.active());
        values["sim/cockpit2/controls/left_brake_ratio"]=values["sim/cockpit2/controls/right_brake_ratio"]=0;
        position("groundspeed")=9;moving.accept(cmd,false,108950,now+8950ms);assert(moving.active());
        position("groundspeed")=6;wheels[0]=0;moving.accept(cmd,false,108950,now+8950ms);assert(moving.active());
        wheels[0]=1;moving.accept(cmd,false,108950,now+8950ms);assert(!moving.active()&&!paused);
        assert(!values["sim/operation/override/override_toe_brakes"]&&!values["sim/operation/override/override_joystick_pitch"]);
        assert(!values["sim/operation/override/override_wheel_steer"]);
        position("groundspeed")=0;wheels=saved;
    }
    // Protocol 5: the verified feedback path updates real MCP selectors and
    // active FMS destination without engaging native servos.
    {
        LiveFlight m; m.resolve();
        const std::string raw="ENV|109000|109000|0|10|90|0|0|0|0|0|1|1|0.375|0|15|3|0|0|10|0|0|0|0|0|0|0|0|90|0|345|43200";
        auto c=*parse(raw);
        assert(c.live.ops.mcp && c.live.ops.count==3 && c.live.historical_clock && c.live.utc_day==345 && c.live.utc_seconds==43200);
        assert(!parse(raw+"|0"));
        assert(parse(raw+"|1013|15|0|0|0|0|0|0|0|0|0|0")->live.weather);
        values["sim/flightmodel/position/mag_psi"]=85;
        position("psi")=90;
        values["sim/time/use_system_time"]=1;
        transient_probe_misses=1;
        m.accept(c,false,109000,now+9s);m.tick(now+9s);
        assert(transient_probe_misses==0);
        assert(values["sim/time/zulu_date_days"]==345 && values["sim/time/zulu_time_sec"]==43200 && !values["sim/time/use_system_time"]);
        assert(m.operations().find("|routeSceneryStatus=1|")!=std::string::npos);
        c.live.ops.index=1;c.live.ops.lon=11;c.live.ops.altitude=10000;c.live.issued=109050;
        m.accept(c,false,109050,now+9050ms);m.tick(now+9050ms);
        c.live.ops.index=2;c.live.ops.lon=12;c.live.ops.altitude=12000;c.live.issued=109100;
        m.accept(c,false,109100,now+9100ms);m.tick(now+9100ms);
        assert(size_fms==3 && destination==1);
        c.live.ops.knots=240;c.live.ops.selected=12000;c.live.ops.heading_true=100;c.live.ops.vertical_fpm=1500;c.live.issued=109150;
        m.accept(c,false,109150,now+9150ms);m.tick(now+9150ms);
        assert(m.active() && destination==2 && m.operations().find("|routeMcpStatus=15|")!=std::string::npos);
        assert(values["sim/cockpit2/autopilot/airspeed_dial_kts"]==240);
        assert(values["sim/cockpit2/autopilot/altitude_dial_ft"]==12000);
        assert(values["sim/cockpit2/autopilot/heading_dial_deg_mag_pilot"]==95);
        assert(values["sim/cockpit2/autopilot/vvi_dial_fpm"]==1500);
        assert(!values["sim/cockpit2/autopilot/servos_on"]);
        // Real RouteControls integration: a stable, clean mock airframe
        // unloads pitch demand through the actual trim DataRef.
        values["sim/flightmodel/failures/onground_any"]=0;
        position("y_agl")=800;position("indicated_airspeed")=240;
        position("Q")=0;position("phi")=0;position("theta")=3;
        values["sim/cockpit2/controls/elevator_trim"]=.15;
        c.live.pilot.gear=0;c.live.pilot.flap=0;c.live.pilot.brakes=0;
        c.live.pilot.pitch=.25;c.live.pilot.throttle=.5;
        for(int i=1;i<=140;i++){
            values["sim/time/total_flight_time_sec"]=20+i*.05;
            c.live.issued=109150+i*50;
            m.accept(c,false,c.live.issued,now+9150ms+std::chrono::milliseconds(i*50));
            m.tick(now+9150ms+std::chrono::milliseconds(i*50));
            assert(m.active());
        }
        const auto trimmed=values["sim/cockpit2/controls/elevator_trim"];
        assert(trimmed>.151 && trimmed<.17 && m.operations().find("|routeTrimState=2|")!=std::string::npos);
        // The stock FMS may acknowledge destination selection later than the
        // current simulator frame. It is not a loss of direct pilot control.
        c.live.ops.index=1;defer_fms_destination=true;c.live.issued+=50;
        m.accept(c,false,c.live.issued,now+16200ms);m.tick(now+16200ms);
        assert(m.active() && destination==2 && m.operations().find("|routeFmsLegSync=2|")!=std::string::npos);
        assert(m.operations().find("|routeFmsRequestedLeg=2|")!=std::string::npos);
        const int writes_before_retry=destination_writes;
        for(int k=1;k<=4;k++){
            c.live.issued+=50;
            m.accept(c,false,c.live.issued,now+16200ms+k*50ms);m.tick(now+16200ms+k*50ms);
            assert(m.active() && destination_writes==writes_before_retry);
        }
        defer_fms_destination=false;c.live.issued+=50;
        m.accept(c,false,c.live.issued,now+16450ms);m.tick(now+16450ms);
        assert(m.active() && destination==1 && m.operations().find("|routeFmsLegSync=1|")!=std::string::npos);
        c.live.pilot.flap=.375;c.live.issued+=50;
        values["sim/time/total_flight_time_sec"]+=.05;
        m.accept(c,false,c.live.issued,now+16500ms);m.tick(now+16500ms);
        assert(values["sim/cockpit2/controls/elevator_trim"]==trimmed);
        // Field regression: an FMC-only altitude update must not interrupt
        // direct feedback or change the immutable uploaded altitude.
        fixes[1][2]+=1000;c.live.issued+=50;
        m.accept(c,false,c.live.issued,now+16550ms);m.tick(now+16550ms);
        assert(m.active() && !paused && fixes[1][2]==11000);
        assert(m.operations().find("|routeFmsAltitudeExpected=10000|")!=std::string::npos);
        assert(m.operations().find("|routeFmsAltitudeActual=11000|")!=std::string::npos);
        assert(m.operations().find("|routeFmsAltitudeDelta=1000|")!=std::string::npos);
        assert(m.operations().find("|routeFmsVerticalBlocked=1|")!=std::string::npos);
        assert(m.operations().find("|routeFmsAltitudeEvents=1|")!=std::string::npos);
        c.live.issued+=50;m.accept(c,false,c.live.issued,now+16600ms);m.tick(now+16600ms);
        assert(m.active() && m.operations().find("|routeFmsAltitudeEvents=1|")!=std::string::npos);
        c.live.ops.engage=true;c.live.issued+=50;m.accept(c,false,c.live.issued,now+16650ms);m.tick(now+16650ms);
        assert(m.active() && !values["sim/cockpit2/autopilot/servos_on"] && values["sim/operation/override/override_joystick_pitch"]==1);
        assert(m.operations().find("|routeDirector=3|")!=std::string::npos);
        c.live.ops.engage=false;fixes[1][1]+=.01f;c.live.issued+=50;
        m.accept(c,false,c.live.issued,now+16700ms);m.tick(now+16700ms);
        assert(!m.active() && paused && (m.operations().find("|routeControlFault=3|")!=std::string::npos || m.operations().find("|routeControlFault=2|")!=std::string::npos));
        assert(m.operations().find("|routeFmsFaultIndex=1|")!=std::string::npos);
        assert(m.operations().find("|routeFmsFaultFields=4|")!=std::string::npos);
        assert(m.operations().find("|routeFmsFaultCount=3|")!=std::string::npos);
        assert(m.operations().find("|routeOwnershipFault=0|")!=std::string::npos);
        assert(values["sim/time/use_system_time"]==1);paused=0;
        values["sim/flightmodel/failures/onground_any"]=1;
        position("y_agl")=position("indicated_airspeed")=position("theta")=0;
        values["sim/cockpit2/controls/elevator_trim"]=0;
        values["sim/time/total_flight_time_sec"]=17.5;
        while(size_fms)XPLMClearFMSEntry(size_fms-1);
    }
    const std::string ops="OPS|110000|110000|0|10|90|0|0|0|0|0|1|1|0.375|0|15|2|0|0|10|0|0|0|0|0|0|0|1";
    assert(!parse(ops+"|0"));
    assert(parse(ops+"|1013|15|0|0|0|0|0|0|0|0|0|0")->live.weather);
    auto op=*parse(ops);
    f.accept(op,false,110000,now+10s);f.tick(now+10s);
    assert(f.physics() && size_fms==0 && f.operations().find("routeLoaded=1|")!=std::string::npos);
    auto advance=[&](int ms){
        op.live.issued=110000+ms;
        f.accept(op,false,op.live.issued,now+10s+std::chrono::milliseconds(ms));
        f.tick(now+10s+std::chrono::milliseconds(ms));
    };
    advance(30);
    assert(size_fms==0);
    op.live.ops.index=1;op.live.ops.lon=11;op.live.ops.altitude=10000;
    advance(60);
    assert(size_fms==2 && destination==1 && fixes[1][2]==10000);
    op.live.ops.tow=20000;op.live.pilot.brakes=0;
    advance(90);assert(values["sim/flightmodel/forces/faxil_plug_acf"]==20000);
    op.live.ops.tow=0;op.live.ops.engage=true;op.live.ops.knots=240;op.live.ops.selected=10000;
    values["sim/flightmodel/failures/onground_any"]=0;position("y_agl")=2100;
    values["sim/cockpit2/autopilot/vnav_speed_status"]=2;
    values["sim/cockpit2/autopilot/vnav_speed_status"]=0;
    values["sim/cockpit2/autopilot/altitude_hold_status"]=2;
    position("local_vx")=120;position("local_y")=180;position("local_vy")=-2;
    advance(120);advance(150);
    assert(f.operations().find("routeDirector=1|routeNavBits=5|routeVertical=3")!=std::string::npos);
    values["sim/cockpit2/autopilot/vnav_speed_status"]=2;
    advance(160);
    assert(f.operations().find("routeDirector=2|routeNavBits=7")!=std::string::npos);
    assert(!values["sim/operation/override/override_joystick_pitch"]);
    op.live.pilot.throttle=.8;op.live.pilot.pitch=.5;
    advance(180);
    assert(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]==0 && values["sim/joystick/yoke_pitch_ratio"]==0);
    values["sim/cockpit2/autopilot/gpss_status"]=0;
    values["sim/joystick/servo_pitch_ratio"]=.18;
    values["sim/cockpit2/engine/actuators/throttle_ratio_all"]=.55;
    advance(250);
    assert(std::abs(values["sim/joystick/yoke_pitch_ratio"]-.18)<.0001);
    assert(std::abs(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]-.55)<.0001);
    values["sim/time/total_flight_time_sec"]+=.05;advance(300);
    assert(std::abs(values["sim/joystick/yoke_pitch_ratio"]-.22)<.001);
    assert(std::abs(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]-.57)<.001);
    values["sim/joystick/servo_pitch_ratio"]=0;
    assert(f.operations().find("routeRelease=2|")!=std::string::npos);
    assert(f.operations().find("routeClearance=66")!=std::string::npos);
    assert(f.operations().find("routeDirector=3|")!=std::string::npos && values["sim/operation/override/override_joystick_pitch"]==1);
    // A complete probe miss must invalidate, not reuse the previous height.
    transient_probe_misses=21;values["sim/time/total_flight_time_sec"]+=.1;advance(500);
    assert(f.active() && f.operations().find("|routeClearance=")==std::string::npos);
    assert(f.operations().ends_with("|routeTerrainMissingMask=63"));
    assert(f.operations().find("|routeTerrainMisses=1|")!=std::string::npos);
    transient_probe_misses=0;values["sim/time/total_flight_time_sec"]+=.05;advance(550);
    assert(f.active() && f.operations().find("|routeClearance=66")!=std::string::npos);
    assert(f.operations().find("|routeTerrainMissingMask=0|")!=std::string::npos);
    f.stop();
    assert(path_sets==prior && writes==prior_writes && !path && paused);
    // Disconnect during transfer leaves the existing plan intact.
    paused=0;values["sim/flightmodel/failures/onground_any"]=1;
    op=*parse(ops);op.live.session=op.live.issued=111000;
    f.accept(op,false,111000,now+11s);f.tick(now+11s);
    f.tick(now+12s);
    assert(f.active() && !paused && size_fms==2 && fixes[1][2]==10000 && !path);
    f.tick(now+13500ms);
    assert(paused && !f.active() && size_fms==2 && fixes[1][2]==10000 && !path);
    paused=0;
    op=*parse(ops);op.live.session=op.live.issued=114000;
    f.accept(op,false,114000,now+14s);f.tick(now+14s);
    op.live.ops.index=1;op.live.ops.lon=12;op.live.issued=114050;
    f.accept(op,false,114050,now+14050ms);f.tick(now+14050ms);
    assert(f.physics() && f.operations().find("routeChecks=11")!=std::string::npos);
    fixes[1][1]=13;
    f.tick(now+14100ms);f.tick(now+14150ms);
    assert(!f.active() && paused && !path);
    // A hold without VNAV must expire and return the axes to feedback control.
    paused=0;op=*parse(ops);op.live.session=op.live.issued=115000;
    f.accept(op,false,115000,now+15s);f.tick(now+15s);
    op.live.ops.index=1;op.live.ops.lon=11;advance(5050);
    values["sim/flightmodel/failures/onground_any"]=0;
    values["sim/cockpit2/autopilot/vnav_speed_status"]=0;
    op.live.ops.engage=true;op.live.ops.knots=240;op.live.ops.selected=10000;
    for(int ms=5100;ms<=9300;ms+=100)advance(ms);
    assert(f.physics() && f.operations().find("routeRelease=1|")!=std::string::npos);
    assert(values["sim/operation/override/override_joystick_roll"]==1);
    f.stop();
    // Exercise the exact FMS management class with a seven-fix plan and
    // zero-based fix four, as observed in the ZGGG-ZGSZ terminal report.
    {
        FlightManagement fm;fm.resolve();LiveFrame::Operations o{};o.count=7;o.mcp=true;
        auto upload=[&]{
            o.index=0;o.engage=false;o.knots=0;assert(fm.begin(o));
            for(int i=0;i<7;++i){o.index=i;o.lat=20+i*.1;o.lon=110+i*.1;o.altitude=1000+i*2000;assert(fm.load(o,true));}
            assert(fm.confirmed());o.index=4;o.knots=245;o.selected=9000;o.heading_true=90;
        };
        upload();
        auto change=o;change.replan=2;change.count=3;change.index=0;change.lat=32;
        assert(!fm.load(change,true));assert(fm.load(change,false));assert(fm.load(change,false));
        assert(size_fms==7&&fixes[0][0]==20);
        change.lat=33;assert(!fm.load(change,false));change.index=2;assert(!fm.load(change,false));
        change.index=1;assert(fm.load(change,false));assert(size_fms==7);
        assert(fm.telemetry(true,false).find("|routeFmsReceived=2|")!=std::string::npos);
        change.index=2;change.lat=34;assert(fm.load(change,false));assert(fm.load(change,false));
        assert(size_fms==3&&destination==1&&fixes[2][0]==34);
        assert(fm.telemetry(true,false).find("|routeFmsEpoch=2|")!=std::string::npos);
        change.replan=1;assert(!fm.load(change,false));
        change.replan=3;change.count=2;change.index=0;assert(fm.load(change,false));
        destination=2;defer_fms_destination=true;change.index=1;assert(!fm.load(change,false));
        assert(size_fms==3&&destination==2&&fixes[0][0]==32&&!fm.confirmed());
        defer_fms_destination=false;
        upload();fixes[4][2]=0;
        assert(fm.sync_mcp(o,now+20s));
        for(int i=0;i<21;++i)assert(fm.load(o,false));
        assert(fm.confirmed());assert(fixes[4][2]==0);
        auto info=fm.telemetry(true,false);
        assert(info.find("|routeFmsAltitudeIndex=4|")!=std::string::npos);
        assert(info.find("|routeFmsAltitudeExpected=9000|")!=std::string::npos);
        assert(info.find("|routeFmsAltitudeActual=0|")!=std::string::npos);
        assert(info.find("|routeFmsAltitudeDelta=-9000|")!=std::string::npos);
        assert(info.find("|routeFmsAltitudeEvents=1|")!=std::string::npos);
        fixes[4][2]=9000;for(int i=0;i<7;++i)assert(fm.load(o,false));
        assert(fm.telemetry(true,false).find("|routeFmsAltitudeMismatchCount=0|")!=std::string::npos);
        o.engage=true;assert(!fm.requestable(o,false)); // sticky vertical inhibition
        upload();o.engage=true;assert(fm.load(o,false));assert(fm.requestable(o,false));
        fm.guide(o,now+21s,false,false);assert(fm.coupled());
        fixes[4][2]=10000;assert(!fm.load(o,false));assert(!fm.coupled());
        info=fm.telemetry(false,false);assert(info.find("|routeFmsFaultFields=1|")!=std::string::npos);
        assert(info.find("|routeFmsAltitudeDelta=1000|")!=std::string::npos);
        upload();fixes[4][2]=0;fixes[4][0]+=.01f;o.engage=true;
        assert(!fm.load(o,false));assert(fm.telemetry(false,false).find("|routeFmsFaultFields=2|")!=std::string::npos);
        upload();fixes[4][2]=-100000;
        assert(!fm.sync_mcp(o,now+22s));assert(fm.telemetry(false,false).find("|routeFmsFaultFields=1|")!=std::string::npos);
        upload();--size_fms;assert(!fm.load(o,false));assert(fm.telemetry(false,false).find("|routeFmsFaultDetail=1|")!=std::string::npos);
    }
    // LD-06/07: real RouteControls/SDK boundary, not a simulated force.
    {
        RouteControls rc;rc.resolve();LiveFrame a{};a.physics=true;a.pilot.gear=1;a.pilot.brakes=1;
        values["sim/cockpit2/autopilot/servos_on"]=0;values["sim/cockpit2/autopilot/autothrottle_on"]=0;
        values["sim/flightmodel/failures/onground_any"]=1;position("groundspeed")=0;
        values["sim/cockpit2/engine/actuators/throttle_ratio_all"]=0;
        auto& handle=values["sim/cockpit2/engine/actuators/throttle_jet_rev_ratio_all"];
        auto& wheels=system_arrays[&values["sim/flightmodel2/gear/on_ground"]];
        assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+23s));
        a.pilot.reverse=.5;a.pilot.brakes=.4;a.pilot.spoiler=1;position("groundspeed")=50;
        assert(rc.apply(a,now+23050ms)&&handle==0); // no main-wheel evidence
        assert(values["sim/cockpit2/controls/speedbrake_ratio"]==0);
        wheels[1]=wheels[2]=1;
        wheel_lateral.fill(0); // actual coordinate failure: independently measured attachment geometry remains valid
        a.pilot.reverse=.015;assert(rc.apply(a,now+23075ms)&&handle==0);
        assert(rc.telemetry(true).find("|routeReverseState=0|")!=std::string::npos);
        a.pilot.reverse=.5;assert(rc.apply(a,now+23100ms)&&handle==-.5);
        assert(values["sim/cockpit2/controls/speedbrake_ratio"]==1);
        wheel_lateral={0,-3,3};
        assert(rc.telemetry(true).find("|routeReverseState=1|")!=std::string::npos);
        reverse_doors={1,1};assert(rc.apply(a,now+23150ms));
        assert(rc.telemetry(true).find("|routeReverseState=2|")!=std::string::npos);
        const int stable_writes=reverse_writes;
        for(int i=0;i<1000;i++)assert(rc.apply(a,now+23151ms+i*10ms));
        assert(reverse_writes==stable_writes);
        assert(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]==0);
        // Lost ground contact must immediately stow, not sustain reverse.
        values["sim/flightmodel/failures/onground_any"]=0;assert(rc.apply(a,now+23200ms)&&handle==0);
        assert(values["sim/cockpit2/controls/left_brake_ratio"]==0);
        a.pilot.reverse=0;a.pilot.throttle=.4;assert(rc.apply(a,now+23250ms));
        assert(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]==0);
        reverse_doors={0,0};assert(rc.apply(a,now+23300ms));assert(rc.apply(a,now+23350ms));
        assert(std::abs(values["sim/cockpit2/engine/actuators/throttle_ratio_all"]-.4)<.001);
        values["sim/flightmodel/failures/onground_any"]=1;position("groundspeed")=50;
        a.pilot.throttle=0;assert(rc.apply(a,now+23400ms));
        // A stale/repeated positive request cannot start a second deployment.
        a.pilot.reverse=.5;for(int i=0;i<1000;i++)assert(rc.apply(a,now+23450ms+i*50ms)&&handle==0);
        rc.release(true);position("groundspeed")=0;a.pilot.reverse=0;a.pilot.spoiler=0;a.pilot.brakes=1;
        assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+80s));
        position("groundspeed")=50;a.pilot.reverse=.5;ignore_reverse_write=true;assert(rc.apply(a,now+80050ms)&&handle==0);
        assert(rc.telemetry(true).find("|routeReverseState=5|")!=std::string::npos);
        ignore_reverse_write=false;assert(rc.apply(a,now+80100ms)&&handle==0);
        assert(rc.telemetry(true).find("|routeReverseState=5|")!=std::string::npos);
        // Foreign reverse request must fail closed, without stealing ownership.
        a.pilot.reverse=0;a.pilot.throttle=.4;handle=-.2;
        assert(!rc.apply(a,now+80150ms)&&handle==-.2);
        assert(rc.telemetry(true).find("|routeControlFault=10|")!=std::string::npos);
        handle=0;rc.release(true);assert(handle==0&&!rc.ownsAll());
        // Fresh simulator route: a single deployed engine is not a success.
        position("groundspeed")=0;a.pilot.throttle=0;a.pilot.reverse=0;a.pilot.brakes=1;
        assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+90s));
        position("groundspeed")=50;a.pilot.reverse=.5;
        assert(rc.apply(a,now+90050ms)&&handle==-.5);reverse_doors={1,0};
        assert(rc.apply(a,now+90100ms));assert(rc.telemetry(true).find("|routeReverseState=1|")!=std::string::npos);
        assert(rc.apply(a,now+94100ms)&&handle==0);assert(rc.telemetry(true).find("|routeReverseState=5|")!=std::string::npos);
        reverse_doors={0,0};assert(rc.apply(a,now+94150ms)&&handle==0);
        rc.release(true);position("groundspeed")=0;a.pilot.reverse=0;
        assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+100s));
        position("groundspeed")=50;a.pilot.reverse=.5;
        assert(rc.apply(a,now+100050ms)&&handle==-.5);reverse_doors={1,1};
        assert(rc.apply(a,now+100100ms));assert(rc.telemetry(true).find("|routeReverseState=2|")!=std::string::npos);
        assert(rc.telemetry(true).find("|routeReverseHandle=-0.500000|")!=std::string::npos);
        reverse_doors={1,.4f};assert(rc.apply(a,now+100150ms)&&handle==0);
        assert(rc.telemetry(true).find("|routeReverseState=5|")!=std::string::npos);
        reverse_doors={0,0};assert(rc.apply(a,now+100200ms));rc.release(true);
        position("groundspeed")=0;a.pilot.reverse=0;assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+110s));
        position("groundspeed")=50;a.pilot.reverse=.5;assert(rc.apply(a,now+110050ms)&&handle==-.5);
        handle=-.2;assert(!rc.apply(a,now+110100ms)&&handle==-.2);rc.release(true);assert(handle==-.2);handle=0;
        // Independent stow deadline and release must not reassert an owned
        // register or touch the throttle alias when deployment is unresolved.
        position("groundspeed")=0;a.pilot.reverse=0;assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+120s));
        position("groundspeed")=50;a.pilot.reverse=.5;assert(rc.apply(a,now+120050ms));reverse_doors={1,1};assert(rc.apply(a,now+120100ms));
        a.pilot.reverse=0;assert(rc.apply(a,now+120150ms)&&handle==0);const int stow_writes=reverse_writes;
        assert(rc.apply(a,now+124000ms));assert(reverse_writes==stow_writes);
        assert(!rc.apply(a,now+124200ms));assert(rc.telemetry(true).find("|routeControlFault=11|")!=std::string::npos);
        const int before_release=forward_writes;rc.release(true);assert(forward_writes==before_release);reverse_doors={0,0};
        // Refused stow write is detected immediately, not mistaken for stow.
        position("groundspeed")=0;assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+125s));
        position("groundspeed")=50;a.pilot.reverse=.5;assert(rc.apply(a,now+125050ms));reverse_doors={1,1};assert(rc.apply(a,now+125100ms));
        a.pilot.reverse=0;ignore_reverse_stow=true;assert(!rc.apply(a,now+125150ms)&&handle==-.5);assert(rc.telemetry(true).find("|routeControlFault=11|")!=std::string::npos);
        const int failed_stow_writes=reverse_writes;rc.release(true);assert(reverse_writes==failed_stow_writes);ignore_reverse_stow=false;handle=0;reverse_doors={0,0};
        // External modification during stow is not overwritten on release.
        position("groundspeed")=0;assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+130s));
        position("groundspeed")=50;a.pilot.reverse=.5;assert(rc.apply(a,now+130050ms));reverse_doors={1,1};assert(rc.apply(a,now+130100ms));
        a.pilot.reverse=0;assert(rc.apply(a,now+130150ms));handle=-.3;const int before_foreign=reverse_writes;
        rc.release(true);assert(std::abs(handle+.3)<.001&&reverse_writes==before_foreign);handle=0;reverse_doors={0,0};
        // A bounced ground bit cannot rearm. Only a new server attempt with
        // independently observed airborne state and stow can reset the latch.
        position("groundspeed")=0;assert(rc.initialize(a,stock));assert(rc.acquire());assert(rc.apply(a,now+140s));
        position("groundspeed")=50;a.pilot.reverse=.5;assert(rc.apply(a,now+140050ms));reverse_doors={1,1};assert(rc.apply(a,now+140100ms));
        a.pilot.reverse=0;assert(rc.apply(a,now+140150ms));reverse_doors={0,0};assert(rc.apply(a,now+140200ms));
        a.pilot.reverse_attempt=1;assert(!rc.apply(a,now+140250ms));
        values["sim/flightmodel/failures/onground_any"]=0;wheels[1]=wheels[2]=0;position("y_agl")=3;
        assert(!rc.apply(a,now+140300ms));position("y_agl")=410;
        assert(rc.apply(a,now+160s));assert(rc.telemetry(true).find("|routeReverseAttempt=1|")!=std::string::npos);
        values["sim/flightmodel/failures/onground_any"]=1;wheels[1]=wheels[2]=1;position("y_agl")=0;
        a.pilot.reverse=.5;assert(rc.apply(a,now+200s)&&handle==-.5);reverse_doors={1,1};assert(rc.apply(a,now+200050ms));
        a.pilot.reverse=.4;assert(rc.apply(a,now+200100ms));a.pilot.reverse=.5;assert(rc.apply(a,now+200150ms)&&handle==0);
        assert(rc.telemetry(true).find("|routeReverseState=5|")!=std::string::npos);reverse_doors={0,0};rc.release(true);a.pilot.reverse_attempt=0;
    }
    std::cout<<"Live Flight lifecycle passed\n";
}
