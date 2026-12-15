import {describe,it,expect} from 'vitest';
import type {FlightEvidence,RecoveryFlightFrame,LandingRolloutSample,FlightQuality,RouteProgress,FlightTelemetry} from '@xplane/shared';
import {qualifyRecoveryFlight,recordRecoveryFlight} from './recovery-flight-evidence';
function fixture(){
 const frames:RecoveryFlightFrame[]=Array.from({length:32},(_,i)=>({attempt:1,stage:i===31?'Final approach':i<10?'Go-around':i<16?'Crosswind':i<22?'Downwind':i<27?'Base':'Final intercept',clock:10+i*.1,sequence:100+i,sourceUs:10000000+i*100000,issuedMs:10000+i*100,epoch:i<10?0:1,ackEpoch:i<10?0:1,ackReverse:0,active:1,hold:0,checks:9,fault:0,ground:0,aglFt:500,sinkFpm:800,speedKt:180,lat:40+i*180*.514444*.1/111195,lon:-84,clearance:50,scenery:1,reverseDemand:0,reverseStowed:1,reverseLeft:0,reverseRight:0,wheelRadius:[.3,.4,.4,0,0,0,0,0,0,0],wheelGround:[0,0,0,null,null,null,null,null,null,null]}));
 const first=frames[0],last=frames.at(-1)!;
 const landing=(s:RecoveryFlightFrame,stage:string)=>({clock:s.clock,sequence:s.sequence,stage,reverseSource:{sourceUs:s.sourceUs,issuedMs:s.issuedMs,attempt:s.epoch}} as LandingRolloutSample);
 const segments=[[landing({...first,clock:9.9,sequence:99,sourceUs:9900000,issuedMs:9900},'Flare')],[landing(last,'Final approach')]];
 const r={completed:true,flightQuality:{recoveryFlightEvidence:{revision:'recovery-flight-1',samples:frames,overflow:false},landingTransitionEvidence:{samples:[{stage:'Go-around',clock:first.clock,sequence:first.sequence,decision:{outcome:'go-around'}}]}}} as unknown as FlightEvidence;
 return {r,frames,segments};
}
describe('continuous simulator recovery interval qualification',()=>{
 it('rejects a label-only synthetic recovery, missing archive or truncated boundary',()=>{
  const {r,frames,segments}=fixture();
  expect(qualifyRecoveryFlight(r,segments,1).status).toBe('unverified');
  expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery runway geometry unavailable');
  frames.splice(15,4);expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery native observation continuity break');
  frames.pop();expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery archive does not bridge exact landing boundaries');
  delete r.flightQuality!.recoveryFlightEvidence;expect(qualifyRecoveryFlight(r,segments,1).status).toBe('unverified');
 });
 it('rejects positive reverse, wrong epoch, invalid ownership, terrain conflict and absent climb',()=>{
  const {r,frames,segments}=fixture();
  frames[12].reverseDemand=.5;frames[15].ackEpoch=0;frames[2].hold=1;
  for(const f of frames){f.sinkFpm=-20;f.clearance=2;}
  const q=qualifyRecoveryFlight(r,segments,1);
  expect(q.failures).toEqual(expect.arrayContaining(['Reverse active during recovery flight','Recovery reverse epoch or acknowledgement contradicted','Sustained measured recovery terrain conflict']));
  expect(q.missing).toEqual(expect.arrayContaining(['Continuous recovery native ownership unverified','Continuous positive recovery climb unavailable']));
 });
 it('does not require deployed wheels during airborne recovery but rejects actual ground contact',()=>{
  const {r,frames,segments}=fixture();
  frames[3].wheelGround[1]=1;expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery airborne wheel continuity unverified');
  frames[3].wheelGround[1]=0;frames[4].wheelRadius[1]=null;expect(qualifyRecoveryFlight(r,segments,1).status).toBe('unverified');
 });
 it('records recovery only through first final re-entry and retains the next attempt independently',()=>{
  const q={} as FlightQuality,t={} as FlightTelemetry;
  const rec=(attempts:number,stage:string)=>recordRecoveryFlight(q,t,{attempts,stage} as RouteProgress);
  rec(0,'Final approach');expect(q.recoveryFlightEvidence).toBeUndefined();
  rec(1,'Go-around');rec(1,'Crosswind');rec(1,'Final approach');rec(1,'Final approach');rec(1,'Flare');rec(2,'Go-around');
  expect(q.recoveryFlightEvidence!.samples.map(s=>[s.attempt,s.stage])).toEqual([[1,'Go-around'],[1,'Crosswind'],[1,'Final approach'],[2,'Go-around']]);
 });
});

it('requires observed traversal of each circuit leg and consistent motion',()=>{
 const {r,frames,segments}=fixture();
 for(const f of frames)if(f.stage==='Base')f.stage='Final intercept';
 expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery circuit stage coverage incomplete');
 for(const f of frames)f.lat=40;
 expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery measured motion inconsistent with observed speed');
 frames[10].lon=-83;
 expect(qualifyRecoveryFlight(r,segments,1).failures).toContain('Recovery position discontinuity');
});

it('does not qualify a short straight-line recording even with runway labels attached',()=>{
 const {r,frames,segments}=fixture();
 const runway={name:'TEST 36',lat:40,lon:-84,course:0,length:3500,width:45,elevation:0};
 for(const f of frames){f.runway=runway;f.trackTrue=0;}
 const result=qualifyRecoveryFlight(r,segments,1);
 expect(result.status).toBe('unverified');
 expect(result.missing).toContain('Recovery circuit geometric gate unverified');
});
