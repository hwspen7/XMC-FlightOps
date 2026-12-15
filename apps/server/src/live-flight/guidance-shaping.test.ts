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

import {newFlareResponse,measuredFlare,contactPitchCommand} from './guidance-shaping';
import {gearObservation} from './gear-evidence';
describe('LD-R field-observation regressions',()=>{
 it('preserves pitch and energy support through the recorded secondary sink transient',()=>{
  const s=newFlareResponse();
  const rows=[[85.744,-929.215,-929.215,.787,-.065,.994,162.899],[69.563,-940.1,-662.06,1.246,1.282,1.016,162.938],[53.665,-922.405,-453.803,3.289,2.603,1.114,162.539],[41.585,-791.13,-331.479,5.223,1.111,1.171,161.363],[34.787,-533.091,-276.285,5.55,-.144,1.112,160.094],[32.338,-284.323,-258.813,5.189,-.732,1.044,159.107],[30.414,-149.038,-245.975,3.971,-1.628,.959,158.148],[26.78,-156.723,-223.879,2.33,-1.394,.881,157.198],[20.511,-311.705,-192.361,1.511,-.154,.876,156.232],[10.856,-530.161,-160.168,2.097,1.246,.954,155.119],[1.727,-656.04,-147.955,3.274,1.259,1.063,154.077]];
  const outputs=rows.map(([h,sink,target,pitch,rate,g,ias],i)=>{
    let out!:ReturnType<typeof measuredFlare>;
    for(let j=0;j<(i?10:1);j++)out=measuredFlare(s,{dt:.1,height:h*.3048,start:85.744*.3048,sink:sink*.3048/60,target:target*.3048/60,pitch,rate,g,ias,reference:155,power:.252,command:.274});
    return out;
  });
  expect(outputs[7].pitch).toBeGreaterThan(4);expect(outputs[7].power).toBeGreaterThan(0);
  expect(outputs[9].command).toBeGreaterThan(.4);
  expect(outputs.every(x=>x.pitch<=8&&x.command<=.8&&x.power<=.55)).toBe(true);
 });
 it('preserves pitch input after contact and damps observed rapid nose-down rate',()=>{
  expect(contactPitchCommand(3.3,3.3,-.58,.741,.05,false)).toBeGreaterThan(.7);
  expect(contactPitchCommand(3.3,2,-7.77,.741,.4,false)).toBe(.8);
  expect(contactPitchCommand(0,0,0,.741,4,true)).toBe(0);
 });
 it('uses independent attachment coordinates when tire coordinates are all zero; rejects conflicts and missing contact',()=>{
  const t:Record<string,number>={};
  for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.347472:i<3?.56388:0,['wheelX'+i]:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i===0?0:i<3?1:0});
  expect(gearObservation(t as import('@xplane/shared').FlightTelemetry)).toMatchObject({source:'attachment',contact:{nose:false,left:true,right:true}});
  t.wheelX1=3;t.wheelX2=-3;expect(gearObservation(t as import('@xplane/shared').FlightTelemetry).reason).toBe('geometry-conflict');
  t.wheelX1=0;t.wheelX2=0;delete t.wheelGround2;expect(gearObservation(t as import('@xplane/shared').FlightTelemetry).contact).toBeNull();
 });
});


import {flareContactWindow,flareTimeExceeded} from './guidance-shaping';
describe('LD-R12–16 field-observed flare window and residual response',()=>{
 it('uses a bounded measured contact prediction instead of a timer-only decision',()=>{
  const w=flareContactWindow({height:5.357709*.3048,sink:-397.8728*.3048/60,speed:154.6858/1.94384449,along:500,length:3500});
  expect(w.status).toBe('within-window');expect(w.seconds).toBeLessThan(1);expect(flareTimeExceeded(12.01,w)).toBe(false);
  const float=flareContactWindow({height:12*.3048,sink:-90*.3048/60,speed:79,along:500,length:3500});
  expect(flareTimeExceeded(12.01,float)).toBe(true);
  const late=flareContactWindow({height:5,sink:-1,speed:79,along:1500,length:3500});
  expect(late.status).toBe('outside-window');expect(flareTimeExceeded(12.01,late)).toBe(true);
  expect(flareContactWindow({height:1,sink:NaN,speed:79,along:500,length:3500}).status).toBe('unverified');
 });
 it('accumulates bounded late sink-deficit correction and unwinds after arrest',()=>{
  const s=newFlareResponse(),sample={dt:.05,height:5.357709*.3048,start:85.116*.3048,sink:-397.8728*.3048/60,target:-150.7363*.3048/60,pitch:4.060939,rate:-.1429878,g:1.011678,ias:153.654,reference:158,power:.252,command:.403};
  measuredFlare(s,{...sample,height:sample.start,sink:-929.652*.3048/60,target:-929.652*.3048/60,pitch:.784,rate:-.065,g:.994,ias:162.905,command:.275});
  const a=measuredFlare(s,sample);
  for(let i=0;i<60;i++)measuredFlare(s,sample);
  expect(s.sinkBias).toBeGreaterThan(0);expect(s.sinkBias).toBeLessThanOrEqual(.12);expect(s.command).toBeGreaterThanOrEqual(a.command);expect(s.command).toBeLessThanOrEqual(.8);
  const held=s.sinkBias;s.command=.8;measuredFlare(s,sample);expect(s.sinkBias).toBe(held);
  for(let i=0;i<40;i++)measuredFlare(s,{...sample,sink:-.5});
  expect(s.sinkBias).toBe(0);
 });
});


import {forwardThrottleObservation,coordinatedRollout,newRolloutState} from './guidance-shaping';
describe('LD-R19–29 simulator field regression 1797225158921',()=>{
 const base={ground:true,main:true,nose:true,speed:78,remaining:3000,dt:.06,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseDemand:0,reverseLeft:0,reverseRight:0,brakesVerified:false,spoilerVerified:true,normal:true};
 it('distinguishes the magnitude alias observed in the field from true forward power',()=>{
  for(const v of [.0197,.0595,.037,.0443,.0209,.0617,.0218,.0664])expect(forwardThrottleObservation(v,1,v)).toBe(0);
  expect(forwardThrottleObservation(.0595,0,0)).toBe(.0595);
  expect(forwardThrottleObservation(.5,1,.0595)).toBeNull();
  expect(forwardThrottleObservation(.0595,1,null)).toBeNull();
  expect(forwardThrottleObservation(.0595,5,.0595)).toBeNull();
 });
 it('maintains one reverse cycle against a delayed magnitude readback and verifies deployment',()=>{
  const s=newRolloutState();let reverse=0,door=0,speed=78,withdrawals=0,starts=0,prior=0,fullyDeployed=false;
  for(let i=0;i<750;i++){
   const state=reverse>0?(door>=.9?2:1):door>.02?4:0;
   const out=coordinatedRollout(s,{...base,speed,forward:reverse,reverseDemand:reverse,reverseState:state,reverseStowed:door<=.02,reverseLeft:door,reverseRight:door});
   reverse=out.reverse;if(reverse>0&&prior===0)starts++;if(reverse===0&&prior>0)withdrawals++;prior=reverse;
   fullyDeployed ||= out.reversePhase==='deployed';
   door=Math.max(0,Math.min(1,door+base.dt*(reverse>0?1:-1)));
   speed=Math.max(0,speed-.15);
   if(speed<10&&door<=.02&&reverse===0)break;
  }
  expect(fullyDeployed).toBe(true);expect(starts).toBe(1);expect(withdrawals).toBe(1);expect(s.reversePhase).toBe('stowed');
 });
 it('latches off on lost main contact, mismatched magnitude or blocked native state',()=>{
  for(const bad of [{main:false},{forward:.8,reverseDemand:.1,reverseState:1},{reverseState:5},{reverseState:3}]){
   const s=newRolloutState();for(let i=0;i<10;i++)coordinatedRollout(s,base);
   expect(s.reverse).toBeGreaterThan(0);
   expect(coordinatedRollout(s,{...base,...bad}).reverse).toBe(0);
   for(let i=0;i<30;i++)expect(coordinatedRollout(s,base).reverse).toBe(0);
  }
 });
 it('retains full emergency brake authority while shaping the normal initial nose-down transient',()=>{
  const gentle=newRolloutState(),urgent=newRolloutState();
  for(let i=0;i<8;i++){
   const a=coordinatedRollout(gentle,{...base,nose:false,spoilerVerified:false,speed:78-i*.12,remaining:3300});
   const b=coordinatedRollout(urgent,{...base,nose:false,spoilerVerified:false,speed:78-i*.12,remaining:250});
   expect(a.brake).toBeLessThanOrEqual(.25);expect(b.brake).toBe(1);
  }
  expect(gentle.spoiler).toBeLessThan(urgent.spoiler);
 });
 it('keeps measured sink-deficit correction bounded through representative field inputs',()=>{
  const s=newFlareResponse();
  const rows=[[84.85875,-929.6117,-929.6117,.785285,-.064605,.994344,162.8963,.251613,.283216],[51.96312,-905.7136,-440.854993,4.09915,2.769432,1.153737,162.3587,.251613,.59113],[37.22099,-367.9571,-298.081784,5.834318,-.975574,1.098477,160.0805,.200661,.411652],[36.57272,-38.88021,-292.886919,3.69406,-.380341,.94293,159.331,.197166,.422024],[31.12094,-179.3242,-252.810832,3.660475,-.057558,.9643,157.4749,.167775,.416406],[21.45094,-330.924,-197.60576,3.66251,.339043,.976,155.4928,.115643,.588852],[7.600211,-410.8947,-153.910434,4.557934,.315514,1.028708,153.3235,.185725,.717337],[1.793109,-381.8224,-147.986946,4.602846,-.276829,1.045055,152.5041,.182042,.72825]];
  // Representative raw samples held for 2 s in this bounded-response test; not a counterfactual flight simulation.
  for(const [h,sink,target,pitch,rate,g,ias,power,command] of rows){
   for(let i=0;i<20;i++){
    const o=measuredFlare(s,{dt:.1,height:h*.3048,start:84.85875*.3048,sink:sink*.3048/60,target:target*.3048/60,pitch,rate,g,ias,reference:155,power,command});
    expect(o.pitch).toBeLessThanOrEqual(8);expect(o.command).toBeLessThanOrEqual(.8);expect(o.power).toBeLessThanOrEqual(.55);
   }
  }
  expect(s.power).toBeGreaterThan(0);expect(s.command).toBeGreaterThan(0);
 });
});


describe('LD-R30–35 measured flare continuity audit',()=>{
 const base={dt:.05,height:20,start:25,sink:-3,target:-2,pitch:3,rate:.2,g:1.05,ias:151,reference:150,power:.25,command:.3};
 it('does not consume a zero-duration observation or corrupt the next derivative',()=>{
  const a=newFlareResponse(),b=newFlareResponse();
  measuredFlare(a,base);measuredFlare(b,base);
  const prior={...a};
  measuredFlare(a,{...base,dt:0,sink:-5,target:-.75,pitch:5,g:1.3});
  expect(a).toEqual(prior);
  const next={...base,sink:-2.9};
  expect(measuredFlare(a,next)).toEqual(measuredFlare(b,next));expect(a).toEqual(b);
 });
 it('rejects nonfinite load feedback without changing initialized state',()=>{
  const s=newFlareResponse();measuredFlare(s,base);const prior={...s};
  for(const g of [NaN,Infinity,-Infinity])expect(()=>measuredFlare(s,{...base,g})).toThrow('Invalid measured simulator flare feedback');
  expect(s).toEqual(prior);
 });
});


describe('LD-R30–35 bounded simulator input coverage',()=>{
 it('does not renew the three-second flare watchdog grace',()=>{
  const w=flareContactWindow({height:1,sink:-1,speed:75,along:400,length:3500});
  expect(w.status).toBe('within-window');expect(flareTimeExceeded(13,w)).toBe(false);
  expect(flareTimeExceeded(14.5,w)).toBe(true);expect(flareTimeExceeded(15.01,w)).toBe(true);
  expect(flareTimeExceeded(-1,w)).toBe(true);expect(flareTimeExceeded(NaN,w)).toBe(true);
 });
 it('maintains finite bounded measured response across input and control-period cases',()=>{
  // This is an input coverage matrix, not a physical aircraft response model.
  for(const dt of [.025,.05,.1,.2])for(const reference of [127,143,158])for(const entrySink of [-2,-4,-6]){
   const s=newFlareResponse();
   const entry=adaptiveFlareEntry(entrySink,reference/1.94384449,20)!;
   for(let i=0;i<100;i++){
    const height=entry.height*(1-i/100),target=adaptiveFlareSink(height,entry.height,entrySink);
    const out=measuredFlare(s,{dt,height,start:entry.height,sink:target+(i<50?.8:-.8),target,pitch:3,rate:.2,g:i<50?1.12:.9,ias:reference+2,reference,power:.25,command:.3});
    expect(Object.values(out).every(Number.isFinite)).toBe(true);
    expect(out.pitch).toBeLessThanOrEqual(8);expect(out.command).toBeGreaterThanOrEqual(-.45);expect(out.command).toBeLessThanOrEqual(.8);
    expect(out.power).toBeGreaterThanOrEqual(0);expect(out.power).toBeLessThanOrEqual(.55);
    expect(out.sinkBias).toBeGreaterThanOrEqual(0);expect(out.sinkBias).toBeLessThanOrEqual(.12);
   }
  }
 });
});


import {flareAttemptReference} from './guidance-shaping';
describe('LD-R30/34 simulator configuration and measured ground response',()=>{
 const base={dt:.05,height:5,start:25,sink:-2,target:-1,pitch:3,rate:.2,g:1,ias:150,reference:150,power:.25,command:.3};
 it('captures a mass-scheduled reference once per attempt and rejects invalid initialization',()=>{
  for(const ref of [127,143,158]){
   const captured=flareAttemptReference(ref);
   for(const next of [127,143,158,NaN])expect(flareAttemptReference(next,captured)).toBe(ref);
  }
  expect(()=>flareAttemptReference(NaN)).toThrow();expect(()=>flareAttemptReference(0)).toThrow();
 });
 it('uses native load feedback without an additional height-based lift model',()=>{
  const a=newFlareResponse(),b=newFlareResponse();
  for(let i=0;i<40;i++){
   measuredFlare(a,{...base,g:.8});measuredFlare(b,{...base,g:1.2});
  }
  expect(a.pitch).toBeGreaterThanOrEqual(b.pitch);
  const before={...a};
  for(const bad of [{height:-1},{ias:-1},{reference:0},{power:2},{command:2}])expect(()=>measuredFlare(a,{...base,...bad})).toThrow();
  expect(a).toEqual(before);
 });
});


it('LD-R37 does not reopen a previously used reverse cycle after a transient airborne interval',()=>{
 const s=newRolloutState(),t={ground:true,main:true,nose:true,speed:72,remaining:3000,dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseDemand:0,reverseLeft:0,reverseRight:0,brakesVerified:false,spoilerVerified:true,normal:true};
 for(let i=0;i<10;i++)coordinatedRollout(s,t);
 expect(s.reverse).toBeGreaterThan(0);
 expect(coordinatedRollout(s,{...t,ground:false,main:false,nose:false})).toMatchObject({reverse:0,brake:0,spoiler:0,stopped:false});
 for(let i=0;i<30;i++)expect(coordinatedRollout(s,t).reverse).toBe(0);
 expect(s.reversePhase).toBe('blocked');
});


