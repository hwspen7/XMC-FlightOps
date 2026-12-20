const test = require('node:test');
const assert = require('node:assert/strict');
const {feedbackIssue,startupMayWait} = require('../runtime/apps/server/dist/live-flight/feedback.js');
const t = {routeActive:1,routeCapability:2,routeChecks:9,onGround:1,groundSpeedKnots:0,autopilotServosOn:0,autothrottleOn:0,nativePathIssuedMs:1000,nativeSampleSequence:1};
const sent = new Map([[1000,{}]]);
test('fresh acknowledged sample',()=>assert.equal(feedbackIssue(t,1100,25,sent,-1),''));
test('startup stale or missing acknowledgement is bounded',()=>{
  for(const issue of [feedbackIssue(t,1600,25,sent,-1),feedbackIssue({...t,nativePathIssuedMs:null},1100,25,sent,-1),feedbackIssue({...t,nativePathIssuedMs:999},1100,25,sent,-1)]){
    assert.equal(startupMayWait(t,25,100,issue),true);
    assert.equal(startupMayWait(t,25,2500,issue),false);
  }
});
test('startup cannot bypass stationary ownership or heartbeat',()=>{
  for(const patch of [{onGround:0},{groundSpeedKnots:null},{groundSpeedKnots:4},{routeChecks:1},{routeActive:0},{routeCapability:0},{autopilotServosOn:1},{autothrottleOn:1}]){
    assert.equal(startupMayWait({...t,...patch},25,100,'Command acknowledgement missing'),false);
  }
  assert.equal(startupMayWait(t,301,100,'Command acknowledgement missing'),false);
  assert.equal(startupMayWait(t,25,100,'Native physics capability unavailable'),false);
});
test('reject future, stale heartbeat and out-of-order feedback',()=>{
  assert.match(feedbackIssue(t,900,25,sent,-1),/future/);
  assert.match(feedbackIssue(t,1100,301,sent,-1),/Heartbeat stale/);
  assert.match(feedbackIssue(t,1100,25,sent,2),/Out-of-order/);
});

const {recoveryMode,nativeFaultName} = require('../runtime/apps/server/dist/live-flight/feedback.js');
// This test runs on a clean checkout before Install.cmd copies the vendored
// shared package. Resolve that exact package for the runtime protocol import.
const sharedPath = require.resolve('../runtime/vendor/xplane-shared');
const hook = require('node:module').registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '@xplane/shared' ? sharedPath : specifier, context);
  },
});
const {parseNativeTelemetry} = require('../runtime/apps/server/dist/native/native-protocol.js');
hook.deregister();
test('published failure IDs and digest agree with native sources and telemetry',()=>{
  const {failures,failureDigest,catalogDigits,canSchedule}=require(sharedPath);
  const header=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../native/xplane-plugin/include/xmc/failure_catalog.hpp'),'utf8');
  const ids=failures.map(f=>f[0]);
  assert.deepEqual([...header.matchAll(/"(rel_\w+)"/g)].map(m=>m[1]),ids);
  assert.ok(header.includes('"'+failureDigest+'"'));
  const catalog=failureDigest+'f'.repeat(catalogDigits);
  const buf=Buffer.from('XMT1|token|armed=0|incidentCatalog='+catalog+'|incidentApplied=64');
  assert.ok(parseNativeTelemetry(buf,'token'));
  assert.ok(canSchedule({incidentCatalog:catalog},ids.length-1));
});
test('314 ms preparing heartbeat is held safely; expiry is bounded',()=>{
  assert.equal(recoveryMode(t,314,0,314,'Heartbeat stale (314 ms)',false,true),'brake-hold');
  assert.equal(recoveryMode(t,1801,500,1801,'Heartbeat stale',false,true),'stop');
  assert.equal(recoveryMode(t,100,1800,1800,'Command acknowledgement stale',false,true),'stop');
});
test('moving or airborne recovery never refreshes stale commands',()=>{
  assert.equal(recoveryMode({...t,onGround:0},314,0,314,'Heartbeat stale',false,false),'observe-only');
  assert.equal(recoveryMode({...t,groundSpeedKnots:40},450,150,450,'Heartbeat stale',false,false),'stop');
  assert.equal(recoveryMode(t,314,0,314,'Heartbeat stale',true,false),'stop');
  assert.equal(recoveryMode({...t,routeChecks:0},314,0,314,'Heartbeat stale',false,true),'stop');
  assert.equal(recoveryMode(t,25,0,25,'Command acknowledgement does not match sent commands',false,true),'stop');
  assert.equal(recoveryMode({...t,routeFault:7},314,0,314,'Heartbeat stale',false,true),'stop');
});
test('native fault and rejection reason are decoded without packet contents',()=>{
  const token='TestToken123456789';
  let reasons=[];
  const packet=s=>Buffer.from('XMT1|'+token+'|armed=0|'+s);
  assert.equal(parseNativeTelemetry(packet('routeFault=7|routeActive=0'),token,x=>reasons.push(x)).values.routeFault,7);
  assert.equal(nativeFaultName(7),'command-watchdog-expired');
  assert.equal(parseNativeTelemetry(packet('routeFault=15|incidentAvailable=63|incidentApplied=0|incidentDirty=0'),token).values.incidentAvailable,63);
  assert.equal(nativeFaultName(15),'incident-write-or-readback-failed');
  assert.equal(parseNativeTelemetry(packet('routeFault=16'),token,x=>reasons.push(x)),null);
  assert.equal(parseNativeTelemetry(packet('onGround=7'),token,x=>reasons.push(x)),null);
  assert.equal(parseNativeTelemetry(packet('secretUnknownField=123'),token,x=>reasons.push(x)),null);
  assert.deepEqual(reasons,['invalid-field:routeFault','invalid-field:onGround','unknown-field']);
});

