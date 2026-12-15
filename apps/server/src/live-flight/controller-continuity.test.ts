import {describe,expect,it} from 'vitest';
import type {FlightTelemetry} from '@xplane/shared';
import {nativeFrameIdentityIssue,controllerClockStep,requireControlDt,stationaryLease} from './feedback';
import {boundedBias,smoothTarget} from './guidance-shaping';
const frame=(seq:number,source:number)=>({nativeSampleSequence:seq,nativeSampleTimeUs:source} as FlightTelemetry);
describe('Native feedback clock and controller continuity',()=>{
 it('requires independent native identity in every physical phase',()=>{
  expect(nativeFrameIdentityIssue({} as FlightTelemetry,-1,null)).toMatch(/unavailable/);
  expect(nativeFrameIdentityIssue(frame(4,100000),3,50000)).toBe('');
  expect(nativeFrameIdentityIssue(frame(3,50000),3,50000)).toBe('');
  expect(nativeFrameIdentityIssue(frame(3,50001),3,50000)).toMatch(/duplicate/);
  expect(nativeFrameIdentityIssue(frame(2,100000),3,50000)).toMatch(/regressed/);
  expect(nativeFrameIdentityIssue(frame(4,50000),3,50000)).toMatch(/regressed/);
  expect(nativeFrameIdentityIssue(frame(4,500001),3,50000)).toMatch(/discontinuity/);
  expect(nativeFrameIdentityIssue(frame(4,500001),3,50000,true)).toBe('');
  expect(nativeFrameIdentityIssue(frame(NaN,50000),3,50000)).toMatch(/unavailable/);
 });
 it('uses measured irregular intervals and rejects unsafe moving gaps',()=>{
  let clock=0,sum=0;
  for(const dt of [.025,.07,.11,.04,.19,.1,.065]){
   const next=clock+dt;sum+=controllerClockStep(next,clock,false);clock=next;
  }
  expect(sum).toBeCloseTo(clock,12);
  expect(controllerClockStep(4,null,false)).toBe(0);
  expect(controllerClockStep(4,4,false)).toBe(0);
  expect(controllerClockStep(4.2,4,false)).toBeCloseTo(.2);
  expect(()=>controllerClockStep(4.25,4,false)).toThrow(/interval/);
  expect(controllerClockStep(4.25,4,true)).toBe(0);
  expect(()=>controllerClockStep(3,4,true)).toThrow(/reset/);
  for(const dt of [NaN,Infinity,-.1,.201])expect(()=>requireControlDt(dt)).toThrow(/time step/);
 });
 it('does not accumulate bias into either saturation limit, and allows unwind',()=>{
  expect(boundedBias(.2,10,.1,.01,.38,.8,-.7,.7)).toBe(.2);
  expect(boundedBias(-.2,-10,.1,.01,.38,-.75,-.7,.7)).toBe(-.2);
  expect(boundedBias(.2,-10,.1,.01,.38,.8,-.7,.7)).toBeLessThan(.2);
  expect(boundedBias(-.2,10,.1,.01,.38,-.75,-.7,.7)).toBeGreaterThan(-.2);
  let state=0;
  for(let i=0;i<100000;i++)state=boundedBias(state,30,.1,.01,.38,0,-.7,.7);
  expect(state).toBe(.38);
  expect(boundedBias(state,30,0,.01,.38,0,-.7,.7)).toBe(state);
 });
 it('keeps target shaping finite and rate bounded under irregular samples',()=>{
  const state={value:0,rate:0};
  for(let i=0;i<20000;i++){
   const dt=[.025,.05,.08,.13,.19][i%5],old=state.value;
   smoothTarget(state,i%200<100?12:-12,dt,5,4,1);
   expect(Number.isFinite(state.value)).toBe(true);
   expect(Math.abs(state.value-old)).toBeLessThanOrEqual(5*dt+1e-9);
  }
 });
});

it('only permits clock rebasing for independently observed stationary ownership',()=>{
 const t={routeActive:1,routeCapability:2,routeFault:0,routeChecks:9,onGround:1,groundSpeedKnots:0,autopilotServosOn:0,autothrottleOn:0} as FlightTelemetry;
 expect(stationaryLease(t,true)).toBe(true);expect(stationaryLease(t,false)).toBe(false);
 for(const patch of [{onGround:0},{groundSpeedKnots:4},{groundSpeedKnots:NaN},{groundSpeedKnots:null},{routeChecks:17},{routeActive:0},{routeFault:9},{autopilotServosOn:1},{autothrottleOn:1}])expect(stationaryLease({...t,...patch},true)).toBe(false);
});

