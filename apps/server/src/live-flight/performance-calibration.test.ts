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
