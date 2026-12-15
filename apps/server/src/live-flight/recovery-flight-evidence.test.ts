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

it('qualifies a synthetic geographically traversed circuit with all independent runway gates',()=>{
 const {r,frames,segments}=fixture();
 const runway={name:'TEST 36',lat:0,lon:0,course:0,length:3500,width:45,elevation:0};
 const nodes=[[100,0],[5600,0],[8000,8100],[-18700,9000],[-20700,2500],[-15000,0]];
 const names=['Go-around','Crosswind','Downwind','Base','Final intercept','Final approach'];
 const base=frames[0],full:RecoveryFlightFrame[]=[];
 let clock=10,sequence=100,sourceUs=10000000,issuedMs=10000;
 const push=(along:number,lateral:number,stage:number)=>{
  full.push({...base,runway,trackTrue:stage===5?0:90,stage:names[stage],clock,sequence,sourceUs,issuedMs,epoch:stage===0?0:1,ackEpoch:stage===0?0:1,
   aglFt:1500,lat:along/111195,lon:lateral/111195,sinkFpm:800,speedKt:180});
 };
 push(nodes[0][0],nodes[0][1],0);
 for(let leg=0;leg<nodes.length-1;leg++){
  const a=nodes[leg],b=nodes[leg+1],distance=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const steps=Math.ceil(distance/(180*.514444*.2)),dt=distance/(180*.514444*steps);
  for(let i=1;i<=steps;i++){
   clock+=dt;sequence++;sourceUs+=Math.round(dt*1e6);issuedMs+=Math.round(dt*1000);
   push(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,i===steps?leg+1:leg);
  }
 }
 r.flightQuality!.recoveryFlightEvidence!.samples=full;
 const last=full.at(-1)!;
 segments[1][0]={...segments[1][0],clock:last.clock,sequence:last.sequence,reverseSource:{...segments[1][0].reverseSource!,sourceUs:last.sourceUs,issuedMs:last.issuedMs}};
 expect(qualifyRecoveryFlight(r,segments,1)).toMatchObject({status:'pass',failures:[],missing:[]});
 full.find(s=>s.stage==='Crosswind')!.runway={...runway,course:90};
 expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Recovery runway geometry unavailable or inconsistent');
});

it('rejects a contact event attached to a nonexistent recovery attempt',()=>{
 const {r,segments}=fixture();
 const e=r.flightQuality!.landingTransitionEvidence!;
 e.samples.push({...e.samples[0],decision:{...e.samples[0].decision!,outcome:'recovery-contact',attempt:2}});
 expect(qualifyRecoveryFlight(r,segments,1).failures).toContain('Recovery contact event belongs to an invalid attempt');
});

import {auditChangedRecoveryTerrain} from './recovery-terrain-evidence';
import {HgtTerrain} from './terrain-corridor';

