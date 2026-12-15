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
