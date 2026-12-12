#include "xmc/flight_phase.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <chrono>
int main(){using namespace std::chrono_literals;using C=xmc::PhaseAnalysis::Clock;
 xmc::PhaseAnalysis a;const auto start=C::now();
 const xmc::PhaseInput cruise{0,12000,235,0};
 assert(a.update(cruise,start)==xmc::FlightPhase::Unknown);
 assert(a.update(cruise,start+100ms)==xmc::FlightPhase::Unknown);
 assert(a.update(cruise,start+300ms)==xmc::FlightPhase::Cruise);
 const xmc::PhaseInput approach{0,700,145,-750};
 assert(a.update(approach,start+400ms)==xmc::FlightPhase::Cruise);
 assert(a.update(approach,start+800ms)==xmc::FlightPhase::Cruise);
 assert(a.update(approach,start+1000ms)==xmc::FlightPhase::Approach);
 a.reset();assert(a.current()==xmc::FlightPhase::Unknown);
 const xmc::PhaseInput missing{};assert(a.update(missing,start)==xmc::FlightPhase::Unknown);

 auto time=start;
 auto hold=[&](xmc::PhaseInput p) {
   for (int i=0;i<5;i++) a.update(p,time+=100ms);
   return a.current();
 };
 using P=xmc::FlightPhase;
 assert(hold({1,0,150,0,145})==P::Ground);
 assert(hold({1,0,14,0,12})==P::Taxi);
 assert(hold({1,0,80,0,75})==P::Takeoff);
 assert(hold({1,0,65,0,60})==P::Rejected);
 assert(hold(approach)==P::Approach);
 assert(hold({0,600,150,1000,160})==P::GoAround);
 assert(hold({0,50,140,-500,145})==P::Landing);
 assert(hold({1,0,130,0,125})==P::Rollout);
 assert(hold({1,0,40,0,35})==P::Rollout);
 assert(hold({1,0,17,0,15})==P::Taxi);
 assert(hold({1,0,1,0,0})==P::Ground);
 assert(a.update(cruise,time+2s)==P::Unknown);
}
