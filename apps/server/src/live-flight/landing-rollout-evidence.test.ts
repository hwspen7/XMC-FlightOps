import {describe,it,expect} from 'vitest';
import type {FlightQuality,FlightEvidence,FlightTelemetry,RouteProgress,SimulatorStatus,LandingRolloutEvidence} from '@xplane/shared';
import {recordLandingRollout,captureLandingTerminal,qualifyLandingReport,qualifyRollout,recordLandingTransition} from './landing-rollout-evidence';

// SDK-free fixture, shared with the built-runtime reviewer tests.
const {ld12Fixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld12Fixture:(session?:number)=>LandingRolloutEvidence};
const fixture=()=>{
 const phase={samples:100,seconds:10,continuityBreaks:0,maxPitchRate:2,maxNormalG:1.2};
 const q={touchdown:{sinkFpm:-180,pitchDeg:4,bankDeg:1,headingErrorDeg:1,normalG:1.2},phases:{'Final approach':{...phase},Flare:{...phase},Rollout:{...phase}},derotationSource:'wheel contact',derotationSeconds:3,gearEvidence:{layout:{nose:0,left:1,right:2},bounces:0,continuityBreaks:0,noseFirst:false,mainContactSeconds:10,bothMainContactSeconds:10.1,noseContactSeconds:13},warnings:[],landingRolloutEvidence:ld12Fixture()} as FlightQuality;
 return {session:1,completed:true,stopConfirmed:true,surfaceMode:'runway-to-runway',flightQuality:q} as FlightEvidence;
};
describe('LD-12 independent landing/rollout reviewer',()=>{
 it('accepts the complete synthetic observation sequence, without relying on cached summaries',()=>{
  const r=fixture();expect(qualifyLandingReport(r)).toMatchObject({status:'pass',failures:[],missing:[]});
  expect(r.flightQuality!.landingRolloutQualification?.status).toBe('pass');
 });
 it('rejects legacy evidence and an asserted PASS without observations',()=>{
  const r=fixture();delete r.flightQuality!.landingRolloutEvidence;
  r.flightQuality!.landingQualification={status:'pass',failures:[],missing:[],scope:'fake'};
  expect(qualifyLandingReport(r).status).toBe('unverified');
 });
 it('detects truncation, discontinuous clock and duplicate native sequence',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  a.overflow=true;expect(qualifyRollout(r).status).toBe('unverified');
  a.overflow=false;a.samples[5].clock=a.samples[4].clock;
  a.samples[7].sequence=a.samples[6].sequence;
  expect(qualifyRollout(r).missing).toContain('Landing/rollout observation continuity break');
 });
 it('rejects positive reverse demand in the air and on one main wheel',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  a.samples.find(s=>s.stage==='Flare')!.reverseDemand=.5;
  a.samples.find(s=>s.stage==='Rollout')!.reverseDemand=.5;
  expect(qualifyRollout(r).failures).toEqual(expect.arrayContaining(['Native reverse demand observed airborne','Native reverse demand without both main wheels in contact']));
 });
 it('rejects measured airborne deployment and ground brake/spoiler conflicts even without a command',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  const air=a.samples.find(s=>s.stage==='Flare')!;air.reverseLeft=.8;
  const ground=a.samples.find(s=>s.stage==='Rollout')!;ground.mismatch=16;ground.matched=32767&~16;
  expect(qualifyRollout(r).failures).toEqual(expect.arrayContaining(['Reverser deployment observed airborne','Native brake or spoiler readback mismatch observed']));
 });
 it('accepts observed arrival taxi exit and parking only with stowed reverse evidence',()=>{
  const r=fixture();r.surfaceMode='runway-to-gate';r.parking=true;
  const a=r.flightQuality!.landingRolloutEvidence!;
  const i=a.samples.findIndex(s=>s.stage==='Rollout'&&s.speedKt!==null&&s.speedKt<=9);
  expect(i).toBeGreaterThan(0);
  a.samples.splice(i+1);
  const last=a.samples.at(-1)!;
  a.samples.push({...last,clock:last.clock!+.1,sequence:last.sequence!+1,stage:'Taxi in',speedKt:5,brakeRequest:0,brakeLeft:0,brakeRight:0});
  expect(qualifyRollout(r).missing).toContain('Continuous measured parking brake dwell unavailable');
  const taxi=a.samples.at(-1)!;
  for(let j=1;j<=8;j++)a.samples.push({...taxi,clock:taxi.clock!+j*.1,sequence:taxi.sequence!+j,stage:j===8?'Parked':'Verifying parking brake',speedKt:0,checks:4});
  expect(qualifyRollout(r).status).toBe('pass');
  a.samples.at(-1)!.checks=0;
  expect(qualifyRollout(r).missing).toContain('Continuous measured parking brake dwell unavailable');
  a.samples.at(-1)!.checks=4;
  a.samples.at(-1)!.reverseStowed=0;
  expect(qualifyRollout(r).missing).toContain('Arrival taxi reverse stow not independently verified');
 });
 it('rejects reordered landing phases, ground contact during flare and mismatched terminal wheel identity',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  a.samples.find(s=>s.stage==='Flare')!.ground=1;
  a.samples.at(-1)!.stage='Final approach';
  a.terminal!.wheels={layout:{nose:1,left:0,right:2},nose:true,left:true,right:true};
  const v=qualifyRollout(r);
  expect(v.failures).toEqual(expect.arrayContaining(['Recorded landing phases out of order','Ground contact recorded during airborne approach or flare']));
  expect(v.missing).toContain('Terminal wheel layout differs from landing observations');
 });
 it('rejects an asserted wheel layout that contradicts the raw simulator geometry',()=>{
  const r=fixture(),s=r.flightQuality!.landingRolloutEvidence!.samples.find(x=>x.stage==='Rollout')!;
  s.wheelObservation={reason:'verified',source:'tire',raw:{radius:[.35,.56,.56,0,0,0,0,0,0,0],tireX:Array(10).fill(0),attachX:Array(10).fill(0),deploy:Array(10).fill(1),ground:[0,1,0,0,0,0,0,0,0,0]}};
  expect(qualifyRollout(r).failures).toContain('Wheel contact summary contradicts raw wheel observations');
 });
 it('requires actual bilateral deployment and stow, not demand or a software stopped flag',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  for(const s of a.samples){s.reverseLeft=0;s.reverseRight=0;}
  expect(qualifyRollout(r).missing).toContain('Both reversers not observed deployed under native demand');
  const x=fixture();x.flightQuality!.landingRolloutEvidence!.terminal!.reverseLeft=.5;
  expect(qualifyRollout(x).status).toBe('unverified');
 });
 it('rejects contradictory stow, reverse failure and runway overrun',()=>{
  const r=fixture(),s=r.flightQuality!.landingRolloutEvidence!.samples.find(s=>s.stage==='Rollout')!;
  Object.assign(s,{reverseState:5,reverseStowed:1,reverseLeft:1,runwayRemainingM:-1});
  expect(qualifyRollout(r).failures).toEqual(expect.arrayContaining(['Native reverse actuator fault observed','Reverse stow contradicts deployment readback','Observed rollout exceeded runway endpoint']));
 });
 it('requires independent brake/spoiler matched masks and continuous measured stop dwell',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  for(const s of a.samples)s.matched=32767&~304;
  expect(qualifyRollout(r).missing).toContain('Independent brake and spoiler readbacks required');
  const x=fixture();x.flightQuality!.landingRolloutEvidence!.samples.splice(-90);
  expect(qualifyRollout(x).missing).toContain('Continuous stationary wheel/brake/stow dwell unavailable');
 });
 it('requires fresh same-session release; never promotes incomplete operator stop',()=>{
  const r=fixture();r.completed=false;r.stopConfirmed=false;
  expect(qualifyRollout(r).status).toBe('unverified');
  const x=fixture();x.flightQuality!.landingRolloutEvidence!.terminal!.session=2;
  expect(qualifyRollout(x).status).toBe('unverified');
 });
 it('cross-checks summary against observed load, contact order and pitch rate',()=>{
  const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!;
  const s=a.samples.find(s=>s.stage==='Rollout')!;s.normalG=1.629844;s.pitchRate=7.427186;
  r.flightQuality!.gearEvidence!.noseContactSeconds=14;
  expect(qualifyLandingReport(r).failures).toEqual(expect.arrayContaining(['Touchdown summary contradicts recorded observations','Recorded rollout normal load exceeds project target','Recorded rollout pitch rate exceeds project target','Wheel contact summary contradicts recorded observations']));
 });
 it('stores native observations separately from requests and captures terminal session identity',()=>{
  const r=fixture(),q=r.flightQuality!;delete q.landingRolloutEvidence;
  const t={routeSimTimeSec:22,nativeSampleSequence:7,onGround:1,routeActive:1,routeHold:0,routeChecks:4,groundSpeedKnots:60,routeReverseDemand:.2,routeReverseLeft:.9,routeReverseRight:.1,leftBrakeRatio:.3,rightBrakeRatio:.4,speedbrakeRatio:.5} as FlightTelemetry;
  const p={stage:'Rollout',inputs:{pitch:.2,throttle:0,reverse:.6,brakes:.8,spoiler:1}} as RouteProgress;
  recordLandingRollout(q,t,p,300);
  expect(q.landingRolloutEvidence?.samples[0]).toMatchObject({reverseRequest:.6,reverseDemand:.2,reverseLeft:.9,reverseRight:.1,brakeRequest:.8,brakeLeft:.3,brakeRight:.4,wheels:null,checks:4,runwayRemainingM:300});
  captureLandingTerminal(r,{telemetry:t,livePlugin:{session:2,state:'stopped'},telemetryFresh:true,simPaused:true} as SimulatorStatus);
  expect(q.landingRolloutEvidence?.terminal).toMatchObject({session:2,paused:true});
  expect(qualifyRollout(r).status).not.toBe('pass');
 });
});