import {nativeReverseFeedbackValid} from './guidance-shaping';
describe('LD-R41–45 strict native reverse lifecycle',()=>{
 const base={ground:true,main:true,nose:true,speed:70,remaining:3000,dt:.05,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseDemand:0,reverseLeft:0,reverseRight:0,reverseHandle:0,strictReverse:true,brakesVerified:false,spoilerVerified:true,normal:true};
 it('requires signed handle evidence and independent bilateral deployment',()=>{
  const v={state:2,demand:.5,handle:-.5,left:1,right:1,stowed:false};
  expect(nativeReverseFeedbackValid(v)).toBe(true);expect(forwardThrottleObservation(.5,2,.5,-.5)).toBe(0);expect(forwardThrottleObservation(0,2,.5,-.5)).toBe(0);
  for(const bad of [{handle:null},{handle:0},{right:.3},{stowed:true},{demand:0},{left:NaN}])expect(nativeReverseFeedbackValid({...v,...bad})).toBe(false);
  expect(forwardThrottleObservation(.5,2,.5,0)).toBeNull();
 });
 it('withdraws on contradictory or missing feedback and never starts again in a long rollout',()=>{
  for(const bad of [{reverseHandle:null},{reverseReady:false},{reverseRight:.4},{reverseState:0},{reverseDemand:0}]){
   const s=newRolloutState();for(let i=0;i<10;i++)coordinatedRollout(s,base);
   const live={...base,reverseStowed:false,reverseState:2,reverseDemand:s.reverse,reverseHandle:-s.reverse,forward:s.reverse,reverseLeft:1,reverseRight:1};
   expect(coordinatedRollout(s,live).reversePhase).toBe('deployed');
   expect(coordinatedRollout(s,{...live,...bad}).reverse).toBe(0);
   // Feed a consistent measured deceleration followed by independently
   // verified stationary braking; keep the existing weak-brake guard enabled.
   for(let i=0;i<2400;i++)expect(coordinatedRollout(s,{...base,speed:Math.max(0,70-i*.1),brakesVerified:true}).reverse).toBe(0);
   expect(coordinatedRollout(s,{...base,speed:70}).reverse).toBe(0);
  }
 });
 it('never credits a single side or renews the deployment timeout',()=>{
  const s=newRolloutState();for(let i=0;i<10;i++)coordinatedRollout(s,base);
  for(let i=0;i<100;i++){
   const rev=s.reverse;
   const out=coordinatedRollout(s,rev>0?{...base,reverseState:1,reverseDemand:rev,reverseHandle:-rev,forward:rev,reverseStowed:false,reverseLeft:1,reverseRight:0}:base);
   expect(out.reversePhase).not.toBe('deployed');
  }
  expect(s.reverse).toBe(0);expect(s.reverseBlocked).toBe(true);
 });
});


it('LD-R42-A rejects unresolved stow within a bounded measured interval',()=>{
 const base={ground:true,main:true,nose:true,speed:70,remaining:3000,dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseDemand:0,reverseLeft:0,reverseRight:0,reverseHandle:0,strictReverse:true,brakesVerified:true,spoilerVerified:true,normal:true};
 const s=newRolloutState();for(let i=0;i<10;i++)coordinatedRollout(s,{...base,speed:70-i*.2});
 const v=s.reverse;coordinatedRollout(s,{...base,speed:68,reverseState:2,reverseDemand:v,reverseHandle:-v,forward:v,reverseStowed:false,reverseLeft:1,reverseRight:1});
 expect(()=>{for(let i=0;i<45;i++)coordinatedRollout(s,{...base,speed:67.8-i*.2,reverseReady:false,reverseStowed:false,reverseLeft:1,reverseRight:1,reverseState:4});}).toThrow('Simulator reverse stow observation timed out');
 expect(s.reverse).toBe(0);
});

it('LD-R45-A shapes one magnitude ramp under nonuniform frame periods and fluctuating speed',()=>{
 const base={ground:true,main:true,nose:true,speed:70,remaining:3000,dt:.05,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseDemand:0,reverseLeft:0,reverseRight:0,reverseHandle:0,strictReverse:true,brakesVerified:true,spoilerVerified:true,normal:true};
 const s=newRolloutState();let reduced=false,prior=0,elapsed=0;
 for(let i=0;i<1800;i++){
  const dt=[.025,.05,.1,.2][i%4];elapsed+=dt;
  const speed=Math.max(0,70-2*elapsed+Math.sin(i)*.4),v=s.reverse;
  const t=v>0?{...base,reverseState:2,reverseDemand:v,reverseHandle:-v,forward:v,reverseStowed:false,reverseLeft:1,reverseRight:1}:base;
  const out=coordinatedRollout(s,{...t,dt,speed});
  if(out.reverse<prior-1e-8)reduced=true;
  if(reduced)expect(out.reverse).toBeLessThanOrEqual(prior+1e-8);
  prior=out.reverse;
 }
 expect(reduced).toBe(true);expect(s.reverse).toBe(0);
});


it('LD-R30/35 zero-time initialization cannot consume a different entry reference or derivative baseline',()=>{
 const base={dt:.05,height:20,start:25,sink:-3,target:-2,pitch:3,rate:.2,g:1.05,ias:151,reference:150,power:.25,command:.3};
 const a=newFlareResponse(),b=newFlareResponse();const before={...a};
 for(let i=0;i<1000;i++)measuredFlare(a,{...base,dt:0,sink:-6,pitch:6,power:.5,command:.7});
 expect(a).toEqual(before);expect(measuredFlare(a,base)).toEqual(measuredFlare(b,base));expect(a).toEqual(b);
 for(const elapsed of [-1,NaN])expect(()=>contactPitchCommand(3,3,0,.2,elapsed,false)).toThrow();
});

it('limits residual nose-up demand after independently observed nose contact',()=>{
 expect(contactPitchCommand(4.65,-.07,-4.79,.72,1.3,true)).toBeLessThanOrEqual(.45);
 expect(contactPitchCommand(3.85,-.39,2.16,.72,1.87,true,true)).toBeLessThanOrEqual(0);
 expect(contactPitchCommand(0,-.3,-2,.72,2,true,true)).toBeGreaterThan(0);
});

// Reduced field observations from the actual VHHH–ZGGG run. This is an
// input replay, not a counterfactual simulator trajectory or a landing pass.
it('anticipates secondary sink and IAS decay with bounded actuator requests',()=>{
 const s=newFlareResponse();
 const rows=[[87.05,-938.2,1.5,162.9126],[69.05,-949.9,2.35,162.951],[53.17,-893.2,5.06,162.2862],[43.41,-640.3,6.71,160.945],[40.42,-304.7,6.32,160.1512],[40.26,-80,5.24,159.7206],[39.79,-28.9,4.52,159.1211],[37.27,-99.3,4.47,158.1536],[33.19,-189.6,4.44,157.0771],[27.6,-271.3,4.26,156.0612],[20.39,-352.6,4.44,155.0572],[12.36,-411.2,5.01,153.8853],[4.74,-412.7,5.43,152.7431]];
 let last=0;
 for(const [h,vs,pitch,ias] of rows){for(let j=0;j<10;j++){
  const out=measuredFlare(s,{dt:.1,height:h*.3048,start:87.05*.3048,sink:vs*.3048/60,target:adaptiveFlareSink(h,87.05,-938.2*.3048/60),pitch,rate:0,g:1,ias,reference:158,power:.254,command:.273});
  expect(out.command).toBeGreaterThanOrEqual(-.45);expect(out.command).toBeLessThanOrEqual(.8);expect(out.power).toBeLessThanOrEqual(.55);last=out.power;
 }}
 expect(s.iasRate).toBeLessThan(0);expect(last).toBeGreaterThan(.15);
});

// A bounce invalidates the previous measured stopping trajectory and dwell;
// only the one-cycle reverse lock survives. Recontact cannot inherit a stop.
it('clears optional rollout integrators and requires a new bracket after rebound',()=>{
 const s=newRolloutState(),base={ground:true,main:true,nose:true,noseStable:true,speed:70,remaining:3000,dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseDemand:0,reverseLeft:0,reverseRight:0,reverseHandle:0,strictReverse:true,brakesVerified:true,spoilerVerified:true,normal:true};
 Object.assign(s,{speed:70,reverseTarget:.3,reverseStowSeconds:2,decelVariation:.2,measuredSeconds:5,stopLatched:true,heldPrevious:true,reversePhase:'deployed',stopSeconds:1.9});
 const bounce=coordinatedRollout(s,{...base,ground:false,main:false,nose:false,noseStable:false});
 expect(bounce).toMatchObject({stopMarginM:null,reverse:0,brake:0,spoiler:0,stopped:false,reversePhase:'blocked'});
 for(const key of ['speed','reverseTarget','reverseStowSeconds','decelVariation','measuredSeconds','stopLatched','heldPrevious'] as const)expect(s[key]).toBeUndefined();
 expect(coordinatedRollout(s,{...base,speed:69}).stopMarginM).toBeNull();
 for(let i=0;i<20;i++)expect(coordinatedRollout(s,{...base,speed:0}).stopped).toBe(false);
 expect(coordinatedRollout(s,{...base,speed:0}).stopped).toBe(true);
});

it('moderates early derotation on a long runway without losing emergency braking authority',()=>{
 const s=newRolloutState(),e=newRolloutState(),base={ground:true,main:true,nose:false,noseStable:false,pitchRate:-4,speed:78,remaining:3100,dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,brakesVerified:true,spoilerVerified:false,normal:true};
 for(let i=0;i<12;i++){const a=coordinatedRollout(s,{...base,speed:78-i*.2});expect(a.brake).toBeLessThanOrEqual(.10+1e-9);expect(a.spoiler).toBeLessThanOrEqual(.18+1e-9);expect(a.reverse).toBe(0);const b=coordinatedRollout(e,{...base,remaining:200});expect(b.brake).toBe(1);}
});

it('retains bounded energy in the latest measured secondary-sink sequence before touchdown',()=>{
 const s=newFlareResponse(),rows=[[84.7,-930,-930,.78,162.9],[65,-942,-607,1.78,162.9],[47.3,-865,-391,4.89,162],[38,-558,-305,6.29,160.5],[36.9,-190,-296,5.56,159.7],[37.6,2,-301,4.25,159.1],[36.3,-20,-292,3.72,158.2],[34,-131,-273,3.73,157.1],[29.7,-242,-244,3.61,155.9],[22.2,-341,-201,3.77,154.8],[13.6,-411,-168,4.42,153.5],[5.7,-404,-151,4.92,152.5]];
 const out=rows.map(([h,vs,target,pitch,ias])=>{
  let q!:ReturnType<typeof measuredFlare>;for(let i=0;i<12;i++)q=measuredFlare(s,{dt:.1,height:h*.3048,start:84.7*.3048,sink:vs*.3048/60,target:target*.3048/60,pitch,rate:0,g:1,ias,reference:158,power:.252,command:.283});
  return q;
 });
 expect(out[8].power).toBeGreaterThan(.20);expect(out.every(x=>x.power>=0&&x.power<=.55&&x.command<=.8&&x.command>=-.45)).toBe(true);
});

import {normalContactPitch,normalDerotationTarget} from './guidance-shaping';
it('replays the latest Shenzhen Zhuhai early-contact speed and margin transient without false full braking',()=>{
 const s=newRolloutState(),short=newRolloutState();
 const rows=[[0,153.811,2883.971,-1.204,4.186],[.281,153.55,2861.734,-2.589,3.637],[.596,153.15,2836.760,-3.189,2.698],[.916,152.65,2811.488,-3.085,1.682],[1.209,152.05,2788.508,-3.148,.779],[1.526,151.35,2763.812,-4.049,-.314]];
 let prev=0,seenNegative=false;
 for(const [clock,kt,remaining,rate,pitch] of rows){
  const duration=Math.max(.05,clock-prev),n=Math.ceil(duration/.05);
  for(let i=0;i<n;i++){
   const t={ground:true,main:true,nose:false,noseStable:false,pitchRate:rate,speed:kt/1.94384449,remaining,dt:duration/n,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,brakesVerified:true,spoilerVerified:false,normal:true,manualHandover:true};
   const a=coordinatedRollout(s,t);seenNegative ||= a.stopMarginM!==null&&a.stopMarginM<0;
   expect(a.brake).toBeLessThanOrEqual(.10+1e-9);expect(a.spoiler).toBeLessThanOrEqual(.12+1e-9);expect(a.reverse).toBe(0);
   expect(coordinatedRollout(short,{...t,remaining:250}).brake).toBe(1);
   expect(normalContactPitch(normalDerotationTarget(4.186,clock,false),pitch,rate,.658,clock,false,false)).toBeLessThanOrEqual(.95);
  }
  prev=clock;
 }
 expect(seenNegative).toBe(true);
 expect(normalContactPitch(4,1,-3,.658,1,false,false)).toBeGreaterThan(.8);
 expect(normalDerotationTarget(4.186,.55,false)).toBe(4.186);
 expect(normalContactPitch(0,-1.8,2,.658,2,true,true)).toBeLessThan(0);
});
it('retains bounded additional flare support only for the measured late sink and underspeed',()=>{
 const base={dt:.1,height:8,start:25.87,sink:-2.05,target:-.85,pitch:4.1,rate:.5,g:1,ias:155,reference:158,power:.252,command:.55};
 const a=newFlareResponse(),b=newFlareResponse();let x!:ReturnType<typeof measuredFlare>,y!:ReturnType<typeof measuredFlare>;
 for(let i=0;i<20;i++){x=measuredFlare(a,{...base,ias:155-i*.1,normalLanding:true});y=measuredFlare(b,{...base,ias:155-i*.1});}
 expect(x.power).toBeGreaterThanOrEqual(y.power);expect(x.power).toBeLessThanOrEqual(.32);expect(x.command).toBeLessThanOrEqual(.8);
});

import {normalFlareTimeExceeded,recoveryPitchDemand} from './guidance-shaping';
it('replays measured ZGSZ-ZGSD flare deadline boundary with nonrenewable low-height grace',()=>{
 const w=flareContactWindow({height:2.1450869976,sink:-1.496015804,speed:80.30266865638002,along:1045.6269006120758,length:4006.3803377977665});
 expect(w.status).toBe('within-window');expect(flareTimeExceeded(13.582520000000045,w)).toBe(true);
 expect(normalFlareTimeExceeded(13.582520000000045,w,2.1450869976,-1.496015804)).toBe(false);
 expect(normalFlareTimeExceeded(17.9,w,2.1450869976,-1.496015804)).toBe(false);
 expect(normalFlareTimeExceeded(18.01,w,2.1450869976,-1.496015804)).toBe(true);
 for(const bad of [{...w,status:'outside-window' as const},{...w,reserveM:-1},{...w,seconds:3.1},{...w,status:'unverified' as const}])expect(normalFlareTimeExceeded(14,bad,2,-1)).toBe(true);
 expect(normalFlareTimeExceeded(14,w,4,-1)).toBe(true);expect(normalFlareTimeExceeded(14,w,2,0)).toBe(true);
});
it('relieves the measured arrested descent without weakening late sink response or overtravel',()=>{
 const initial={dt:.1,height:26.42,start:26.42,sink:-4.766,target:-4.766,pitch:.734,rate:0,g:1,ias:163.08,reference:158,power:.247,command:.196};
 const normal=newFlareResponse(),legacy=newFlareResponse();measuredFlare(normal,{...initial,normalLanding:true});measuredFlare(legacy,initial);
 const float={...initial,height:11.73,sink:0.0016,target:-1.54,pitch:4.13,rate:-.8,g:1.02,ias:159.21};
 let a!:ReturnType<typeof measuredFlare>,b!:ReturnType<typeof measuredFlare>;
 for(let i=0;i<30;i++){a=measuredFlare(normal,{...float,normalLanding:true});b=measuredFlare(legacy,float);}
 expect(a.pitch).toBeLessThan(b.pitch);expect(a.command).toBeLessThan(b.command);expect(a.power).toBeLessThanOrEqual(b.power);
 const late={...float,height:2.145,sink:-1.496,target:-.78,ias:154,pitch:4.81,rate:-.409};
 for(let i=0;i<20;i++)a=measuredFlare(normal,{...late,normalLanding:true});
 expect(a.command).toBeGreaterThan(0);expect(a.power).toBeGreaterThan(0);expect(a.command).toBeLessThanOrEqual(.8);
 expect(recoveryPitchDemand(.30,.489,8,4.8,-.409,.05)).toBeGreaterThan(.489);
 expect(recoveryPitchDemand(.30,.489,8,4.8,-.409,.05)).toBeLessThanOrEqual(.8);
});

