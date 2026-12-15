import {it,expect} from 'vitest';
import type {FlightEvidence,GroundMotionSample} from '@xplane/shared';
import {qualifyGroundMotion} from './ground-motion-evidence';
function report(){
 const samples:GroundMotionSample[]=[];let clock=0,sequence=0;
 const row=(stage:string):GroundMotionSample=>({clock:clock+=.1,sequence:++sequence,stage,ground:1,active:1,hold:0,checks:stage==='Parked'||stage==='Verifying parking brake'?13:9,
 speedKt:stage==='Parked'||stage==='Verifying parking brake'?0:3,pitch:0,roll:0,heading:90,pitchRate:0,rollRate:0,yawRate:0,normalG:1,lateralM:0,yawRequest:0,pitchRequest:0,rollRequest:0,throttleRequest:0,brakeRequest:1,reverseRequest:0,rudder:0,pitchReadback:0,rollReadback:0,throttleReadback:0,brakeLeft:1,brakeRight:1,reverseDemand:0,reverseStowed:1,reverseLeft:0,reverseRight:0,reverseHandle:0,wheels:{layout:{nose:0,left:1,right:2},nose:true,left:true,right:true},tow:0,moment:0});
 for(const stage of ['Pushback','Taxi out','Line up','Rollout','Taxi in','Docking','Verifying parking brake','Parked']){if(stage==='Rollout')clock+=3600;for(let i=0;i<10;i++){const s=row(stage);if(stage==='Docking')s.speedKt=3*(1-(i+1)/10);samples.push(s);}}
 return {completed:true,parking:true,surfaceMode:'gate-to-gate',flightQuality:{phases:{},warnings:[],landingControlRevision:'flare-response-9',groundMotionEvidence:{revision:'ld-r46-50-1',samples,overflow:false}}} as FlightEvidence;
}
it('requires independent continuous outbound, inbound, and parking evidence for Gate-to-Gate',()=>{
 const r=report();expect(qualifyGroundMotion(r).status).toBe('pass');
 const a=r.flightQuality!.groundMotionEvidence!.samples;
 a.splice(0,10);expect(qualifyGroundMotion(r).missing).toContain('Pushback: independent ground motion coverage insufficient');
});
it('rejects measured body jitter, conflicting commands, and unverified support rather than accepting a cached verdict',()=>{
 const r=report(),a=r.flightQuality!.groundMotionEvidence!.samples;
 const i=a.findIndex(s=>s.stage==='Taxi in');
 a[i+2].pitchRate=7;a[i+2].throttleRequest=.3;a[i+2].wheels!.nose=false;
 const verdict=qualifyGroundMotion(r);
 expect(verdict.failures).toEqual(expect.arrayContaining(['Taxi in: excessive measured ground body rate','Conflicting surface throttle and brake requests','Surface power requested before measured brake release','Ground surface wheel support lost']));
 a[i+3].normalG=2.1;expect(qualifyGroundMotion(r).failures).toContain('Taxi in: excessive measured ground jerk');
 a[i+4].yawRate=null;expect(qualifyGroundMotion(r).missing).toContain('Raw ground motion and control readbacks unavailable');
});
it('does not treat a missing in-segment frame interval or parking creep as successful ground motion',()=>{
 const r=report(),a=r.flightQuality!.groundMotionEvidence!.samples;
 a[4].clock=a[3].clock;expect(qualifyGroundMotion(r).missing).toContain('Ground motion observation continuity break');
 a.at(-1)!.speedKt=3;expect(qualifyGroundMotion(r).failures).toContain('Movement or released brakes after parking');
});

it('requires current ground capture and acknowledgement identity even across the airborne gap',()=>{
 const r=report(),e=r.flightQuality!.groundMotionEvidence!;e.revision='ground-motion-2';
 for(const s of e.samples){s.sourceUs=Math.round(s.clock!*1e6);s.issuedMs=Math.round(s.clock!*1000);}
 expect(qualifyGroundMotion(r).status).toBe('pass');
 const a=e.samples,i=a.findIndex(s=>s.stage==='Rollout');
 a[i].sourceUs=a[i-1].sourceUs;expect(qualifyGroundMotion(r).failures).toContain('Native ground capture or acknowledgement continuity contradicted');
 a[i].sourceUs=Math.round(a[i].clock!*1e6);a[i].issuedMs=null;expect(qualifyGroundMotion(r).missing).toContain('Independent ground capture identity unavailable');
 a[i].issuedMs=Math.round(a[i].clock!*1000);a[i+1].issuedMs=0;expect(qualifyGroundMotion(r).failures).toContain('Native ground capture or acknowledgement continuity contradicted');
});

it('requires continuous runway exit steering and stationary handover hold, without gate or tug phases',()=>{
 const r=report();r.surfaceMode='runway-to-exit';const e=r.flightQuality!.groundMotionEvidence!;e.revision='ground-motion-2';
 e.samples=e.samples.filter(s=>!['Pushback','Taxi out','Line up'].includes(s.stage));
 for(const s of e.samples){s.stage=s.stage==='Taxi in'||s.stage==='Docking'?'Runway exit':s.stage==='Verifying parking brake'?'Exit hold':s.stage==='Parked'?'Runway vacated':s.stage;s.sourceUs=Math.round(s.clock!*1e6);s.issuedMs=Math.round(s.clock!*1000);}
 expect(qualifyGroundMotion(r).status).toBe('pass');
 const a=e.samples.find(s=>s.stage==='Runway exit')!;a.yawRate=21;expect(qualifyGroundMotion(r).failures).toContain('Runway exit: excessive measured ground body rate');
 a.yawRate=0;e.samples.at(-1)!.checks=9;expect(qualifyGroundMotion(r).missing).toContain('Continuous ground parking hold unavailable');
});
