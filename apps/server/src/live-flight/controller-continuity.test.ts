import {describe,expect,it,vi} from 'vitest';
import {LiveSession} from './session';
import type {FlightTelemetry,SimulatorStatus,PhysicsFeedbackDiagnostics} from '@xplane/shared';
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

import {enrouteGapStep,callbackStep,callbackWindow,type EnrouteGapAnchor} from './feedback';
describe('Bounded simulator enroute clock-gap recovery',()=>{
 // Observed timing from session 1797306238089, 65b9e59:
 // last accepted 147.849579, rejected 148.080490 (230.911 ms).
 // Other telemetry below is an explicit eligible test fixture, not a replay.
 const t={routeSimTimeSec:148.080490,nativeSampleSequence:5309,nativeSampleTimeUs:123230911,nativePathIssuedMs:100200,
   routeActive:1,routeCapability:1,routeHold:0,routeFault:0,routeControlFault:0,routeChecks:11,routeDirector:0,
   autopilotServosOn:0,autothrottleOn:0,onGround:0,engineRunningLeft:1,engineRunningRight:1,routeReverseStowed:1,routeReverseDemand:0,
   aglFeet:2931.65,indicatedAirspeedKnots:247.54,pilotIasKt:247.54,copilotIasKt:247.54,standbyIasKt:247.54,
   pitchDegrees:9.186812,rollDegrees:19.96249,pitchRateDegreesPerSecond:.5265,rollRateDegreesPerSecond:1,yawRateDegreesPerSecond:.1,
   normalLoadG:1.052768,verticalSpeedFpm:2143.389,flapDeployRatio:0,gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,
   simJoystickPitchRatio:-.093071,simJoystickRollRatio:.02,rudderRatio:0,throttleRatio:.58192} as FlightTelemetry;
 const x={stage:'Climb',eligible:true,now:100240,age:10,lastFeedback:100000,lastClock:147.849579,lastSequence:5301,lastSource:123000000,lastApplied:99980,lastRecovery:0,recoveries:0,anchor:null as EnrouteGapAnchor|null};
 const a:EnrouteGapAnchor={clock:t.routeSimTimeSec!,sequence:t.nativeSampleSequence!,source:t.nativeSampleTimeUs!,ack:t.nativePathIssuedMs!,deadline:100450,telemetry:t};
 const next={...t,routeSimTimeSec:148.140490,nativeSampleSequence:5311,nativeSampleTimeUs:123290911,nativePathIssuedMs:100200};
 // Tokyo archive 1797633076898 recorded heartbeat ages of 354/479 ms
 // and a 964.218 ms source maximum. Post-gap clocks are synthetic.
 const descent={...t,routeStallMs:0,aglFeet:33000,nativeSampleSequence:x.lastSequence,
   nativeSampleTimeUs:x.lastSource,nativePathIssuedMs:x.lastApplied,routeSimTimeSec:x.lastClock};
 const context={...x,stage:'Descent',sent:new Map([[x.lastApplied,{}]])};
 const first={...descent,routeStallMs:964,nativeSampleTimeUs:x.lastSource+964218,
   nativeSampleSequence:x.lastSequence+1,routeSimTimeSec:x.lastClock+.04};
 const second={...first,nativeSampleTimeUs:first.nativeSampleTimeUs+61000,
   nativeSampleSequence:first.nativeSampleSequence+1,routeSimTimeSec:first.routeSimTimeSec+.061};
 const seen={...context,now:100975,age:11};
 const pending={...seen,now:101036,anchor:{clock:first.routeSimTimeSec,sequence:first.nativeSampleSequence,
   source:first.nativeSampleTimeUs,ack:x.lastApplied,deadline:101175,telemetry:first}};
 it('observes Tokyo heartbeat silence and uses two post-stall frames without integrating wall time',()=>{
   for(const age of [354,479,940])expect(callbackStep(descent,{...context,age,now:100000+age})).toBe('silent');
   expect(callbackStep(first,seen)).toBe('anchor');
   expect(callbackStep(first,pending)).toBe('wait');
   expect(callbackStep(second,pending)).toBe('resume');
   expect(controllerClockStep(second.routeSimTimeSec,first.routeSimTimeSec,false)).toBeCloseTo(.061);
 });
 it('does not renew callback observation, accept reordered clocks or bypass ground and ownership checks',()=>{
   for(const patch of [{age:151},{sent:new Map()},{stage:'Approach'},{recoveries:3},{lastRecovery:99000},
     {eligible:false},{now:101250},{lastSource:null},{lastClock:null}])
     expect(callbackStep(first,{...seen,...patch})).toBe('stop');
   for(const patch of [{routeStallMs:299},{routeStallMs:1051},{routeFault:7},{routeControlFault:1},{routeDirector:2},
     {routeChecks:17},{routeReverseDemand:.1},{onGround:1},{aglFeet:4900},{engineRunningRight:0},{pitchDegrees:30},
     {standbyIasKt:269},{nativePathIssuedMs:99999},{routeSimTimeSec:x.lastClock+.201},{nativeSampleTimeUs:x.lastSource+550000}])
     expect(callbackStep({...first,...patch},seen)).toBe('stop');
   for(const patch of [{routeStallMs:0},{routeStallMs:961},{nativeSampleTimeUs:first.nativeSampleTimeUs},
      {nativeSampleSequence:first.nativeSampleSequence},{routeSimTimeSec:x.lastClock+.25},{routeSimTimeSec:x.lastClock}])
     expect(callbackStep({...second,...patch},pending)).toBe('stop');
   expect(callbackStep(second,{...pending,now:pending.anchor.deadline})).toBe('stop');
   expect(callbackStep({...first,routeStallMs:0},seen)).toBe('normal');
   expect(callbackStep({...descent,routeStallMs:undefined},{...context,age:479})).toBe('normal');
 });
 it('admits only a second short freeze after verified intervening controls',()=>{
   const pair={...seen,lastRecovery:99357,briefRecoveryAt:99357,stableFrames:10,recoveries:1};
   expect(callbackStep(first,pair)).toBe('anchor');
   expect(callbackStep(second,{...pair,anchor:pending.anchor,now:101036})).toBe('resume');
   expect(callbackStep({...first,routeSimTimeSec:x.lastClock+.11},pair)).toBe('stop');
   expect(callbackStep(first,{...pair,stableFrames:5})).toBe('stop');
   expect(callbackStep(first,{...pair,lastRecovery:99600,briefRecoveryAt:99600})).toBe('stop');
   expect(callbackStep(first,{...pair,briefRecoveryAt:0,recoveries:2})).toBe('stop');
 });
 function dispatchFixture(){
   const telemetry={...descent,aircraftIcao:'B738',routeClockReady:1,routeSimRateSet:1,routeGroundRateSet:1};
   const sim={telemetry,reachable:true,transport:'native',telemetryFresh:true,nativeArmed:false,outputEnabled:true,
     simPaused:false,lastHeartbeatAgeMs:0,livePlugin:{state:'tracking',session:11,stockB738:true}} as SimulatorStatus;
   const liveFrame=vi.fn(),session=new LiveSession({status:()=>sim,liveFrame});
   const stop=vi.fn(),rebaseShortFeedbackGap=vi.fn(),update=vi.fn((_t:FlightTelemetry,_dt:number)=>({at:1}));
   const inputs={pitch:0,throttle:.5,brakes:0,gear:0,spoiler:0};
   const pilot={manualHandover:true,inputs,update,progress:{stage:'Descent',remainingM:80000},
     flight:{recoveryCircuit:0,recoveryAttempts:0,faultController:{latest:{mode:'normal'}},
       path:{sample:()=>({at:0})},rebaseShortFeedbackGap}};
   const diag:PhysicsFeedbackDiagnostics={events:[],recoveries:0,degradedTicks:0,maxFeedbackGapMs:0,peakHeartbeatAgeMs:0,peakAckAgeMs:0};
   const run={started:99000,lastTick:100000,lastFeedback:100000,phase:'tracking',session:11,playback:{},
     route:{pilot,command:{inputs},audit:{report:{},record:vi.fn(),recordRejectedUpdate:vi.fn()}},
     lastStamp:x.lastSequence,lastNativeSource:x.lastSource,lastApplied:x.lastApplied,lastSimTime:x.lastClock,
     lastClockGapRecovery:0,feedbackDiagnostics:diag,sent:new Map(context.sent),sentReverse:new Map()};
   Object.assign(session,{run,stop});
   return {telemetry,sim,session,stop,liveFrame,rebaseShortFeedbackGap,update,diag};
 }
 // Flight 1797799397075 recorded the initial and rejected clocks, the first
 // jump and 62 ms between polls. Source times, scenery ages, ACKs, intermediate
 // frames and subsequent aircraft observations are synthetic.
 function catchUpFixture(){
   const f=dispatchFixture();
   const base=1285.714478;
   Object.assign(f.telemetry,{routeSimTimeSec:base,nativeSampleSequence:45834,simRate:4.090124,
     aglFeet:33115,rollDegrees:-.517,pitchDegrees:.79,verticalSpeedFpm:-910});
   const run=Reflect.get(f.session,'run');
   Object.assign(run,{lastStamp:45834,lastSimTime:base,lastClockGapRecovery:88000});
   f.diag.clockGapRecoveries=1;
   const sample=(wall:number,clock:number,patch:Partial<FlightTelemetry>={},timer=false)=>{
     vi.mocked(Date.now).mockReturnValue(100000+wall);
     Object.assign(f.telemetry,{nativeSampleSequence:f.telemetry.nativeSampleSequence+1,nativeSampleTimeUs:x.lastSource+wall*1000,
       routeSimTimeSec:clock,routeSceneryLoadAgeMs:wall-11,nativePathIssuedMs:run.lastSent??x.lastApplied,...patch});
     if(timer)f.session.tick();
     else f.session.onCallbackSnapshot(f.sim);
   };
   return {...f,sample,base};
 }
 it('processes fast native frames before timer polling can combine two valid steps into a discontinuity',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const f=catchUpFixture();
     for(const [wall,clock] of [[30,1285.814942],[62,1285.965820],[92,1286.066284],[124,1286.217041]]){
       f.sample(wall,clock);
       if(wall===62||wall===124)f.session.tick();
     }
     expect(f.stop).not.toHaveBeenCalled();
     expect(f.liveFrame).toHaveBeenCalledTimes(4);
     expect(f.diag.clockGapAttempts).toBeUndefined();
     expect(f.diag.simulatedSeconds).toBeCloseTo(.502563,6);
     expect(f.update.mock.calls.every(([,dt])=>dt>0&&dt<=.2)).toBe(true);
   }finally{time.mockRestore();}
 });
 it('rebases two independent catch-up frames once without integrating 502.563 ms or sending on a duplicate',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const timer of [true,false]){
       const f=catchUpFixture();
       f.sample(62,1285.965820,{},timer);
       f.session.tick();
       expect(f.liveFrame).not.toHaveBeenCalled();
       f.sample(124,1286.217041,{},timer);
       f.session.tick();
       expect(f.stop).not.toHaveBeenCalled();
       expect(f.liveFrame).toHaveBeenCalledOnce();
       expect(f.rebaseShortFeedbackGap).toHaveBeenCalledWith(expect.objectContaining({nativeSampleSequence:45836}));
       expect(f.update.mock.calls.map(([,dt])=>dt)).toEqual([0]);
       expect(f.diag.clockGapSkippedSeconds).toBeCloseTo(.502563,6);
       expect(f.diag.clockGapRecoveries).toBe(2);
       expect(f.diag.callbackEvents?.map(e=>e.action)).toEqual(['clock-anchor','clock-rebase']);
       expect(f.diag.callbackEvents?.[1]).toMatchObject({sequence:45836,previousSequence:45834,sourceGapMs:124,
         anchorClockSec:1285.965820,simClockSec:1286.217041,sceneryLoadAgeMs:113});
       f.sample(174,1286.267273,{simRate:1},true);
       expect(f.stop).not.toHaveBeenCalled();
       expect(f.update.mock.calls[1][1]).toBeCloseTo(.050232,6);
       expect(f.diag.simulatedSeconds).toBeCloseTo(.050232,6);
     }
   }finally{time.mockRestore();}
 });
 it('does not authorize a second long step from a timestamp alone, an expired window or invalid aircraft state',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const patch of [{routeSceneryLoadAgeMs:undefined,simRate:1},{routeSceneryLoadAgeMs:3000,simRate:1},
       {nativeSampleSequence:45837},{nativeSampleTimeUs:x.lastSource+64000},{nativeSampleTimeUs:x.lastSource+280000},
       {routeSimTimeSec:1286.28},{routeSimRateSet:2},{routeGroundRateSet:2},{routeControlFault:1},{routeStallMs:320},
       {aglFeet:1400},{gearDeploy0Ratio:1},{routeDirector:2},{pilotIasKt:210},{nativePathIssuedMs:99998}]){
       const f=catchUpFixture();
       f.sample(62,1285.965820,{},true);
       f.sample(124,1286.217041,patch,true);
       expect(f.stop,JSON.stringify(patch)).toHaveBeenCalledOnce();
       expect(f.liveFrame).not.toHaveBeenCalled();
       expect(f.update).not.toHaveBeenCalled();
     }
     const expired=catchUpFixture();
     expired.sample(62,1285.965820,{},true);
     expired.sample(450,1286.217041,{},true);
     expect(expired.stop).toHaveBeenCalledOnce();
     expect(expired.liveFrame).not.toHaveBeenCalled();
   }finally{time.mockRestore();}
 });
 it('preserves all available steps over a burst, independent of timer phase and scenery notifications',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const rate of [2,3,4.09])for(const period of [25,31,40,48])for(const phase of [0,11,29,49]){
       const f=catchUpFixture();
       let nextPoll=phase;
       for(let i=1;i<=40;i++){
         const wall=i*period;
         f.sample(wall,f.base+wall*rate/1000,{routeSceneryLoadAgeMs:undefined,simRate:rate});
         if(wall>=nextPoll){f.session.tick();nextPoll+=50;}
       }
       expect(f.stop).not.toHaveBeenCalled();
       expect(f.liveFrame).toHaveBeenCalledTimes(40);
       expect(f.diag.clockGapAttempts).toBeUndefined();
       expect(f.diag.simulatedSeconds).toBeCloseTo(40*period*rate/1000,6);
     }
   }finally{time.mockRestore();}
 });
 it('keeps the timer cadence in ordinary flight and rejects stale, foreign or out-of-scope catch-up',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const f=catchUpFixture();
     f.sample(30,f.base+.03,{simRate:1,routeSceneryLoadAgeMs:undefined});
     expect(f.liveFrame).not.toHaveBeenCalled();
     f.session.tick();
     expect(f.liveFrame).toHaveBeenCalledOnce();
     f.session.onCallbackSnapshot(f.sim);
     expect(f.liveFrame).toHaveBeenCalledOnce();
     for(const mode of ['Final','Rollout','scenario','near','foreign','cooldown','budget']){
       const f=catchUpFixture(),run=Reflect.get(f.session,'run');
       if(mode==='scenario')run.route.scenario={};
       else if(mode==='near')run.route.pilot.progress.remainingM=18000;
       else if(mode==='foreign')f.sim.livePlugin!.session=42;
       else if(mode==='cooldown')run.lastClockGapRecovery=99999;
       else if(mode==='budget')f.diag.clockGapRecoveries=3;
       else run.route.pilot.progress.stage=mode;
       f.sample(62,1285.965820);
       expect(f.liveFrame).not.toHaveBeenCalled();
       expect(f.diag.clockGapAttempts).toBeUndefined();
       if(mode==='budget'||mode==='cooldown')expect(f.stop).toHaveBeenCalledOnce();
       else expect(f.stop).not.toHaveBeenCalled();
     }
   }finally{time.mockRestore();}
 });
 // Report 1797740147644. The archive ends on the repeated frame.
 // Absolute source origin, other aircraft fields and subsequent packets are synthetic.
 function tokyoDescent(){
   const fixture=dispatchFixture();
   const {session,sim,telemetry}=fixture;
   const ack=100000-189;
   Object.assign(session['run']!,{lastApplied:ack,sent:new Map([[ack,{}]]),lastStamp:42034});
   Object.assign(telemetry,{nativeSampleSequence:42035,nativeSampleTimeUs:x.lastSource+301141,
     routeSimTimeSec:x.lastClock+.050171,routeStallMs:301,routeStallWaitMs:0,routeStallAgeMs:0,nativePathIssuedMs:ack});
   const poll=(wall:number,age:number)=>{
     vi.mocked(Date.now).mockReturnValue(100000+wall);
     sim.lastHeartbeatAgeMs=age;
     session.tick();
   };
   return {...fixture,poll};
 }
 it('keeps the repeated Tokyo descent sample observe-only through 199 ms and expires at 200 ms',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const {poll,liveFrame,stop,diag,update,rebaseShortFeedbackGap}=tokyoDescent();
     poll(313,38);
     expect(diag.callbackEvents?.[0]).toMatchObject({action:'callback-gap',sequence:42035,ackAgeMs:502});
     poll(438,163);
     expect(stop).not.toHaveBeenCalled();
     expect(diag.callbackEvents?.at(-1)).toMatchObject({action:'waiting',ackAgeMs:627,observationRemainingMs:37});
     poll(474,199);
     expect(stop).not.toHaveBeenCalled();
     poll(475,200);
     expect(diag.callbackEvents?.at(-1)).toMatchObject({action:'rejected',reason:'observation deadline expired',observationRemainingMs:0});
     expect(stop).toHaveBeenCalledOnce();
     expect(liveFrame).not.toHaveBeenCalled();
     expect(update).not.toHaveBeenCalled();
     expect(rebaseShortFeedbackGap).not.toHaveBeenCalled();
     expect(diag.callbackRecoveries).toBeUndefined();
   }finally{time.mockRestore();}
 });
 it('rejects stale new packets and changes to the identity or authority of a pending frame',()=>{
   const held={...pending,now:101127,age:163};
   expect(callbackStep(first,held)).toBe('wait');
   for(const age of [0,50,150,151,163,199]){
     const check={...pending,now:100964+age,age};
     expect(callbackStep(first,check)).toBe('wait');
   }
   for(const patch of [{nativeSampleTimeUs:first.nativeSampleTimeUs+1},{routeSimTimeSec:first.routeSimTimeSec+.01},
     {routeStallMs:0},{routeFault:7},{routeControlFault:1},{routeActive:0},{routeChecks:17},{onGround:1},
     {nativePathIssuedMs:x.lastApplied+1},{routeStallWaitMs:200}]){
     expect(callbackStep({...first,...patch},held)).toBe('stop');
   }
   expect(callbackStep(second,{...held,now:101176,age:151,anchor:{...held.anchor,deadline:101190}})).toBe('stop');
   for(const age of [NaN,-1,200,null])expect(callbackStep(first,{...held,age})).toBe('stop');
 });
 it('consumes a marked native snapshot before the next poll and sends once until an applied ACK',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const {session,sim,telemetry,poll,liveFrame,stop,diag,update,rebaseShortFeedbackGap}=tokyoDescent();
     time.mockReturnValue(100275);
     session.onCallbackSnapshot(sim);
     poll(313,38);
     poll(438,163);
     expect(liveFrame).not.toHaveBeenCalled();
     expect(stop).not.toHaveBeenCalled();
     // Hypothetical second observation arrives 180 ms after the anchor.
     // The next 50 ms timer would run at 100488, beyond the 100475 deadline.
     time.mockReturnValue(100455);
     sim.lastHeartbeatAgeMs=0;
     telemetry.nativeSampleSequence++;
     telemetry.nativeSampleTimeUs+=180000;
     telemetry.routeSimTimeSec+=.05;
     telemetry.routeStallWaitMs=180;
     session.onCallbackSnapshot(sim);
     expect(liveFrame).toHaveBeenCalledOnce();
     expect(rebaseShortFeedbackGap).toHaveBeenCalledOnce();
     expect(update.mock.calls[0]?.[1]).toBeCloseTo(.05);
     expect(diag.clockGapSkippedSeconds).toBeCloseTo(.050171);
     session.onCallbackSnapshot(sim);
     poll(488,33);
     expect(liveFrame).toHaveBeenCalledOnce();
     expect(diag.callbackRecoveries).toBeUndefined();
     telemetry.nativeSampleSequence++;
     telemetry.nativeSampleTimeUs+=60000;
     telemetry.routeSimTimeSec+=.05;
     Object.assign(telemetry,{nativePathIssuedMs:100455,routeStallMs:0,routeStallWaitMs:240,routeStallAgeMs:60});
     poll(538,23);
     expect(stop).not.toHaveBeenCalled();
     expect(diag.callbackRecoveries).toBe(1);
     expect(liveFrame).toHaveBeenCalledTimes(2);
     expect(diag.callbackEvents?.map(e=>e.action)).toEqual(['callback-gap','waiting','fresh-command','confirmed']);
   }finally{time.mockRestore();}
 });
 it('charges native time already spent before the first observed marker and ignores ordinary traffic',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const {session,sim,telemetry,poll,liveFrame,stop,diag}=tokyoDescent();
     time.mockReturnValue(100275);
     telemetry.routeStallMs=0;
     session.onCallbackSnapshot(sim);
     telemetry.routeStallMs=301;
     session.onCallbackSnapshot({...sim,livePlugin:{...sim.livePlugin!,session:12}});
     expect(diag.callbackEvents).toBeUndefined();
     expect(liveFrame).not.toHaveBeenCalled();
     telemetry.routeStallWaitMs=40;
     poll(313,38);
     expect(diag.callbackEvents?.[0]?.observationRemainingMs).toBe(122);
     poll(434,159);
     expect(stop).not.toHaveBeenCalled();
     poll(435,160);
     expect(stop).toHaveBeenCalledOnce();
     expect(liveFrame).not.toHaveBeenCalled();
   }finally{time.mockRestore();}
 });
 // Session 1797796927316, source a7a03cf. The previous runtime stopped
 // at +206 ms on sequence 53055. The grant and all later data are synthetic.
 function consecutiveFixture(grant=true){
   const f=dispatchFixture(),ack=99946;
   const {session,telemetry,sim}=f;
   Object.assign(session['run']!,{lastApplied:ack,lastStamp:53054,sent:new Map([[ack,{}]])});
   Object.assign(telemetry,{nativeSampleSequence:53054,nativePathIssuedMs:ack,routeStallWaitMs:0,routeStallAgeMs:0});
   const tick=(wall:number,age:number,arrival=false)=>{
     vi.mocked(Date.now).mockReturnValue(100000+wall);sim.lastHeartbeatAgeMs=age;
     if(arrival)session.onCallbackSnapshot(sim);else session.tick();
   };
   tick(305,306);
   Object.assign(telemetry,{nativeSampleSequence:53055,nativeSampleTimeUs:x.lastSource+414439,
     routeSimTimeSec:x.lastClock+.050171,routeStallMs:414,routeStallWindowMs:grant?636:undefined});
   tick(414,0,true);tick(431,17);tick(620,205);
   const nextFrame=(gap:number,patch:Partial<FlightTelemetry>={})=>{
     Object.assign(telemetry,{nativeSampleSequence:53056,nativeSampleTimeUs:x.lastSource+414439+gap*1000,
       routeSimTimeSec:x.lastClock+.100342,routeStallWaitMs:gap,...patch});
     tick(414+gap,0,true);
   };
   return {...f,tick,nextFrame};
 }
 it('reproduces the 206 ms expiry without a grant, then waits without issuing or integrating stale data',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const legacy=consecutiveFixture(false);
     expect(legacy.stop).toHaveBeenCalledWith(expect.stringContaining('observation deadline expired'));
     expect(legacy.diag.callbackEvents?.at(-1)).toMatchObject({sequence:53055,ackAgeMs:674,observationRemainingMs:-6});
     const {diag,liveFrame,stop,tick,update,rebaseShortFeedbackGap}=consecutiveFixture();
     expect(stop).not.toHaveBeenCalled();
     expect(diag.callbackEvents?.at(-1)).toMatchObject({action:'continued-silence',sequence:53055,heartbeatMs:205,observationRemainingMs:430});
     tick(1049,635);
     expect(stop).not.toHaveBeenCalled();
     tick(1050,636);
     expect(stop).toHaveBeenCalledOnce();
     expect(update).not.toHaveBeenCalled();expect(liveFrame).not.toHaveBeenCalled();
     expect(rebaseShortFeedbackGap).not.toHaveBeenCalled();
   }finally{time.mockRestore();}
 });
 it('uses only measured physics on the next delayed callback and requires a fresh applied command',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const gap of [207,300,414,635]){
       const {session,sim,telemetry,tick,nextFrame,diag,update,liveFrame,stop}=consecutiveFixture();
       nextFrame(gap);
       expect(stop).not.toHaveBeenCalled();expect(update).toHaveBeenCalledOnce();
       expect(update.mock.calls[0][1]).toBeCloseTo(.050171);
       expect(diag.clockGapSkippedSeconds).toBeCloseTo(.050171);
       expect(diag.callbackRecoveries).toBeUndefined();
       session.onCallbackSnapshot(sim);tick(414+gap+20,20);expect(liveFrame).toHaveBeenCalledOnce();
       telemetry.nativeSampleSequence++;telemetry.nativeSampleTimeUs+=50000;telemetry.routeSimTimeSec+=.05;
       Object.assign(telemetry,{routeStallMs:0,routeStallWaitMs:gap+50,routeStallAgeMs:50,
         nativePathIssuedMs:100414+gap,routeStallWindowMs:undefined});
       tick(414+gap+50,0);
       expect(stop).not.toHaveBeenCalled();expect(diag.callbackRecoveries).toBe(1);
       expect(liveFrame).toHaveBeenCalledTimes(2);
     }
   }finally{time.mockRestore();}
 });
 it('rejects late packets without a matching second native freeze or matching source and simulator clocks',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const patch of [{routeStallWindowMs:undefined},{routeStallWindowMs:637},{routeStallWaitMs:110},
       {routeStallWaitMs:240},{routeStallAgeMs:1},{nativeSampleSequence:53057},{routeSimTimeSec:x.lastClock+.050171},
       {routeSimTimeSec:x.lastClock+.151},{routeActive:0},{routeControlFault:1},{routeDirector:2},{nativePathIssuedMs:99947}]){
       const {nextFrame,stop,liveFrame,update}=consecutiveFixture();
       expect(stop).not.toHaveBeenCalled();nextFrame(300,patch);
       expect(stop).toHaveBeenCalledOnce();expect(liveFrame).not.toHaveBeenCalled();expect(update).not.toHaveBeenCalled();
     }
     const timeout=consecutiveFixture();timeout.nextFrame(300);timeout.tick(914,200);
     expect(timeout.stop).toHaveBeenCalledOnce();expect(timeout.liveFrame).toHaveBeenCalledOnce();
     expect(timeout.diag.callbackRecoveries).toBeUndefined();
   }finally{time.mockRestore();}
 });
 it('consumes the first ACK on arrival, ignores timer duplicates and rejects stale or mismatched confirmations',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const test of ['good','stale','wrong','late','fault','regressed','invalidAge']){
       const {tick,telemetry,nextFrame,stop,liveFrame,diag}=consecutiveFixture();
       nextFrame(300);
       expect(liveFrame).toHaveBeenCalledOnce();
       Object.assign(telemetry,{nativeSampleSequence:53057,nativeSampleTimeUs:telemetry.nativeSampleTimeUs+50000,
         routeSimTimeSec:telemetry.routeSimTimeSec+.05,routeStallMs:0,routeStallWindowMs:undefined,
         routeStallWaitMs:350,routeStallAgeMs:50,nativePathIssuedMs:100714});
       if(test==='wrong')telemetry.nativePathIssuedMs--;
       if(test==='fault')telemetry.routeControlFault=1;
       if(test==='regressed')telemetry.nativeSampleTimeUs-=50001;
       if(test==='invalidAge')telemetry.routeStallAgeMs=200;
       tick(714+(test==='late'?200:test==='stale'?180:50),test==='stale'?160:0,true);
       if(test==='good'){
         expect(stop).not.toHaveBeenCalled();expect(diag.callbackRecoveries).toBe(1);
         tick(774,10);tick(784,20);
         expect(liveFrame).toHaveBeenCalledTimes(2);expect(diag.callbackRecoveries).toBe(1);
       }else{
         expect(stop).toHaveBeenCalledOnce();expect(diag.callbackRecoveries).toBeUndefined();
         expect(liveFrame).toHaveBeenCalledOnce();
       }
     }
   }finally{time.mockRestore();}
 });
 it('never grants consecutive observation to a legacy, noninitial, excessive or paired stall',()=>{
   const marker={...first,routeStallMs:414,routeStallAgeMs:0,routeStallWaitMs:0,routeStallWindowMs:636};
   expect(callbackWindow(marker,x.lastClock,false)).toBe(636);
   expect(callbackWindow(marker,x.lastClock,true)).toBe(200);
   for(const patch of [{routeStallWindowMs:undefined},{routeStallWindowMs:637},{routeStallWindowMs:0},
     {routeStallAgeMs:2},{routeStallWaitMs:1},{routeSimTimeSec:x.lastClock+.101},{routeStallMs:1000}]){
     expect(callbackWindow({...marker,...patch},x.lastClock,false)).toBe(200);
   }
 });
 it('uses Tokyo descent callback timing and accepts only an on-time applied ACK even if polling runs later',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const elapsed of [177,200]){
       const {telemetry,sim,session,stop,liveFrame,diag}=dispatchFixture();
       const tick=(now:number,age:number,seq:number,source:number,physical:number,stall:number,ack:number)=>{
         time.mockReturnValue(now);sim.lastHeartbeatAgeMs=age;
         Object.assign(telemetry,{nativeSampleTimeUs:x.lastSource+source,nativeSampleSequence:x.lastSequence+seq,
           routeSimTimeSec:x.lastClock+physical,routeStallMs:stall,nativePathIssuedMs:ack});
         session.tick();
       };
       // Report 1797733420056, followed by a synthetic acknowledged frame.
       tick(100251,304,0,0,0,0,x.lastApplied);
       tick(100373,1,1,425656,.050171,425,x.lastApplied);
       tick(100486,24,2,515317,.100464,425,x.lastApplied);
       expect(liveFrame).toHaveBeenCalledOnce();
       expect(diag.callbackRecoveries).toBeUndefined();
       Object.assign(telemetry,{routeStallAgeMs:elapsed,routeStallWaitMs:113+elapsed});
       tick(100486+elapsed+35,35,3,539317+elapsed*1000,.151,0,100486);
       if(elapsed===177){
         expect(stop).not.toHaveBeenCalled();expect(diag.callbackRecoveries).toBe(1);
         expect(liveFrame).toHaveBeenCalledTimes(2);
       }else{
         expect(stop).toHaveBeenCalledOnce();expect(diag.callbackRecoveries).toBeUndefined();
       }
     }
   }finally{time.mockRestore();}
 });
 it('runs both verified callback interruptions through the live session without replaying a command',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     const {telemetry,sim,session,stop,liveFrame,rebaseShortFeedbackGap,diag}=dispatchFixture();
     let now=100000;
     const sample=(wall:number,physical:number,stall:number,ack:number)=>{
       now+=wall;time.mockReturnValue(now);
       telemetry.routeStallMs=stall;telemetry.nativePathIssuedMs=ack;
       telemetry.nativeSampleSequence++;telemetry.nativeSampleTimeUs+=wall*1000;
       telemetry.routeSimTimeSec+=physical;
       session.tick();
     };
     sample(400,.04,400,x.lastApplied);sample(60,.06,400,x.lastApplied);
     for(let j=0;j<10;j++)sample(64,.064,0,now);
     expect(diag.callbackRecoveries).toBe(1);
     const last=now-64;
     for(const age of [354,479]){
       sim.lastHeartbeatAgeMs=age;time.mockReturnValue(now+age);session.tick();
     }
     expect(liveFrame).toHaveBeenCalledTimes(11);
     sim.lastHeartbeatAgeMs=0;
     sample(964,.04,964,last);sample(60,.06,964,last);sample(64,.064,0,now);
     expect(stop).not.toHaveBeenCalled();
     expect(liveFrame).toHaveBeenCalledTimes(13);
     expect(diag.callbackRecoveries).toBe(2);
     expect(diag.clockGapSkippedSeconds).toBeCloseTo(.08);
     expect(rebaseShortFeedbackGap).toHaveBeenCalledTimes(2);
   }finally{time.mockRestore();}
 });
 it('dispatches once after independent observations and counts recovery only on a matching applied ACK',()=>{
   const time=vi.spyOn(Date,'now');
   try{
     for(const acknowledge of [true,false]){
       const {telemetry,sim,session,stop,liveFrame,rebaseShortFeedbackGap,update,diag}=dispatchFixture();
       const tick=(now:number,age:number,patch:Partial<FlightTelemetry>={})=>{
         time.mockReturnValue(now);sim.lastHeartbeatAgeMs=age;Object.assign(telemetry,patch);session.tick();
       };
       tick(100354,354);tick(100479,479);tick(100975,11,first);tick(100996,32);
       expect(stop).not.toHaveBeenCalled();expect(liveFrame).not.toHaveBeenCalled();expect(update).not.toHaveBeenCalled();
       tick(101036,11,second);
       expect(rebaseShortFeedbackGap).toHaveBeenCalledOnce();
       expect(update.mock.calls[0]?.[1]).toBeCloseTo(.061);
       expect(liveFrame).toHaveBeenCalledOnce();expect(diag.callbackRecoveries).toBeUndefined();
       tick(101060,35);
       expect(liveFrame).toHaveBeenCalledOnce();
       tick(101098,11,{routeStallMs:0,nativeSampleSequence:second.nativeSampleSequence+1,
         nativeSampleTimeUs:second.nativeSampleTimeUs+62000,routeSimTimeSec:second.routeSimTimeSec+.062,
         nativePathIssuedMs:acknowledge?101036:x.lastApplied});
       if(acknowledge){
         expect(stop).not.toHaveBeenCalled();expect(diag.callbackRecoveries).toBe(1);
         expect(liveFrame).toHaveBeenCalledTimes(2);
       }else{
         expect(stop).toHaveBeenCalledWith(expect.stringMatching(/not acknowledged/));
         expect(liveFrame).toHaveBeenCalledOnce();expect(diag.callbackRecoveries).toBeUndefined();
       }
     }
   }finally{time.mockRestore();}
 });
 it('anchors the observed 230.911 ms gap without a controller step and resumes on a fresh 60 ms physical interval',()=>{
   expect(enrouteGapStep(t,x)).toBe('anchor');
   expect(enrouteGapStep(t,{...x,anchor:a})).toBe('wait');
   expect(enrouteGapStep(next,{...x,now:100300,anchor:a})).toBe('resume');
   expect(controllerClockStep(next.routeSimTimeSec,a.clock,false)).toBeCloseTo(.06,10);
   expect(()=>controllerClockStep(t.routeSimTimeSec,x.lastClock,false)).toThrow(/interval/);
 });
 it('never renews the deadline, admits another long gap, or reuses duplicate identity',()=>{
   expect(enrouteGapStep(t,{...x,now:100450,anchor:a})).toBe('stop');
   expect(enrouteGapStep(next,{...x,now:100450,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...t,nativeSampleTimeUs:t.nativeSampleTimeUs!+1},{...x,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...next,routeSimTimeSec:148.32},{...x,now:100320,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...next,nativeSampleTimeUs:a.source},{...x,anchor:a})).toBe('stop');
   expect(enrouteGapStep({...t,routeSimTimeSec:148.16},x)).toBe('stop');
   expect(enrouteGapStep(t,{...x,lastRecovery:100000})).toBe('stop');
   expect(enrouteGapStep(t,{...x,recoveries:3})).toBe('stop');
 });
 it('rejects critical stages, nonnormal authority, faults and unsafe motion before and after anchoring',()=>{
   for(const stage of ['Preparing','Takeoff roll','Rotation','Initial climb','Approach','Final approach','Flare','Go-around','Rollout','Taxi in'])
     expect(enrouteGapStep(t,{...x,stage})).toBe('stop');
   expect(enrouteGapStep(t,{...x,eligible:false})).toBe('stop');
   expect(enrouteGapStep(t,{...x,age:151})).toBe('stop');
   for(const patch of [{routeHold:1},{routeFault:7},{routeControlFault:1},{routeChecks:17},{routeDirector:2},{autopilotServosOn:1},{onGround:1},{engineRunningLeft:0},{routeReverseDemand:.5},{aglFeet:1000},{rollDegrees:35},{indicatedAirspeedKnots:100},{standbyIasKt:280},{flapDeployRatio:.5},{gearDeploy0Ratio:1},{normalLoadG:2},{throttleRatio:NaN},{routeFmsLegSync:2}]){
     expect(enrouteGapStep({...t,...patch},x)).toBe('stop');
     expect(enrouteGapStep({...next,...patch},{...x,anchor:a})).toBe('stop');
   }
 });
});