test('preparing hold tolerates measured simulator stall, not moving control',()=>{
  assert.equal(recoveryMode(t,563,0,563,'Heartbeat stale (563 ms)',false,true),'brake-hold');
  assert.equal(recoveryMode(t,1430,0,1430,'Heartbeat stale (1430 ms)',false,true),'brake-hold');
  assert.equal(recoveryMode({...t,routeHold:1},20,0,600,'Native stationary hold awaiting fresh command',false,true),'brake-hold');
  assert.equal(recoveryMode({...t,routeHold:1,onGround:0},20,0,600,'Native stationary hold awaiting fresh command',false,false),'stop');
  assert.equal(recoveryMode({...t,onGround:0},563,0,563,'Heartbeat stale',false,false),'stop');
  assert.equal(recoveryMode(t,20,0,1800,'Command acknowledgement stale',false,true),'stop');
  assert.equal(feedbackIssue({...t,routeHold:1},1100,20,sent,-1),'Native stationary hold awaiting fresh command');
});
test('native hold diagnostics are validated',()=>{
  const token='TestToken123456789';
  const packet=s=>Buffer.from('XMT1|'+token+'|armed=0|'+s);
  assert.deepEqual(parseNativeTelemetry(packet('routeHold=1|routeHoldCount=2|routeLoopGapMs=1430|routeCommandGapMs=563|routeLoopWorkUs=300|routeStaleCommands=3'),token).values,
    {routeHold:1,routeHoldCount:2,routeLoopGapMs:1430,routeCommandGapMs:563,routeLoopWorkUs:300,routeStaleCommands:3});
  assert.equal(parseNativeTelemetry(packet('routeHold=2'),token),null);
  assert.equal(parseNativeTelemetry(packet('routeLoopGapMs=-1'),token),null);
});

const {flightClockStep}=require('../runtime/apps/server/dist/live-flight/feedback.js');
test('simulator clock integration is bounded and independent of delivery time',()=>{
  assert.equal(flightClockStep(10,null,false),0);
  assert.ok(Math.abs(flightClockStep(10.08,10,false)-0.08)<1e-9);
  assert.equal(flightClockStep(10.8,10,false),0.2);
  assert.equal(flightClockStep(11,10,true),0);
  assert.equal(flightClockStep(11,11,false),0);
  assert.throws(()=>flightClockStep(9,10,false),/reset/);
  assert.throws(()=>flightClockStep(null,10,false),/unavailable/);
});
test('protocol 4 separates configured rate, flight clock and native correction counters',()=>{
  const token='TestToken123456789';
  const packet=s=>Buffer.from('XMT1|'+token+'|armed=0|'+s);
  const v=parseNativeTelemetry(packet('routeClockReady=1|routeSimRateSet=1|routeGroundRateSet=1|routeSimTimeSec=123.25|simRate=1.6|routeClockCorrections=2|routeBlockedCommands=7|routeFault=13'),token).values;
  assert.equal(v.routeSimRateSet,1);assert.equal(v.simRate,1.6);assert.equal(v.routeSimTimeSec,123.25);
  assert.equal(v.routeGroundRateSet,1);assert.equal(v.routeClockCorrections,2);assert.equal(v.routeBlockedCommands,7);
  assert.equal(nativeFaultName(13),'simulator-clock-lock-failed');
  assert.equal(parseNativeTelemetry(packet('routeClockReady=2'),token),null);
  assert.equal(parseNativeTelemetry(packet('routeSimTimeSec=-1'),token),null);
});

test('MCP protocol carries real guidance and preserves legacy OPS',()=>{
 const {encodeRoute,parseNativeTelemetry}=require('../runtime/apps/server/dist/native/native-protocol.js');
 const token='TestToken123456789', command={start:{lat:0,lon:10,course:90},initialize:false,inputs:{roll:0,pitch:0,yaw:0,throttle:0,brakes:1,gear:1,flap:.375,spoiler:0,lights:15},ops:{count:2,index:1,fix:{lat:0,lon:11,altitude:10000},engage:false,knots:240,selected:12000,tow:0,moment:0,park:false,ground:false,mcp:true,headingTrue:85,verticalFpm:1500}};
 const fields=encodeRoute(token,1000,1050,command).toString().split('|');
 assert.equal(fields[2],'MCP');assert.equal(fields.length,32);assert.deepEqual(fields.slice(-2),['85.00000','1500']);
 command.ops.mcp=false;assert.equal(encodeRoute(token,1000,1050,command).toString().split('|').length,30);
 const t=parseNativeTelemetry(Buffer.from('XMT1|'+token+'|armed=0|routeMcpReady=1|routeMcpStatus=15|routeMcpSpeed=240|routeMcpHeading=85|routeMcpAltitude=12000|routeMcpVertical=1500'),token);
 assert.equal(t.values.routeMcpStatus,15);assert.equal(t.values.routeMcpAltitude,12000);
 assert.equal(parseNativeTelemetry(Buffer.from('XMT1|'+token+'|armed=0|routeMcpStatus=16'),token),null);
});

test('ENV command preserves UTC day and seconds alongside MCP',()=>{
 const {encodeRoute,parseNativeTelemetry}=require('../runtime/apps/server/dist/native/native-protocol.js');
 const token='TestToken123456789', command={start:{lat:0,lon:10,course:90},initialize:false,inputs:{roll:0,pitch:0,yaw:0,throttle:0,brakes:1,gear:1,flap:.375,spoiler:0,lights:15},ops:{count:0,index:0,engage:false,knots:0,selected:0,tow:0,moment:0,park:false,ground:true,mcp:true,headingTrue:90,verticalFpm:0},historicalClock:{day:345,seconds:43200}};
 const fields=encodeRoute(token,1000,1050,command).toString().split('|');assert.equal(fields[2],'ENV');assert.equal(fields.length,34);assert.deepEqual(fields.slice(-2),['345','43200']);
 assert.equal(parseNativeTelemetry(Buffer.from('XMT1|'+token+'|armed=0|routeSceneryStatus=2|routeEnvironmentReady=1|routeEnvironmentSet=1'),token).values.routeSceneryStatus,2);
});

test('adaptive flight target shaping and detent hysteresis',()=>{
 const {smoothTarget,controlGains,flareBlend,scheduledFlap}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 const state={value:0,rate:0};
 for(let i=0;i<600;i++){const old=state.rate,value=state.value;smoothTarget(state,i<300?25:-25,.05,8,12,.6);assert.ok(Math.abs(state.rate)<=8+1e-9);assert.ok(Math.abs(state.rate-old)<=.6+1e-9);assert.ok(Math.abs(state.value-value)<=.4+1e-9);}
 assert.ok(Math.abs(state.value+25)<.1);
 assert.ok(controlGains(130,65000,0).p>controlGains(300,65000,0).p);
 assert.equal(flareBlend(15,15),0);assert.equal(flareBlend(0,15),1);
 assert.equal(scheduledFlap(3,5,184,true,false),3);assert.equal(scheduledFlap(3,5,180,true,false),5);
});

