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
const {parseNativeTelemetry} = require('../runtime/apps/server/dist/native/native-protocol.js');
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
  assert.equal(parseNativeTelemetry(packet('routeFault=13'),token,x=>reasons.push(x)),null);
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
