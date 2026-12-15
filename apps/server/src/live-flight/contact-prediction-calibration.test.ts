import {it,expect} from 'vitest';
import type {FlightEvidence,LandingRolloutSample,LandingTransitionFrame} from '@xplane/shared';
import {calibrateContactPredictions} from './contact-prediction-calibration';
function fixture(){
 const runway={name:'TEST 36',lat:0,lon:0,course:0,length:3500,width:45,elevation:0};
 const frame=(sequence:number,clock:number,ground:number,stage:string,latitude:number)=>({sequence,clock,ground,stage,latitude,longitude:0,speedKt:155,sinkFpm:-300,pitchDeg:4,bankDeg:0,attempt:0,wheels:{layout:{nose:0,left:1,right:2},nose:false,left:ground===1,right:ground===1},reverseSource:{sourceUs:Math.round(clock*1e6),issuedMs:Math.round(clock*1000),attempt:0,ackAttempt:0}} as LandingRolloutSample);
 const samples=[frame(1,10,0,'Flare',290/111195),frame(2,10.1,1,'Rollout',300/111195)];
 const transition=(s:LandingRolloutSample,outcome:string)=>({sequence:s.sequence,clock:s.clock,ground:s.ground,stage:s.stage,latitude:s.latitude,longitude:s.longitude,speedKt:s.speedKt,sinkFpm:s.sinkFpm,pitchDeg:s.pitchDeg,bankDeg:s.bankDeg,decision:{attempt:0,outcome,projectedContactM:320,contactSeconds:.2,performance:{trendObserved:true,trendContactM:310,trendSeconds:.15}}} as LandingTransitionFrame);
 const events=[transition(samples[0],'continue'),transition(samples[1],'touchdown')];
 const r={completed:true,manualHandover:{runway},flightQuality:{landingRolloutEvidence:{samples,overflow:false},landingTransitionEvidence:{samples:events,overflow:false}}} as unknown as FlightEvidence;
 return {r,samples,events};
}
it('computes separate residuals from a matching terminal contact',()=>{
 const {r}=fixture(),q=calibrateContactPredictions(r,true);
 expect(q.status).toBe('measured');expect(q.actualStationM).toBeCloseTo(300,1);
 expect(q.constant.samples).toBe(1);expect(q.constant.meanErrorM).toBeCloseTo(20,1);
 expect(q.trend.meanAbsoluteErrorM).toBeCloseTo(10,1);expect(q.constant.meanTimeErrorSeconds).toBeCloseTo(.1);
});
it('excludes unqualified flights, unmatched forecasts and wrong attempts',()=>{
 const {r,events}=fixture();
 expect(calibrateContactPredictions(r,false).status).toBe('unavailable');
 events[0].sequence=8;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');
 events[0].sequence=1;events[0].decision!.attempt=1;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');
 events[0].decision!.attempt=0;events[1].longitude=.01;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');
});
it('rejects missing geometry or discontinuity and excludes unobserved trend',()=>{
 const {r,samples,events}=fixture();
 events[0].decision!.performance!.trendObserved=false;
 expect(calibrateContactPredictions(r,true).trend.samples).toBe(0);
 samples[1].clock=11;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');
 samples[1].clock=10.1;delete r.manualHandover;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');
});

it('rejects duplicated forecast identities or inconsistent measured motion rather than silently selecting a forecast',()=>{
 const {r,events}=fixture();
 events.splice(1,0,{...events[0]});expect(calibrateContactPredictions(r,true).status).toBe('unavailable');events.splice(1,1);
 events[0].speedKt=156;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');events[0].speedKt=155;
 events[1].sinkFpm=-301;expect(calibrateContactPredictions(r,true).status).toBe('unavailable');events[1].sinkFpm=-300;
 expect(calibrateContactPredictions(r,true).status).toBe('measured');
});