it('LD-R17 retains the rejected native frame independently of the previous successful progress and cannot pass a rejected flight',()=>{
 const r=fixture(),q=r.flightQuality!;
 const t={mslVelocityMps:-.4,localVy:-1.48,altitudeFeet:25,routeSimTimeSec:768.987854,nativeSampleSequence:24669,onGround:1,groundSpeedKnots:153.9319,aglFeet:2,verticalSpeedFpm:-398,pitchDegrees:4.1,normalLoadG:1.1} as FlightTelemetry;
 recordLandingTransition(q,t,'Go-around','Unexpected ground contact during go-around; recovery conditions unverified.',null,true);
 expect(q.landingTransitionEvidence?.rejected).toMatchObject({mslVelocityMps:-.4,localVy:-1.48,clock:768.987854,ground:1,speedKt:153.9319,stage:'Go-around'});
 expect(qualifyRollout(r).failures).toContain('Controller rejected a measured flight update');
 expect(qualifyRollout(r).failures).toContain('Measured update rejected [Go-around]: Unexpected ground contact during go-around; recovery conditions unverified.');
});

it('LD-R21 independently rejects a second native reverse deployment after withdrawal',()=>{
 const r=fixture(),a=r.flightQuality!.landingRolloutEvidence!.samples;
 const i=a.findIndex(s=>s.stage==='Rollout'&&s.reverseDemand===.6);
 a[i+2].reverseDemand=0;a[i+2].reverseState=4;
 expect(qualifyRollout(r).failures).toContain('Native reverse demand reactivated after withdrawal');
});