import {landingPlan,plannedReserve,newContactTrend,updateContactTrend,dynamicContact,approachAdaptation,plannedFlareSink} from './landing-planning';
it('replays both measured KCMH-KDAY rejected touchdown projections without manufacturing positive reserve',()=>{
 const cases=[
  {height:12.039435408,sink:-2.552043664,speed:84.89583443992477,along:137.4030914072307,length:2220.595596633765,expected:-1.786584779573559},
  {height:11.64102828,sink:-2.39501934,speed:84.43571532823594,along:149.9693106508491,length:2220.595596633765,expected:-8.903647286731257}
 ];
 for(const t of cases){
  const plan=landingPlan(t.length,76201.5,t.speed,0,0),trend=newContactTrend();
  const flat=dynamicContact({height:t.height,sink:t.sink,speed:t.speed,along:t.along,length:t.length},trend,plan);
  expect(flat.reserveM).toBeCloseTo(t.expected,5);expect(flat.status).toBe('outside-window');
  for(let i=0;i<15;i++)updateContactTrend(trend,t.sink-1.5+i*.1,t.speed,.1);
  const projected=dynamicContact({height:t.height,sink:t.sink,speed:t.speed,along:t.along,length:t.length},trend,plan);
  expect(projected.trendReserveM!).toBeLessThan(flat.reserveM!);expect(projected.status).toBe('outside-window');
  const retry=landingPlan(t.length,76201.5,t.speed,0,1);
  expect(approachAdaptation(retry,158,6000,0).targetKt).toBeLessThan(approachAdaptation(plan,158,6000,0).targetKt);
  expect(approachAdaptation(retry,158,18000,0).gearDistanceM).toBeGreaterThan(approachAdaptation(plan,158,18000,0).gearDistanceM);
 }
});
it('retains conservative stopping performance and the original final sink floor on a constrained simulated runway',()=>{
 const dry=landingPlan(2220,76000,84,0,0),wet=landingPlan(2220,76000,84,3,0),heavy=landingPlan(2220,81000,84,0,0);
 expect(dry.decel).toBe(2.7);expect(wet.decel).toBeLessThan(dry.decel);expect(heavy.decel).toBeLessThan(dry.decel);
 expect(plannedReserve(350,2220,84,wet)).toBeLessThan(plannedReserve(350,2220,84,dry));
 expect(approachAdaptation(landingPlan(2220,76000,84,0,4),158,0,0).targetKt).toBeGreaterThanOrEqual(158);
 expect(plannedFlareSink(-.75,-4.8,0,26,.35)).toBe(-.75);
 expect(plannedFlareSink(-1.5,-4.8,13,26,.35)).toBeLessThan(-1.5);
 const trend=newContactTrend();updateContactTrend(trend,-1,84,0);expect(trend.observed).toBe(0);
});

it('uses the observed ground acceleration conservatively and never credits projected slowing',()=>{
 const t={height:10,sink:-2,speed:82,along:100,length:2500},p=landingPlan(t.length,76000,t.speed,0,0);
 const stable=dynamicContact(t,{...newContactTrend(),observed:1,accel:0,speedRate:0},p);
 const accelerating=dynamicContact(t,{...newContactTrend(),observed:1,accel:0,speedRate:.8},p);
 const slowing=dynamicContact(t,{...newContactTrend(),observed:1,accel:0,speedRate:-.8},p);
 expect(accelerating.trendStationM!).toBeGreaterThan(stable.trendStationM!);
 expect(accelerating.trendReserveM!).toBeLessThan(stable.trendReserveM!);
 expect(slowing.trendReserveM).toBe(stable.trendReserveM);
 expect(accelerating.trendSpeedMps).toBeGreaterThan(t.speed);
 expect(stable.watchdogSeconds).toBe(5);
 const arrest=dynamicContact({...t,sink:-1},{...newContactTrend(),observed:1,accel:1.5},p);
 expect(arrest.watchdogSeconds).toBeNull();
 expect(landingPlan(2500,76000,82,null,0).surfaceObserved).toBe(false);
 expect(p.surfaceObserved).toBe(true);
});
it('limits optional approach speed with the measured IAS/TAS conversion without eroding reference or wind additive',()=>{
 const p={...landingPlan(2300,76000,82,0,0),speedBudgetMps:82};
 const a=approachAdaptation(p,158,3000,0,1);
 expect(a.targetKt).toBeLessThan(approachAdaptation(p,158,3000,0).targetKt);
 expect(a.targetKt).toBeGreaterThanOrEqual(159);
 const impossible=approachAdaptation({...p,speedBudgetMps:60},158,3000,25,1);
 expect(impossible.budgetFeasible).toBe(false);
 expect(impossible.targetKt).toBe(159);
 expect(impossible.windAddition).toBeGreaterThan(0);
 expect(approachAdaptation(p,158,3000,0,NaN).budgetIasKt).toBeNull();
});
it('replays consecutive measured KDAY frames from both failed flare windows, retaining the actual reserve violation',()=>{
 const rows=[
 [[920.917786,13.06210951,-3.75298513,85.31556966,75.45772435],[921.002808,12.89389649,-3.62681723,85.27184188,82.70882202],[921.062073,12.79804298,-3.5378964,85.241181,87.64608635],[921.093018,12.74448353,-3.48863768,85.22420433,90.32663499],[921.152405,12.64640194,-3.39412224,85.19164,95.38253868],[921.209167,12.55558068,-3.30230785,85.15995022,100.19646739],[921.297729,12.41196502,-3.15498531,85.10896877,107.74842736],[921.327698,12.37195697,-3.10497626,85.091632,110.27260218],[921.38678,12.29490048,-3.00466658,85.05670122,115.28668389],[921.447449,12.23145331,-2.9001146,85.02002133,120.45337321],[921.532288,12.13926046,-2.75188731,84.96759944,127.70768102],[921.561768,12.11176445,-2.70200628,84.94979966,130.13422841],[921.646973,12.03943541,-2.55204366,84.89583444,137.40309141]],
 [[1636.644531,12.52738058,-3.58207361,84.836056,90.13598148],[1636.703003,12.42209657,-3.49172174,84.80632111,95.12497885],[1636.762451,12.32212217,-3.39932721,84.77591744,100.10109174],[1636.853149,12.16437598,-3.25255687,84.72750822,107.78841983],[1636.912231,12.0734328,-3.15501579,84.69520111,112.77961284],[1636.942383,12.03794189,-3.10579719,84.67884177,115.26818164],[1637.02771,11.9421463,-2.97119142,84.63387933,121.98781074],[1637.087158,11.86750078,-2.85700927,84.59550177,127.60036783],[1637.116089,11.83753284,-2.80771651,84.57878233,130.01112361],[1637.178833,11.77426855,-2.6993408,84.54179377,135.27793796],[1637.238159,11.72708856,-2.59527751,84.50593699,140.31135474],[1637.323364,11.65970642,-2.44568116,84.45361799,147.52725931],[1637.354004,11.64102828,-2.39501934,84.43571533,149.96931065]]
 ];
 for(const [index,frames] of rows.entries()){
  const trend=newContactTrend();let previous=frames[0][0];let result!:ReturnType<typeof dynamicContact>;
  for(const [clock,height,sink,speed,along] of frames){
   updateContactTrend(trend,sink,speed,clock-previous);previous=clock;
   const length=2220.595596633765;
   result=dynamicContact({height,sink,speed,along,length},trend,landingPlan(length,index?76201.5:76816.71,speed,0,index));
  }
  expect(result.reserveM).toBeCloseTo(index?-8.903647286731257:-1.786584779573559,4);
  expect(result.status).toBe('outside-window');
  expect(result.trendReserveM!).toBeLessThan(result.reserveM!);
  expect(trend.observed).toBeGreaterThan(.35);
 }
});

import {arrivalBudgetContext} from './landing-planning';
it('uses runway-relative observed wind and rejects fabricated or clipped airspeed conversions',()=>{
 expect(arrivalBudgetContext(150,160,20,90,90)).toEqual({ratio:.9375,headwind:20});
 expect(arrivalBudgetContext(150,160,20,270,90)?.headwind).toBeCloseTo(-20);
 expect(arrivalBudgetContext(150,160,20,180,90)?.headwind).toBeCloseTo(0);
 for(const a of [[190,100,20,90,90],[10,100,20,90,90],[150,160,-1,90,90],[150,160,20,NaN,90],[150,NaN,20,90,90]])expect(arrivalBudgetContext(a[0],a[1],a[2],a[3],a[4])).toBeNull();
 const plan={...landingPlan(2300,76000,82,0,0),speedBudgetMps:82};
 const far=approachAdaptation(plan,158,18000,0,1),mid=approachAdaptation(plan,158,13500,0,1),near=approachAdaptation(plan,158,9000,0,1);
 expect(far.targetKt).toEqual(approachAdaptation(plan,158,18000,0).targetKt);
 expect(mid.targetKt).toBeLessThan(approachAdaptation(plan,158,13500,0).targetKt);
 expect(near.targetKt).toBeGreaterThanOrEqual(159);
 expect(near.targetKt).toBeLessThanOrEqual(mid.targetKt);
});
it('identifies the limiting forecast and rejects invalid trend or performance inputs',()=>{
 const t={height:12,sink:-2,speed:82,along:100,length:2300},p=landingPlan(2300,76000,82,0,0);
 const trend={...newContactTrend(),observed:1,accel:1,speedRate:.5};
 const a=dynamicContact(t,trend,p);
 expect(a.limitingBasis).toBe('trend');expect(a.limitingReserveM).toEqual(a.trendReserveM);expect(a.trendObserved).toBe(true);
 expect(dynamicContact(t,{...trend,accel:NaN},p).status).toBe('unverified');
 expect(dynamicContact(t,trend,{...p,decel:0}).status).toBe('unverified');
});

import {assessContactForecast,retainApproachConstraint} from './landing-planning';
it('does not combine the time of one forecast with the runway violation of another',()=>{
 const w=dynamicContact({height:10,sink:-2,speed:80,along:0,length:2600},newContactTrend(),landingPlan(2600,76000,80,0,0));
 const mixed={...w,trendObserved:true,status:'outside-window' as const,seconds:5,stationM:400,reserveM:500,trendSeconds:10,trendStationM:1400,trendReserveM:-30};
 expect(assessContactForecast(mixed,2600,10)).toMatchObject({mode:'unverified',unsafe:[],uncertain:['trend'],disagreement:true,nearGroundConflict:false});
 expect(assessContactForecast(mixed,2600,3)).toMatchObject({mode:'outside',nearGroundConflict:true});
 expect(assessContactForecast({...mixed,trendSeconds:7},2600,10)).toMatchObject({mode:'outside',unsafe:['trend']});
 expect(assessContactForecast({...mixed,seconds:9,stationM:1400,reserveM:-30,trendSeconds:6,trendStationM:400,trendReserveM:500},2600,10)).toMatchObject({mode:'unverified',uncertain:['constant']});
 expect(assessContactForecast({...mixed,seconds:5,stationM:400,reserveM:-.001},2600,10)).toMatchObject({mode:'outside',unsafe:['constant']});
 expect(assessContactForecast(mixed,NaN,10).mode).toBe('unverified');
 // A model conflict cannot grant a watchdog extension.
 expect(normalFlareTimeExceeded(13,{...mixed,seconds:10},2,-1)).toBe(true);
});
it('retains the short-runway schedule during an approach without increasing stopping capability',()=>{
 const plan=landingPlan(3000,76000,75,0,0);
 const constrained=retainApproachConstraint({...plan,short:false},true);
 expect(constrained.short).toBe(true);
 expect(constrained.decel).toBe(plan.decel);expect(constrained.speedBudgetMps).toBe(plan.speedBudgetMps);
 expect(approachAdaptation(constrained,150,12000,0).targetKt).toBeLessThanOrEqual(approachAdaptation({...plan,short:false},150,12000,0).targetKt);
 expect(retainApproachConstraint({...plan,short:false},false).short).toBe(false);
});

it('uses the existing conservative simulator performance penalty when runway friction is unobserved',()=>{
 const dry=landingPlan(2600,76000,80,0,0),wet=landingPlan(2600,76000,80,3,0);
 for(const v of [undefined,null,NaN,-1,.5]){
  const unknown=landingPlan(2600,76000,80,v,0);
  expect(unknown.surfaceObserved).toBe(false);
  expect(unknown.decel).toBe(wet.decel);
  expect(plannedReserve(500,2600,80,unknown)).toBeLessThan(plannedReserve(500,2600,80,dry));
 }
});

it('does not treat an unobserved zero-horizon trend as independent forecast evidence',()=>{
 const w=dynamicContact({height:10,sink:-2,speed:80,along:0,length:3500},newContactTrend(),landingPlan(3500,76000,80,0,0));
 expect(w.trendObserved).toBe(false);
 expect(assessContactForecast(w,3500,10)).toMatchObject({mode:'unverified',uncertain:['trend']});
 expect(assessContactForecast({...w,reserveM:-1},3500,10)).toMatchObject({mode:'outside',unsafe:['constant']});
});

import {assessLandingBudget} from './landing-planning';
it('distinguishes a constrained nominal budget from a modeled threshold impossibility and unknown data',()=>{
 const context={ratio:1,headwind:0};
 const dry=landingPlan(3500,76000,80,0,0);
 expect(assessLandingBudget(dry,3500,150,context,true,162,true).status).toBe('feasible');
 const constrained={...dry,speedBudgetMps:70};
 expect(assessLandingBudget(constrained,3500,150,context,true,162,true).status).toBe('constrained');
 expect(assessLandingBudget(dry,1000,150,context,true,162,true).status).toBe('infeasible');
 expect(assessLandingBudget(dry,3500,150,context,true,140,true)).toMatchObject({status:'infeasible',ceilingConflict:true});
 expect(assessLandingBudget(dry,3500,150,context,true,140,false).status).toBe('feasible');
 expect(assessLandingBudget(landingPlan(1000,76000,80,null,0),1000,150,context,true,162,true).status).toBe('unverified');
 expect(assessLandingBudget(dry,1000,150,null,true,162,true).status).toBe('unverified');
 expect(assessLandingBudget(dry,1000,150,context,false,162,true).status).toBe('unverified');
});

import {recoveryAdaptation} from './landing-planning';
it('separates excess and deficient speed during simulator reapproach adaptation',()=>{
 expect(recoveryAdaptation('Speed',185,150)).toMatchObject({categories:['high-speed'],action:'constrain'});
 expect(recoveryAdaptation('Speed',130,150)).toMatchObject({categories:['low-speed'],action:'retain'});
 expect(recoveryAdaptation('Speed')).toMatchObject({categories:['unknown-speed'],action:'retain'});
 expect(recoveryAdaptation('Speed, Sink rate',130,150).action).toBe('retain');
 expect(recoveryAdaptation('Projected touchdown outside landing window',130,150).action).toBe('retain');
 expect(recoveryAdaptation('Projected touchdown outside landing window',170,150).action).toBe('constrain');
 expect(recoveryAdaptation('Observed rapid wind / airspeed loss, Speed',170,150).action).toBe('retain');
 expect(recoveryAdaptation('Landing reference and configured speed ceiling incompatible',170,150).action).toBe('retain');
 expect(recoveryAdaptation('Console request',170,150).action).toBe('retain');
});

it('responds to a persistent second descent, bounds each step and drops the lead on arrest',()=>{
 for(const dt of [.02,.05,.1,.2]){
  const response=newFlareResponse();
  const frame={dt,height:7,start:26,sink:-.8,target:-.78,pitch:4,rate:0,g:1,ias:155,reference:156,power:.2,command:.3,normalLanding:true};
  measuredFlare(response,frame);
  for(let i=1;i<=Math.round(1/dt);i++){
   const prev={...response};
   const x=measuredFlare(response,{...frame,sink:-.8-i*dt});
   expect(Math.abs(x.command-prev.command)).toBeLessThanOrEqual(.9*dt+1e-8);
   expect(Math.abs(x.power-prev.power)).toBeLessThanOrEqual(.35*dt+1e-8);
   expect(x.command).toBeLessThanOrEqual(.8);
   expect(x.pitch-prev.pitch).toBeLessThanOrEqual(4*dt+1e-8);
  }
  expect(response.secondarySeconds).toBeGreaterThan(.35);
  const frozen={...response};
  measuredFlare(response,{...frame,dt:0,sink:2});
  expect(response).toEqual(frozen);
  measuredFlare(response,{...frame,sink:.2});
  expect(response.secondarySeconds).toBe(0);
 }
});