test('bounded energy priority and decrab feedforward',()=>{
 const {energyGuard,crosswindBlend}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 assert.equal(energyGuard(150,150,143,true).low,0);
 assert.equal(energyGuard(117,150,143,true).maxClimbMps,-4);
 assert.equal(crosswindBlend(100,180,90,1),2.5);
 assert.equal(crosswindBlend(100,0,90,1),-2.5);
 assert.equal(crosswindBlend(100,0,90,0),0);
});

test('trim telemetry is bounded and validated',()=>{
 const token='TestToken123456789',prefix='XMT1|'+token+'|armed=0|';
 assert.equal(parseNativeTelemetry(Buffer.from(prefix+'routeTrimReady=1|routeTrimState=2|routeTrimWrites=30'),token).values.routeTrimWrites,30);
 for(const x of ['routeTrimReady=2','routeTrimState=5','routeTrimWrites=-1','routeTrimWrites=1.5'])assert.equal(parseNativeTelemetry(Buffer.from(prefix+x),token),null);
});

test('gear geometry must be unambiguous and contact telemetry complete',()=>{
 const {gearContact}=require('../runtime/apps/server/dist/live-flight/gear-evidence.js');
 const t={};for(let i=0;i<10;i++){t['wheelRadius'+i]=0;t['wheelDeploy'+i]=0;t['wheelGround'+i]=0;t['wheelX'+i]=0;}
 for(const [i,x] of [[2,4],[5,0],[8,-4]]){t['wheelRadius'+i]=.5;t['wheelDeploy'+i]=1;t['wheelX'+i]=x;}
 assert.deepEqual(gearContact(t).layout,{nose:5,left:8,right:2});
 assert.equal(gearContact({...t,wheelGround8:1}).left,true);
 assert.equal(gearContact({...t,wheelGround5:null}),undefined);
 assert.equal(gearContact({...t,wheelX5:3}),undefined);
});

function identifyFixture(ResponseIdentifier, mode='normal') {
 const id=new ResponseIdentifier(),rates=[0,0,0],angles=[0,0,0],dt=.05;
 for(let i=0;i<4000;i++){
   const clock=i*dt,u=mode==='quiet'?[0,0,0]:[.22*Math.sin(clock*.83)+.13*Math.sin(clock*1.7),.25*Math.sin(clock*.67)+.12*Math.cos(clock*1.37),.19*Math.sin(clock*1.07)+.15*Math.cos(clock*.41)];
   id.observe({routeSimTimeSec:clock,indicatedAirspeedKnots:225,grossWeightKg:65000,flapDeployRatio:0,elevatorTrimRatio:0,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],pitchRateDegreesPerSecond:rates[0],rollRateDegreesPerSecond:rates[1],yawRateDegreesPerSecond:rates[2],pitchDegrees:angles[0],rollDegrees:angles[1],sideslipDegrees:angles[2],gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,onGround:0,aglFeet:5000,routeActive:1,routeChecks:9,autopilotServosOn:mode==='ap'?1:0,autothrottleOn:0,routeDirector:0});
   for(let k=0;k<3;k++){rates[k]+=dt*((mode==='reverse'?-1:1)*(12+4*k)*u[k]-(1.5+.2*k)*rates[k]-.35*angles[k]);angles[k]+=dt*rates[k];}
 }
 return id.report();
}

function currentLandingEvidence(session=1){
  const e={...require('./fixtures/ld12-landing.cjs').ld40DeepFixture(session),revision:'ld12-2'};
  e.samples.find(s=>s.ground===1).runwayLengthM=2300;
  return e;
}

function landingFixture(){
 const p={samples:100,seconds:10,maxPitchRate:2,maxRollRate:3,maxYawRate:1,maxAngularAcceleration:2,maxNormalG:1.1,maxNormalJerkGPerSec:.2,maxPitchTrackingError:1,maxBankTrackingError:1,maxIasError:2,maxGlideErrorM:1,maxLateralM:2,controlReversals:0,continuityBreaks:0};
 return {landingControlRevision:'flare-response-29',phases:{'Final approach':{...p},Flare:{...p},Rollout:{...p}},warnings:[],touchdown:{pitchDeg:4,bankDeg:1,headingErrorDeg:1,sinkFpm:-180,normalG:1.2},derotationSource:'wheel contact',derotationSeconds:3,gearEvidence:{layout:{nose:0,left:1,right:2},mainContactSeconds:10,bothMainContactSeconds:10.1,noseContactSeconds:13,bounces:0,continuityBreaks:0,noseFirst:false}};
}

test('passive response identification uses blocked holdout and rejects absent excitation or AP authority',()=>{
 const {ResponseIdentifier}=require('../runtime/apps/server/dist/live-flight/response-identification.js');
 const m=identifyFixture(ResponseIdentifier).regimes['clean/180-250/60-72t'];
 for(const [axis,k] of [['pitch',0],['roll',1],['yaw',2]]){assert.equal(m[axis].status,'observed-fit');assert.ok(Math.abs(m[axis].coefficients.input-(12+4*k))<.05);assert.ok(m[axis].validationR2>.99);}
 assert.equal(identifyFixture(ResponseIdentifier,'quiet').regimes['clean/180-250/60-72t'].pitch.status,'low-excitation');
 assert.equal(identifyFixture(ResponseIdentifier,'reverse').regimes['clean/180-250/60-72t'].pitch.status,'rejected');
 assert.equal(identifyFixture(ResponseIdentifier,'ap').acceptedPairs,0);
});
test('landing quality qualification cannot pass incomplete or unverified data',()=>{
 const {qualifyLanding}=require('../runtime/apps/server/dist/live-flight/landing-qualification.js'),q=landingFixture();
 assert.equal(qualifyLanding(q,true).status,'pass');assert.equal(qualifyLanding(q,false).status,'unverified');
 assert.equal(qualifyLanding({...q,derotationSource:'pitch proxy'},true).status,'unverified');
 assert.equal(qualifyLanding({...q,touchdown:{...q.touchdown,sinkFpm:-500}},true).status,'fail');
 assert.equal(qualifyLanding({...q,gearEvidence:{...q.gearEvidence,bounces:1}},true).status,'fail');
});