it('LD-R19 and LD-R22 recompute resolved forward idle from native demand and raw throttle instead of trusting summary',()=>{
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-4';
 const a=r.flightQuality!.landingRolloutEvidence!.samples;
 expect(qualifyRollout(r).missing).toContain('Revised reverse lifecycle evidence unavailable');
 for(const s of a.filter(x=>x.stage==='Rollout')){
  s.throttleReadback=s.reverseDemand;s.forwardThrottleReadback=0;s.reversePhase=s.reverseDemand!>0?'deployed':'stowed';
 }
 expect(qualifyRollout(r).status).toBe('pass');
 const s=a.find(x=>x.stage==='Rollout'&&x.reverseDemand===.6)!;s.throttleReadback=.2;
 expect(qualifyRollout(r).failures).toContain('Resolved forward throttle contradicts native demand and raw throttle observation');
});


it('LD-R33 rejects contradictory global ground and independent wheel observations',()=>{
 const a=fixture();const air=a.flightQuality!.landingRolloutEvidence!.samples.find(s=>s.stage==='Flare')!;
 air.wheels={layout:{nose:0,left:1,right:2},nose:false,left:true,right:false};
 expect(qualifyRollout(a).failures).toContain('Global ground state contradicts independent wheel contact');
 const b=fixture();const contact=b.flightQuality!.landingRolloutEvidence!.samples.find(s=>s.stage==='Rollout')!;
 contact.wheels={layout:{nose:0,left:1,right:2},nose:false,left:false,right:false};
 expect(qualifyRollout(b).failures).toContain('Global ground state contradicts independent wheel contact');
});


