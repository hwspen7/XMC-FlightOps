import {describe,it,expect} from 'vitest';
import {RunwayAudit} from './runway-audit';
import {initialInputs,station} from './route';
import {emptyTelemetry} from '../xplane/telemetry';
import type {RouteProgress} from '@xplane/shared';
const r={name:'TEST 09',lat:0,lon:0,course:90,length:3000,width:45,elevation:0};
const t={...emptyTelemetry(),grossWeightKg:65000,airDensity:1.2,regionRunwayFrictionCode:2,windSpeedKnots:10,windFromTrueDegrees:90};
function p(stage:string,along:number,speed:number,ground:boolean):RouteProgress{return {stage,elapsed:0,distanceM:0,remainingM:100,lateralM:0,verticalM:0,targetKt:150,targetBank:0,targetPitch:0,inputs:initialInputs(),actual:{...station(r,along),at:0,mslM:0,track:90,speedMps:speed,climbMps:0,ground}};}
describe('PERF-05 measured runway distance',()=>{
 it('captures takeoff roll and touchdown-to-taxi-speed distance with regional surface code',()=>{
  const a=new RunwayAudit();
  for(let i=0;i<11;i++)a.observe({...t,routeSimTimeSec:i*.1},p('Takeoff roll',i*10,i*7,true),r,r);
  a.observe({...t,routeSimTimeSec:1.1},p('Initial climb',110,77,false),r,r);
  expect(a.report.takeoff?.distanceM).toBeCloseTo(110,2);
  a.observe({...t,routeSimTimeSec:2},p('Cruise',0,100,false),r,r);
  a.observe({...t,routeSimTimeSec:3},p('Flare',290,75,false),r,r);
  for(let i=0;i<11;i++)a.observe({...t,routeSimTimeSec:3.1+i*.1},p('Rollout',300+i*40,75-i*7,true),r,r);
  expect(a.report.landing?.distanceM).toBeCloseTo(400,2);expect(a.report.landing?.regionFrictionCode).toBe(2);
 });
 it('rejects gaps and does not manufacture an unobserved low-speed end',()=>{
  const a=new RunwayAudit();
  a.observe({...t,routeSimTimeSec:0},p('Takeoff roll',0,0,true),r,r);
  a.observe({...t,routeSimTimeSec:2},p('Rotation',100,75,true),r,r);
  a.observe({...t,routeSimTimeSec:2.1},p('Initial climb',110,77,false),r,r);
  expect(a.report.takeoff).toBeUndefined();expect(a.report.continuityBreaks).toBe(1);
 });
});