import {enrouteGapStep,type EnrouteGapAnchor} from './feedback';
describe('Bounded simulator enroute clock-gap recovery',()=>{
 // Observed timing from session 1797306238089, 65b9e59:
 // last accepted 147.849579, rejected 148.080490 (230.911 ms).
 // Other telemetry below is an explicit eligible test fixture, not a replay.
 const t={routeSimTimeSec:148.080490,nativeSampleSequence:5309,nativeSampleTimeUs:123230911,nativePathIssuedMs:100200,
   routeActive:1,routeCapability:1,routeHold:0,routeFault:0,routeControlFault:0,routeChecks:11,routeDirector:0,
   autopilotServosOn:0,autothrottleOn:0,onGround:0,engineRunningLeft:1,engineRunningRight:1,routeReverseStowed:1,routeReverseDemand:0,
   aglFeet:2931.65,indicatedAirspeedKnots:247.54,pilotIasKt:247.54,copilotIasKt:247.54,standbyIasKt:247.54,
   pitchDegrees:9.186812,rollDegrees:19.96249,pitchRateDegreesPerSecond:.5265,rollRateDegreesPerSecond:1,yawRateDegreesPerSecond:.1,
   normalLoadG:1.052768,verticalSpeedFpm:2143.389,flapDeployRatio:0,gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,
   simJoystickPitchRatio:-.093071,simJoystickRollRatio:.02,rudderRatio:0,throttleRatio:.58192} as FlightTelemetry;
 const x={stage:'Climb',eligible:true,now:100240,age:10,lastFeedback:100000,lastClock:147.849579,lastSequence:5301,lastSource:123000000,lastApplied:99980,lastRecovery:0,recoveries:0,anchor:null as EnrouteGapAnchor|null};
 const a:EnrouteGapAnchor={clock:t.routeSimTimeSec!,sequence:t.nativeSampleSequence!,source:t.nativeSampleTimeUs!,ack:t.nativePathIssuedMs!,deadline:100450,telemetry:t};
 const next={...t,routeSimTimeSec:148.140490,nativeSampleSequence:5311,nativeSampleTimeUs:123290911,nativePathIssuedMs:100200};
 it('anchors the observed 230.911 ms gap without a controller step and resumes on a fresh 60 ms physical interval',()=>{
   expect(enrouteGapStep(t,x)).toBe('anchor');
   expect(enrouteGapStep(t,{...x,anchor:a})).toBe('wait');
   expect(enrouteGapStep(next,{...x,now:100300,anchor:a})).toBe('resume');
   expect(controllerClockStep(next.routeSimTimeSec,a.clock,false)).toBeCloseTo(.06,10);
   expect(()=>controllerClockStep(t.routeSimTimeSec,x.lastClock,false)).toThrow(/interval/);
 });
 it('never renews the deadline, admits another long gap, or reuses duplicate identity',()=>{
   expect(enrouteGapStep(t,{...x,now:100450,anchor:a})).toBe('stop');
   expect(enrouteGapStep(next,{...x,now:100450,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...t,nativeSampleTimeUs:t.nativeSampleTimeUs!+1},{...x,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...next,routeSimTimeSec:148.32},{...x,now:100320,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...next,nativeSampleTimeUs:a.source},{...x,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...t,routeSimTimeSec:148.16},x)).toBe('stop');
   expect(enrouteGapStep(t,{...x,lastRecovery:100000})).toBe('stop');
   expect(enrouteGapStep(t,{...x,recoveries:3})).toBe('stop');
 });
 it('rejects critical stages, nonnormal authority, faults and unsafe motion before and after anchoring',()=>{
   for(const stage of ['Preparing','Takeoff roll','Rotation','Initial climb','Approach','Final approach','Flare','Go-around','Rollout','Taxi in'])
     expect(enrouteGapStep(t,{...x,stage})).toBe('stop');
   expect(enrouteGapStep(t,{...x,eligible:false})).toBe('stop');
   expect(enrouteGapStep(t,{...x,age:151})).toBe('stop');
   for(const patch of [{routeHold:1},{routeFault:7},{routeControlFault:1},{routeChecks:17},{routeDirector:2},{autopilotServosOn:1},{onGround:1},{engineRunningLeft:0},{routeReverseDemand:.5},{aglFeet:1000},{rollDegrees:35},{indicatedAirspeedKnots:100},{standbyIasKt:280},{flapDeployRatio:.5},{gearDeploy0Ratio:1},{normalLoadG:2},{throttleRatio:NaN},{routeFmsLegSync:2}]){
     expect(enrouteGapStep({...t,...patch},x)).toBe('stop');
     expect(enrouteGapStep({...next,...patch},{...x,anchor:a})).toBe('stop');
   }
 });
});