it('LD-R30/34 records raw configuration and near-ground context without inventing absent sensor values',()=>{
 const q={warnings:[],phases:{}} as FlightQuality;
 const p={stage:'Flare',targetKt:150,targetPitch:4,targetVerticalFpm:-180,inputs:{pitch:.2,throttle:.1,brakes:0,spoiler:0}} as RouteProgress;
 const t={aglFeet:14,indicatedAirspeedKnots:152,grossWeightKg:72000,cgPercentMac:24,flapDeployRatio:.875,airDensity:1.18,angleOfAttackDegrees:5} as FlightTelemetry;
 recordLandingRollout(q,t,{...p,flareReferenceKt:145},null);recordLandingRollout(q,{...t,cgPercentMac:null,airDensity:NaN},p,null);
 const a=q.landingRolloutEvidence!.samples;
 expect(a[0].flareContext).toEqual({aglFt:14,iasKt:152,massKg:72000,cgMac:24,flapRatio:.875,density:1.18,aoaDeg:5,targetIasKt:150,referenceKt:145});
 expect(a[1].flareContext).toMatchObject({cgMac:null,density:null,referenceKt:null});
});


it('LD-R30/34 requires current revision raw flare context and does not accept missing configuration',()=>{
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-5';
 const missing=qualifyRollout(r);expect(missing.missing).toContain('Current flare configuration and native near-ground observations incomplete');
 for(const s of r.flightQuality!.landingRolloutEvidence!.samples){if(s.stage==='Flare')s.flareContext={aglFt:8,iasKt:145,massKg:70000,cgMac:24,flapRatio:.875,density:1.18,aoaDeg:5,targetIasKt:145};}
 expect(qualifyRollout(r).missing).not.toContain('Current flare configuration and native near-ground observations incomplete');
 r.flightQuality!.landingRolloutEvidence!.samples.find(s=>s.stage==='Flare')!.flareContext!.cgMac=null;
 expect(qualifyRollout(r).missing).toContain('Current flare configuration and native near-ground observations incomplete');
});


it('LD-R39/40 derives independent wheel impact brackets and rejects missing forces, nose recontact and pitch discontinuity',()=>{
 const {ld40Fixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40Fixture:()=>LandingRolloutEvidence};
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-6';r.flightQuality!.landingRolloutEvidence=ld40Fixture();
 expect(qualifyRollout(r).status).toBe('pass');
 expect(r.flightQuality!.wheelContactLoads).toMatchObject({left:{clock:10,forceN:200000},right:{clock:10.1,forceN:200000},nose:{clock:13,forceN:30000}});
 const a=r.flightQuality!.landingRolloutEvidence!.samples;
 const nose=a.find(s=>s.stage==='Rollout'&&s.wheels?.nose)!;
 nose.wheelForceN![0]=null;expect(qualifyRollout(r).missing).toContain('Independent wheel impact observation unavailable: nose');
 nose.wheelForceN![0]=30000;
 const i=a.indexOf(nose);a[i+1].wheels={...a[i+1].wheels!,nose:false};
 expect(qualifyRollout(r).failures).toContain('Recorded nose-wheel recontact after liftoff');
 a[i+1].wheels={...a[i+1].wheels!,nose:true};nose.pitchRequest=.8;
 expect(qualifyRollout(r).failures).toContain('Measured landing pitch authority discontinuity');
});


it('LD-R36/39 rejects absent raw geometry and independently captures observed post-contact peaks',()=>{
 const {ld40Fixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40Fixture:()=>LandingRolloutEvidence};
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-6';r.flightQuality!.landingRolloutEvidence=ld40Fixture();
 const a=r.flightQuality!.landingRolloutEvidence!.samples,i=a.findIndex(s=>s.stage==='Rollout'&&s.wheels?.nose);
 a[i+1].wheelForceN![0]=47000;
 expect(qualifyRollout(r).status).toBe('pass');
 expect(r.flightQuality!.wheelContactLoads?.nose).toMatchObject({forceN:30000,peakAbsForceN:47000,samples:4});
 a[i+1].wheelForceN![0]=null;expect(qualifyRollout(r).missing).toContain('Incomplete wheel impact sampling window: nose');
 a[i+1].wheelForceN![0]=47000;delete a[i+1].wheelObservation;
 expect(qualifyRollout(r).missing).toContain('Current landing raw wheel geometry unavailable');
});


