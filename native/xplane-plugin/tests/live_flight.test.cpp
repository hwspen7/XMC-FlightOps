#ifdef NDEBUG
#undef NDEBUG
#endif
#include "xmc/live_flight.hpp"
#include <cassert>
#include <cmath>
#include <cstring>
#include <map>
#include <string>
#include <iostream>
using namespace xmc;
using namespace std::chrono_literals;
namespace {
std::map<std::string,double> values;
int paused=0, path=0, writes=0, loads=0;
std::string type="B738";
const std::string stock = R"(C:\X-Plane 12\Aircraft\Laminar Research\Boeing 737-800\b738.acf)";
std::string model=stock;
bool writable=true;
double& position(std::string name) {return values["sim/flightmodel/position/"+name];}
}
XPLMDataRef XPLMFindDataRef(const char* name) {return &values[name];}
int XPLMCanWriteDataRef(XPLMDataRef) {return writable;}
int XPLMGetDataRefTypes(XPLMDataRef ref) {
    if(ref==&values["sim/operation/override/override_planepath"])return xplmType_IntArray;
    return ref==&position("local_x")||ref==&position("local_y")||ref==&position("local_z") ? xplmType_Double : xplmType_Float;
}
int XPLMGetDatab(XPLMDataRef,void* out,int,int) {std::memcpy(out,type.c_str(),5);return 5;}
int XPLMGetDatai(XPLMDataRef){return paused;}
float XPLMGetDataf(XPLMDataRef ref){return float(*static_cast<double*>(ref));}
double XPLMGetDatad(XPLMDataRef ref){return *static_cast<double*>(ref);}
int XPLMGetDatavi(XPLMDataRef,int* out,int i,int n){assert(!i && n==1);*out=path;return 1;}
void XPLMSetDatavi(XPLMDataRef,int* in,int i,int n){assert(!i && n==1);path=*in;}
void XPLMSetDatad(XPLMDataRef ref,double v){assert(path==1);*static_cast<double*>(ref)=v;writes++;}
void XPLMSetDataf(XPLMDataRef ref,float v){XPLMSetDatad(ref,v);}
XPLMCommandRef XPLMFindCommand(const char*){return &paused;}
void XPLMCommandOnce(XPLMCommandRef){assert(!paused);paused=1;}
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
int main(){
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
    model="C:/X-Plane 12/Aircraft/B737-800X/b738.acf";reject();
    model="C:/Other/Aircraft/Laminar Research/Boeing 737-800/b738.acf";reject();
    model="";reject();
    model=stock;
    paused=1;reject();paused=0;
    writable=false;reject();writable=true;
    reject(true);
    LiveFlight f;f.resolve();
    f.accept(*cmd,false,13000,now);assert(!f.active());
    f.accept(*cmd,false,10000,now);f.tick(now+50ms);
    assert(path==1 && writes==9 && f.telemetry()=="|live=tracking:10000:1");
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
    model="Aircraft/B737-800X/b738.acf";
    f.tick(now+10ms);
    assert(!path && paused && f.telemetry()=="|live=failed:60000:0");
    std::cout<<"Live Flight lifecycle passed\n";
}
