import {describe,it,expect} from 'vitest';
import {calibratePerformance,predictPerformance} from './performance-calibration';
import type {FlightEvidence,PerformanceObservation} from '@xplane/shared';
function report(id:number,wrong=false):FlightEvidence{
 const rows:PerformanceObservation[]=Array.from({length:160},(_,i)=>{
  const cgMac=20+(i%5)*2,massKg=60000+(Math.floor(i/5)%4)*3000,iasKt=170+(Math.floor(i/20)%4)*20,flap=Math.floor(i/80)%2*.7,throttle=.2+(i%4)*.2,density=.8+(Math.floor(i/4)%5)*.08;
  return {clock:i+1,stage:'Cruise',massKg,cgMac,iasKt,altitudeFt:16000,density,flap,throttle,thrustN:5000+120000*throttle+20000*density-50*iasKt+(wrong?80000:0),trim:.01*cgMac+massKg*.000001-iasKt*.0005+.1*flap+(wrong?.4:0),fuelFlowKgS:.2+.4*throttle+.000004*massKg+.3*density,ground:false,groundSpeedMps:100,distanceM:i*100,pitchRateDegS:0,rollRateDegS:0,verticalSpeedFpm:0,bothEnginesRunning:true};
 });
 return {session:id,playerModel:'Laminar Research 737-800',completed:true,stopConfirmed:true,gaps:[],flightQuality:{performanceTrace:{version:1,samples:rows,rejected:0,gaps:0,truncated:false}}} as FlightEvidence;
}
describe('Independent simulator performance calibration',()=>{
 it('validates measured CG, thrust and fuel models against distinct held-out sessions',()=>{
  const m=calibratePerformance([report(1),report(2),report(3)],[report(4),report(5)]);
  expect(m.cgTrim.status).toBe('validated');expect(m.thrust.status).toBe('validated');expect(m.fuel.cruise.status).toBe('validated');
  expect(predictPerformance(m.cgTrim,[24,63000,190,.7])).toBeCloseTo(.24+.063-.095+.07,8);
  expect(predictPerformance(m.thrust,[.4,.96,190])).toBeCloseTo(5000+48000+19200-9500,4);
  expect(predictPerformance(m.cgTrim,[90,63000,190,.7])).toBeNull();
 });
 it('rejects model errors rather than fitting the validation sessions',()=>{
  const m=calibratePerformance([report(1),report(2),report(3)],[report(4,true),report(5,true)]);
  expect(m.cgTrim.status).toBe('rejected');expect(m.thrust.status).toBe('rejected');
  expect(predictPerformance(m.thrust,[.4,.96,190])).toBeNull();
 });
 it('rejects duplicate sessions, incomplete reports, and insufficient independent coverage',()=>{
  expect(()=>calibratePerformance([report(1)],[report(1)])).toThrow(/distinct/);
  expect(()=>calibratePerformance([{...report(1),completed:false}],[report(2)])).toThrow(/completed/);
  expect(calibratePerformance([report(1)],[report(2)]).cgTrim.status).toBe('insufficient');
 });
 it('rejects discontinuous observations and constant excitation',()=>{
  const bad=report(1);bad.flightQuality!.performanceTrace!.gaps=1;
  expect(calibratePerformance([bad,report(2),report(3)],[report(4),report(5)]).thrust.status).toBe('insufficient');
 });
});

function runwayReport(id:number,i:number,code=2,error=0):FlightEvidence{
 const massKg=60000+(i&1)*10000,density=.9+((i>>1)&1)*.3,headwindKt=-5+((i>>2)&1)*15,startSpeedMps=65+((i>>3)&1)*10;
 const base={massKg,density,headwindKt,regionFrictionCode:code,runwayLengthM:4000,startClock:1,endClock:45};
 const takeoff={...base,startSpeedMps:0,endSpeedMps:75,distanceM:1000+(massKg-60000)*.03+(1.2-density)*1000-headwindKt*15+error};
 const landing={...base,startSpeedMps,endSpeedMps:4,distanceM:700+(massKg-60000)*.02+(1.2-density)*500-headwindKt*8+(startSpeedMps-65)*20+error};
 return {session:id,playerModel:'Laminar Research 737-800',completed:true,stopConfirmed:true,gaps:[],flightQuality:{runwayPerformance:{takeoff,landing,continuityBreaks:0,rejected:0}}} as FlightEvidence;
}
describe('Independent runway performance calibration',()=>{
 const train=()=>Array.from({length:16},(_,i)=>runwayReport(100+i,i));
 const holdout=(error=0,code=2)=>Array.from({length:16},(_,i)=>runwayReport(200+i,i,code,error));
 it('validates independent takeoff and landing distance models for the observed surface condition',()=>{
  const m=calibratePerformance(train(),holdout());
  expect(m.runway['takeoff/2'].status).toBe('validated');
  expect(m.runway['landing/2'].status).toBe('validated');
  expect(predictPerformance(m.runway['takeoff/2'],[65000,1.05,2.5])).toBeCloseTo(1262.5,6);
  expect(predictPerformance(m.runway['landing/2'],[65000,1.05,2.5,70])).toBeCloseTo(955,6);
  expect(predictPerformance(m.runway['landing/2'],[85000,1.05,2.5,70])).toBeNull();
 });
 it('rejects inaccurate held-out runway predictions',()=>{
  const m=calibratePerformance(train(),holdout(500));
  expect(m.runway['takeoff/2'].status).toBe('rejected');
  expect(m.runway['landing/2'].status).toBe('rejected');
 });
 it('does not transfer runway performance to an unseen surface condition',()=>{
  const m=calibratePerformance(train(),holdout(0,3));
  expect(m.runway['takeoff/2'].status).toBe('insufficient');
  expect(m.runway['landing/3'].status).toBe('insufficient');
 });
});