it('LD-R41–45 independently rejects forged signed handles, unilateral deployment and renewed requests',()=>{
 const {ld45Fixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld45Fixture:()=>LandingRolloutEvidence};
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-7';r.flightQuality!.landingRolloutEvidence=ld45Fixture();
 expect(qualifyRollout(r).status).toBe('pass');
 const a=r.flightQuality!.landingRolloutEvidence!.samples;
 const i=a.findIndex(s=>s.reverseDemand===.6);
 a[i].reverseHandle=0;expect(qualifyRollout(r).failures).toContain('Signed reverse handle or bilateral deployment contradicts native lifecycle');
 a[i].reverseHandle=-.6;a[i].reverseRight=.2;expect(qualifyRollout(r).failures).toContain('Signed reverse handle or bilateral deployment contradicts native lifecycle');
 a[i].reverseRight=1;a[i].reverseHandle=null;expect(qualifyRollout(r).missing).toContain('Signed native reverse lifecycle observation unavailable');
 a[i].reverseHandle=-.6;a[i].throttleRequest=.3;expect(qualifyRollout(r).failures).toContain('Forward throttle requested during reverse lifecycle');
 a[i].throttleRequest=0;const last=a.find(s=>s.stage==='Rollout'&&s.clock>30)!;last.reverseRequest=.2;expect(qualifyRollout(r).failures).toContain('Server reverse request reactivated after withdrawal');
});


it('LD-R43/44/45 independently reviews paired raw thrust, source clocks and acknowledged demand',()=>{
 const {ld45DeepFixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld45DeepFixture:()=>LandingRolloutEvidence};
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-8';r.flightQuality!.landingRolloutEvidence=ld45DeepFixture();
 expect(qualifyRollout(r).status).toBe('pass');expect(r.flightQuality!.reverseThrustEvidence?.samples).toBeGreaterThan(100);
 const a=r.flightQuality!.landingRolloutEvidence!.samples,i=a.findIndex(s=>s.reverseDemand===.6);
 a[i].engineThrustN=[-10000,-7000];qualifyRollout(r);expect(r.flightQuality!.reverseThrustEvidence?.peakRelativeDifference).toBeCloseTo(.3);
 a[i].engineThrustN=[-10000,null];expect(qualifyRollout(r).missing).toContain('Independent bilateral engine thrust observations unavailable');
 a[i].engineThrustN=[-10000,0];expect(qualifyRollout(r).failures).toContain('Observed bilateral engine thrust response inconsistent');
 a[i].engineThrustN=[-10000,-10000];a[i].reverseSource!.ackRequest=.2;expect(qualifyRollout(r).failures).toContain('Native reverse demand contradicts acknowledged request');
 a[i].reverseSource!.ackRequest=.6;a[i].reverseSource!.sourceUs=a[i-1].reverseSource!.sourceUs;expect(qualifyRollout(r).failures).toContain('Native reverse source or attempt continuity contradicted');
 a[i].reverseSource!.sourceUs=(a[i-1].reverseSource!.sourceUs??0)+100000;
 a[i+2].reverseRequest=.4;a[i+3].reverseRequest=.6;expect(qualifyRollout(r).failures).toContain('Server reverse magnitude renewed after reduction');
});


it('LD-R30/39 deep reviewer requires a stable measured reference and contact-window coverage',()=>{
 const {ld40DeepFixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40DeepFixture:()=>LandingRolloutEvidence};
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-10';r.flightQuality!.landingRolloutEvidence=ld40DeepFixture();
 expect(qualifyRollout(r).status).toBe('pass');
 const a=r.flightQuality!.landingRolloutEvidence!.samples,i=a.findIndex(s=>s.stage==='Flare');
 a[i+1].flareContext!.referenceKt=160;expect(qualifyRollout(r).failures).toContain('Measured flare reference changed within attempt');
 a[i+1].flareContext!.referenceKt=null;expect(qualifyRollout(r).missing).toContain('Measured flare attempt reference unavailable');
 a[i+1].flareContext!.referenceKt=145;
 const j=a.findIndex(s=>s.stage==='Rollout'&&s.wheels?.nose);a.splice(j+2,1);
 expect(qualifyRollout(r).missing).toContain('Incomplete wheel impact sampling window: nose');
});

