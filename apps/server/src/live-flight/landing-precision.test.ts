import {it,expect} from 'vitest';
import {stationFlareSink,mainGearPitch,precisionAllowance,precisionApproach,precisionZone} from './landing-precision';
import {coordinatedRollout,newRolloutState,normalContactPitch,rolloutPitchStep} from './guidance-shaping';
import {landingPlan} from './landing-planning';

const approach={length:4006.38,distance:2900,gs:84,agl:183,vertical:-12,sink:-4.46,ias:161,reference:158};
it('separates the longitudinal quality band from braking and hard transition envelopes',()=>{
 expect(precisionZone(4006)).toEqual({earlyM:350,aimM:500,lateM:600,endM:900});
 expect(precisionZone(2100).endM).toBe(700);
 expect(landingPlan(4006,76960,84,0,0).touchdownBudgetM).toBe(900);
 expect(landingPlan(2100,76960,84,1,0).touchdownBudgetM).toBeLessThan(700);
 expect(precisionAllowance(4006,590,985)).toBe(1);
 expect(precisionAllowance(4006,750,950)).toBeCloseTo(.5);
 expect(precisionAllowance(4006,950,940)).toBe(0);
 expect(precisionAllowance(4006,950,null)).toBe(1);
 expect(()=>precisionZone(NaN)).toThrow();
});

it('closes excess height early without pursuing terrain or increasing sink on short final',()=>{
 const high=precisionApproach(approach);
 expect(high.correctionMps).toBeGreaterThan(.3);
 expect(high.correctionMps).toBeLessThanOrEqual(.85);
 expect(high.trimKt).toBeLessThanOrEqual(1.5);
 expect(precisionApproach({...approach,agl:135})).toEqual(high);
 for(const change of [{vertical:0},{vertical:10},{distance:400},{distance:6000},{ias:157},{gs:NaN},{agl:30},{sink:-7}]){
  const r=precisionApproach({...approach,...change});
  expect(r.correctionMps).toBe(0);
  expect(r.trimKt).toBe(0);
 }
});

// First-order path tracking sensitivity. Hold a persistent vertical-speed
// tracking error in both arms. Do not feed a target position into the plant.
it('reduces excess height at the flare gate across speed, response lag and tracking bias',()=>{
 for(const gs of [67,76,85])for(const lag of [1,2,4])for(const bias of [.5,.9,1.3]){
  const run=(active:boolean)=>{
   const nominal=-gs*Math.tan(Math.PI/60);
   let excess=12,sink=nominal;
   for(let distance=3600;distance>100;distance-=gs*.1){
    const t={...approach,gs,distance,vertical:-excess,sink,agl:15.24+distance*(-nominal/gs)+excess};
    const correction=active?precisionApproach(t).correctionMps:0;
    sink+=(nominal-excess/9-correction+bias-sink)*.1/lag;
    excess+=(sink-nominal)*.1;
   }
   return excess;
  };
  const active=run(true);
  expect(active).toBeGreaterThan(0);
  expect(active).toBeLessThan(run(false));
 }
});

it('does not withdraw the flare request at the observed compression transient',()=>{
 const entry=.692669;
 const before=normalContactPitch(2.396236,2.396236,.7917629,entry,0,false,false);
 const now=mainGearPitch(2.396236,2.396236,.7917629,entry,0,1.592929);
 expect(before).toBeLessThan(entry);
 expect(rolloutPitchStep(entry,now,.7917629,.06,false,true)).toBeGreaterThan(entry);
 expect(mainGearPitch(2.4,2.4,2,entry,0,1.6)).toBeLessThan(entry);
 expect(mainGearPitch(0,0,0,entry,5,1)).toBe(0);
 expect(()=>mainGearPitch(2,2,NaN,.5,.1,1)).toThrow();
});

