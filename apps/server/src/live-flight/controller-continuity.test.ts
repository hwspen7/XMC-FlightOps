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