import {rolloutPitchStep} from './guidance-shaping';
import {retrySchedule} from './landing-planning';
it('releases residual aft input on rebound without increasing nose-down slew or chasing static tilt',()=>{
 expect(normalContactPitch(0,-1.5,0,.75,3,true,false)).toBe(0);
 expect(rolloutPitchStep(.55,-.25,2,.1,true,true)).toBeCloseTo(.40);
 expect(rolloutPitchStep(.55,-.25,2,.1,true,false)).toBeCloseTo(.49);
 expect(rolloutPitchStep(.55,-.25,-3,.1,true,true)).toBeCloseTo(.49);
 expect(rolloutPitchStep(.55,-.25,2,0,true,true)).toBe(.55);
 expect(rolloutPitchStep(.02,-.25,2,.1,true,true)).toBeCloseTo(-.04);
 for(const dt of [.02,.05,.1,.2]){
  let request=.65;
  for(let i=0;i<Math.round(.4/dt);i++){
   const next=rolloutPitchStep(request,normalContactPitch(0,-1.5,2,.75,2,true,false),2,dt,true,true);
   expect(Math.abs(request-next)).toBeLessThanOrEqual(1.5*dt+1e-9);
   request=next;
  }
  expect(request).toBeCloseTo(.05);
 }
});
it('holds a new reverse cycle through positive rebound and permits it once pitch settles',()=>{
 const base={ground:true,main:true,nose:true,noseStable:true,speed:72,remaining:3100,dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,brakesVerified:true,spoilerVerified:true,normal:true,manualHandover:true};
 for(const rate of [2.45,-4.37,NaN,undefined]){
  const s=newRolloutState();
  for(let i=0;i<8;i++){
   const x=coordinatedRollout(s,{...base,pitchRate:rate});
   expect(x.reverse).toBe(0);expect(x.brake).toBeLessThanOrEqual(.1);expect(x.spoiler).toBeLessThanOrEqual(.12);
  }
  expect(coordinatedRollout(s,{...base,pitchRate:.1}).reverse).toBeGreaterThan(0);
  expect(coordinatedRollout(newRolloutState(),{...base,pitchRate:rate,remaining:200}).brake).toBe(1);
 }
});
it('limits only optional retry energy and removes the short-runway sink adjustment near contact',()=>{
 const base=landingPlan(2300,76000,84,0,1),retry=retrySchedule(base,2300,670);
 expect(retry.speedBudgetMps).toBeLessThan(base.speedBudgetMps);
 expect(plannedReserve(670,2300,retry.speedBudgetMps,retry)).toBeCloseTo(0);
 for(const m of [NaN,undefined,200])expect(retrySchedule(base,2300,m)).toBe(base);
 const nominal=landingPlan(2300,76000,84,0,0);
 expect(retrySchedule(nominal,2300,670)).toBe(nominal);
 for(const wind of [-10,0,20]){
  const a=approachAdaptation(base,155,6000,wind,.97),b=approachAdaptation(retry,155,6000,wind,.97);
  expect(b.targetKt).toBeGreaterThanOrEqual(156);expect(b.targetKt).toBeLessThanOrEqual(a.targetKt);
  expect(b.windAddition).toBe(a.windAddition);
 }
 for(const h of [0,1,2,4,6.5])expect(plannedFlareSink(-.9,-4.8,h,26,.35)).toBe(-.9);
});

import {normalFlareSink,terminalSchedule} from './landing-planning';
it('anchors the normal flare to its own entry motion and uses a bounded terminal profile',()=>{
 const initial={dt:.05,height:22,start:22,sink:-4.2,target:-4.2,pitch:.8,rate:0,g:1,ias:155,tasKt:162,reference:154,power:.24,command:.2,normalLanding:true};
 const s=newFlareResponse();
 measuredFlare(s,{...initial,dt:0,tasKt:300});
 expect(s.entrySpeed).toBeUndefined();
 measuredFlare(s,initial);
 measuredFlare(s,{...initial,height:15,sink:-3.8,tasKt:190});
 expect(s.entrySpeed).toBeCloseTo(162/1.94384449);
 expect(s.entrySink).toBe(-4.2);
 expect(normalFlareSink(22,22,-4.2)).toBeCloseTo(-4.2);
 expect(normalFlareSink(11,22,-4.2)).toBeCloseTo(-2.475);
 expect(normalFlareSink(0,22,-4.2)).toBe(-.75);
 expect(normalFlareSink(0,22,-4.2,true)).toBe(-.95);
 expect(()=>normalFlareSink(10,0,-4.2)).toThrow();
 const plan=landingPlan(2220,76200,83,0,0);
 expect(terminalSchedule(plan,2220,155,null)).toBe(plan);
 const scheduled=terminalSchedule(plan,2220,155,{ratio:1,headwind:-6});
 expect(scheduled.speedBudgetMps).toBeLessThan(plan.speedBudgetMps);
 expect(approachAdaptation(scheduled,155,6000,-6,1).targetKt).toBeGreaterThanOrEqual(156);
 expect(plannedReserve(500,2220,83,scheduled)).toBe(plannedReserve(500,2220,83,plan));
});


import {lateFlareSupport} from './guidance-shaping';
it('retains bounded late-flare reserve during measured deficit, not during float or overspeed',()=>{
 const support=lateFlareSupport(7,.76,.8,-.575,161.428,-.55,158);
 expect(support).toBeGreaterThan(0);
 expect(support).toBeLessThanOrEqual(1);
 expect(lateFlareSupport(7,.76,.8,-.575,161.428,-1.1,158)).toBeGreaterThan(support);
 expect(lateFlareSupport(13,.76,.8,-.575,161.428,-.55,158)).toBe(0);
 expect(lateFlareSupport(7,-.3,.8,-.575,161.428,-.55,158)).toBe(0);
 expect(lateFlareSupport(7,.76,0,-.575,161.428,-.55,158)).toBe(0);
 expect(lateFlareSupport(7,.76,.8,.5,161.428,-.55,158)).toBe(0);
 expect(lateFlareSupport(7,.76,.8,-.575,165,-2,158)).toBe(0);
 expect(lateFlareSupport(7,NaN,.8,-.575,161.428,-.55,158)).toBe(0);
 for(const dt of [.02,.05,.1,.2]){
  const s=newFlareResponse(),f={dt,height:26,start:26,sink:-4.7,target:-4.7,pitch:.7,rate:0,g:1,ias:163,reference:158,power:.246,command:.27,normalLanding:true};
  measuredFlare(s,f);
  for(let i=0;i<Math.ceil(2/dt);i++){
   const prior={...s};
   const q=measuredFlare(s,{...f,height:7,sink:-2.63,target:-1.87,pitch:3.86,rate:-.575,ias:161.428,g:1.05});
   expect(q.command).toBeLessThanOrEqual(.8);
   expect(q.command-prior.command).toBeLessThanOrEqual(.9*dt+1e-8);
   expect(prior.command-q.command).toBeLessThanOrEqual(.45*dt+1e-8);
   expect(q.power).toBeLessThanOrEqual(.55);
   expect(q.power-prior.power).toBeLessThanOrEqual(.35*dt+1e-8);
   expect(prior.power-q.power).toBeLessThanOrEqual(.12*dt+1e-8);
  }
 }
});


import {flareArrestReserve} from './guidance-shaping';
it('arrests premature release on the measured ZGSZ-ZGSD flare while preserving command and power boundaries',()=>{
 // Sparse observations from fd11868's completed ZGSZ–ZGSD flight:
 // seconds, AGL ft, sink fpm, target sink fpm, pitch deg, pitch rate, G, IAS kt.
 // Interpolate the observations; this is an input regression, not a flight prediction.
 const measured=[
 [0,86.53104,-938.5994,-938.5994,.72423,-.063866,.994244,163.147],
 [.459839,78.71363,-943.6662,-867.142138,.742468,.226655,.992923,163.1786],
 [.966492,70.13063,-949.3523,-788.686784,1.008687,.822678,1.010297,163.1949],
 [1.465576,61.656,-950.7205,-711.222015,1.543255,1.269703,1.041648,163.1488],
 [1.970825,53.51003,-938.3773,-636.761458,2.232765,1.404029,1.071656,163.0069],
 [2.460022,46.18225,-905.4553,-569.779799,2.891127,1.238366,1.094273,162.779],
 [2.964722,39.34961,-848.2097,-507.324108,3.4449,.959131,1.107317,162.4875],
 [3.454041,33.94459,-772.3484,-457.917983,3.83533,.623827,1.109053,162.1903],
 [3.951904,29.48243,-681.2122,-417.13034,4.04332,.204119,1.099173,161.896],
 [4.449585,25.9618,-585.0646,-384.949019,4.021085,-.283469,1.076778,161.6181],
 [4.922913,23.56075,-498.4747,-363.001538,3.795084,-.641692,1.053631,161.3738],
 [5.424866,20.97232,-420.151,-339.341257,3.419436,-.808895,1.017405,161.1272],
 [5.931519,17.83503,-364.1168,-310.663964,3.022401,-.719429,.988457,160.8679],
 [6.405457,15.0108,-336.3604,-284.848286,2.735923,-.477239,.972663,160.5886],
 [6.916016,12.11896,-330.9914,-258.414599,2.5736,-.157856,.968595,160.2259],
 [7.431824,9.006989,-344.0439,-229.968742,2.574094,.150062,.977022,159.7861],
 [7.903931,6.362207,-363.3517,-205.79336,2.718782,.46412,.9925,159.3259],
 [8.400696,3.581076,-381.9601,-180.37164,3.037993,.799752,1.021773,158.7937],
 [8.707092,1.886345,-388.1148,-164.880469,3.301054,.902639,1.045871,158.4567]
 ];
 const state=newFlareResponse();
 const frame=(a:number[],dt:number)=>({dt,height:a[1]*.3048,start:86.53104*.3048,sink:a[2]*.00508,target:a[3]*.00508,pitch:a[4],rate:a[5],g:a[6],ias:a[7],reference:158,power:.246454,command:.189581,normalLanding:true});
 let out=measuredFlare(state,frame(measured[0],.06));
 for(let i=1;i<measured.length;i++){
  const a=measured[i-1],b=measured[i],steps=Math.ceil((b[0]-a[0])/.05),dt=(b[0]-a[0])/steps;
  for(let j=1;j<=steps;j++){
   const before={...state};
   out=measuredFlare(state,frame(a.map((v,k)=>v+(b[k]-v)*j/steps),dt));
   expect(out.command-before.command).toBeLessThanOrEqual(.9*dt+1e-8);
   expect(before.command-out.command).toBeLessThanOrEqual(.45*dt+1e-8);
   expect(out.power-before.power).toBeLessThanOrEqual(.35*dt+1e-8);
   expect(before.power-out.power).toBeLessThanOrEqual(.12*dt+1e-8);
   expect(out.pitch-before.pitch).toBeLessThanOrEqual(4*dt+1e-8);
   expect(out.command).toBeGreaterThanOrEqual(-.45);
   expect(out.command).toBeLessThanOrEqual(.8);
   expect(out.power).toBeGreaterThanOrEqual(0);
   expect(out.power).toBeLessThanOrEqual(.55);
  }
  if(i===10){
   // The previous revision released its pitch target to approximately 3.4 deg
   // here. Require a materially earlier reserve, not merely a later correction.
   expect(out.pitch).toBeGreaterThan(3.9);
   expect(out.command).toBeGreaterThan(.47);
   expect(out.power).toBeGreaterThan(.19);
  }
 }
 expect(flareArrestReserve(7,-2.53,.7,.8,-.64,161.4,158)).toBeGreaterThan(.9);
 for(const sink of [-1.27,-.8,0,1])expect(flareArrestReserve(7,sink,.7,.8,-.64,161.4,158)).toBe(0);
 expect(flareArrestReserve(7,-2.53,-.1,.8,-.64,161.4,158)).toBe(0);
 expect(flareArrestReserve(7,-2.53,.7,.8,.35,161.4,158)).toBe(0);
 expect(flareArrestReserve(7,-2.53,.7,.8,-.64,167,158)).toBe(0);
 expect(flareArrestReserve(14,-2.53,.7,.8,-.64,161.4,158)).toBe(0);
 expect(flareArrestReserve(7,NaN,.7,.8,-.64,161.4,158)).toBe(0);
});