it('preserves urgent braking and limits a compression pause to the first 650 ms',()=>{
 const t={ground:true,main:true,nose:false,noseStable:false,mainImpact:true,pitchRate:-2.5,speed:81,remaining:3260,
  dt:.05,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,
  brakesVerified:false,spoilerVerified:false,normal:true,manualHandover:true};
 const state=newRolloutState();
 for(let i=0;i<12;i++){
  const o=coordinatedRollout(state,t);
  expect(o.brake).toBe(0);expect(o.reverse).toBe(0);
 }
 for(let i=0;i<3;i++)coordinatedRollout(state,t);
 expect(state.brake).toBeGreaterThan(0);
 expect(coordinatedRollout(newRolloutState(),{...t,remaining:630}).brake).toBe(1);
 expect(coordinatedRollout(newRolloutState(),{...t,remaining:1950}).brake).toBeGreaterThan(0);
 expect(coordinatedRollout(newRolloutState(),{...t,nose:true}).brake).toBeGreaterThan(0);
});

// Recorded f8e2d4a main-to-nose interval only. Relative seconds, pitch,
// measured pitch rate, load, target pitch and original normalized request.
const drop=[
 [0,2.396236,0.7917629,1.592929,2.396236,0.6386719460465635],
 [0.063843,2.403816,-0.2671162,1.665094,2.396236,0.6961306460464791],
 [0.126893,2.366027,-0.9125006,1.825412,2.396236,0.7528756460465595],
 [0.19159,2.280228,-1.707291,1.92669,2.396236,0.8111029460464786],
 [0.252625,2.148532,-2.458929,1.890634,2.396236,0.8660344460465333],
 [0.315125,1.971642,-3.102755,1.753554,2.396236,0.9222844460465334],
 [0.377991,1.763603,-3.553483,1.533268,2.396236,0.95],
 [0.437989,1.557593,-3.783849,1.307134,2.396236,0.95],
 [0.502991,1.288353,-3.837006,1.028818,2.396236,0.95],
 [0.571351,1.033886,-3.684853,0.8427351,2.396236,0.95],
 [0.634278,0.8079143,-3.384855,0.7857456,2.3961038793841,0.95],
 [0.700135,0.6024077,-2.993187,0.7486169,2.394971725122199,0.95],
 [0.769532,0.4122237,-2.552346,0.7468648,2.3918394030919887,0.95],
 [0.79535,0.3513984,-2.404269,0.7551455,2.3905804180581574,0.95],
 [0.862,0.1992297,-2.026459,0.7651988,2.384224931751378,0.95],
 [0.92743,0.08014511,-1.699343,0.7757955,2.375449646864009,0.95],
 [0.988953,-0.01575327,-1.428921,0.8096739,2.364922174310898,0.95],
 [1.051453,-0.09707843,-1.207704,0.8559704,2.3515804788060968,0.95],
 [1.112061,-0.1654916,-1.044972,0.9006072,2.3362834554710683,0.95],
 [1.174744,-0.2257069,-0.9194915,0.9345531,2.317667535124629,0.95],
 [1.238404,-0.28149,-0.8369911,0.982855,2.296007277270104,0.95],
 [1.303528,-0.3347514,-0.8171858,1.013464,2.2709800618081886,0.95],
 [1.363953,-0.3861104,-0.8418562,1.022194,2.2459457695115526,0.95],
 [1.428589,-0.4419564,-0.9052614,1.0445,2.2160636845059676,0.95],
 [1.492432,-0.5034472,-1.012994,1.085801,2.1842858056719066,0.95],
 [1.557374,-0.5741836,-1.177972,1.130662,2.1494383873004494,0.95],
 [1.623536,-0.6550947,-1.187229,1.141584,0.2573732000000518,0.8861042502941358],
];
// Apply only command differences to the recorded forcing. No improvement
// from brake changes is assumed. Stop at the original nose contact time.
it('attenuates the recorded initial drop without relying on extra available elevator or brakes',()=>{
 for(const gain of [6,10,14])for(const lag of [0,1]){
  let u=.692669,dp=0,dq=0,prev=0,worst=0;
  for(let i=0;i<drop.length-1;i++){
   const [clock,p,q,g,target,original]=drop[i],dt=i===0?.059997:clock-drop[i-1][0];
   const desired=mainGearPitch(target,p+dp,q+dq,.692669,clock,g);
   const next=rolloutPitchStep(u,desired,q+dq,dt,false,true);
   expect(Math.abs(next-u)).toBeLessThanOrEqual(.9*dt+1e-8);
   expect(next).toBeLessThanOrEqual(.95);
   worst=Math.min(worst,q+dq);
   const h=drop[i+1][0]-clock;
   dq+=h*(gain*(lag?prev:next-original)-.7*dq-.7*dp);
   dp+=dq*h;prev=next-original;u=next;
  }
  expect(worst).toBeGreaterThan(-3.8);
  expect(dp).toBeGreaterThan(0);
  expect(Math.abs(drop[drop.length-1][2]+dq)).toBeLessThan(2);
 }
});

