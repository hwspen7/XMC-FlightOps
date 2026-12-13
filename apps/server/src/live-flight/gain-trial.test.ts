import {describe,it,expect} from 'vitest';
import {GainTrial,parseTrialProfile,loadGainTrial,reviewGainTrial} from './gain-trial';
import {emptyTelemetry} from '../xplane/telemetry';
const revision='a'.repeat(40),ratio={pitchP:1.2,pitchD:1,rollP:.9,rollD:1};
const input={kind:'xplane12-gain-trial-v1',sourceCommit:revision,regime:'clean/180-250/60-72t',ratio,trainingSessions:[1,2,3],validationSessions:[4,5]};
const t={...emptyTelemetry(),onGround:0,routeActive:1,routeChecks:9,autopilotServosOn:0,autothrottleOn:0,flapDeployRatio:0,gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,indicatedAirspeedKnots:220,pitchRateDegreesPerSecond:1,rollRateDegreesPerSecond:1,yawRateDegreesPerSecond:0};
const c={allowed:true,hazard:false,massKg:65000,pitchError:1,bankError:1,iasError:2};
describe('FC-02 explicitly armed simulator-only gain trial',()=>{
 it('defaults to baseline and requires explicit local opt-in and exact build identity',()=>{expect(loadGainTrial('.',{})).toBeUndefined();expect(()=>loadGainTrial('.',{XMC_SIM_GAIN_TRIAL_PROFILE:'trial.json'})).toThrow(/confirmed/);expect(()=>parseTrialProfile(input,'b'.repeat(40))).toThrow();expect(()=>parseTrialProfile({...input,validationSessions:[1,5]},revision)).toThrow(/Duplicate/);expect(()=>parseTrialProfile({...input,ratio:{...ratio,pitchP:2}},revision)).toThrow();});
 it('waits for stable clean flight then ramps bounded ratios and records exercise',()=>{const a=new GainTrial(parseTrialProfile(input,revision));for(let i=0;i<99;i++)expect(a.step(t,c,.1).pitchP).toBe(1);let previous=1;for(let i=0;i<320;i++){const g=a.step(t,c,.1);expect(g.pitchP-previous).toBeLessThanOrEqual(.005001);previous=g.pitchP;}expect(previous).toBeCloseTo(1.2);expect(a.report.status).toBe('exercised');});
 it('returns to nominal outside clean enroute flight, not on takeoff or final',()=>{const a=new GainTrial(parseTrialProfile(input,revision));for(let i=0;i<150;i++)a.step(t,c,.1);expect(a.step(t,{...c,allowed:false},.1).pitchP).toBe(1);expect(a.step({...t,onGround:1},c,.1).pitchP).toBe(1);});
 it('aborts and latches on measured response loss',()=>{const a=new GainTrial(parseTrialProfile(input,revision));for(let i=0;i<150;i++)a.step(t,c,.1);expect(a.step(t,{...c,hazard:true},.1).pitchP).toBe(1);expect(a.report.status).toBe('aborted');for(let i=0;i<150;i++)expect(a.step(t,c,.1).pitchP).toBe(1);});
});

it('requires comparable independent actual candidate-flight evidence and never promotes gains',()=>{
 const q={status:'pass',failures:[],missing:[],scope:'fixture'};
 const base={session:6,sourceCommit:revision,playerModel:'Laminar Research 737-800',plannedMission:true,weatherSource:'simulator',departure:'A',arrival:'B',completed:true,stopConfirmed:true,gaps:[],flightQuality:{handling:{verdict:q},landingQualification:q,weatherQuality:{verdict:q}}} as unknown as import('@xplane/shared').FlightEvidence;
 const a=new GainTrial(parseTrialProfile(input,revision));for(let i=0;i<450;i++)a.step(t,c,.1);
 const trial={...base,session:7,gainTrial:a.report};
 expect(reviewGainTrial(base,trial)).toMatchObject({status:'pass',activation:'BLOCKED'});
 expect(reviewGainTrial({...base,session:1},trial).status).toBe('unverified');
 expect(reviewGainTrial(base,{...trial,gainTrial:{...a.report,status:'aborted'}}).status).toBe('fail');
 expect(reviewGainTrial({...base,sourceCommit:'b'.repeat(40)},trial).status).toBe('unverified');
});