it('retains measured terminal flare reserve across the complete second ZGSZ-ZGSD descent without weakening limits',()=>{
 // Session 1797304819705, source 3d93864; original 152 consecutive flare
 // observations. Historical commands and targets are comparison data, not
 // plant responses to this new controller. Time, ft, fpm, fpm, deg, deg/s,
 // G, kt, old pitch target, old throttle, old pitch request.
 const observed=[
  [756.673218,86.66518,-938.8344,-938.8343999999998,0.721541,-0.06387817,0.9942539,163.1603,0.72613788,0.24643928444782554,0.1984500452086052],
  [756.735901,85.68478,-939.5085,-929.8839870282412,0.7176019,-0.06073555,0.9938205,163.1647,0.79864713649133,0.24643928444782554,0.2158554085102194],
  [756.800232,84.54546,-940.197,-919.4827380411092,0.7140862,-0.04688221,0.9929013,163.1691,0.8844019680922393,0.24643928444782554,0.23464090927077452],
  [756.865479,83.4158,-940.9016,-909.1696785575544,0.7119136,-0.01824551,0.9920644,163.1737,0.9715643072371153,0.24643928444782554,0.2515377224553349],
  [756.92688,82.41856,-941.5771,-900.0655273621679,0.7121215,0.02421446,0.9915511,163.1781,1.050472513315431,0.24643928444782554,0.2643914210280568],
  [756.989624,81.34511,-942.2625,-890.2656285407334,0.7152877,0.0749068,0.9915217,163.1824,1.135617050304926,0.24643928444782554,0.27714465369462427],
  [757.05127,80.28824,-942.9412,-880.6170943123951,0.7216976,0.1317954,0.9917371,163.1866,1.2204211985055708,0.24643928444782554,0.28851599968918834],
  [757.119141,79.14229,-943.6955,-870.1553177467212,0.7329678,0.2010029,0.9923975,163.191,1.313516975724565,0.24643928444782554,0.2995003918133416],
  [757.186157,77.95734,-944.4745,-859.3374966013869,0.7494234,0.277927,0.9934614,163.1953,1.4100274617035509,0.24643928444782554,0.309592175996805],
  [757.219238,77.42713,-944.8492,-854.4970248941694,0.7591518,0.3172023,0.9937925,163.1972,1.4543192213227278,0.24643928444782554,0.3133738466856521],
  [757.285767,76.34352,-945.6251,-844.6043718950591,0.7831724,0.3984185,0.9957221,163.2008,1.5443913470607185,0.24643928444782554,0.32037817358567805],
  [757.35321,75.19602,-946.4219,-834.1284448396807,0.8132182,0.4805711,0.9977817,163.204,1.6396635515047377,0.24643928444782554,0.3275831386832931],
  [757.41571,74.08832,-947.158,-824.0158658425189,0.8461616,0.5580313,1,163.2063,1.7312617792561018,0.24643928444782554,0.334129724117843],
  [757.479492,72.95545,-947.8876,-813.6735011512536,0.884299,0.6360387,1.002479,163.2081,1.8251605698856328,0.24643928444782554,0.3403508913224922],
  [757.542114,71.91733,-948.5846,-804.1961422015983,0.9267861,0.7122695,1.005234,163.209,1.9123966025453885,0.24643928444782554,0.3446462952891036],
  [757.608459,70.79609,-949.2827,-793.9599518298572,0.9768104,0.7906589,1.008415,163.2091,2.0061004112226484,0.24643928444782554,0.34904849425150636],
  [757.669983,69.73882,-949.8872,-784.3077658622407,1.0284,0.8614398,1.011769,163.2083,2.093838068790392,0.24643928444782554,0.35282331777575543],
  [757.734741,68.6304,-950.4406,-774.1886137343776,1.085885,0.931051,1.015326,163.2063,2.1855638986039834,0.24643928444782554,0.3567033383055099],
  [757.765625,68.09975,-950.6836,-769.3441251139535,1.115969,0.964581,1.017084,163.2048,2.22930690942734,0.24643928444782554,0.35814246559667723],
  [757.829773,67.07277,-951.0962,-759.9684671032061,1.179117,1.028257,1.021002,163.2011,2.314402968519944,0.24643928444782554,0.3603519855756734],
  [757.892334,65.96592,-951.3953,-749.8636480520114,1.246061,1.086792,1.025052,163.1961,2.403724497183303,0.24643928444782554,0.3636026429946072],
  [757.957886,64.81773,-951.5633,-739.3814217463772,1.319018,1.142649,1.029265,163.1895,2.49580121211515,0.24643928444782554,0.3667961128257463],
  [758.023499,63.75437,-951.5665,-729.6736380482444,1.39454,1.193483,1.033526,163.1815,2.5811191183564417,0.24643928444782554,0.36855965456793927],
  [758.084656,62.73367,-951.3972,-720.3553123441702,1.469299,1.237497,1.037625,163.1724,2.6613581190675704,0.24643928444782554,0.3700741258268221],
  [758.154724,61.53896,-950.9733,-709.4483887604392,1.558013,1.281709,1.042624,163.1603,2.753284228373948,0.24643928444782554,0.3720045112060588],
  [758.227844,60.30613,-950.2487,-698.193454423461,1.652324,1.320457,1.04768,163.1457,2.846596246906307,0.24643928444782554,0.3738607146440145],
  [758.263367,59.73691,-949.7706,-692.9968468431015,1.700152,1.337392,1.050126,163.1377,2.8890365658167076,0.24643928444782554,0.37395003482641287],
  [758.334412,58.57738,-948.5604,-682.41109372892,1.797446,1.365731,1.055187,163.1201,2.9735252760803466,0.24643928444782554,0.3747155371083205],
  [758.370117,58.04515,-947.8384,-677.5521807383457,1.845681,1.376919,1.05757,163.1107,3.0119058632693494,0.24643928444782554,0.37465016855700006],
  [758.440796,56.92658,-946.1194,-667.3403657262891,1.943194,1.393857,1.062441,163.0905,3.0901086798605104,0.24643928444782554,0.37530566195406384],
  [758.475098,56.37103,-945.1367,-662.2685563357744,1.991386,1.39966,1.064768,163.0799,3.12785759280284,0.24643928444782554,0.3756648390496146],
  [758.537231,55.37642,-943.1678,-653.1884153261446,2.076661,1.405999,1.068755,163.0599,3.1945140552546483,0.24643928444782554,0.3766125992590952],
  [758.605408,54.23757,-940.5395,-642.7914571326648,2.174255,1.407465,1.073313,163.0354,3.2675283391276575,0.24643928444782554,0.37753909157305876],
  [758.672852,53.18902,-937.517,-633.2188790813209,2.270775,1.404124,1.073585,163.0094,3.335082759246199,0.24643928444782554,0.3774399314755925],
  [758.705139,52.67313,-935.9423,-628.5091396402757,2.316227,1.400732,1.071592,162.9964,3.3691516269067416,0.24643928444782554,0.37786664490048155],
  [758.767944,51.6924,-932.6314,-619.5557139836121,2.403547,1.390633,1.075466,162.9704,3.4262096006072964,0.24643928444782554,0.37771130205847714],
  [758.842773,50.55879,-928.1606,-609.2065935746816,2.506448,1.37248,1.079391,162.9372,3.4888661438298145,0.24643928444782554,0.3769475751617445],
  [758.905945,49.59596,-923.9991,-600.4165832507337,2.592979,1.351377,1.083584,162.9078,3.538856004880967,0.24643928444782554,0.3763061852477101],
  [758.968811,48.6686,-919.5038,-591.9503909073123,2.677235,1.325581,1.086955,162.8773,3.584849436689545,0.24643928444782554,0.3754633166383299],
  [759.035706,47.74226,-914.4469,-583.4935104990515,2.762684,1.294051,1.090131,162.8445,3.628343625514792,0.24643928444782554,0.37432651578817805],
  [759.102356,46.77351,-908.7906,-574.6494544337808,2.84868,1.256455,1.093195,162.8094,3.6704433912545213,0.24182576367229316,0.3791303758901104],
  [759.136597,46.26877,-905.7561,-570.0415072251255,2.891307,1.237195,1.094379,162.7911,3.692000659298604,0.2392161853884322,0.3817179639168978],
  [759.201294,45.34316,-899.6907,-561.5912912410481,2.970439,1.200332,1.096815,162.7556,3.7286606579006976,0.2344306487649735,0.38594467336317073],
  [759.265808,44.46908,-893.2578,-553.6115105695314,3.046755,1.163345,1.098855,162.7195,3.759725761447455,0.22991152964154915,0.3892101058839276],
  [759.332642,43.48792,-886.202,-544.6541592931434,3.12302,1.125634,1.100855,162.6815,3.7946242140150015,0.22483879154075864,0.39345412194914464],
  [759.39209,42.69853,-879.8168,-537.4475431203806,3.186404,1.093453,1.102273,162.6483,3.8199753508645733,0.22075753187935476,0.39645396516512704],
  [759.457886,41.79209,-871.809,-529.1723367412282,3.259593,1.055364,1.103912,162.6082,3.84331260143107,0.21607110690882952,0.39815414046811576],
  [759.523254,40.94204,-863.7291,-521.4119343068711,3.327386,1.017982,1.105312,162.5694,3.8629313296618872,0.2116762263362654,0.3997773138911763],
  [759.556091,40.49797,-859.5602,-517.357864653292,3.360246,0.9991088,1.105885,162.5499,3.8733038702843112,0.20938032066500073,0.4008443991978853],
  [759.618591,39.69626,-851.3262,-510.0387749107495,3.421401,0.9621282,1.106988,162.5123,3.88829012540534,0.20523536483436677,0.4021140012354117],
  [759.679749,38.9452,-842.8782,-503.18208665435486,3.479431,0.9245899,1.107831,162.4752,3.898265925161207,0.20135227677739367,0.40260357885217357],
  [759.744141,38.17922,-833.8551,-496.18918852287004,3.536683,0.8847926,1.108544,162.4368,3.9066871668752077,0.19739205017781405,0.40330421680989087],
  [759.811096,37.378,-824.1152,-488.8745721609438,3.593559,0.8419625,1.109081,162.3967,3.91357078442167,0.19324962771754722,0.4040745587567864],
  [759.875916,36.66039,-813.9694,-482.32326060171914,3.647934,0.7978496,1.109341,162.3563,3.9113256556796125,0.189539480964206,0.4029091884708155],
  [759.938293,35.96319,-804.0196,-475.9582790391831,3.69692,0.7541193,1.109508,162.3179,3.9086436941931395,0.18593485684187003,0.4023209890472125],
  [760.001282,35.33231,-793.9854,-470.19875584903303,3.742247,0.7094762,1.109423,162.2803,3.9016739852286895,0.1826731166435061,0.40156118577445277],
  [760.062988,34.69144,-783.6975,-464.3480304704008,3.78476,0.6634343,1.109164,162.2428,3.893184382582184,0.17935972671051492,0.4007834864649416],
  [760.129822,34.0343,-772.5223,-458.34877059661306,3.826655,0.6132021,1.108674,162.2032,3.8817758112983336,0.1759622185410487,0.40017625253418376],
  [760.195862,33.41119,-760.9957,-452.6601824419489,3.865527,0.5614424,1.107936,162.1633,3.8654101842692827,0.17274065035850597,0.3988286023531136],
  [760.228821,33.11904,-755.1974,-449.9930433663682,3.883503,0.5352211,1.107525,162.1437,3.85572880112379,0.17123019290391556,0.39806565321146864],
  [760.293884,32.50398,-743.635,-444.3779464646853,3.916327,0.4828573,1.106542,162.1052,3.8386890136073872,0.16805024437740385,0.3974613636091405],
  [760.359741,31.88035,-731.6265,-438.68461104895897,3.946323,0.4288018,1.105299,162.0661,3.819640012110021,0.16482598772018586,0.3968860088907451],
  [760.422058,31.30467,-719.988,-433.4290278792508,3.971641,0.3767521,1.103888,162.0289,3.7989766608779694,0.16184963944889158,0.3961629011952056],
  [760.489014,30.70692,-707.7043,-427.9719599948476,3.994507,0.3223514,1.10226,161.9905,3.779168169061429,0.15898357053121104,0.3925943615065221],
  [760.555969,30.1037,-695.1075,-422.46495457581005,4.013997,0.2655495,1.100571,161.9517,3.7946242704547526,0.160863966292008,0.3958157740160799],
  [760.59082,29.82234,-688.3323,-419.89632116726864,4.022839,0.2360696,1.099229,161.9311,3.8149079756643047,0.1640514574176119,0.3999253149362825],
  [760.651062,29.3698,-676.7002,-415.764925934466,4.035632,0.188709,1.096906,161.8962,3.845369827060001,0.1693346694035901,0.4062021510582537],
  [760.713135,28.88944,-664.8762,-411.37955223483925,4.045784,0.145876,1.094387,161.8611,3.8704830061075373,0.17358203922085155,0.4113813829103673],
  [760.773254,28.41794,-653.1877,-407.0750645602327,4.05338,0.1088371,1.091845,161.8268,3.888124478497993,0.1769647150818937,0.4147632642515656],
  [760.836426,27.8888,-641.2742,-402.2443612555851,4.058946,0.07528117,1.08941,161.7921,3.905272827351357,0.17950206000832392,0.4181517966069605],
  [760.898499,27.44099,-629.0602,-398.15614783975144,4.062615,0.04439694,1.086729,161.7567,3.911015671938324,0.18204005414282867,0.4188785911864997],
  [760.963501,26.98897,-616.6226,-394.02949986801093,4.06446,0.0156945,1.084144,161.7209,3.914091509792059,0.18421342925846507,0.4192485755074652],
  [761.023499,26.64728,-604.9774,-390.9100928827802,4.064566,-0.009668021,1.081583,161.6875,3.909195790739826,0.1864323819039026,0.41800000715539093],
  [761.091003,26.24865,-592.2968,-387.2708608112459,4.062967,-0.03623538,1.078901,161.651,3.905197158358483,0.18854627825810974,0.4173007539555246],
  [761.156128,25.81786,-579.7678,-383.3380289017151,4.059657,-0.06182306,1.076193,161.6148,3.902006205335621,0.19033995323679428,0.41687653788128287],
  [761.222412,25.46895,-567.2999,-380.15270802250626,4.05468,-0.08629709,1.073387,161.5786,3.892944600393083,0.19238195743110836,0.41547367668615576],
  [761.28717,25.11941,-555.243,-376.9616356539336,4.048292,-0.1092733,1.070643,161.5432,3.8842412665145685,0.19418533272066466,0.4143514758202665],
  [761.357178,24.74607,-542.368,-373.55328479828654,4.039738,-0.1335414,1.071633,161.505,3.871607985400996,0.1960686698781046,0.41298989955909876],
  [761.389465,24.58717,-536.4203,-372.10263136987726,4.035171,-0.1446012,1.070307,161.4872,3.8660044744718967,0.19698510263048669,0.41235672082631275],
  [761.452698,24.3064,-525.0304,-369.53938427677167,4.025341,-0.1649559,1.067475,161.4528,3.853284369935853,0.1987320771244221,0.410863245841244],
  [761.51355,24.05087,-514.0336,-367.2065619321434,4.014524,-0.1834233,1.064753,161.419,3.8382619488933005,0.20031297032869555,0.4088641528672148],
  [761.57782,23.71476,-502.8808,-364.1380967098486,4.002234,-0.2015456,1.062101,161.3843,3.82786683289101,0.20142302336117068,0.4081737180142267],
  [761.640015,23.40866,-492.065,-361.34360322692805,3.989016,-0.2183948,1.059334,161.35,3.815571078542951,0.20248817383184334,0.4070602809678701],
  [761.704773,23.09819,-481.1812,-358.5092144923891,3.974437,-0.2342021,1.056576,161.3149,3.801004655614367,0.20232510904016296,0.4051831534863894],
  [761.7677,22.84998,-470.6631,-356.2432189765585,3.959122,-0.2487314,1.053793,161.2804,3.7859983253335003,0.19672432315307917,0.3998732484067308],
  [761.832764,22.58056,-460.0593,-353.7835899854822,3.942377,-0.2651314,1.05513,161.2448,3.769574456600547,0.1909998725386989,0.3949263086402362],
  [761.894531,22.34055,-450.1964,-351.5924551248622,3.925423,-0.2822413,1.052383,161.2111,3.7531176918653095,0.18552386442164806,0.39043489473632753],
  [761.958618,22.02349,-440.2332,-348.69790398570893,3.906769,-0.3012668,1.049598,161.1764,3.7352000791859465,0.18000383440395867,0.3868365439121236],
  [761.989685,21.80373,-435.3754,-346.6916384260663,3.897048,-0.3115084,1.048349,161.1591,3.726364148299934,0.17746330752286507,0.3858650245965386],
  [762.053894,21.38445,-425.8045,-342.86388531427616,3.876571,-0.332186,1.04563,161.1246,3.7073054314939844,0.17174118418206352,0.38362348560083426],
  [762.117432,21.01076,-416.4289,-339.4523391867603,3.854721,-0.352572,1.042857,161.0901,3.6869157735149116,0.16411662418206424,0.3794364445258551],
  [762.185242,20.61207,-406.7374,-335.8125593543342,3.830099,-0.3752286,1.040118,161.0534,3.6634776366613737,0.1559794241820632,0.37554015151958825],
  [762.249451,20.28826,-397.762,-332.85638511485524,3.805171,-0.3980298,1.037321,161.0186,3.6397235747380496,0.14827434418206256,0.3718147249980656],
  [762.316956,19.91468,-388.6911,-329.445843215641,3.777613,-0.4235782,1.034548,160.9825,3.6128810147439268,0.14017374418206463,0.368316245681891],
  [762.385254,19.49012,-379.8267,-325.56988714537385,3.748038,-0.4506796,1.031707,160.946,3.584056926164333,0.1319779841820614,0.3660105582528602],
  [762.41864,19.28539,-375.3948,-323.70083568912315,3.732151,-0.4651375,1.030268,160.9274,3.569570779334041,0.12797166418206735,0.36504795002489593],
  [762.483948,18.90718,-367.2191,-320.24802490775954,3.700682,-0.4926925,1.027357,160.8921,3.539874689363691,0.12013470418205861,0.363611878373851],
  [762.553345,18.57128,-358.8862,-317.18147684858593,3.665497,-0.5211588,1.024133,160.8549,3.5068668580246825,0.11222447052488743,0.3620968041043445],
  [762.585693,18.39402,-355.0341,-315.56320858729066,3.648052,-0.534727,1.022629,160.8372,3.4912050086356796,0.10938906830911807,0.3618184987549993],
  [762.650208,18.03342,-347.8449,-312.2711656276657,3.613289,-0.5604452,1.01969,160.8033,3.4590509886865743,0.10435990178384591,0.3617938703373439],
  [762.708008,17.68244,-341.3862,-309.0669469976903,3.579423,-0.5836899,1.01695,160.7716,3.4296017527676685,0.10010535875010826,0.362332910786082],
  [762.775452,17.35436,-334.4775,-306.07179044141265,3.540056,-0.6083798,1.013758,160.7362,3.3944466689007156,0.09585664442081278,0.3627621594307611],
  [762.838562,17.03858,-328.0443,-303.1889248679508,3.50015,-0.6309319,1.010594,160.7016,3.3609475943983607,0.09216803354766388,0.3635679350742867],
  [762.902161,16.72234,-322.0663,-300.3018597943186,3.459883,-0.6515934,1.00756,160.6677,3.3267153652739014,0.08894337635410934,0.36474511863672465],
  [762.964417,16.48163,-316.3155,-298.10433438996114,3.417862,-0.670586,1.004272,160.6334,3.2927510273293437,0.08614913170780769,0.3581406129035123],
  [763.027283,16.20128,-310.9305,-295.54492162309805,3.375069,-0.691548,1.001595,160.5992,3.2581747273293518,0.08376294420642474,0.35259191457860645],
  [763.0896,15.92463,-305.8835,-293.0192874445616,3.33111,-0.7157627,0.9988248,160.565,3.2239003773293478,0.08233262397773249,0.34839316982870844],
  [763.148376,15.67616,-301.5825,-290.75091829819996,3.289978,-0.7399124,0.9963276,160.5337,3.1915735773293665,0.08104799839586668,0.34484750024162464],
  [763.206177,15.40819,-297.3174,-288.30452686200846,3.245013,-0.7670896,0.9935071,160.5005,3.159783027329344,0.07966255501367742,0.3423649477731653],
  [763.270996,15.17463,-293.0055,-286.17227629725534,3.194191,-0.7975128,0.990302,160.464,3.1241325773293753,0.07845501627298208,0.33959089909577694],
  [763.335449,14.88109,-289.0896,-283.49244742768167,3.142093,-0.8280922,0.9871835,160.4276,3.088683427329336,0.07693737231877883,0.33771835598479194],
  [763.402588,14.57356,-285.347,-280.68489897684015,3.085305,-0.8610386,0.9838943,160.3891,3.0517569773293376,0.07534739805552298,0.33645951791552225],
  [763.467651,14.30626,-282.0833,-278.24462420394013,3.028201,-0.8925902,0.9805368,160.3512,3.0159723273293326,0.07396541866954992,0.3355325189571797],
  [763.502319,14.17867,-280.5083,-277.0798106675605,2.997311,-0.9089704,0.978765,160.3311,2.996904927329327,0.0733057600468178,0.33509171402244115],
  [763.56781,13.9389,-277.7347,-274.8908668505076,2.935699,-0.9398274,0.9751697,160.2917,3.000559897878044,0.07206611471432711,0.3399080170842739],
  [763.631836,13.6547,-275.4191,-272.2963060930884,2.874318,-0.9662027,0.9715379,160.2531,3.0094764306446757,0.07059675990140704,0.3456193708766254],
  [763.692993,13.37895,-273.5475,-269.77888832792877,2.814376,-0.9856213,0.9680412,160.2159,3.018127895204385,0.06917109280196047,0.35085161363661416],
  [763.756165,13.06395,-271.9876,-266.9031436460601,2.752412,-1.000948,0.9646934,160.1777,3.0280108529521543,0.06754249756596531,0.3562936396027105],
  [763.819458,12.76405,-270.7518,-264.16525212195717,2.688169,-1.011874,0.9612662,160.1382,3.037420106959509,0.06599197149842578,0.36156914254141487],
  [763.883423,12.46879,-269.8836,-261.4697207734856,2.623256,-1.017489,0.9579619,160.098,3.046683830497523,0.06446543489721965,0.3664607633438643],
  [763.945984,12.15811,-269.3958,-258.63341487582545,2.559192,-1.018899,0.9548411,160.0581,3.070700019092303,0.06285917468160385,0.37845545098961086],
  [764.009033,11.92324,-269.2743,-256.48920486493506,2.49563,-1.012708,0.95131,160.0179,3.0990387344895183,0.06164486305278421,0.3920884290480336],
  [764.069885,11.6573,-269.5118,-254.06134600558218,2.433742,-0.9974427,0.9479865,159.978,3.131048685175257,0.06026991506211577,0.40534450309502384],
  [764.13562,11.44895,-270.1487,-252.15924630886056,2.37001,-0.9713308,0.9446208,159.9355,3.1622656978122494,0.059192715641736116,0.41744553717100535],
  [764.201782,11.15988,-271.2072,-249.5202256257247,2.307179,-0.9362954,0.9417137,159.8916,3.201065492150915,0.05769818222945318,0.4302571381139559],
  [764.237305,10.99628,-271.9295,-248.02666426079236,2.275238,-0.9136853,0.9400492,159.8684,3.2235383279814287,0.056852346735456964,0.43687754164137144],
  [764.30304,10.67571,-273.6574,-245.1000691094697,2.215624,-0.8660045,0.937964,159.823,3.2690777031013054,0.05535019848769831,0.4496054222715018],
  [764.370667,10.3683,-275.8363,-242.29361618041173,2.158974,-0.811496,0.935895,159.7764,3.3180993444011366,0.05409745186030911,0.4620863238914859],
  [764.437073,10.10477,-278.3771,-239.88775905021228,2.107557,-0.751941,0.9340386,159.7305,3.3688730761855497,0.05347183629387599,0.47378252273246685],
  [764.472595,9.933509,-279.8979,-238.3242577487472,2.081879,-0.716996,0.9330767,159.7058,3.4022930829209193,0.05341622924012112,0.481221726248041],
  [764.540405,9.621267,-283.1189,-235.47369180920418,2.036319,-0.6479286,0.9322013,159.6581,3.468241641329902,0.05367850242680148,0.49685998516395735],
  [764.60376,9.295117,-286.6542,-232.49615489494562,1.996655,-0.5754517,0.9314098,159.6109,3.535532015494977,0.053721653884080386,0.5118045934466124],
  [764.665771,8.976703,-290.4044,-229.58924261833442,1.963041,-0.4998537,0.9310384,159.5648,3.602822561871187,0.053777756252938916,0.5256458121842398],
  [764.730286,8.613459,-294.5798,-226.27306166207825,1.933828,-0.4182346,0.9312397,159.517,3.6759190893278935,0.05364125973687573,0.5397817915914545],
  [764.792542,8.304082,-298.9918,-223.44865130511798,1.910409,-0.3351092,0.9316737,159.4695,3.7432004678330095,0.0533733133842486,0.553149248347865],
  [764.858032,7.973879,-303.7813,-220.43411314261937,1.892105,-0.2476495,0.9325672,159.4204,3.8112842184410956,0.05266129926368073,0.5671632492073688],
  [764.922058,7.595001,-309.0258,-216.9752039566605,1.879142,-0.155568,0.9340857,159.3691,3.8808085923011837,0.06267140173460865,0.5814088800710667],
  [764.956482,7.414144,-311.7867,-215.3240974299027,1.874931,-0.1070305,0.9346449,159.3428,3.9142585534939576,0.06839147339973724,0.5880492964833154],
  [765.018494,7.045747,-317.3318,-211.96087294239047,1.871326,-0.01370513,0.9370469,159.2913,3.975521529928393,0.0800611591687139,0.6003145616964797],
  [765.083984,6.654797,-323.2377,-208.39175426500458,1.873729,0.08006541,0.939745,159.2377,4.034296759789779,0.09254232460854044,0.6122865185839053],
  [765.147217,6.2412,-329.1287,-204.61588323901466,1.881776,0.1695785,0.9428588,159.1852,4.086780598244928,0.10310296652730401,0.6205411378408727],
  [765.215759,5.828545,-335.7193,-200.84861205902573,1.896813,0.2648784,0.946677,159.1273,4.171371431830891,0.11340666456575281,0.6305050407000274],
  [765.281067,5.402351,-342.3106,-196.95773863380563,1.917576,0.3545502,0.9508913,159.0696,4.280269156191736,0.12369793095163703,0.6437363285408262],
  [765.316284,5.176727,-345.7177,-194.89793857633921,1.930424,0.4005309,0.952885,159.0398,4.352788661221605,0.1287792983975307,0.6532724218627383],
  [765.383545,4.71809,-352.7209,-190.71088170758307,1.961248,0.4919534,0.9580098,158.9784,4.49740812199078,0.13941470202633982,0.6722023065405187],
  [765.448364,4.280523,-359.4874,-186.71618020532523,1.996619,0.5807373,0.9629864,158.9185,4.6371354309294075,0.1493930621697077,0.689480668336101],
  [765.513,3.825781,-366.1193,-182.5646821477941,2.036858,0.6691887,0.9683859,158.859,4.776587929503043,0.1589377014504993,0.7058118118356217],
  [765.580933,3.387499,-373.1172,-178.5634531615758,2.085588,0.7629553,0.974453,158.795,4.920433681903939,0.16866918274044254,0.7213549327893877],
  [765.613281,3.177952,-376.5149,-176.65042563506302,2.111729,0.8098466,0.9773111,158.7633,4.989246938404866,0.1734353073911395,0.7282905986560788],
  [765.677368,2.721676,-382.9599,-172.48492315739858,2.166121,0.8975765,0.9843395,158.7019,5.1244905162212495,0.1822927811089498,0.7417597883932379],
  [765.739258,2.281565,-389.2015,-168.46699659332907,2.225098,0.980792,0.9914143,158.6406,5.254422428736376,0.1908574444614001,0.7540762524715249],
  [765.802307,1.804871,-395.3018,-164.1150910841904,2.289409,1.062775,0.9991018,158.5784,5.38513403473827,0.19783098018200046,0.7621236943694245]
 ];
 const state=newFlareResponse();
 let previousClock=756.61322;
 for(let i=0;i<observed.length;i++){
  const [clock,agl,sink,target,pitch,rate,g,ias,oldPitch,oldPower,oldCommand]=observed[i],dt=clock-previousClock;
  previousClock=clock;
  const before={...state};
  const o=measuredFlare(state,{dt,height:agl*.3048,start:observed[0][1]*.3048,sink:sink*.00508,target:target*.00508,pitch,rate,g,ias,reference:158,power:0.246439,command:0.190187,normalLanding:true});
  expect(o.command).toBeGreaterThanOrEqual(-.45);expect(o.command).toBeLessThanOrEqual(.8);
  expect(o.power).toBeGreaterThanOrEqual(0);expect(o.power).toBeLessThanOrEqual(.55);
  if(before.initialized){
   expect(o.command-before.command).toBeLessThanOrEqual(.9*dt+1e-8);
   expect(before.command-o.command).toBeLessThanOrEqual(.45*dt+1e-8);
   expect(o.power-before.power).toBeLessThanOrEqual(.35*dt+1e-8);
   expect(before.power-o.power).toBeLessThanOrEqual(.12*dt+1e-8);
   expect(o.pitch-before.pitch).toBeLessThanOrEqual(4*dt+1e-8);
  }
  if(i===112||i===120||i===128){
   expect(state.arrestMemory).toBeGreaterThan(.4);
   expect(o.pitch-oldPitch).toBeGreaterThan(.3);
   expect(o.power-oldPower).toBeGreaterThan(.045);
   expect(o.command-oldCommand).toBeGreaterThan(.07);
  }
 }
 const last=observed.at(-1)!;
 const base={dt:.05,height:3,start:observed[0][1]*.3048,sink:last[2]*.00508,target:-.8,pitch:3,rate:0,g:1,ias:158,reference:158,power:.246439,command:.190187,normalLanding:true};
 for(const release of [{sink:0},{sink:-.5},{ias:167},{rate:2},{normalLanding:false}]){
  const copy={...state,arrestMemory:.7};
  measuredFlare(copy,{...base,...release});
  expect(copy.arrestMemory).toBe(0);
 }
 // A fresh attempt must not inherit the previous terminal reserve.
 expect(newFlareResponse().arrestMemory??0).toBe(0);
});