it('trims only developing long flares and never prolongs correction through a nose drop or reserve loss',()=>{
 const t={length:3500,along:180,gs:82,height:8.5,start:22,down:2.5,rate:.44,accel:.64,load:1,
  constant:459,trend:541,room:10,speedMargin:1};
 const scheduled=-2.09;
 const shaped=stationFlareSink(scheduled,t);
 expect(shaped).toBeLessThan(scheduled);
 expect(shaped).toBeGreaterThanOrEqual(scheduled-.45);
 for(const change of [{length:2220.6},{room:6},{speedMargin:-2},{accel:-.1},{rate:-.2},{height:3},
  {height:22},{constant:100},{trend:NaN},{down:3.2},{load:.95},{along:-500}]){
  expect(stationFlareSink(scheduled,{...t,...change})).toBe(scheduled);
 }
 expect(stationFlareSink(scheduled,{...t,room:7})).toBeCloseTo((scheduled+shaped)/2);
});

it('keeps the captured pitch request through the initial transient but releases on rotation or unloading',()=>{
 const u=.52;
 expect(mainGearPitch(3,3,.25,u,.2,1.04)).toBeGreaterThanOrEqual(u);
 expect(mainGearPitch(3,3,1.6,u,.2,1.04)).toBeLessThan(u);
 expect(mainGearPitch(3,3,.25,u,.2,.7)).toBeLessThan(u);
 expect(mainGearPitch(3,3,.25,u,1,1.04)).toBeLessThan(u);
});

import {mainUnloadRelief,derotationSupport,compressionPitch} from './landing-precision';
import {newClosureCheck,observeClosure} from './landing-planning';
it('retains nose-drop damping and never infers force from a wheel bit',()=>{
 const v={pitch:3.84,rate:-.59,elapsed:.55,mass:76324,left:0,right:13245,load:.974};
 expect(mainUnloadRelief(v)).toBe(1);
 for(const patch of [{pitch:2},{rate:-1.5},{elapsed:.1},{elapsed:1.4},{left:null},{right:0},{load:1.2},{mass:0},{left:NaN}])
  expect(mainUnloadRelief({...v,...patch})).toBe(0);
});
it('does not renew the missing trend budget or defer for terrain change alone',()=>{
 const plan=landingPlan(4006,76956,83,0,0);
 for(const scenario of ['continuous','toggle','rising','late']){
  const state=newClosureCheck();
  let ticks=0;
  for(let i=0;i<40;i++){
   const time=i*.06;
   const result=observeClosure(state,{time,dt:.06,agl:1.65-.55*time,msl:9+(scenario==='rising'?.05:-.55)*time,
     sink:-.65,sdk:-.55,speed:83,along:(scenario==='late'?800:400)+time*83,length:4006,plan,
     eligible:true,missingTrend:scenario!=='toggle'||i%3!==0});
   if(result)ticks++;
  }
  expect(ticks).toBe(scenario==='late'||scenario==='rising'?0:20);
  expect(state.spent).toBeLessThanOrEqual(1.25);
 }
});