test('speed envelope, energy priority and landing reserve',()=>{
 const {speedEnvelope,limitSpeedTarget,landingReserve,energyAllocation}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 const state={value:300,rate:5},e=speedEnvelope(240,.8,10000,.375,1,210,340);
 assert.equal(e.ceiling,207);assert.equal(limitSpeedTarget(state,315,.05,e.ceiling,false),207);assert.ok(state.rate<=0);
 assert.deepEqual(energyAllocation(1,1,10,.1,true),{vertical:-4,throttle:.78});
 assert.equal(energyAllocation(0,1,-15,.8,true).vertical,-4);
 assert.ok(landingReserve(1000,1500,70)<0);assert.ok(landingReserve(400,3500,70)>0);
});

test('go-around configuration is gated by climb, airspeed and actual deployment',()=>{
 const {goAroundFlap,speedEnvelope}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 assert.equal(goAroundFlap(7,3,.875,-1,20,160),7);
 assert.equal(goAroundFlap(7,3,.875,2,20,160),5);
 assert.equal(goAroundFlap(5,3,.875,2,20,160),5);
 assert.equal(goAroundFlap(5,3,.625,2,20,160),3);
 assert.equal(speedEnvelope(170,.25,100,.875,1,null,null).ceiling,162);
});
function coupledFixture(CoupledIdentifier,quiet=false){
 const id=new CoupledIdentifier(),dt=.05,x=[110,0,3,0,0,0];
 let seed=92813,command=[0,0,0,.5],att=[3,0];
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
 for(let i=0;i<12000;i++){
  const clock=i*dt;
  if(!quiet){for(let j=0;j<4;j++)if(i%[11,17,23,37][j]===0)command[j]=(j===3?.5:0)+(j===3?.23:.42)*random();
   if(i%31===0)att[0]=3+4*random();if(i%43===0)att[1]=7*random();}
  const tas=Math.hypot(x[0],x[1],x[2]),u=command,pitch=att[0],bank=att[1];
  id.observe({routeSimTimeSec:clock,indicatedAirspeedKnots:220,trueAirspeedKnots:tas*1.94384449,angleOfAttackDegrees:Math.atan2(x[2],x[0])*180/Math.PI,sideslipDegrees:Math.asin(x[1]/tas)*180/Math.PI,
    grossWeightKg:65000,flapDeployRatio:0,elevatorTrimRatio:0,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],throttleRatio:u[3],pitchDegrees:pitch,rollDegrees:bank,
    rollRateDegreesPerSecond:x[3],pitchRateDegreesPerSecond:x[4],yawRateDegreesPerSecond:x[5],gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,onGround:0,aglFeet:5000,routeActive:1,routeChecks:9,autopilotServosOn:0,autothrottleOn:0,routeDirector:0});
  const d=[-.6*(x[0]-110)+.3*x[2]+5*(u[3]-.5)+.5*u[0]-.15*pitch,-.8*x[1]+.15*x[3]+2*u[2]+.4*u[1]+.04*bank,-.9*(x[2]-3)+.07*x[4]+2*u[0]-.08*pitch,
    -1.1*x[3]+.12*x[5]+13*u[1]+2*u[2]+.03*bank,-1.3*x[4]+.1*x[2]+16*u[0]+.9*u[1]-.08*pitch,-1.2*x[5]+.18*x[3]+11*u[2]+1.7*u[1]+.08*x[1]];
  for(let k=0;k<6;k++)x[k]+=dt*d[k];
 }
 return id.report();
}

test('coupled six-state fit requires independent excitation and holdout quality',()=>{
 const {CoupledIdentifier}=require('../runtime/apps/server/dist/live-flight/coupled-identification.js');
 const m=coupledFixture(CoupledIdentifier).regimes['clean/180-250/60-72t'];
 assert.equal(m.status,'observed-fit');assert.ok(m.validation.every(x=>x.r2>.85));
 assert.ok(Math.abs(m.coefficients[3][8]-13)<2);assert.ok(Math.abs(m.coefficients[3][9]-2)<1);
 assert.notEqual(coupledFixture(CoupledIdentifier,true).regimes['clean/180-250/60-72t'].status,'observed-fit');
});

test('offline gain screening rejects an unvalidated fit and bounds candidate changes',()=>{
 const {screenGain}=require('../runtime/apps/server/dist/live-flight/gain-screening.js');
 const m=identifyFixture(require('../runtime/apps/server/dist/live-flight/response-identification.js').ResponseIdentifier).regimes['clean/180-250/60-72t'].pitch;
 const base={p:.065,d:.08},s=screenGain(m,base,'pitch');
 assert.notEqual(s.status,'unverified');assert.equal(s.cases,54);
 if(s.candidate){assert.ok(s.candidate.p>=base.p*.8&&s.candidate.p<=base.p*1.2);assert.equal(s.candidateScore.passed,true);}
 assert.equal(screenGain({...m,status:'rejected'},base,'pitch').status,'unverified');
});

test('wind loss, normal brake rate and conditional airborne recovery limits',()=>{
 const {disturbanceStep,rolloutBrake,bounceRecoverable}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 const s={iasRate:0,windRate:0,seconds:0};for(let i=0;i<30;i++)assert.equal(disturbanceStep(s,.1,150,20,143,-3,true),false);
 let loss=false;for(let i=0;i<30;i++){const detected=disturbanceStep(s,.1,150-i*.8,20-i*.75,143,-6.5,true);loss=loss||detected;}assert.equal(loss,true);
 const b={decel:0};assert.ok(rolloutBrake(b,65,2500,0,.1,true)<=.080001);assert.equal(rolloutBrake(b,65,2500,.4,0,true),.4);assert.equal(rolloutBrake(b,65,400,.1,.1,true),1);
 assert.equal(bounceRecoverable(148,143,5,1,2200,70,2,5,0,false,0,true,1,0,50),true);
 assert.equal(bounceRecoverable(148,143,5,1,2200,70,2,5,NaN,false,0,true,1,0,50),false);
});