it('recomputes full landing native source continuity and never substitutes request success for observations',()=>{
 const {ld40DeepFixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40DeepFixture:()=>LandingRolloutEvidence};
 const r=fixture();r.flightQuality!.landingControlRevision='flare-response-10';
 const e=ld40DeepFixture();e.revision='ld12-2';r.flightQuality!.landingRolloutEvidence=e;
 expect(qualifyRollout(r).status).toBe('pass');
 const i=e.samples.findIndex(s=>s.stage==='Final approach')+2,s=e.samples[i],original={...s.reverseSource!};
 s.reverseSource!.sourceUs=null;
 expect(qualifyRollout(r).missing).toContain('Independent native capture identity unavailable');
 s.reverseSource={...original,sourceUs:e.samples[i-1].reverseSource!.sourceUs};
 expect(qualifyRollout(r).failures).toContain('Native landing observation source or acknowledgement continuity contradicted');
 s.reverseSource={...original,issuedMs:e.samples[i-1].reverseSource!.issuedMs!-1};
 expect(qualifyRollout(r).failures).toContain('Native landing observation source or acknowledgement continuity contradicted');
 s.reverseSource=original;
 expect(qualifyRollout(r).status).toBe('pass');
});

import {partitionLandingAttempts} from './landing-attempts';
it('separates the measured 510-second KDAY recovery gap without waiving within-attempt or native identity failures',()=>{
 const r=fixture(),base=r.flightQuality!.landingRolloutEvidence!.samples[0];
 const make=(clock:number,sequence:number,stage:string,attempt:number)=>({...base,clock,sequence,stage,attempt,ground:0,wheels:null,reverseDemand:0,reverseRequest:0,reverseLeft:0,reverseRight:0,reverseSource:{sourceUs:Math.round(clock*1e6),issuedMs:Math.round(clock*1000),attempt,ackAttempt:attempt,ackRequest:0}});
 const first=make(921.6,32449,'Flare',0),second=make(1432.4,50000,'Final approach',1);
 const samples=[make(921.5,32448,'Final approach',0),first,second,make(1432.5,50001,'Final approach',1)];
 const e={revision:'ld-r12-18-1',overflow:false,samples:[{clock:921.646973,sequence:32450,stage:'Go-around',decision:{outcome:'go-around'}}]} as import('@xplane/shared').LandingTransitionEvidence;
 const a=partitionLandingAttempts(samples,e,1);
 expect(a.segments.map(s=>s.length)).toEqual([2,2]);expect(a.failures).toEqual([]);expect(a.missing).toEqual([]);
 expect(partitionLandingAttempts(samples,undefined,1).failures).toContain('Landing attempt transition not independently observed');
 expect(partitionLandingAttempts(samples.map(({attempt,...s})=>s),e,1).segments.map(s=>s.length)).toEqual([2,2]);
 const bad=[...samples];bad[2]={...second,reverseSource:{...second.reverseSource,issuedMs:1}};
 expect(partitionLandingAttempts(bad,e,1).failures).toContain('Native identity regressed across landing observations');
 bad[2]={...second,reverseSource:{...second.reverseSource,attempt:3,ackAttempt:3}};
 expect(partitionLandingAttempts(bad,e,1).failures).toContain('Native reverse attempt identity regressed or skipped');
 expect(partitionLandingAttempts(samples.slice(0,2),e,1).missing).toContain('Subsequent landing attempt not yet recorded');
 const badContact=[{...samples[0],reverseDemand:.5},...samples.slice(1)];
 expect(partitionLandingAttempts(badContact,e,1).failures).toContain('Reverse active during abandoned airborne attempt');
});

it('does not let a forged attempt boundary conceal native epoch errors or malformed abandoned observations',()=>{
 const r=fixture(),base=r.flightQuality!.landingRolloutEvidence!.samples[0];
 const frame=(clock:number,sequence:number,stage:string,attempt:number)=>({...base,clock,sequence,stage,attempt,ground:0,wheels:null,reverseDemand:0,reverseRequest:0,reverseLeft:0,reverseRight:0,reverseSource:{sourceUs:clock*1000000,issuedMs:clock*1000,attempt,ackAttempt:attempt,ackRequest:0}});
 const samples=[frame(1,1,'Final approach',0),frame(1.1,2,'Flare',0),frame(20,100,'Final approach',1)];
 const boundary={clock:2,sequence:3,stage:'Go-around',decision:{outcome:'go-around',attempt:0}};
 const e={revision:'ld-r12-18-1',overflow:false,samples:[boundary]} as unknown as import('@xplane/shared').LandingTransitionEvidence;
 const changed=[samples[0],{...samples[1],reverseSource:{...samples[1].reverseSource,attempt:1,ackAttempt:1}},samples[2]];
 expect(partitionLandingAttempts(changed,e,1).failures).toContain('Native reverse epoch differs from recorded landing attempt');
 expect(partitionLandingAttempts(changed,e,1).failures).toContain('Native reverse attempt changed within landing attempt');
 const wrong={...e,samples:[{...e.samples[0],decision:{...e.samples[0].decision!,attempt:1}}]};
 expect(partitionLandingAttempts(samples,wrong,1).failures).toContain('Landing attempt transition not independently observed');
 expect(partitionLandingAttempts(samples,{...e,samples:[...e.samples,...e.samples]},2).failures).toContain('Recovery boundaries regressed or repeated');
 expect(partitionLandingAttempts([{...samples[0],stage:null as unknown as string},...samples.slice(1)],e,1).missing).toContain('Malformed landing observation');
});