it('preserves the terminal longitudinal response through all 157 observations of session 1797307763862',()=>{
 // Original 05bd8e2 simulator samples. No changed plant response is claimed.
 // Time, ft, fpm, target fpm, pitch, rate, G, IAS, historical target,
 // historical throttle and pitch commands, measured bilateral thrust N.
 const observed=[
  [756.697693,87.20165,-938.2573,-938.2573,0.7260958,-0.06389433,0.9942096,163.1462,0.73072812,0.2465401674119575,0.19756301062833365,49331.8],
  [756.763611,86.09036,-938.9617,-928.1817160012432,0.7220415,-0.05930698,0.9937981,163.1507,0.811973555872639,0.2465401674119575,0.21682578640445388,49299.32],
  [756.826477,84.99687,-939.6491,-918.2675168751821,0.7187447,-0.04216425,0.9927779,163.1551,0.8943038980074419,0.2465401674119575,0.23438264629505456,49268.26],
  [756.889404,83.86566,-940.3354,-908.0113268840605,0.7170559,-0.01078464,0.9920623,163.1596,0.9807110246893759,0.2465401674119575,0.2507191139478262,49238.52],
  [756.950195,82.86439,-940.9973,-898.9332464636162,0.7177007,0.03103182,0.9916012,163.1638,1.059318709511483,0.2465401674119575,0.26351109566593023,49211.36],
  [757.013489,81.8598,-941.6819,-889.8250650444448,0.7213243,0.08293624,0.9915946,163.1682,1.1394362519660228,0.2465401674119575,0.27489172749556506,49185.1],
  [757.078918,80.70418,-942.4136,-879.347560180149,0.7288954,0.1445421,0.992001,163.1726,1.2311564500680876,0.2465401674119575,0.2871294058698471,49159.32],
  [757.152466,79.57997,-943.1711,-869.1548361501997,0.7409977,0.2138109,0.992671,163.177,1.323155319282401,0.2465401674119575,0.2976179840088151,49135.04],
  [757.184937,78.88806,-943.6223,-862.8815885509414,0.7503547,0.2574537,0.9930188,163.1794,1.3779047439774876,0.2465401674119575,0.3035174631132218,49121.74],
  [757.253662,77.70785,-944.4246,-852.1811368316127,0.7711227,0.3379791,0.9946393,163.1835,1.4741854420872524,0.2465401674119575,0.3124935069397741,49099.96],
  [757.286377,77.17975,-944.7999,-847.3930833894477,0.7826706,0.3768035,0.9951397,163.1852,1.5181353484592712,0.2465401674119575,0.3159973995169641,49090.56],
  [757.352356,76.09755,-945.58,-837.5812457921919,0.8105422,0.4571015,0.9972616,163.1884,1.6078039799954214,0.2465401674119575,0.322482055732637,49072.52],
  [757.414734,75.02451,-946.3176,-827.852457938413,0.8418169,0.5320968,0.9993992,163.1909,1.6963367537558451,0.2465401674119575,0.32887225656085545,49057.06],
  [757.502014,73.48581,-947.3306,-813.9017330161271,0.8934715,0.6363485,1.002938,163.1934,1.8231554934660803,0.2465401674119575,0.33741251945190137,49037.92],
  [757.564758,72.39711,-948.0208,-804.0309627406397,0.9356443,0.7110252,1.005512,163.1943,1.9133156159248361,0.2465401674119575,0.3425883541984868,49026.02],
  [757.596863,71.88547,-948.3572,-799.3921449728887,0.9587572,0.7485747,1.006828,163.1944,1.9563982009088665,0.2465401674119575,0.34438032153158993,49020.44],
  [757.658447,70.83949,-948.9875,-789.9086983918705,1.007864,0.8205493,1.010144,163.194,2.042858045723729,0.2465401674119575,0.34809484073743097,49010.38],
  [757.722046,69.75232,-949.5701,-780.0517999621821,1.062362,0.889809,1.01353,163.1925,2.132438091895773,0.2465401674119575,0.3519991460091089,49001.24],
  [757.78717,68.63912,-950.0825,-769.9588988225912,1.122029,0.9571021,1.017252,163.1898,2.2236296855253372,0.2465401674119575,0.3557089926706935,48993.06],
  [757.850891,67.57801,-950.4942,-760.3382750997819,1.185563,1.020451,1.021049,163.186,2.3104200970834023,0.2465401674119575,0.35831290563203555,48985.92],
  [757.912903,66.52422,-950.7821,-750.784018639227,1.251086,1.077973,1.024978,163.181,2.3954593410573186,0.2465401674119575,0.36089333168331295,48979.84],
  [757.976074,65.46373,-950.9398,-741.1690161872644,1.319936,1.131082,1.028972,163.1748,2.4804186914965003,0.2465401674119575,0.3633900154008463,48974.52],
  [758.039368,64.35742,-950.9457,-731.138583686599,1.394088,1.181096,1.033197,163.1669,2.5673841569681763,0.2465401674119575,0.3659051565445989,48969.76],
  [758.105835,63.27205,-950.7618,-721.2980050754976,1.473855,1.227787,1.037633,163.1572,2.6524051825457438,0.2465401674119575,0.3673914433156907,48965.58],
  [758.138794,62.72328,-950.5927,-716.3225457165565,1.514305,1.248938,1.039839,163.1517,2.6947024804420883,0.2465401674119575,0.3682146129057109,48963.76],
  [758.203186,61.62107,-950.0895,-706.3292861360063,1.596544,1.28652,1.044368,163.1398,2.7781231647659674,0.2465401674119575,0.36993939027536765,48960.6],
  [758.271118,60.45877,-949.2956,-695.7912166116201,1.685649,1.31996,1.049063,163.1254,2.8644863087772396,0.2465401674119575,0.37162263130749823,48957.82],
  [758.340088,59.41153,-948.2523,-686.2963461575911,1.773467,1.34661,1.053539,163.1097,2.9419234559843432,0.2465401674119575,0.3722490293726743,48955.6],
  [758.403625,58.36757,-946.8965,-676.8312140396541,1.863763,1.367777,1.058131,163.0922,3.0152860969010593,0.2465401674119575,0.3725855350051059,48953.94],
  [758.438354,57.8447,-946.081,-672.0905787370509,1.910298,1.376217,1.060381,163.0826,3.0519214896884543,0.2465401674119575,0.37265866615474336,48953.18],
  [758.503906,56.78602,-944.2308,-662.4919867693342,2.002016,1.387978,1.064897,163.0624,3.123487819028027,0.2465401674119575,0.37324235664367617,48952.1],
  [758.568787,55.72892,-942.0533,-652.9077199757107,2.093244,1.393712,1.069156,163.0407,3.1927961575904678,0.2465401674119575,0.3739415837422019,48951.34],
  [758.631836,54.71243,-939.662,-643.6916464225461,2.179629,1.394185,1.073133,163.0188,3.2578103369819917,0.2465401674119575,0.3748678814099905,48951],
  [758.693604,53.73415,-936.9265,-634.8220063517242,2.266041,1.390767,1.072955,162.9953,3.320895329614047,0.2465401674119575,0.3753612827682583,48950.82],
  [758.757263,52.75097,-933.7401,-625.9079401080814,2.354773,1.38304,1.072871,162.9696,3.3816933212531772,0.2465401674119575,0.3753134710108077,48950.92],
  [758.821106,51.75601,-930.2018,-616.8870697183515,2.442368,1.370561,1.076714,162.9426,3.4378723245805167,0.2465401674119575,0.37510785900797067,48951.22],
  [758.883118,50.80726,-926.3681,-608.2851653380183,2.527459,1.353469,1.080421,162.9147,3.488602423331885,0.2465401674119575,0.37446744738636273,48951.7],
  [758.947571,49.83501,-922.0774,-599.4701966594633,2.613175,1.331089,1.083925,162.8849,3.5387613155216577,0.2465401674119575,0.3740272843193229,48952.36],
  [759.010498,48.90849,-917.4149,-591.069842038682,2.6972,1.304074,1.087199,162.8538,3.5830600354350226,0.2465401674119575,0.37290944724080305,48953.24],
  [759.079102,47.95367,-912.0385,-582.4129036034464,2.784427,1.270383,1.090393,162.8195,3.626154262881368,0.24650296347744802,0.37749437003424247,48954.24],
  [759.14325,47.01757,-906.5219,-573.9256912815176,2.8653,1.236657,1.092945,162.7857,3.666293904291375,0.24169099759222507,0.38194327392074306,48955.42],
  [759.211731,46.04938,-900.327,-565.1475328604428,2.94758,1.201629,1.095361,162.7493,3.7055019216269165,0.2367140749873602,0.38629763979606746,48952.88],
  [759.24646,45.55483,-897.0156,-560.6636627036114,2.988478,1.184343,1.09636,162.7305,3.724607537513691,0.23417187038471413,0.38830191764797867,48943.72],
  [759.313965,44.64455,-890.087,-552.41054911275,3.068213,1.149328,1.098634,162.6922,3.754770626229726,0.22949263066032488,0.39069005205755525,48895.56],
  [759.376404,43.72886,-883.3192,-544.1083854004681,3.139594,1.116034,1.100539,162.6562,3.7854850469506682,0.22478558115552857,0.3938947941578784,48812.1],
  [759.436218,42.91254,-876.6741,-536.7071663398584,3.204174,1.084552,1.102033,162.6222,3.81037259472445,0.22058933717366214,0.39644623818918107,48695.14],
  [759.502014,42.02554,-868.807,-528.6651224027248,3.274813,1.048387,1.103602,162.5833,3.8332431225424766,0.21602976689250336,0.3982941145664397,48513.66],
  [759.567261,41.19254,-860.6739,-521.1126730232069,3.342056,1.012241,1.104949,162.5446,3.8509052698176816,0.2117477803714151,0.3993797562600805,48282.38],
  [759.629395,40.35976,-852.5892,-513.5622182881831,3.403849,0.9765859,1.106135,162.5074,3.868268728277837,0.20746692474712713,0.4009267272006574,48012.82],
  [759.694031,39.56063,-843.8317,-506.31685349508086,3.465694,0.9384679,1.1071,162.4685,3.879862992417809,0.20335904492888315,0.4014783627620292,47683.42],
  [759.754456,38.81984,-835.2653,-499.6004321555214,3.521712,0.9013222,1.107875,162.4317,3.8878188413014523,0.19955105838031534,0.4016702754794236,47329.84],
  [759.818298,38.07672,-826.1323,-492.8628857174574,3.576963,0.8615521,1.108472,162.3937,3.8935596214984143,0.1957310946065445,0.40199036929613374,46926.76],
  [759.879395,37.34591,-816.8369,-486.23694870539805,3.628922,0.8209264,1.108885,162.3562,3.8965072265571474,0.19197440964918974,0.4019147579206184,46496.14],
  [759.943481,36.66012,-806.9323,-480.0191884893361,3.679919,0.7776496,1.10908,162.3175,3.8936094022965095,0.1884491473006938,0.4011170082487452,46019.9],
  [760.005493,35.98322,-797.0568,-473.8820300439632,3.726686,0.7341576,1.109136,162.28,3.8898366469044574,0.1849695834638095,0.4006124933937865,45531.72],
  [760.071899,35.32433,-786.2405,-467.90816045012116,3.77349,0.6861704,1.108938,162.24,3.8800492244787357,0.18158259895134873,0.39939534785526265,44986.92],
  [760.136902,34.66753,-775.3848,-461.9532399789717,3.81621,0.6374727,1.108593,162.201,3.8695715713785175,0.1782063579584906,0.398578722727825,44432.38],
  [760.20166,34.0293,-764.1045,-456.16668563624705,3.856321,0.5865946,1.107993,162.1616,3.854935995295199,0.17492557493645683,0.39724924193623273,43851.4],
  [760.232849,33.75028,-758.7769,-453.63693242391446,3.873843,0.5623189,1.107661,162.1433,3.846953928933123,0.1734912893672923,0.39672714901688744,43575.92],
  [760.299805,33.15568,-747.2119,-448.2459523506115,3.908791,0.5096931,1.106727,162.1042,3.828865142169025,0.1704347837425155,0.39582034795816806,42976.44],
  [760.364868,32.52698,-735.2726,-442.5458023807402,3.940691,0.4556644,1.105595,162.0648,3.8096109405916816,0.16720298911369416,0.3947915250354008,42362.54],
  [760.428955,31.93013,-723.6404,-437.13442253420334,3.967923,0.4031229,1.104319,162.0271,3.7906563767010693,0.1641349174989144,0.3933038892425391,41771.48],
  [760.494141,31.34874,-711.4916,-431.86321179619864,3.992445,0.3482758,1.102797,161.9886,3.767717893405205,0.16115928877924585,0.3878394054778156,41161.84],
  [760.558167,30.76575,-699.3971,-426.5774945527832,4.01298,0.2912168,1.101364,161.9509,3.7546239832123507,0.15942553015748148,0.38529869442363235,40561.18],
  [760.619629,30.23262,-687.9896,-421.7438362842328,4.028775,0.2359349,1.09966,161.9159,3.7975947011697837,0.16504364117732911,0.39485175062984745,40000.16],
  [760.683289,29.7574,-675.7577,-417.43522284589625,4.041975,0.1816669,1.096904,161.8789,3.8348984012729517,0.17130079142233065,0.4030595819091114,39411.44],
  [760.746887,29.26949,-663.7663,-413.01155468651973,4.051811,0.1377863,1.094149,161.8432,3.8630597858973545,0.1759487814995528,0.40898249442735896,38871],
  [760.812744,28.76065,-650.8115,-408.39812330323775,4.059566,0.09738912,1.091299,161.805,3.880107433933158,0.17968124829500226,0.4121488940194889,38351.92],
  [760.872437,28.24835,-639.2698,-403.75332160200486,4.064337,0.06531915,1.088864,161.7713,3.8951003801350135,0.18208736759661873,0.41500963696326754,37953.66],
  [760.934631,27.79553,-627.3716,-399.64779923941995,4.067347,0.03549162,1.086311,161.7368,3.9020803077842814,0.18444685684094142,0.4162037269335904,37608.14],
  [760.996094,27.36293,-615.5097,-395.7256028389644,4.068604,0.008101098,1.083749,161.7025,3.9046400887664983,0.18652732738209057,0.4164899058943664,37326.44],
  [761.061523,26.96835,-603.314,-392.14811727333404,4.068192,-0.01839756,1.081127,161.6674,3.9029187814257025,0.1886630873949465,0.41615456298456177,37097.9],
  [761.120361,26.63058,-591.9615,-389.0857033154472,4.066326,-0.0418157,1.078594,161.6346,3.896625885770894,0.19060679440427664,0.41481299794254817,36936.92],
  [761.187378,26.23037,-579.3688,-385.45717298390235,4.062631,-0.0671977,1.07587,161.5982,3.8912781524755307,0.1925381389113538,0.41403635478430006,36813],
  [761.249573,25.84896,-567.4305,-381.99909409093493,4.057549,-0.09062758,1.073181,161.5635,3.8848276451654082,0.19425936197616983,0.41309918300455495,36744.78],
  [761.317993,25.48736,-554.7386,-378.7206238680854,4.050482,-0.1145281,1.070253,161.5263,3.8748366520293396,0.1961563748716974,0.4117555089362082,36720.74],
  [761.351562,25.32717,-548.6426,-377.2682506794839,4.046476,-0.1260683,1.072912,161.5083,3.8662391992765777,0.19714638778788812,0.4107132951662614,36725.94],
  [761.416931,24.97851,-536.6041,-374.10710181914465,4.037366,-0.1483206,1.070011,161.4725,3.8564706377125435,0.1988509119770326,0.40971037841334385,36828.7],
  [761.482727,24.66831,-524.7087,-371.29465308261825,4.026818,-0.1692557,1.067127,161.4366,3.843552743228699,0.20054614891719882,0.4082074273286578,37084.56],
  [761.549133,24.38991,-512.8804,-368.77052114113235,4.014823,-0.1888872,1.064184,161.4003,3.827391623854477,0.20220000042083508,0.40614119143534994,37374.42],
  [761.580017,24.2695,-507.424,-367.67881594330794,4.008781,-0.1978544,1.0629,161.3834,3.819992025912932,0.20299017146884923,0.4052153508352662,37514.02],
  [761.641357,23.93871,-496.7949,-364.67968661527584,3.996072,-0.2147906,1.060244,161.3501,3.8095678664465695,0.2039511681779599,0.4045633966941852,37797.02],
  [761.733398,23.48758,-481.2152,-360.58948674903104,3.975226,-0.237287,1.056156,161.3003,3.7885454798856215,0.20252364667588618,0.4011315752819846,38207.82],
  [761.765991,23.3471,-475.8947,-359.31581557395947,3.967508,-0.2450488,1.055001,161.2831,3.7808948019369435,0.19978159412413005,0.398731523306502,38340.34],
  [761.858521,22.96971,-460.5974,-355.8941842758367,3.943431,-0.2678891,1.054809,161.2323,3.7572548873417038,0.1913957680792885,0.3911703451478858,38630.24],
  [761.893188,22.84162,-455.4502,-354.7328478520402,3.934651,-0.2770734,1.053638,161.215,3.748151381593413,0.1885846504576535,0.3890510450603323,38693.28],
  [761.983765,22.46679,-440.8134,-351.3344269625748,3.907407,-0.3041343,1.049254,161.1644,3.7245316528081793,0.18720857556572124,0.3865448684998979,38733.36],
  [762.048096,22.06517,-431.1518,-347.6931127731367,3.88749,-0.3223347,1.046479,161.1303,3.708081211883753,0.18667544802378866,0.3868790104277215,38729.04],
  [762.080139,21.84967,-426.3532,-345.73926782561443,3.876988,-0.3310166,1.045021,161.113,3.6999720753438337,0.18637489326786447,0.38718492768906354,38718.28],
  [762.14624,21.4514,-416.7775,-342.1283266318802,3.854819,-0.3473156,1.042147,161.078,3.683572791595301,0.18585705431912755,0.3876455342128165,38681.36],
  [762.21167,21.03182,-407.2555,-338.3241769192054,3.831155,-0.361998,1.039217,161.0423,3.667538301502063,0.18463896773827726,0.38785706606869025,38626.96],
  [762.276733,20.70973,-398.2666,-335.40392671434483,3.807299,-0.3744588,1.03636,161.0077,3.65144350099888,0.18226759041825635,0.3868089097156643,38560.76],
  [762.341248,20.39101,-389.6641,-332.51423083650576,3.783058,-0.3855187,1.033626,160.9736,3.6353358797484496,0.1799195643810409,0.3858883841422235,38483.18],
  [762.406494,19.98067,-381.0055,-328.7938561925785,3.757173,-0.3964316,1.030974,160.9383,3.6188933170246322,0.17709253023090482,0.3855222367912408,38386.48],
  [762.467896,19.60039,-373.1475,-325.3460225190575,3.732256,-0.4062392,1.028501,160.9052,3.6032838992731686,0.17446230170720753,0.3853598102339632,38277.66],
  [762.53125,19.21052,-365.4206,-321.81124047873016,3.706333,-0.4155025,1.026075,160.8716,3.587033310738001,0.17176130436389814,0.38538369620112867,38146.32],
  [762.596985,18.90915,-357.5952,-319.0788495189399,3.678535,-0.4240985,1.023324,160.8363,3.570015271191458,0.1694890449607042,0.3848666421560693,37984.72],
  [762.653503,18.61269,-351.3456,-316.3909753976291,3.655123,-0.4306013,1.021273,160.8071,3.555267087345843,0.1673434121179171,0.38486804658999024,37831.48],
  [762.71698,18.23854,-344.256,-312.9987197729634,3.627118,-0.437721,1.018792,160.7726,3.538555662181464,0.16472186949142792,0.3851003874412768,37630.3],
  [762.783325,17.85864,-337.2479,-309.55433139447734,3.597781,-0.4444326,1.016375,160.737,3.5209275687403006,0.1620392213349321,0.38548337978310915,37400.68],
  [762.845032,17.5613,-331.0326,-306.8584786951907,3.570207,-0.4498289,1.01402,160.7039,3.504391407062298,0.15983198590494413,0.38563676227439947,37168.68],
  [762.910461,17.23044,-324.869,-303.8587147075469,3.541283,-0.4546197,1.011732,160.6694,3.4866993214134236,0.1574115009261107,0.38604098601999726,36908.82],
  [762.972046,16.95193,-319.0125,-301.33358544381394,3.512147,-0.4587711,1.00939,160.635,3.4699056458797988,0.1553024019813477,0.3788559359867375,36631.54],
  [763.034302,16.68752,-313.6384,-298.93629475901406,3.483747,-0.4647788,1.007586,160.6015,3.452784311933873,0.15325840224060172,0.3720168662203824,36348.02],
  [763.100891,16.42726,-308.3065,-296.5766303226235,3.453474,-0.4758319,1.005665,160.5664,3.4445226429264832,0.1511880723258615,0.3667162924321015,36037.72],
  [763.173035,16.09569,-302.5477,-293.5704290732037,3.417628,-0.4938071,1.003375,160.5257,3.4487218633425654,0.14869007263462852,0.363968830160163,35666.48],
  [763.205139,15.94933,-300.1214,-292.2434464907472,3.401268,-0.5029123,1.002378,160.5076,3.4505535067473465,0.1475845738360373,0.3630340538719249,35497.18],
  [763.270569,15.67,-295.5224,-289.71088264299124,3.367806,-0.5215728,1.000129,160.4715,3.4536957350580213,0.14542896473047245,0.36121024504944044,35151.7],
  [763.334595,15.44049,-291.3154,-287.6300151074653,3.333872,-0.5402353,0.9978394,160.436,3.45540497235751,0.14354489634577247,0.3593749459026174,34805.58],
  [763.399536,15.13287,-287.2968,-284.8409581109139,3.297792,-0.5599532,0.995664,160.3993,3.459470361849562,0.14124924319257084,0.35872907334853005,34443.42],
  [763.466553,14.84276,-283.5537,-282.2106566829524,3.260119,-0.5800299,0.9933663,160.362,3.462813733656423,0.13902076314379225,0.35811081808269296,34073.16],
  [763.501953,14.7112,-281.7065,-281.0178592755462,3.239768,-0.5905382,0.9921098,160.3423,3.46390415430736,0.13795508685722058,0.3577108597603657,33876.26],
  [763.567627,14.45498,-278.3761,-278.69482376531806,3.199409,-0.6104074,0.9896404,160.304,3.4249842145811042,0.1356305755922659,0.3521539038412667,33491.22],
  [763.630066,14.24143,-275.5557,-276.75865862126517,3.160565,-0.6302807,0.9875949,160.2682,3.387333877963618,0.1330672845724621,0.3471660710302508,33129.74],
  [763.690674,13.9793,-273.0742,-274.3820397066757,3.121487,-0.6525801,0.985641,160.2331,3.3565769298008576,0.13097304562242393,0.34398645093278646,32776.3],
  [763.754517,13.71686,-270.8042,-272.0026101566629,3.080068,-0.6777213,0.9835552,160.1971,3.3673013630118906,0.1290296368111475,0.3466011263183461,32411.94],
  [763.819946,13.39493,-268.6537,-269.08381060234336,3.033602,-0.7042041,0.9809887,160.1581,3.387289952575516,0.12732366404075482,0.3513192432922252,32015.68],
  [763.883606,13.10656,-266.9021,-266.46928499901617,2.988017,-0.7256601,0.9783811,160.1209,3.481465149955232,0.1255083482135239,0.3653275889510917,31638.04],
  [763.943848,12.85632,-265.4941,-264.200467552761,2.943541,-0.7387829,0.9753549,160.0854,3.4841423292539258,0.12355934250759679,0.3707937594236447,31278.24],
  [764.006592,12.58101,-264.3275,-261.7043512998497,2.898009,-0.7446027,0.9729396,160.0494,3.4873880857526354,0.12145394397083766,0.3791777459509846,30914.24],
  [764.073975,12.34756,-263.3386,-259.58776149474954,2.847194,-0.7452286,0.9699801,160.0092,3.488935150049239,0.11951269525253196,0.3872811634790243,30510.56],
  [764.139709,12.10992,-262.694,-257.43318277860476,2.798492,-0.7381805,0.9673678,159.9703,3.4907529749906034,0.11756804709062128,0.39450041278745307,30121.76],
  [764.20575,11.92977,-262.3529,-255.7998409350032,2.750205,-0.7252594,0.9647016,159.9311,3.490753250961122,0.1159155458243867,0.4005819783065149,29731.22],
  [764.24115,11.7897,-262.2985,-254.52988705194304,2.725956,-0.7161931,0.9634089,159.9111,3.4992659141508935,0.11480612439340393,0.4048717391896561,29531.94],
  [764.308411,11.48722,-262.4413,-251.78743220402401,2.677246,-0.6953336,0.9613927,159.8699,3.5256210002036483,0.11251137310180842,0.41464888608150624,29123.94],
  [764.373962,11.22699,-262.8954,-249.42803976461,2.632357,-0.6700845,0.9593176,159.8304,3.5509852308331147,0.11045261540026817,0.4232334349814219,28737.42],
  [764.437134,10.99574,-263.6211,-247.33139640444966,2.591114,-0.6409741,0.9575027,159.7924,3.575644058465934,0.10856899664996594,0.43079818344847376,28368.66],
  [764.50647,10.7594,-264.7195,-245.18860422395116,2.549026,-0.6050997,0.9558144,159.7513,3.602912159422938,0.10659140906005694,0.4383530836919293,27973.3],
  [764.542542,10.60655,-265.4067,-243.802779628922,2.528519,-0.5848261,0.9549343,159.7301,3.6198057917724924,0.10540890080585737,0.4425807962770358,27772.02],
  [764.609863,10.33571,-267.0809,-241.34719092550228,2.488748,-0.5413065,0.9538361,159.6866,3.652392676602428,0.10327613303590362,0.4504349616885138,27359.3],
  [764.671875,10.08491,-268.8301,-239.0732962023533,2.456511,-0.5010913,0.9529271,159.6482,3.683492422597883,0.10130477868357618,0.4574491263298819,26999.62],
  [764.735046,9.80889,-270.8686,-236.570742687666,2.42652,-0.4580743,0.9523378,159.6089,3.717759633390789,0.09919103343441546,0.46507214094632926,26636.68],
  [764.796265,9.510679,-273.1218,-233.8669930094963,2.399798,-0.4141352,0.9520594,159.57,3.7545198153327934,0.09698468868118654,0.4741388977215559,26281.92],
  [764.863403,9.243488,-275.8687,-231.44448820497917,2.373783,-0.3635072,0.9517556,159.527,3.7924167084754283,0.09487269137679749,0.482902590614999,25894.34],
  [764.926147,8.9692,-278.6804,-228.9576379823991,2.352659,-0.3141363,0.9517626,159.4863,3.8306267673931798,0.09277254636971842,0.49120128470712904,25533.06],
  [764.992188,8.670225,-281.9152,-226.24696144789567,2.333741,-0.2602255,0.9521539,159.4426,3.8728383468093077,0.09050923232032737,0.49988719751012717,25150.2],
  [765.022583,8.540049,-283.4844,-225.06671216766986,2.326259,-0.2343104,0.9521424,159.4224,3.892443272491358,0.08950572540271734,0.5036707682404156,24974.08],
  [765.085999,8.240343,-286.8301,-222.34940797350683,2.313504,-0.1818504,0.9531204,159.3807,3.9344825329871234,0.0872675286916862,0.5119312397675323,24614.8],
  [765.152588,7.959272,-290.1586,-219.80105923455073,2.304449,-0.1335701,0.9539983,159.3409,3.974551509207049,0.08509022108007877,0.5213883640391164,24277.28],
  [765.219421,7.549539,-294.7382,-216.08618799611375,2.296914,-0.07042348,0.95568,159.2882,4.032030503251809,0.08224885017702377,0.5348565537973886,23838.44],
  [765.284302,7.230706,-298.8578,-213.19546759633005,2.294322,-0.01299039,0.9570287,159.2422,4.07974877854228,0.07989621727008708,0.5457708077103539,23460.8],
  [765.343872,6.923578,-302.6365,-210.4108713501925,2.29521,0.0392608,0.9585384,159.201,4.12392313381685,0.07766217421336577,0.5558031659805193,23125.12],
  [765.405212,6.581375,-306.8731,-207.30826530575177,2.299616,0.0964734,0.9606289,159.1553,4.173130426104064,0.07653859947308089,0.5669681208885792,22758.18],
  [765.473389,6.198413,-311.6316,-203.8361151025358,2.308499,0.1586868,0.9631546,159.1045,4.227852449789226,0.08529155650007696,0.5770652933759768,22354.44],
  [765.545532,5.813379,-316.6929,-200.34517897481277,2.322272,0.2236463,0.9660806,159.0507,4.284011779012001,0.0933666100580447,0.5857297803562914,21939.5],
  [765.572449,5.645842,-318.63,-198.82619372667799,2.328673,0.247987,0.9671263,159.0301,4.306924647213154,0.096565178814349,0.5893105439097235,21789.5],
  [765.639709,5.292213,-323.6504,-195.61999310047207,2.348081,0.3085685,0.9707328,158.9763,4.3941721780825596,0.1044511174173991,0.6015224367041159,21435.62],
  [765.709778,4.897735,-328.7314,-192.04343232456156,2.371634,0.3667244,0.9742429,158.9214,4.506566120742562,0.11221393589359645,0.6169053627354177,21133.44],
  [765.774841,4.511021,-333.5955,-188.5372643661572,2.397967,0.4238808,0.9778757,158.8679,4.613494681425701,0.11972885454751829,0.6309863808828247,20902.8],
  [765.844788,4.107524,-338.4473,-184.87893223255895,2.428206,0.482409,0.9817826,158.8132,4.724461639153885,0.12676318083151827,0.6446756096766342,20737.32],
  [765.879761,3.845656,-341.1292,-182.50468875823054,2.446732,0.515693,0.9842325,158.7824,4.785460737453478,0.13116850471644173,0.6523800870207398,20675.66],
  [765.947327,3.485555,-346.0612,-179.2398093176378,2.484516,0.5771013,0.9887701,158.7242,4.892265821197511,0.1383340028078866,0.664196988695297,20623.22],
  [766.011353,3.106812,-350.5843,-175.80591095587698,2.523675,0.6328843,0.9934624,158.6686,4.9937224704616545,0.1449469742110544,0.6752246890215274,20716.74],
  [766.0755,2.757657,-354.9395,-172.64027414542616,2.565928,0.6872085,0.9981874,158.6128,5.091278242112109,0.1510630683925371,0.6849535150582884,21259.7],
  [766.140076,2.391765,-359.1744,-169.32289022181206,2.611916,0.7406104,1.003297,158.5558,5.187914332565269,0.1570339132507105,0.6941045607066612,21970.32],
  [766.173218,2.155924,-361.2668,-167.18462225768855,2.636674,0.7676824,1.006275,158.5264,5.232993671564669,0.16017262365661378,0.6978801511435407,22362],
  [766.237549,1.671201,-365.2823,-162.78984924377738,2.68856,0.8177842,1.013506,158.4672,5.315679593067613,0.1664429859462716,0.7043012030511805,23194.6]
 ];
 // The two archived contact forecasts both leave over six seconds of
 // margin during the late descent. Check the full-allowance case in parallel
 // with the original unaugmented response, without inventing an impact.
 const withRoom=newFlareResponse();
 let issued={pitch:.18929348942833366,power:.2465401674119575};
 const state=newFlareResponse(),runtime=newFlareResponse();
 let previousClock=756.636108,previousRequest={pitch:.18929348942833366,power:.2465401674119575};
 for(let i=0;i<observed.length;i++){
  const [clock,agl,sink,target,pitch,rate,g,ias,oldPitch,oldPower,oldCommand,thrustN]=observed[i];
  const dt=clock-previousClock;previousClock=clock;
  const before={...state};
  const o=measuredFlare(state,{dt,height:agl*.3048,start:observed[0][1]*.3048,sink:sink*.00508,target:target*.00508,pitch,rate,g,ias,reference:158,power:0.2465401674119575,command:0.18929348942833366,normalLanding:true,thrustN});
  expect(o.pitch).toBeGreaterThanOrEqual(.5);expect(o.pitch).toBeLessThanOrEqual(8);
  expect(o.command).toBeGreaterThanOrEqual(-.45);expect(o.command).toBeLessThanOrEqual(.8);
  expect(o.power).toBeGreaterThanOrEqual(0);expect(o.power).toBeLessThanOrEqual(.55);
  expect(o.sinkBias).toBeGreaterThanOrEqual(0);expect(o.sinkBias).toBeLessThanOrEqual(.12);
  if(before.initialized){
   expect(o.command-before.command).toBeLessThanOrEqual(.9*dt+1e-8);
   expect(before.command-o.command).toBeLessThanOrEqual(.45*dt+1e-8);
   expect(o.power-before.power).toBeLessThanOrEqual(.35*dt+1e-8);
   expect(before.power-o.power).toBeLessThanOrEqual(.12*dt+1e-8);
   expect(o.pitch-before.pitch).toBeLessThanOrEqual(4*dt+1e-8);
  }
  const dispatched=measuredFlare(runtime,{dt,height:agl*.3048,start:observed[0][1]*.3048,sink:sink*.00508,target:target*.00508,pitch,rate,g,ias,reference:158,power:.2465401674119575,command:previousRequest.pitch,normalLanding:true,thrustN,previousRequest});
  const supported=measuredFlare(withRoom,{dt,height:agl*.3048,start:observed[0][1]*.3048,sink:sink*.00508,target:target*.00508,
    pitch,rate,g,ias,reference:158,power:.2465401674119575,command:issued.pitch,normalLanding:true,thrustN,previousRequest:issued,runwayRoomSec:8});
  expect(supported.command).toBeLessThan(.8);
  expect(supported.command-issued.pitch).toBeLessThanOrEqual(.85*dt+1e-8);
  expect(issued.pitch-supported.command).toBeLessThanOrEqual(.45*dt+1e-8);
  if(agl*.3048>=12)expect(supported).toEqual(dispatched);
  if(i>=90&&i<=110)expect(supported.command-dispatched.command).toBeGreaterThan(.10);
  issued={pitch:supported.command,power:supported.power};
  expect(dispatched.command-previousRequest.pitch).toBeLessThanOrEqual(.85*dt+1e-8);
  expect(previousRequest.pitch-dispatched.command).toBeLessThanOrEqual(.45*dt+1e-8);
  expect(dispatched.power-previousRequest.power).toBeLessThanOrEqual(.35*dt+1e-8);
  expect(previousRequest.power-dispatched.power).toBeLessThanOrEqual(.12*dt+1e-8);
  expect(runtime.requestSync).toBe(true);
  expect(Number.isFinite(runtime.projectedError)).toBe(true);
  expect(Number.isFinite(runtime.targetRate)).toBe(true);
  previousRequest={pitch:dispatched.command,power:dispatched.power};
  if([106,114,122,138].includes(i)){expect(o.command-oldCommand).toBeGreaterThan(.06);expect(dispatched.command-oldCommand).toBeGreaterThan(.06);}
  if(i===114||i===122)expect(o.sinkBias).toBeGreaterThan(.06);
  if(i===122||i===138)expect(o.power-oldPower).toBeGreaterThan(.02);
 }
 const base={dt:.05,height:3,start:26,sink:-1.5,target:-1.45,pitch:3,rate:-.7,g:1,ias:159,reference:158,power:.24654,command:.19,normalLanding:true,thrustN:28000};
 for(const bad of [{sink:-.5},{ias:167},{rate:2},{g:1.2},{normalLanding:false},{target:-3}]){
  const copy={...state};
  measuredFlare(copy,{...base,...bad});
  expect(copy.terminalSupport).toBe(0);
 }
 for(const missing of [null,NaN,Infinity,-1]){
  const copy={...state};
  const o=measuredFlare(copy,{...base,thrustN:missing});
  expect(Number.isFinite(o.power)).toBe(true);expect(o.power).toBeLessThanOrEqual(.55);
 }
 expect(state.entryThrustN).toBe(49331.8);
 expect(newFlareResponse().entryThrustN).toBeUndefined();
});

