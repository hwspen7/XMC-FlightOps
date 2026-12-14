import {describe,expect,it} from 'vitest';
import {smoothTarget,disturbanceStep,verticalDisturbanceStep} from './guidance-shaping';
import {flareEntryHeight,flareSinkTarget,flarePower} from './guidance-shaping';

describe('FC-03 / FC-04 invalid sample regression',()=>{
  it('keeps guidance finite across invalid and discontinuous samples',()=>{
    const s={value:2,rate:0};
    for(const [dt,target] of [[NaN,5],[Infinity,5],[1,5],[.05,NaN],[-.1,5]]){
      expect(smoothTarget(s,target,dt,8,12,.6)).toBe(2);
      expect(s.rate).toBe(0);
    }
    expect(smoothTarget(s,5,.05,8,12,.6)).toBeGreaterThan(2);
  });
  it('clears wind-rate history on missing indicated airspeed',()=>{
    const s={iasRate:0,windRate:0,seconds:0};
    disturbanceStep(s,.1,150,20,143,-3,true);
    expect(disturbanceStep(s,.1,NaN,20,143,-3,true)).toBe(false);
    expect(s.iasRate).toBe(0);
    expect(disturbanceStep(s,.1,149,19,143,-3,true)).toBe(false);
    expect(Number.isFinite(s.iasRate)).toBe(true);
  });
  it('clears disturbance history on a non-finite clock interval',()=>{
    const h={iasRate:0,windRate:0,seconds:1};
    const v={filtered:-11,seconds:2};
    expect(disturbanceStep(h,NaN,140,10,143,-6,true)).toBe(false);
    expect(verticalDisturbanceStep(v,NaN,-11,-4,true)).toBe(false);
    expect(h.seconds).toBe(0);
    expect(v.seconds).toBe(0);
  });
});

describe('FC-01 simulator flare vertical and energy response',()=>{
 it('raises flare entry with measured descent rate and rejects invalid observations',()=>{
  expect(flareEntryHeight(-6,30)!).toBeGreaterThan(flareEntryHeight(-3,30)!);
  expect(flareEntryHeight(-20,30)).toBe(28);
  expect(flareEntryHeight(NaN,30)).toBeNull();
 });
 it('preserves continuous entry and bounded terminal sink, with additional response to excessive descent',()=>{
  expect(flareSinkTarget(20,20,-4,-4)).toBeCloseTo(-4);
  const nominal=flareSinkTarget(5,20,-4,-1.0);
  expect(flareSinkTarget(5,20,-4,-5)).toBeGreaterThan(nominal);
  expect(flareSinkTarget(0,20,-4,-8)).toBeCloseTo(-.4);
  expect(flareSinkTarget(0,20,-4,-.85)).toBeCloseTo(-.85);
  expect(()=>flareSinkTarget(NaN,20,-4,-4)).toThrow();
 });
 it('retains nominal throttle taper but responds to measured energy deficit',()=>{
  expect(flarePower(.6,0,-4,-4,150,143)).toBeCloseTo(.6);
  expect(flarePower(.6,3,-.85,-.85,150,143)).toBe(0);
  expect(flarePower(.6,3,-.85,-6,132,143)).toBeGreaterThan(0);
  expect(flarePower(.6,5,-.85,-20,80,143)).toBeLessThanOrEqual(.35);
  expect(()=>flarePower(.6,NaN,-1,-1,150,143)).toThrow();
 });
});

import {independentSpeedTarget,enrouteStage} from './guidance-shaping';
describe('ZGGG-VHHH field regression: altitude speed schedule and stage dwell',()=>{
 it('removes the 50 kt discontinuity at 3050 m for measured 77.6 t mass',()=>{
  expect(independentSpeedTarget(3050.1,77654)-independentSpeedTarget(3049.9,77654)).toBeLessThan(.01);
  expect(independentSpeedTarget(3050,77654)).toBeCloseTo(243.8);
  expect(independentSpeedTarget(4550,77654)).toBeCloseTo(296.8);
  expect(()=>independentSpeedTarget(NaN,77654)).toThrow();
 });
 it('holds climb during the observed 3.269-second energy management transient, then admits sustained level and descent',()=>{
  const s:{phase?:'Climb'|'Cruise'|'Descent';candidate?:'Climb'|'Cruise'|'Descent';seconds:number}={seconds:0};
  expect(enrouteStage(s,8,.08,.1)).toBe('Climb');
  for(let i=0;i<33;i++)expect(enrouteStage(s,0,0,.1)).toBe('Climb');
  expect(enrouteStage(s,9,.08,.1)).toBe('Climb');
  for(let i=0;i<60;i++)enrouteStage(s,0,0,.1);
  expect(s.phase).toBe('Cruise');
  for(let i=0;i<60;i++)enrouteStage(s,-5,-.0524,.1);
  expect(s.phase).toBe('Descent');
 });
});

import {adaptiveFlareEntry,adaptiveFlareSink,adaptiveFlarePitch,adaptiveFlarePower,landingPitchCommand,derotationTarget} from './guidance-shaping';
describe('LD-01 to LD-05: Shenzhen measured field regression',()=>{
 it('starts earlier for the recorded -953 fpm sink and remains bounded',()=>{
  const e=adaptiveFlareEntry(-952.8422*.3048/60,83.9,30)!;
  expect(e.height).toBeGreaterThan(24);expect(e.lookAhead).toBeGreaterThan(350);
  expect(adaptiveFlareEntry(-20,100,50)!.height).toBe(42);
  expect(adaptiveFlareEntry(NaN,80,20)).toBeNull();
 });
 it('provides continuous sink and pitch targets with earlier response',()=>{
  expect(adaptiveFlareSink(30,30,-4.84)).toBeCloseTo(-4.84);
  expect(adaptiveFlareSink(0,30,-4.84)).toBe(-.75);
  expect(adaptiveFlarePitch(-1,-4.84,83,4.66)).toBeLessThanOrEqual(8);
  const u=landingPitchCommand(7.86,3.27,-.7,.1,true,false);
  expect(u).toBeGreaterThan(.628);expect(u).toBeLessThanOrEqual(.8);
 });
 it('retains bounded energy support rather than cutting thrust during the observed sink deficit',()=>{
  expect(adaptiveFlarePower(.243,4.58,-.668,-3.09,161,158)).toBeGreaterThan(.10);
  expect(adaptiveFlarePower(.243,8,-.75,-.75,161,158)).toBe(0);
  expect(adaptiveFlarePower(.8,8,-.75,-20,120,158)).toBeLessThanOrEqual(.28);
 });
 it('preserves contact pitch, ramps nose lowering and damps measured nose-down rate',()=>{
  expect(derotationTarget(3.25,0,false)).toBe(3.25);
  expect(derotationTarget(3.25,.45,false)).toBeGreaterThan(3.2);
  expect(derotationTarget(3.25,4,false)).toBe(0);
  expect(derotationTarget(3.25,1,true)).toBe(0);
  expect(landingPitchCommand(3.2,2,-7.43,0,false,true)).toBeGreaterThan(0);
 });
});