it('clears stale recovery and ground-motion verdicts on reevaluation',()=>{
 const r=fixture(),q=r.flightQuality!,cached={status:'pass' as const,failures:[],missing:[],scope:'old'};
 q.recoveryFlightQualification=cached;q.groundMotionQualification=cached;q.landingAttemptAudit={attempts:[],goArounds:1};
 delete q.landingRolloutEvidence;
 expect(qualifyLandingReport(r).status).toBe('unverified');
 expect(q.recoveryFlightQualification).toBeUndefined();
 expect(q.groundMotionQualification).toBeUndefined();
 expect(q.landingAttemptAudit).toBeUndefined();
 expect(q.contactPredictionCalibration?.status).toBe('unavailable');
});


import {alignedLandingPitchReadbackRate} from './landing-rollout-evidence';
it('aligns the observed one-command lag without excusing unmatched feedback or excessive requests',()=>{
 const base=fixture().flightQuality!.landingRolloutEvidence!.samples.find(s=>s.stage==='Rollout')!;
 const mk=(clock:number,sequence:number,issuedMs:number,sourceUs:number,pitchRequest:number,pitchReadback:number)=>({...base,attempt:0,clock,sequence,active:1,hold:0,expected:32767,matched:32767,mismatch:0,pitchRequest,pitchReadback,reverseSource:{...base.reverseSource!,issuedMs,sourceUs}});
 const a=mk(771.237122,100,1797302629692,34597437255,.06953527523003061,.12);
 const b=mk(771.3255,101,1797302629755,34597525601,0,.069535);
 const c=mk(771.356018,102,1797302629820,34597556146,-.01831079999994927,0);
 expect(Math.abs(c.pitchReadback-b.pitchReadback)/(c.clock-b.clock)).toBeGreaterThan(2);
 expect(alignedLandingPitchReadbackRate(a,b,c)).toBeCloseTo(.06953527523003061/.088378,5);
 expect(alignedLandingPitchReadbackRate(undefined,b,c)).toBeNull();
 expect(alignedLandingPitchReadbackRate(a,b,{...c,pitchReadback:.4})).toBeNull();
 expect(alignedLandingPitchReadbackRate(a,b,{...c,matched:32765})).toBeNull();
 expect(alignedLandingPitchReadbackRate(a,b,{...c,attempt:1})).toBeNull();
 expect(alignedLandingPitchReadbackRate(a,b,{...c,reverseSource:{...c.reverseSource,issuedMs:b.reverseSource.issuedMs}})).toBeNull();
 expect(alignedLandingPitchReadbackRate({...a,pitchRequest:.5},{...b,pitchReadback:.5},c)).toBeGreaterThan(2);
});