it('requires measured load and a sustainable descent for additional pitch feedback and bounds total time',()=>{
 const plan=landingPlan(4006,76956,83,0,0);
 for(const load of [1,1.11,null]){
  const state=newClosureCheck();
  let observed=0,active=0;
  for(let i=0;i<35;i++){
   const time=i*.1;
   const x=observeClosure(state,{time,dt:.1,agl:1.7-.45*time,msl:9-.45*time,
    sink:-.65,sdk:-.45,load,speed:83,along:410+83*time,length:4006,plan,eligible:true,missingTrend:true});
   if(x)observed++;
   if(x?.motionRoomSec!=null){
    active++;
    expect(x.motionRoomSec).toBeGreaterThan(3);
    expect(x.rateStation).toBeLessThanOrEqual(plan.touchdownBudgetM);
   }
  }
  expect(observed).toBe(load===1?25:12);
  expect(active).toBe(load===1?25:0);
 }
});

it('reserves the last pitch travel for a loaded, confirmed, developing nose drop',()=>{
 const t={left:100000,right:104000,mass:76956,pitch:.35,rate:-1.85,elapsed:1.9,load:1.04,readback:.95};
 const active=derotationSupport(t);
 expect(active.extra).toBe(.05);
 expect(active.add).toBeGreaterThan(0);
 expect(derotationSupport({...t,readback:.72}).extra).toBe(0);
 for(const patch of [{left:null},{right:0},{left:4000},{right:NaN},{rate:0},{rate:-.65},{rate:1},
   {load:.8},{elapsed:.4},{elapsed:3.5},{mass:NaN},{readback:null},{readback:NaN},{pitch:3.5}])
  expect(derotationSupport({...t,...patch})).toEqual({add:0,extra:0,ease:0});
});

it('never uses pre-nose brake relief to override urgent braking or verified wheel support',()=>{
 const t={ground:true,main:true,nose:false,noseStable:false,pitchRate:-1.8,derotationEase:1,speed:79,remaining:3200,
  dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,
  brakesVerified:false,spoilerVerified:false,normal:true,manualHandover:true};
 const state=()=>({...newRolloutState(),groundSeconds:1.5,contact:1.2,brake:.1,spoiler:.12});
 const limited=coordinatedRollout(state(),t);
 expect(limited.brake).toBeCloseTo(.045);
 expect(limited.spoiler).toBe(.12);
 expect(limited.reverse).toBe(0);
 for(const patch of [{remaining:1900},{nose:true},{normal:false},{pitchRate:-.2},{derotationEase:NaN}])
  expect(coordinatedRollout(state(),{...t,...patch}).brake).toBeGreaterThanOrEqual(.1);
 expect(coordinatedRollout(state(),{...t,remaining:260}).brake).toBe(1);
 expect(coordinatedRollout(state(),{...t,main:false})).toMatchObject({brake:0,spoiler:0,reverse:0});
 expect(coordinatedRollout(state(),{...t,ground:false})).toMatchObject({brake:0,spoiler:0,reverse:0});
});

it('limits only renewed aft demand with light bilateral support and pitch margin',()=>{
 const v={pitch:3.25,rate:-1.05,elapsed:.56,mass:77000,left:12500,right:21000,load:1.01};
 for(const mass of [40000,77000,94000]){
  const contact={...v,mass,left:mass*9.81*.06,right:mass*9.81*.07};
  expect(compressionPitch(.75,.54,.59,contact)).toBeCloseTo(.54,6);
  expect(compressionPitch(.4,.54,.59,contact)).toBe(.4);
  expect(compressionPitch(.75,-.1,.59,contact)).toBeCloseTo(0,6);
 }
 for(const patch of [{pitch:2.79},{rate:-1.4},{elapsed:.9},{left:null},{right:NaN},{right:0},
    {mass:0},{load:1.4},{left:90000,right:90000}]){
  expect(compressionPitch(.75,.54,.59,{...v,...patch})).toBe(.75);
 }
 const fading=compressionPitch(.75,.54,.59,{...v,rate:-1.24});
 expect(fading).toBeGreaterThan(.54);
 expect(fading).toBeLessThan(.75);
});