describe('Terminal simulator request synchronization and reserve release',()=>{
 const base={dt:.06,height:3,start:26,sink:-2,target:-.9,pitch:3,rate:-.5,g:1,ias:158,reference:158,power:.25,command:.2,normalLanding:true,thrustN:24000,previousRequest:{pitch:.35,power:.12}};
 it('tracks the actual prior request and leaves invalid and duplicate input state unchanged',()=>{
  const s=newFlareResponse();
  measuredFlare(s,base);
  s.command=.8;s.power=.5;
  const o=measuredFlare(s,{...base,target:-.87});
  expect(o.command).toBeLessThanOrEqual(.35+.85*base.dt+1e-9);
  expect(o.command).toBeGreaterThanOrEqual(.35-.45*base.dt-1e-9);
  expect(o.power).toBeLessThanOrEqual(.12+.35*base.dt+1e-9);
  expect(o.power).toBeGreaterThanOrEqual(.12-.12*base.dt-1e-9);
  expect(s.requestSync).toBe(true);
  const saved={...s};
  measuredFlare(s,{...base,dt:0,target:-4});
  expect(s).toEqual(saved);
  for(const previousRequest of [{pitch:NaN,power:.1},{pitch:.2,power:1.1},{pitch:2,power:.2}]){
   expect(()=>measuredFlare(s,{...base,previousRequest})).toThrow(/previous simulator flare request/);
   expect(s).toEqual(saved);
  }
 });
 it('releases every supplemental reserve branch under arrest, excessive load, speed or pitch rate',()=>{
  const s=newFlareResponse();
  for(let i=0;i<20;i++)measuredFlare(s,base);
  expect(s.reserve).toBeGreaterThan(0);
  for(const patch of [{sink:-.5},{ias:167},{rate:2},{g:1.2},{normalLanding:false},{target:-3}]){
   const copy={...s,arrestMemory:.8};
   measuredFlare(copy,{...base,...patch});
   expect(copy.arrestMemory).toBe(0);
   expect(copy.reserve).toBe(0);
   expect(copy.terminalSupport).toBe(0);
  }
 });
});

