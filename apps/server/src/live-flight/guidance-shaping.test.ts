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
