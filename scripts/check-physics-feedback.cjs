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
