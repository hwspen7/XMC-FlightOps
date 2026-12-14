import {describe,it,expect} from 'vitest';
import {FuelMissionAudit,calibrateMissionFuel,remainingFuelDistances} from './fuel-mission';
import {planFuel} from './performance-model';
import {emptyTelemetry} from '../xplane/telemetry';
import type {FlightEvidence,RouteProgress,FuelMissionEvidence} from '@xplane/shared';
import type {FlightRoute} from './route';
const phases=['taxi','climb','cruise','descent','approach'] as const;
const plan=planFuel({distanceM:200000,availableKg:9000,departureTaxiMin:2,arrivalTaxiMin:2,alternateDistanceM:80000,massKg:65000,headwindKt:0});
const t={...emptyTelemetry(),fuelFlowLeftKgS:.5,fuelFlowRightKgS:.5};
function run(refuel=false,gap=false){const a=new FuelMissionAudit();for(let i=0;i<100;i++)a.observe({...t,routeSimTimeSec:i*.1+(gap&&i>=50?1:0),fuelWeightKg:9000-i*.1+(refuel&&i>=50?20:0)},{stage:['Taxi','Climb','Cruise','Descent','Final approach'][Math.floor(i/20)]} as RouteProgress,plan);return a.finish(true)!;}
function report(session:number,wrong=false):FlightEvidence{
 const phaseBurnKg=Object.fromEntries(phases.map(k=>[k,plan.phaseKg![k]*(wrong?1.7:1.1)])) as FuelMissionEvidence['phaseBurnKg'];
 const burn=Object.values(phaseBurnKg).reduce((a,b)=>a+b,0);
 const e={...run(),phaseBurnKg,tankBurnKg:burn,flowBurnKg:burn};
 return {session,sourceCommit:'a'.repeat(40),playerModel:'Laminar Research 737-800',plannedMission:true,completed:true,stopConfirmed:true,gaps:[],flightQuality:{fuelMission:e}} as FlightEvidence;
}
describe('PERF-04 full mission fuel continuity and independent prediction',()=>{
 it('partitions actual route geometry and remaining profile without losing distance',()=>{
  const route={total:100000,distances:[0,20000,50000,80000,100000],points:[{mslM:0},{mslM:2000},{mslM:2000},{mslM:1000},{mslM:0}]} as FlightRoute;
  expect(remainingFuelDistances(route,90000)).toEqual({climb:10000,cruise:30000,descent:30000,approach:20000});
 });
 it('reconciles independent tank depletion and integrated flow',()=>{const e=run();expect(e.verdict.status).toBe('pass');expect(e.flowBurnKg).toBeCloseTo(9.9);expect(e.tankBurnKg).toBeCloseTo(9.9);});
 it('rejects refueling or a discontinuous measurement',()=>{expect(run(true).verdict.status).toBe('fail');expect(run(false,true).verdict.status).toBe('unverified');});
 it('validates a whole-mission prediction on independent held-out reports',()=>{const m=calibrateMissionFuel([report(1),report(2),report(3)],[report(4),report(5)]);expect(m.status).toBe('validated');expect(m.results?.every(r=>r.pass)).toBe(true);});
 it('rejects poor holdout predictions, duplicate reports and cross-build data',()=>{expect(calibrateMissionFuel([report(1),report(2),report(3)],[report(4,true),report(5,true)]).status).toBe('rejected');expect(()=>calibrateMissionFuel([report(1)],[report(1)])).toThrow(/distinct/);expect(()=>calibrateMissionFuel([report(1)],[{...report(2),sourceCommit:'b'.repeat(40)}])).toThrow(/same-build/);});
});

it('uses the full independently planned alternate phase profile, and refuses to claim adequate fuel with missing wind or mass',()=>{
 const q={distanceM:200000,availableKg:9000,departureTaxiMin:2,arrivalTaxiMin:2,alternateDistanceM:80000,massKg:65000,headwindKt:0};
 const a=planFuel({...q,alternatePhaseDistances:{climb:25000,cruise:20000,descent:20000,approach:15000}});
 expect(a.alternateKg).toBeCloseTo(Object.values(a.alternatePhaseKg!).reduce((x,y)=>x+y,0));
 expect(()=>planFuel({...q,alternatePhaseDistances:{climb:1,cruise:1,descent:1,approach:1}})).toThrow(/Incomplete alternate/);
 expect(planFuel({...q,inputCoverage:{mass:true,wind:false}}).status).toBe('unverified');
});