import {verticalConflict,recordVerticalProfile} from './recovery-fms';
it('isolates the Tokyo FMS altitude change and records distinct native events without rewriting the route',()=>{
 const t={routeFmsAltitudeEvents:6,routeFmsAltitudeMismatchCount:2,routeFmsVerticalBlocked:1,routeFmsAltitudeIndex:5,
   routeFmsAltitudeExpected:34472,routeFmsAltitudeActual:30004,routeFmsAltitudeDelta:-4468} as FlightTelemetry;
 const diag:Pick<import('@xplane/shared').PhysicsFeedbackDiagnostics,'fmsAltitudeHistory'|'fmsAltitudeAudit'>={};
 recordVerticalProfile(diag,t,100,'Descent');
 recordVerticalProfile(diag,t,160,'Descent');
 expect(diag.fmsAltitudeHistory).toHaveLength(1);
 expect(diag.fmsAltitudeHistory?.[0]).toMatchObject({index:5,deltaFt:-4468,stage:'Descent',blocked:true});
 expect(verticalConflict({...t,routeFmsVerticalBlocked:0,routeFmsAltitudeMismatchCount:0})).toBe(true);
 expect(verticalConflict({routeFmsVerticalBlocked:0,routeFmsAltitudeDelta:1} as FlightTelemetry)).toBe(false);
 expect(t.routeFmsAltitudeExpected).toBe(34472);
});