import {flareRoomSeconds} from './landing-planning';
it('uses both contact stations and stopping margins and rejects missing or delayed forecasts',()=>{
 const w=dynamicContact({height:4,sink:-2,speed:80,along:400,length:3500},{...newContactTrend(),observed:1},landingPlan(3500,77000,80,0,0));
 expect(flareRoomSeconds(w,3500,80)).toBeGreaterThan(6);
 expect(flareRoomSeconds({...w,trendReserveM:80},3500,80)).toBe(1);
 expect(flareRoomSeconds({...w,stationM:1495},3500,80)).toBe(1);
 expect(flareRoomSeconds({...w,trendStationM:1495,trendSpeedMps:100},3500,80)).toBe(.8);
 for(const patch of [{trendObserved:false},{trendReserveM:null},{trendSeconds:9},{stationM:NaN},{trendSpeedMps:0},{seconds:-1}]){
  expect(flareRoomSeconds({...w,...patch},3500,80)).toBeNull();
 }
});
it('clears discretionary flare support on hard exits and cannot acquire it on a duplicate instant',()=>{
 const base={dt:.05,height:5,start:26,sink:-2,target:-1.4,pitch:3,rate:-.35,g:.99,ias:160,reference:158,
  power:.25,command:.3,normalLanding:true,previousRequest:{pitch:.44,power:.13},runwayRoomSec:8};
 const state=newFlareResponse();
 for(let i=0;i<16;i++)measuredFlare(state,base);
 expect(state.landingDemand).toBeGreaterThan(.7);
 const saved={...state};
 measuredFlare(state,{...base,dt:0,runwayRoomSec:0});
 expect(state).toEqual(saved);
 for(const patch of [{runwayRoomSec:null},{runwayRoomSec:NaN},{runwayRoomSec:3},{sink:-.5},{g:1.16},{pitch:6.4},{ias:166},
  {rate:1.6},{normalLanding:false},{previousRequest:undefined},{target:-2.6}]){
  const copy={...state};
  measuredFlare(copy,{...base,...patch});
  expect(copy.landingDemand).toBe(0);
 }
 measuredFlare(state,{...base,runwayRoomSec:4.5});
 expect(state.landingDemand).toBeLessThanOrEqual(.5);
});