it('records measured MSL independently of AGL for recovery terrain context',()=>{
 const q={} as FlightQuality;
 recordRecoveryFlight(q,{altitudeFeet:2000,aglFeet:1500} as FlightTelemetry,{attempts:1,stage:'Go-around'} as RouteProgress);
 expect(q.recoveryFlightEvidence!.samples[0].mslM).toBeCloseTo(609.6);
 recordRecoveryFlight(q,{altitudeFeet:NaN,aglFeet:1500} as FlightTelemetry,{attempts:1,stage:'Crosswind'} as RouteProgress);
 expect(q.recoveryFlightEvidence!.samples[1].mslM).toBeNull();
});
it('qualifies a synthetic changed-route interval only with a fresh independent DEM review',async()=>{
 const {r,frames,segments}=fixture(),original={name:'TEST 36',lat:.5,lon:.5,course:0,length:3500,width:45,elevation:0};
 const destination={...original,name:'ALT 36',lat:.75};
 const decision={attempt:1,at:60,action:'Divert' as const,reason:'Synthetic test only',from:original.name,selected:destination.name,candidates:[]};
 const base=frames[0],full:RecoveryFlightFrame[]=[],nodes=[.5+100/111195,.5+5600/111195,.62];
 let clock=10,sequence=100,sourceUs=10000000,issuedMs=10000;
 const add=(lat:number,stage:string,changed:boolean)=>full.push({...base,lat,lon:.5,stage,runway:changed?destination:original,trackTrue:0,mslM:600,aglFt:1800,clock,sequence,sourceUs,issuedMs,epoch:stage==='Go-around'?0:1,ackEpoch:stage==='Go-around'?0:1});
 add(nodes[0],'Go-around',false);
 for(let leg=0;leg<2;leg++){
  const a=nodes[leg],b=nodes[leg+1],distance=(b-a)*111195,steps=Math.ceil(distance/(180*.514444*.2)),dt=distance/(180*.514444*steps);
  for(let i=1;i<=steps;i++){
   clock+=dt;sequence++;sourceUs+=Math.round(dt*1e6);issuedMs+=Math.round(dt*1000);
   add(a+(b-a)*i/steps,leg===0?(i===steps?'Crosswind':'Go-around'):(i===steps?'Final approach':'Route rejoin'),leg===1);
  }
 }
 r.flightQuality!.recoveryFlightEvidence!.samples=full;
 r.normalRecovery={revision:'normal-recovery-1',attempts:1,decisions:[decision],fmsOriginalOnly:false};
 const last=full.at(-1)!;
 segments[1][0]={...segments[1][0],clock:last.clock,sequence:last.sequence,reverseSource:{...segments[1][0].reverseSource!,sourceUs:last.sourceUs,issuedMs:last.issuedMs}};
 expect(qualifyRecoveryFlight(r,segments,1).missing).toContain('Changed-route independent corridor qualification unavailable');
 const tile=Buffer.alloc(1201*1201*2),provider=()=>new HgtTerrain(async()=>tile);
 const audit=await auditChangedRecoveryTerrain(full,decision,provider());
 expect(audit.status).toBe('pass');expect(audit.boxes).toBeGreaterThan(1);expect(audit.minMarginM).toBe(450);expect(audit.tiles).toHaveLength(1);
 expect(qualifyRecoveryFlight(r,segments,1,new Map([[1,audit]]))).toMatchObject({status:'pass',missing:[],failures:[]});
 const verify=()=>qualifyRecoveryFlight(r,segments,1,new Map([[1,audit]]));
 r.fmsExpected=3;r.verified=true;
 expect(verify().missing).toContain('Verified replacement FMS transfer unavailable');
 r.recoveryFms=[{attempt:1,count:3,started:60,confirmed:60.6,leg:2}];
 expect(verify().missing).toContain('Recovery FMS raw readback unavailable');
 const sw=full.findIndex(s=>s.runway?.name===destination.name);
 full.forEach((s,j)=>{
  s.checks=11;
  const n=j-sw;
  s.fms={epoch:n>=2?1:0,staging:n===0||n===1?1:0,received:n===0||n===1?n+1:0,loaded:3,leg:2,director:0,servos:0,throttle:0};
 });
 expect(verify().status).toBe('pass');
 full[sw+1].fms!.received=0;expect(verify().status).toBe('fail');full[sw+1].fms!.received=2;
 full[sw+3].fms!.epoch=0;expect(verify().status).toBe('fail');full[sw+3].fms!.epoch=1;
 full[sw].fms!.servos=1;expect(verify().status).toBe('fail');full[sw].fms!.servos=0;
 last.mslM=601;expect(qualifyRecoveryFlight(r,segments,1,new Map([[1,audit]])).status).toBe('unverified');last.mslM=600;
 last.mslM=null;expect((await auditChangedRecoveryTerrain(full,decision,provider())).status).toBe('unverified');last.mslM=600;
 expect((await auditChangedRecoveryTerrain(full,decision,new HgtTerrain(async()=>{throw Error('Missing tile');}))).status).toBe('unverified');
 const high=Buffer.alloc(tile.length);for(let i=0;i<high.length;i+=2)high.writeInt16BE(500,i);
 const conflict=await auditChangedRecoveryTerrain(full,decision,new HgtTerrain(async()=>high));
 expect(conflict.status).toBe('fail');expect(qualifyRecoveryFlight(r,segments,1,new Map([[1,conflict]])).status).toBe('fail');
 const i=full.findIndex(s=>s.runway?.name===destination.name);
 full[i].runway=original;expect((await auditChangedRecoveryTerrain(full,decision,provider())).status).toBe('unverified');
 full[i].runway=destination;full[i+1].runway=original;
 expect((await auditChangedRecoveryTerrain(full,decision,provider())).status).toBe('fail');
});