test('shaped state bounds and flap deployment interlock',()=>{
 const {boundTarget,flapExtensionAllowed}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 const s={value:25,rate:10};assert.equal(boundTarget(s,-3,3),3);assert.equal(s.rate,0);
 assert.equal(flapExtensionAllowed(5,7,.375,155,235),5);
 assert.equal(flapExtensionAllowed(5,7,.625,164,235),5);
 assert.equal(flapExtensionAllowed(5,7,.625,160,235),7);
});

test('arrival exit closed-loop brake and thrust exclusion',()=>{
 const {exitControl}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js'),s={decel:0,brake:0,throttle:0};
 assert.ok(exitControl(s,45,900,1800,.1,true).brake<=.085001);
 assert.equal(exitControl(s,45,100,500,.1,true).brake,1);
 assert.deepEqual(exitControl(s,45,100,500,.1,false),{brake:0,throttle:0,spoiler:0});
});

test('actual flight evidence matrix does not equate route completion with qualification',()=>{
 const {review,suite}=require('./qualify-actual-flight.cjs');
 const q={...landingFixture(),landingRolloutEvidence:currentLandingEvidence()};
 const r={touchdown:{along:500},sourceCommit:'a'.repeat(40),session:1,playerModel:'Test simulator model',completed:true,stopConfirmed:true,gaps:[],terrainSamples:100,feedbackDiagnostics:{finalSimRateSet:1,finalGroundRateSet:1,finalNativeFault:'none'},flightQuality:{...q,observedEnvironment:{finalSamples:200,minCrosswindKt:0,maxCrosswindKt:0,minHeadwindKt:0,maxHeadwindKt:0}}};
 assert.equal(review(r).status,'PASS');assert.equal(suite([r]).status,'UNVERIFIED');
 const late=structuredClone(r);late.touchdown.along=1000;
 late.flightQuality.landingRolloutEvidence.samples.find(s=>s.ground===1).runwayLengthM=2800;
 assert.equal(review(late).status,'FAIL');
 const fast=structuredClone(r);fast.flightQuality.landingRolloutEvidence.samples.find(s=>s.wheels.nose).pitchRate=-2.4;
 assert.equal(review(fast).status,'FAIL');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingRolloutEvidence:{...q.landingRolloutEvidence,revision:'ld12-1'}}}).status,'UNVERIFIED');
 const missingIdentity=structuredClone(r);delete missingIdentity.flightQuality.landingRolloutEvidence.samples[0].reverseSource;
 assert.equal(review(missingIdentity).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:undefined}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-4'}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-5'}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-6'}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-7'}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-8'}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-9'}}).status,'UNVERIFIED');
  assert.equal(review({...r,flightQuality:{...r.flightQuality,landingControlRevision:'flare-response-10'}}).status,'UNVERIFIED');
 const withoutContext=structuredClone(r);delete withoutContext.flightQuality.landingRolloutEvidence.samples.find(x=>x.stage==='Flare').flareContext;
 assert.equal(review(withoutContext).status,'UNVERIFIED');
 assert.equal(review({...r,session:null}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...r.flightQuality,landingRolloutEvidence:undefined,landingQualification:{status:'pass',failures:[],missing:[]}}}).status,'UNVERIFIED');
 assert.equal(review({...r,stopConfirmed:false}).status,'FAIL');
 assert.equal(review({...r,feedbackDiagnostics:{}}).status,'UNVERIFIED');
 assert.equal(review({...r,flightQuality:{...q,observedEnvironment:undefined}}).status,'UNVERIFIED');
 const winds=[[9,11,0,1],[-11,-9,0,1],[0,1,9,11],[0,1,-5,-4]];
 const other=winds.map((w,i)=>({...r,session:i+2,flightQuality:{...r.flightQuality,landingRolloutEvidence:currentLandingEvidence(i+2),observedEnvironment:{finalSamples:200,minCrosswindKt:w[0],maxCrosswindKt:w[1],minHeadwindKt:w[2],maxHeadwindKt:w[3]}}}));
 assert.equal(suite([r,...other]).status,'PASS');
 assert.equal(suite([r,...other.map(x=>({...x,session:1}))]).status,'UNVERIFIED');
});
function nonlinearFixture(CoupledIdentifier,quiet=false){
 const id=new CoupledIdentifier(),dt=.05,x=[110,0,3,0,0,0];
 let seed=92813,command=[0,0,0,.5],att=[3,0];
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
 for(let i=0;i<12000;i++){
  const clock=i*dt;
  if(!quiet){for(let j=0;j<4;j++)if(i%[11,17,23,37][j]===0)command[j]=(j===3?.5:0)+(j===3?.23:.42)*random();
   if(i%31===0)att[0]=3+4*random();if(i%43===0)att[1]=7*random();}
  const tas=Math.hypot(x[0],x[1],x[2]),u=command,pitch=att[0],bank=att[1];
  id.observe({routeSimTimeSec:clock,indicatedAirspeedKnots:220,trueAirspeedKnots:tas*1.94384449,angleOfAttackDegrees:Math.atan2(x[2],x[0])*180/Math.PI,sideslipDegrees:Math.asin(x[1]/tas)*180/Math.PI,
    grossWeightKg:65000,flapDeployRatio:0,elevatorTrimRatio:0,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],throttleRatio:u[3],pitchDegrees:pitch,rollDegrees:bank,
    rollRateDegreesPerSecond:x[3],pitchRateDegreesPerSecond:x[4],yawRateDegreesPerSecond:x[5],gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,onGround:0,aglFeet:5000,routeActive:1,routeChecks:9,autopilotServosOn:0,autothrottleOn:0,routeDirector:0});
  const d=[-.6*(x[0]-110)+.3*x[2]+5*(u[3]-.5)+.5*u[0]-.15*pitch,-.8*x[1]+.15*x[3]+2*u[2]+.4*u[1]+.04*bank,-.9*(x[2]-3)+.07*x[4]+2*u[0]-.08*pitch,
    -1.1*x[3]+.12*x[5]+13*u[1]+2*u[2]+.03*bank,-1.3*x[4]+.1*x[2]+16*u[0]+.9*u[1]-.08*pitch,-1.2*x[5]+.18*x[3]+11*u[2]+1.7*u[1]+.08*x[1]];
  d[3]+=16*u[1]*u[2];d[4]+=18*u[0]*u[3];d[5]+=13*u[1]*u[2];
  for(let k=0;k<6;k++)x[k]+=dt*d[k];
 }
 return id.report();
}