it('cross-checks touchdown station and separates rapid initial drop from nose impact',()=>{
 const {ld40DeepFixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40DeepFixture:()=>LandingRolloutEvidence};
 const r=fixture(),q=r.flightQuality!,e=ld40DeepFixture();
 q.landingControlRevision='flare-response-18';q.landingRolloutEvidence=e;
 e.revision='ld12-2';
 const contact=e.samples.find(x=>x.ground===1)!,nose=e.samples.find(x=>x.wheels?.nose)!;
 r.touchdown={along:500,lateral:0,intervalMs:90,sinkFpm:-180};
 contact.runwayLengthM=2300;
 expect(qualifyRollout(r).status).toBe('pass');
 expect(q.landingPrecision?.inTargetBand).toBe(true);
 contact.runwayLengthM=2700;r.touchdown.along=900;
 expect(qualifyRollout(r).status).toBe('pass');
 expect(q.landingPrecision?.inTargetBand).toBe(false);
 contact.runwayLengthM=2701;r.touchdown.along=901;
 expect(qualifyRollout(r).failures).toContain('Main-wheel touchdown outside project touchdown zone');
 r.touchdown.along=500;
 expect(qualifyRollout(r).failures).toContain('Touchdown station contradicts runway distance');
 contact.runwayLengthM=2300;
 const drop=e.samples[e.samples.indexOf(contact)+4];
 drop.pitchRate=-3.84;drop.pitchDeg=2;
 const v=qualifyRollout(r);
 expect(v.failures).toContain('Main-to-nose pitch drop exceeds 3 deg/s');
 expect(v.failures).toContain('Initial main-wheel pitch tracking error exceeds 1.5 deg');
 expect(q.landingPrecision?.maxPitchDropHalfSec).toBe(2);
 drop.pitchRate=0;drop.pitchDeg=4;nose.pitchRate=-2.1;
 expect(qualifyRollout(r).failures).toContain('Nose-wheel contact pitch rate exceeds 2 deg/s');
 nose.pitchRate=0;delete contact.runwayLengthM;
 expect(qualifyRollout(r).status).toBe('unverified');
 expect(q.landingPrecision).toBeUndefined();
});

it('reviews native sink and longitudinal accuracy independently of the indicated sink and cached verdict',()=>{
 const {ld40DeepFixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40DeepFixture:()=>LandingRolloutEvidence};
 const r=fixture(),q=r.flightQuality!,e=ld40DeepFixture();
 q.landingControlRevision='flare-response-19';q.landingRolloutEvidence=e;e.revision='ld12-2';
 const index=e.samples.findIndex(x=>x.ground===1);
 const contact=e.samples[index],pre=e.samples[index-1];
 r.touchdown={along:740,lateral:0,intervalMs:90,sinkFpm:-180};
 contact.runwayLengthM=4006;contact.runwayRemainingM=3266;
 expect(qualifyRollout(r).failures).toContain('Main-wheel contact outside 350-600 m precision target');
 r.touchdown.along=500;contact.runwayRemainingM=3506;
 expect(qualifyRollout(r).status).toBe('pass');
 r.surfaceMode='runway-to-pilot';
 expect(qualifyRollout(r).missing).toContain('Pre-contact native vertical motion unavailable');
 pre.localVy=-2.31;pre.mslM=7;
 expect(qualifyRollout(r).failures).toContain('Native vertical velocity outside touchdown target');
 expect(q.landingPrecision?.verticalFpm).toBeCloseTo(-2.31/.00508);
 contact.pitchDeg=1.59;
 expect(qualifyRollout(r).failures).toContain('Main-wheel contact pitch below 2 deg project target');
});

it('rejects silent motion fallback and discards stale coverage even for an otherwise complete touchdown',()=>{
 const {ld40DeepFixture}=require('../../../../scripts/fixtures/ld12-landing.cjs') as {ld40DeepFixture:()=>LandingRolloutEvidence};
 const r=fixture(),q=r.flightQuality!,e=ld40DeepFixture();
 r.surfaceMode='runway-to-pilot';
 q.landingControlRevision='flare-response-20';q.landingRolloutEvidence=e;e.revision='ld12-2';
 const contact=e.samples.find(x=>x.ground===1)!;
 contact.runwayLengthM=4006;contact.runwayRemainingM=3506;
 r.touchdown={along:500,lateral:0,intervalMs:90,sinkFpm:-180};
 for(const x of e.samples)if(x.stage==='Final approach'&&x.clock!>8.8)x.stage='Flare';
 for(const x of e.samples)if(x.stage==='Flare'){
  x.localVy=-2.08;x.mslVelocityMps=-1;x.mslM=30-x.clock!;
  x.motionControl={controllerState:'active',requestSynchronized:true,verifiedVy:-1,
   limitedPitchCommand:x.pitchRequest!,verticalSource:'sdk',runwayRoomSec:9};
 }
 qualifyRollout(r);
 expect(q.motionCoverage?.activeFraction).toBeCloseTo(1);
 expect(q.landingPrecision?.verticalFpm).toBeCloseTo(-1/.00508);
 for(const x of e.samples)delete x.motionControl;
 expect(qualifyRollout(r).failures).toContain('Insufficient verified flare motion control');
 expect(q.motionCoverage?.activeFrames).toBe(0);
 delete q.landingRolloutEvidence;
 qualifyRollout(r);
 expect(q.motionCoverage).toBeUndefined();
});
