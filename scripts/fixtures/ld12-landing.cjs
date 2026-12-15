// Explicit synthetic observations: exercises the reviewer, not X-Plane dynamics.
function ld12Fixture(session=1){
 const samples=[];const layout={nose:0,left:1,right:2};
 function row(clock,stage,ground,speedKt,overrides={}){
  const nose=ground===1&&clock>=13,main=ground===1;
  samples.push({clock,sequence:samples.length+1,stage,ground,active:1,hold:0,checks:0,wheels:{layout,nose,left:main,right:main},
   speedKt,sinkFpm:ground?0:-180,pitchDeg:4,bankDeg:1,pitchRate:0,normalG:ground?1.2:1.05,
   pitchRequest:0,pitchReadback:0,throttleRequest:0,throttleReadback:0,brakeRequest:ground?1:0,brakeLeft:ground?1:0,brakeRight:ground?1:0,
   spoilerRequest:ground?1:0,spoilerReadback:ground?1:0,expected:32767,matched:32767,mismatch:0,
   reverseRequest:0,reverseDemand:0,reverseReady:1,reverseState:0,reverseStowed:1,reverseLeft:0,reverseRight:0,
   targetSinkFpm:-180,targetPitch:4,decelEstimateMps2:ground?2.5:null,targetDecelMps2:ground?2.5:null,predictedStopMarginM:ground?400:null,runwayRemainingM:ground?1800:null,...overrides});
 }
 for(let i=0;i<60;i++)row(4+i*.09,'Final approach',0,125);
 for(let i=0;i<7;i++)row(9.37+i*.09,'Flare',0,120);
 for(let i=0;i<=280;i++){
  const time=10+i*.1,speed=Math.max(0,120-i*.5);
  const reverse=i>=5&&i<180;
  row(time,'Rollout',1,speed,{wheels:{layout,nose:time>=13,left:true,right:time>=10.1},reverseRequest:reverse?.6:0,reverseDemand:reverse?.6:0,reverseState:reverse?2:0,reverseStowed:reverse?0:1,reverseLeft:reverse?1:0,reverseRight:reverse?1:0});
 }
 const terminal={session,fresh:true,state:'stopped',paused:true,active:0,checks:17,fault:0,ground:1,speedKt:0,ap:0,autothrottle:0,reverseReady:1,reverseStowed:1,reverseLeft:0,reverseRight:0,wheels:{layout,nose:true,left:true,right:true}};
 return {revision:'ld12-1',samples,overflow:false,terminal};
}
// Synthetic LD-R29 evidence for historical reviewer tests, not a flight.
function ld29Fixture(session=1){
 const evidence=ld12Fixture(session);
 for(const s of evidence.samples){
  if(s.stage!=='Rollout')continue;
  s.throttleReadback=s.reverseDemand;
  s.forwardThrottleReadback=0;
  s.reversePhase=s.reverseDemand>0?'deployed':s.clock<10.5?'waiting':'stowed';
 }
 return evidence;
}
// Separate synthetic current-revision fixture, not an upgraded historical flight.
function ld35Fixture(session=1){
 const evidence=ld29Fixture(session);
 for(const s of evidence.samples){if(s.stage==='Flare')s.flareContext={aglFt:Math.max(1,10-(s.clock-9.37)*10),iasKt:145,massKg:70000,cgMac:24,flapRatio:.875,density:1.18,aoaDeg:5,targetIasKt:145};}
 return evidence;
}
// Synthetic native wheel-force observations for reviewer tests only.
function ld40Fixture(session=1){
 const evidence=ld35Fixture(session);
 for(const s of evidence.samples){
  s.wheelForceN=[s.wheels.nose?30000:0,s.wheels.left?200000:0,s.wheels.right?200000:0,0,0,0,0,0,0,0];
  const {nose,left,right}=s.wheels;
  s.wheelObservation={reason:'verified',source:'tire',raw:{radius:[.35,.56,.56,0,0,0,0,0,0,0],tireX:[0,-3,3,0,0,0,0,0,0,0],attachX:[0,-3,3,0,0,0,0,0,0,0],deploy:[1,1,1,0,0,0,0,0,0,0],ground:[Number(nose),Number(left),Number(right),0,0,0,0,0,0,0]}};
 }
 return evidence;
}
// Synthetic signed reverse observations, not a native physical flight.
function ld45Fixture(session=1){
 const evidence=ld40Fixture(session);
 for(const s of evidence.samples)s.reverseHandle=-s.reverseDemand;
 evidence.terminal.reverseHandle=0;
 return evidence;
}
// Synthetic paired engine observations and authenticated-path metadata for tests only.
function ld45DeepFixture(session=1){
 const evidence=ld45Fixture(session);
 for(const s of evidence.samples){s.engineThrustN=s.reverseDemand>0?[-10000,-9800]:[1000,1000];s.reverseSource={sourceUs:Math.round(s.clock*1000000),issuedMs:Math.round(s.clock*1000),attempt:0,ackRequest:s.reverseDemand,ackAttempt:0};}
 return evidence;
}
// Synthetic current deep landing fixture, not a physical simulator session.
function ld40DeepFixture(session=1){
 const evidence=ld45DeepFixture(session);
 for(const s of evidence.samples)if(s.stage==='Flare')s.flareContext.referenceKt=145;
 return evidence;
}
module.exports={ld12Fixture,ld29Fixture,ld35Fixture,ld40Fixture,ld45Fixture,ld45DeepFixture,ld40DeepFixture};