test('nonlinear model competes with linear fit on identical holdout',()=>{
 const {CoupledIdentifier}=require('../runtime/apps/server/dist/live-flight/coupled-identification.js');
 const m=nonlinearFixture(CoupledIdentifier).regimes['clean/180-250/60-72t'];
 assert.equal(m.nonlinear.status,'observed-fit');assert.equal(m.nonlinear.predictors.length,15);
 assert.equal(m.nonlinear.coefficients.length,6);assert.equal(m.nonlinear.coefficients[0].length,15);
 assert.equal(m.preferred,'nonlinear');
 assert.notEqual(nonlinearFixture(CoupledIdentifier,true).regimes['clean/180-250/60-72t'].nonlinear.status,'observed-fit');
});

test('controller cross-session gate never activates gains from supplied reports',()=>{
 const {analyze,validModel}=require('./qualify-controller.cjs');
 assert.equal(analyze([]).activation,'BLOCKED');
 assert.equal(validModel({status:'observed-fit'}),false);
 const q={...landingFixture(),landingRolloutEvidence:currentLandingEvidence()};
 const base={touchdown:{along:500},session:1,playerModel:'Test simulator',completed:true,stopConfirmed:true,gaps:[],terrainSamples:100,feedbackDiagnostics:{finalSimRateSet:1,finalGroundRateSet:1,finalNativeFault:'none'},flightQuality:{...q,controllerEvidenceVersion:'adaptive-7-nonlinear-1',observedEnvironment:{finalSamples:200,minCrosswindKt:0,maxCrosswindKt:0,minHeadwindKt:0,maxHeadwindKt:0}}};
 const model=nonlinearFixture(require('../runtime/apps/server/dist/live-flight/coupled-identification.js').CoupledIdentifier).regimes['clean/180-250/60-72t'];
 assert.equal(validModel(model.nonlinear),true);
 const ri=identifyFixture(require('../runtime/apps/server/dist/live-flight/response-identification.js').ResponseIdentifier);
 ri.coupled={regimes:{'clean/180-250/60-72t':model}};
 base.flightQuality.responseIdentification=ri;
 const other=session=>({...base,session,flightQuality:{...base.flightQuality,landingRolloutEvidence:currentLandingEvidence(session)}});
 const a=analyze([base,other(2),other(3)]);
 assert.equal(a.activation,'BLOCKED');assert.equal(a.regimes[0].nonlinearFitCoverage,'REPEATED OBSERVATIONAL FIT');
 const b=analyze([base,base,base]);assert.equal(b.regimes[0].sessions.length,1);assert.equal(b.rejected.length,2);
});

test('vertical disturbance monitoring is independent of horizontal wind and rejects transients',()=>{
 const {verticalDisturbanceStep}=require('../runtime/apps/server/dist/live-flight/guidance-shaping.js');
 const s={seconds:0};for(let i=0;i<40;i++)assert.equal(verticalDisturbanceStep(s,.05,-4,-4,true),false);
 for(let i=0;i<10;i++)assert.equal(verticalDisturbanceStep(s,.05,-10,-4,true),false);
 let detected=false;for(let i=0;i<60;i++){const d=verticalDisturbanceStep(s,.05,-11,-4,true);detected=detected||d;}
 assert.equal(detected,true);assert.equal(verticalDisturbanceStep(s,0,-11,-4,true),true);assert.equal(verticalDisturbanceStep(s,.05,-11,-4,false),false);
});

test('mission profile is independent of archived altitude and speed',()=>{
 const {RoutePilot}=require('../runtime/apps/server/dist/live-flight/route.js');
 const r={lat:0,lon:0,course:90,length:3500,width:50,elevation:0,name:'A'};
 const plan={departure:r,arrival:{...r,lon:.55,name:'B'},first:1,last:3,distanceM:61000};
 const path=[0,.02,.2,.53,.553].map((lon,i)=>({lat:0,lon,at:i*60000,mslM:i*1000,speedMps:80,climbMps:3,track:90,ground:i===0||i===4}));
 const a=new RoutePilot(path,plan,false,true),b=new RoutePilot(path.map(p=>({...p,mslM:p.mslM+9000,speedMps:200,climbMps:25})),plan,false,true);
 assert.deepEqual(a.path.points.map(p=>[p.mslM,p.speedMps]),b.path.points.map(p=>[p.mslM,p.speedMps]));
 assert.notDeepEqual(a.path.points.map(p=>p.mslM),path.map(p=>p.mslM));
});

test('aircraft health uses measured baselines and labeled performance fallback',()=>{
 const {AircraftMonitor}=require('../runtime/apps/server/dist/live-flight/aircraft-health.js'),eq=assert.equal;
 const m=new AircraftMonitor(),t={onGround:1,groundSpeedKnots:0,engineRunningLeft:1,engineRunningRight:1,electricalBusVolts:28,hydraulicPressure1Raw:3000,hydraulicPressure2Raw:3000,grossWeightKg:68000,fuelWeightKg:9000,fuelFlowLeftKgS:.4,fuelFlowRightKgS:.4};
  eq(m.observe(t,0).electrical,'unknown');
  for(let i=0;i<25;i++)m.observe(t,.1);
  eq(m.observe(t,.1).electrical,'normal');
  const air={...t,onGround:0,groundSpeedKnots:220,altitudeFeet:20000,cabinAltitudeFeet:7000};
  const bad={...air,electricalBusVolts:10,hydraulicPressure1Raw:500,hydraulicPressure2Raw:500};
  for(let i=0;i<20;i++)eq(m.observe(bad,.1).flags.length,0);
  for(let i=0;i<25;i++)m.observe(bad,.1);
  eq(m.observe(bad,0).flags.includes('Both hydraulic indications low'),true);
  eq(m.observe({...bad,electricalBusVolts:null},.1).electrical,'unknown');
  const perf=m.observe({...air,grossWeightKg:NaN,fuelWeightKg:-1},.1).performance;
  eq(perf.massSource,'last-valid');eq(perf.massKg,68000);eq(perf.fuelKg,null);
  for(let i=0;i<85;i++)m.observe(air,.1);
  eq(m.observe(air,.1).flags.length,0);
});

