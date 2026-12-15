import {it,expect} from 'vitest';
import type {RecoveryFlightFrame,LandingTransitionFrame,LandingRolloutSample} from '@xplane/shared';
import {qualifyRecoveryContact} from './recovery-contact-evidence';
function fixture(){
 const runway={name:'TEST 36',lat:0,lon:0,course:0,length:3500,width:45,elevation:0};
 const frames:RecoveryFlightFrame[]=Array.from({length:8},(_,i)=>{
  const ground=i===1||i===2;
  return {runway,attempt:1,stage:'Go-around',clock:10+i*.1,sequence:100+i,sourceUs:10000000+i*100000,issuedMs:10000+i*100,epoch:0,ackEpoch:0,ackReverse:0,active:1,hold:0,checks:9,fault:0,ground:ground?1:0,aglFt:ground?1:8,sinkFpm:ground?-100:200,speedKt:145,lat:(200+i*7.46)/111195,lon:0,clearance:0,scenery:1,reverseDemand:0,reverseStowed:1,reverseLeft:0,reverseRight:0,wheelRadius:[.3,.4,.4,0,0,0,0,0,0,0],wheelGround:[0,ground?1:0,ground?1:0,null,null,null,null,null,null,null],contactDetails:{tireX:[0,-3,3,null,null,null,null,null,null,null],attachX:[0,-3,3,null,null,null,null,null,null,null],deploy:[1,1,1,null,null,null,null,null,null,null],gear:[1,1,1],pitch:4,bank:0,heading:0,ias:145,mass:65000,vso:110,friction:0,spoiler:0,brakeLeft:0,brakeRight:0,engineLeft:1,engineRight:1,controlFault:0}};
 });
 const wheel=(g:boolean)=>({layout:{nose:0,left:1,right:2},nose:false,left:g,right:g});
 const event=(s:RecoveryFlightFrame,outcome:string)=>({clock:s.clock,sequence:s.sequence,ground:s.ground,latitude:s.lat,longitude:s.lon,aglFt:s.aglFt,sinkFpm:s.sinkFpm,speedKt:s.speedKt,wheels:wheel(s.ground===1),decision:{outcome,attempt:1}} as LandingTransitionFrame);
 const events=[event(frames[1],'recovery-contact'),event(frames[2],'recovery-contact'),event(frames[6],'recovery-airborne')];
 const before={stage:'Flare',ground:0,wheels:wheel(false),flareContext:{referenceKt:143}} as LandingRolloutSample;
 return {frames,events,before};
}
it('independently verifies a bounded contact and observed climb sequence in a synthetic simulator archive',()=>{
 const {frames,events,before}=fixture();
 expect(qualifyRecoveryContact(frames,events,before)).toMatchObject({status:'pass',failures:[],missing:[]});
});
it('rejects actual nose contact, brake conflict and contradictory event identity',()=>{
 const {frames,events,before}=fixture();frames[1].wheelGround[0]=1;frames[2].contactDetails!.brakeLeft=.3;events[1].longitude=.01;
 const q=qualifyRecoveryContact(frames,events,before);
 expect(q.failures).toEqual(expect.arrayContaining(['Recovery contact duration, wheel sequence or phase outside recorded envelope','Recovery contact deceleration-device evidence unsafe or unavailable']));
 expect(q.missing).toContain('Recovery contact event does not match native observation');
});
it('does not accept missing observations, insufficient climb or missing native energy',()=>{
 const {frames,events,before}=fixture();frames[2].contactDetails!.mass=null;frames[5].sinkFpm=0;
 expect(qualifyRecoveryContact(frames,events,before).missing).toEqual(expect.arrayContaining(['Recovery contact measured energy context unavailable','Recovery airborne release lacks continuous measured climb']));
 frames[3].contactDetails=undefined;expect(qualifyRecoveryContact(frames,events,before).status).not.toBe('pass');
});
