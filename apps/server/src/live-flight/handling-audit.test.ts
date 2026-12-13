import {describe,it,expect} from 'vitest';
import {HandlingAudit} from './handling-audit';
import {emptyTelemetry} from '../xplane/telemetry';
import {initialInputs} from './route';
import type {RouteProgress} from '@xplane/shared';
const t={...emptyTelemetry(),pitchDegrees:3,rollDegrees:0,headingDegrees:359,pitchRateDegreesPerSecond:0,rollRateDegreesPerSecond:0,yawRateDegreesPerSecond:0,normalLoadG:1,routeDirector:0,routeActive:1,routeChecks:9,autopilotServosOn:0,autothrottleOn:0,simJoystickPitchRatio:0,simJoystickRollRatio:0,rudderRatio:0,throttleRatio:0};
const p=(stage:string,ground=false):RouteProgress=>({stage,elapsed:0,distanceM:0,remainingM:100,lateralM:0,verticalM:0,targetKt:150,targetBank:0,targetPitch:3,inputs:initialInputs(),actual:{at:0,lat:0,lon:0,mslM:0,track:0,speedMps:75,climbMps:0,ground}});
function complete(a:HandlingAudit){let i=0;for(const [stage,n] of [['Rotation',5],['Initial climb',30],['Final approach',60],['Flare',10],['Rollout',15]] as const)for(let j=0;j<n;j++)a.observe({...t,routeSimTimeSec:++i/10},p(stage,stage==='Rollout'));}
describe('FC-04 phase-spanning handling qualification',()=>{
 it('qualifies continuous samples covering mandatory phases',()=>{const a=new HandlingAudit();complete(a);expect(a.finish(true).verdict.status).toBe('pass');expect(a.finish(true).phases.Flare.transitions).toBe(1);});
 it('rejects a command jump at a phase transition',()=>{const a=new HandlingAudit();a.observe({...t,routeSimTimeSec:1},p('Final approach'));const q=p('Flare');q.inputs.pitch=.7;a.observe({...t,routeSimTimeSec:1.1},q);expect(a.finish(true).verdict.failures.join()).toContain('Command slew');});
 it('handles heading wrap without discontinuity',()=>{const a=new HandlingAudit();a.observe({...t,routeSimTimeSec:1},p('Climb'));a.observe({...t,headingDegrees:1,routeSimTimeSec:1.1},p('Cruise'));expect(a.finish(false).verdict.failures).toEqual([]);});
 it('rejects missing samples, clock gaps and incomplete phases',()=>{const a=new HandlingAudit();a.observe({...t,routeSimTimeSec:1},p('Flare'));a.observe({...t,routeSimTimeSec:2},p('Flare'));a.observe({...t,routeSimTimeSec:2.1,normalLoadG:null},p('Flare'));const q=a.finish(true);expect(q.verdict.status).toBe('unverified');expect(q.continuityBreaks).toBe(1);expect(q.invalidSamples).toBe(1);});
 it('detects severe angular rate and jerk independently',()=>{const a=new HandlingAudit();a.observe({...t,routeSimTimeSec:1},p('Climb'));a.observe({...t,routeSimTimeSec:1.1,pitchRateDegreesPerSecond:40,normalLoadG:2},p('Climb'));expect(a.finish(false).verdict.failures.join()).toMatch(/Body rate.*Angular acceleration.*Normal load jerk/);});
});

it('detects a measured input discontinuity even when demand is unchanged',()=>{const a=new HandlingAudit();a.observe({...t,routeSimTimeSec:1},p('Final approach'));a.observe({...t,routeSimTimeSec:1.1,simJoystickPitchRatio:.6},p('Flare'));const r=a.finish(false);expect(r.verdict.failures.join()).toContain('Measured input slew');expect(r.phases.Flare.maxMeasuredSlew).toBeCloseTo(6);});
it('never credits missing or native AP input readback as owned manual evidence',()=>{const a=new HandlingAudit();complete(a);a.observe({...t,routeSimTimeSec:30,simJoystickPitchRatio:null},p('Flare'));const r=a.finish(true);expect(r.verdict.status).toBe('unverified');expect(r.phases.Flare.missingReadback).toBe(1);const b=new HandlingAudit();b.observe({...t,routeDirector:2,routeSimTimeSec:1},p('Cruise'));expect(b.finish(false).phases.Cruise.measuredSamples).toBe(0);});