test('configuration readback and observed fuel integration are independently bounded',()=>{
 const {AircraftMonitor}=require('../runtime/apps/server/dist/live-flight/aircraft-health.js'),eq=assert.equal;
 const m=new AircraftMonitor();
 const t={gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,flapDeployRatio:0,fuelFlowLeftKgS:.4,fuelFlowRightKgS:.6};
 const command={gear:1,flap:.375};
 for(let i=0;i<100;i++)eq(m.observe(t,.1,command).gear,'suspect');
 for(let i=0;i<170;i++)m.observe(t,.1,command);
 let h=m.observe(t,.1,command);eq(h.gear,'degraded');eq(h.flap,'degraded');
 eq(h.flags.includes('Gear readback mismatch'),true);
 eq(Math.abs(h.performance.flowIntegratedKg-h.performance.flowObservedSeconds)<1e-6,true);
 eq(m.observe({...t,gearDeploy2Ratio:null},.1,command).gear,'unknown');
 for(let i=0;i<25;i++)h=m.observe({...t,gearDeploy0Ratio:1,gearDeploy1Ratio:1,gearDeploy2Ratio:1,flapDeployRatio:.375},.1,command);
 eq(h.gear,'normal');eq(h.flap,'normal');
 const old=h.performance.flowIntegratedKg;
 h=m.observe({...t,fuelFlowLeftKgS:null},.1,command);
 eq(h.performance.flowIntegratedKg,old);eq(h.performance.flowGapSamples>0,true);
});

test('confirmed system faults survive missing telemetry and mass discontinuities cannot retune flight',()=>{
 const {AircraftMonitor}=require('../runtime/apps/server/dist/live-flight/aircraft-health.js'),eq=assert.equal;
 const m=new AircraftMonitor();
 const ground={onGround:1,groundSpeedKnots:0,engineRunningLeft:1,engineRunningRight:1,electricalBusVolts:28,hydraulicPressure1Raw:3000,hydraulicPressure2Raw:3000,grossWeightKg:68000};
 for(let i=0;i<25;i++)m.observe(ground,.1);
 const air={...ground,onGround:0,groundSpeedKnots:230,altitudeFeet:20000,cabinAltitudeFeet:7000};
 for(let i=0;i<45;i++)m.observe({...air,electricalBusVolts:5,hydraulicPressure1Raw:500,hydraulicPressure2Raw:500},.1);
 const lost=m.observe({...air,electricalBusVolts:null,hydraulicPressure1Raw:null,hydraulicPressure2Raw:null,grossWeightKg:42000},.1);
 eq(lost.electrical,'unknown');eq(lost.hydraulic1,'unknown');
 eq(lost.flags.includes('Low measured electrical bus'),true);eq(lost.flags.includes('Both hydraulic indications low'),true);
 eq(lost.performance.massSource,'last-valid');eq(lost.performance.massKg,68000);eq(lost.performance.massDiscontinuity,true);
 for(let i=0;i<40;i++)m.observe(air,.1);
 eq(m.observe(air,.1).flags.length,2);
 for(let i=0;i<45;i++)m.observe(air,.1);
 eq(m.observe({...air,grossWeightKg:67999},.1).flags.length,0);
 eq(m.observe({...air,grossWeightKg:67999},.1).performance.massSource,'measured');
});

test('landing evidence requires finite continuous phases and complete independent wheel sequence',()=>{
 const {qualifyLanding}=require('../runtime/apps/server/dist/live-flight/landing-qualification.js'),q=landingFixture();
 assert.equal(qualifyLanding(q,true).status,'pass');
 assert.equal(qualifyLanding({...q,gearEvidence:{...q.gearEvidence,bounces:undefined}},true).status,'unverified');
 assert.equal(qualifyLanding({...q,gearEvidence:{...q.gearEvidence,noseFirst:undefined}},true).status,'unverified');
 assert.equal(qualifyLanding({...q,gearEvidence:{...q.gearEvidence,bothMainContactSeconds:14}},true).status,'fail');
 assert.equal(qualifyLanding({...q,phases:{...q.phases,Flare:{...q.phases.Flare,seconds:NaN}}},true).status,'unverified');
 assert.equal(qualifyLanding({...q,gearEvidence:{...q.gearEvidence,layout:{nose:0,left:0,right:2}}},true).status,'unverified');
});

test('LD-12 built offline reviewer recomputes complete synthetic rollout and rejects forged summaries or terminal state',()=>{
 const {qualifyLandingReport}=require('../runtime/apps/server/dist/live-flight/landing-rollout-evidence.js');
 const make=()=>({touchdown:{along:500},session:1,completed:true,stopConfirmed:true,surfaceMode:'runway-to-runway',flightQuality:{...landingFixture(),landingRolloutEvidence:currentLandingEvidence(),landingQualification:{status:'pass',failures:[],missing:[]}}});
 assert.equal(qualifyLandingReport(make()).status,'pass');
 const missing=make();missing.flightQuality.landingRolloutEvidence.samples.forEach(x=>{x.reverseLeft=null;x.reverseRight=null;});
 assert.equal(qualifyLandingReport(missing).status,'unverified');
 const bad=make();bad.flightQuality.landingRolloutEvidence.samples.find(x=>x.stage==='Flare').reverseDemand=.6;
 assert.equal(qualifyLandingReport(bad).status,'fail');
 const early=make();early.flightQuality.landingRolloutEvidence.samples.splice(-90);
 assert.equal(qualifyLandingReport(early).status,'unverified');
 const other=make();other.flightQuality.landingRolloutEvidence.terminal.session=2;
 assert.equal(qualifyLandingReport(other).status,'unverified');
 const hard=make();hard.flightQuality.landingRolloutEvidence.samples.find(x=>x.stage==='Rollout').normalG=1.63;
 assert.equal(qualifyLandingReport(hard).status,'fail');
});

