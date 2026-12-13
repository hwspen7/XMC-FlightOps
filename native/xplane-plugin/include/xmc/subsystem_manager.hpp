#pragma once
#include "XPLMDataAccess.h"
#include <array>
#include <cmath>
#include <optional>
#include <string>
namespace xmc {
// Scope: stock B738 in X-Plane only. Normal automatic ground setup may request
// switches once. No retries after setup, no writing failure or physics datarefs,
// no automatic switching during incident missions. Airborne heat requests are
// limited to actual observed wing ice, and never reset a pre-existing switch.
class SubsystemManager {
 struct Switch {
  const char* name; int index=-1; XPLMDataRef ref{};
  void resolve(){
   ref=XPLMFindDataRef(name);
   if(!ref||!(XPLMGetDataRefTypes(ref)&(index<0?xplmType_Int:xplmType_IntArray))||!XPLMCanWriteDataRef(ref))ref=nullptr;
  }
  std::optional<int> read()const{
   if(!ref||!XPLMIsDataRefGood(ref))return {};
   int v=0;if(index<0)v=XPLMGetDatai(ref);
   else if(XPLMGetDatavi(ref,&v,index,1)!=1)return {};
   if(v<0||v>2)return {};
   return v;
  }
  void set(int v)const{
   if(!ref||!XPLMIsDataRefGood(ref)||!XPLMCanWriteDataRef(ref))return;
   if(index<0)XPLMSetDatai(ref,v);else XPLMSetDatavi(ref,&v,index,1);
  }
 };
 // Each bit identifies an independent switch request. Switch values are not
 // proof of hydraulic pressure, electrical supply, de-icing, or fuel flow.
 std::array<Switch,13> switches_{{
  {"sim/cockpit2/electrical/battery_on",0},
  {"sim/cockpit2/electrical/generator_on",0},
  {"sim/cockpit2/electrical/generator_on",1},
  {"sim/cockpit2/hydraulics/actuators/engine_pump",0},
  {"sim/cockpit2/hydraulics/actuators/engine_pump",1},
  {"sim/cockpit2/hydraulics/actuators/electric_hydraulic_pump_on"},
  {"sim/cockpit2/hydraulics/actuators/electric_hydraulic_pump2_on"},
  {"sim/cockpit2/engine/actuators/fuel_pump_on",0},
  {"sim/cockpit2/engine/actuators/fuel_pump_on",1},
  {"sim/cockpit2/ice/ice_pitot_heat_on_pilot"},
  {"sim/cockpit2/ice/ice_pitot_heat_on_copilot"},
  {"sim/cockpit2/ice/ice_pitot_heat_on_stby"},
  {"sim/cockpit2/ice/ice_surface_hot_bleed_air_on"}
 }};
 XPLMDataRef engines_{},ice_{};
 bool automatic_{},setup_{},ice_requested_{},inhibited_{};
 unsigned expected_{},matched_{},mismatch_{};
 void request(unsigned bit){
  expected_|=1u<<bit;
  const auto before=switches_[bit].read();
  if(before&&*before!=1)switches_[bit].set(1);
 }
 bool both_running()const{
  if(!engines_||!XPLMIsDataRefGood(engines_))return false;
  int running[2]{};return XPLMGetDatavi(engines_,running,0,2)==2&&running[0]==1&&running[1]==1;
 }
 void audit(){
  matched_=mismatch_=0;
  for(unsigned i=0;i<switches_.size();i++)if(expected_&(1u<<i)){
   const auto v=switches_[i].read();if(v){if(*v==1)matched_|=1u<<i;else mismatch_|=1u<<i;}
  }
 }
public:
 void resolve(){
  for(auto& s:switches_)s.resolve();
  engines_=XPLMFindDataRef("sim/flightmodel/engine/ENGN_running");
  if(engines_&&!(XPLMGetDataRefTypes(engines_)&xplmType_IntArray))engines_=nullptr;
  ice_=XPLMFindDataRef("sim/flightmodel/failures/frm_ice");
  if(ice_&&!(XPLMGetDataRefTypes(ice_)&xplmType_Float))ice_=nullptr;
 }
 void reset(bool automatic){automatic_=automatic;setup_=ice_requested_=inhibited_=false;expected_=matched_=mismatch_=0;}
 void release(){reset(false);}
 void step(bool ground,double speed,double throttle,double brakes,bool incident){
  if(incident||!automatic_){inhibited_=true;expected_=matched_=mismatch_=0;return;}
  inhibited_=false;
  if(!setup_&&ground&&std::isfinite(speed)&&speed>=0&&speed<2.1&&throttle==0&&brakes==1&&both_running()){
   setup_=true;
   for(unsigned i=0;i<12;i++)request(i);
  }
  // Do not turn off heat on an arbitrary temperature guess or override an
  // incident. Act only on positive simulator icing indication.
  if(setup_&&!ground&&!ice_requested_&&both_running()&&ice_&&XPLMIsDataRefGood(ice_)){
   const double ice=XPLMGetDataf(ice_);if(std::isfinite(ice)&&ice>=.02&&ice<=1){ice_requested_=true;request(12);}
  }
  audit();
 }
 std::string telemetry(bool active)const{
  return "|routeSystemsExpected="+std::to_string(active?expected_:0)+
    "|routeSystemsMatched="+std::to_string(active?matched_:0)+
    "|routeSystemsMismatch="+std::to_string(active?mismatch_:0)+
    "|routeSystemsInhibited="+std::to_string(active&&inhibited_?1:0);
 }
};
}