const cleanDescentFrame={routeActive:1,routeCapability:1,routeHold:0,routeFault:0,routeControlFault:0,routeChecks:9,
    routeDirector:0,autopilotServosOn:0,autothrottleOn:0,onGround:0,engineRunningLeft:1,engineRunningRight:1,
    routeReverseStowed:1,routeReverseDemand:0,aglFeet:33000,indicatedAirspeedKnots:270,pilotIasKt:270,
    copilotIasKt:270,standbyIasKt:270,pitchDegrees:1,rollDegrees:0,pitchRateDegreesPerSecond:0,
    rollRateDegreesPerSecond:0,yawRateDegreesPerSecond:0,normalLoadG:1,verticalSpeedFpm:-950,
    flapDeployRatio:0,gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,simJoystickPitchRatio:0,
    simJoystickRollRatio:0,rudderRatio:0,throttleRatio:.5,routeStallMs:301,routeStallWaitMs:0,
    nativeSampleSequence:42035,nativeSampleTimeUs:1301141,routeSimTimeSec:100.050171,nativePathIssuedMs:9811};

test('shipped callback policy waits on the Tokyo duplicate and expires without a new observation',()=>{
  const {callbackStep}=require('../runtime/apps/server/dist/live-flight/feedback.js');
  // Report 1797740147644 supplied the timing. Flight state is synthetic.
  const frame={...cleanDescentFrame};
  const ctx={stage:'Descent',eligible:true,now:10313,age:38,lastFeedback:10000,lastClock:100,
    lastSource:1000000,lastSequence:42034,lastApplied:9811,lastRecovery:0,recoveries:0,anchor:null,sent:new Map([[9811,{}]])};
  assert.equal(callbackStep(frame,ctx),'anchor');
  const anchor={clock:frame.routeSimTimeSec,sequence:42035,source:1301141,ack:9811,deadline:10475,telemetry:frame};
  assert.equal(callbackStep(frame,{...ctx,anchor,now:10438,age:163}),'wait');
  assert.equal(callbackStep(frame,{...ctx,anchor,now:10475,age:200}),'stop');
});

test('shipped native decoder and recovery policy agree on the 414 ms descent interruption',()=>{
  const {callbackStep,callbackWindow}=require('../runtime/apps/server/dist/live-flight/feedback.js');
  const read=(wait)=>parseNativeTelemetry(Buffer.from('XMT1|token|armed=0|routeStallMs=414|routeStallWindowMs=636|routeStallAgeMs=0|routeStallWaitMs='+wait),'token').values;
  const first={...cleanDescentFrame,...read(0),nativeSampleSequence:53055,nativeSampleTimeUs:1414439,nativePathIssuedMs:9946};
  const ctx={stage:'Descent',eligible:true,now:10414,age:0,lastFeedback:10000,lastClock:100,
    lastSource:1000000,lastSequence:53054,lastApplied:9946,lastRecovery:0,recoveries:0,anchor:null,sent:new Map([[9946,{}]])};
  assert.equal(callbackStep(first,ctx),'anchor');
  const window=callbackWindow(first,ctx.lastClock,false);
  assert.equal(window,636);
  const anchor={clock:first.routeSimTimeSec,sequence:53055,source:1414439,ack:9946,deadline:ctx.now+window,telemetry:first};
  assert.equal(callbackStep(first,{...ctx,anchor,now:10620,age:205}),'wait');
  // The archive stopped here. Subsequent native timings and physics are synthetic.
  for(const ms of [207,250,300,414,500,635,636,637]){
    const next={...first,...read(ms),nativeSampleSequence:53056,nativeSampleTimeUs:1414439+ms*1000,routeSimTimeSec:100.100342};
    const state={...ctx,anchor,now:ctx.now+ms};
    assert.equal(callbackStep(next,state),ms<636?'resume':'stop');
    assert.equal(callbackStep({...next,routeStallWindowMs:null},state),'stop');
    assert.equal(callbackStep({...next,nativeSampleSequence:53057},state),'stop');
  }
});

test('shipped runtime handles consecutive accelerated descent samples and never integrates the missing interval',()=>{
  const {enrouteGapStep,controllerClockStep}=require('../runtime/apps/server/dist/live-flight/feedback.js');
  // Report 1797799397075 supplies simulator timing. Packet spacing, scenery
  // ages, command timestamps and aircraft state are controlled test inputs.
  const sample=(seq,clock,ms)=>({...cleanDescentFrame,...parseNativeTelemetry(Buffer.from(
    'XMT1|token|armed=0|routeStallMs=0|routeClockReady=1|routeSimRateSet=1|routeGroundRateSet=1'+
    '|routeSceneryLoadAgeMs='+(ms-11)+'|nativeSampleSequence='+seq+'|nativeSampleTimeUs='+(1000000+ms*1000)+
    '|routeSimTimeSec='+clock),'token').values,nativePathIssuedMs:9683});
  const ctx={stage:'Descent',eligible:true,now:10062,age:0,lastFeedback:10000,lastClock:1285.714478,
    lastSource:1000000,lastSequence:45834,lastApplied:9683,lastRecovery:0,recoveries:1,anchor:null};
  const first=sample(45835,1285.965820,62),next=sample(45836,1286.217041,124);
  assert.equal(enrouteGapStep(first,ctx),'anchor');
  const anchor={clock:first.routeSimTimeSec,sequence:45835,source:1062000,ack:9683,deadline:10450,telemetry:first};
  const state={...ctx,anchor,now:10124};
  assert.equal(enrouteGapStep(first,state),'wait');
  assert.equal(enrouteGapStep(next,state),'rebase');
  assert.throws(()=>controllerClockStep(next.routeSimTimeSec,anchor.clock,false),/interval/);
  assert.equal(controllerClockStep(next.routeSimTimeSec,next.routeSimTimeSec,false),0);
  assert.equal(enrouteGapStep(next,{...state,now:10134}),'stop'); // 451 ms ACK
  assert.equal(enrouteGapStep({...next,routeSceneryLoadAgeMs:null},state),'stop');
  assert.equal(enrouteGapStep({...next,routeFault:7},state),'stop');
  assert.equal(enrouteGapStep(next,{...state,stage:'Final'}),'stop');
});
