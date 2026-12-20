import {expect,it} from 'vitest';
import {parseNavData} from './nav-data';
import {publishedCandidates} from './published-route';
import {missionRoute} from './mission';
import {FlightRoute} from './route';
import {buildFms} from './execution';
import {publishedSpeedLimit} from './published-profile';

const head=(v:number)=>'I\n'+v+' Version - data cycle 2601\n';
const dep={name:'AAAA 09',lat:0,lon:0,course:90,elevation:0,length:3500,width:45};
const arr={...dep,name:'BBBB 09',lon:3.7};
const req={origin:'AAAA',departureRunway:'09',destination:'BBBB',arrivalRunway:'09',navigationMode:'procedure',cruiseAltitudeFt:10000};
const resolve=(a:string)=>a==='AAAA'?dep:arr;
const row=(kind:string,seq:number,type:string,name:string,transition:string,id:string,sec='E',sub='A',leg='TF',alt='',altCode='',speed='')=>{
 const x=Array(38).fill('');Object.assign(x,{0:String(seq).padStart(3,'0'),1:type,2:name,3:transition,4:id,5:'K1',6:sec,7:sub,11:leg,22:altCode,23:alt,27:speed});
 return kind+':'+x.join(',')+';';
};
function db(){
 const d=parseNavData(head(1200)+'0 .7 ENTRY ENRT K1\n0 1.7 MID ENRT K1\n0 2.8 EXIT ENRT K1\n0 .35 DEP1 AAAA K1\n0 3.25 ARR1 BBBB K1\n0 3.55 IAF BBBB K1\n0 3.64 FAF BBBB K1\n99\n',
 head(1200)+'3 0 4.5 0 11680 130 0 VOR ENRT K1 TEST\n99\n',
 head(1100)+'ENTRY K1 11 MID K1 11 F 1 80 200 V1\nMID K1 11 EXIT K1 11 F 1 80 200 V1\n99\n',
 head(1150)+'+00 +000 '+Array(30).fill('060').join(' ')+'\n99\n');
 d.procedures=new Map([
 ['AAAA',[
 row('SID',10,'1','DEP1A','RW09','RW09','P','G','IF'),
 row('SID',20,'1','DEP1A','RW09','DEP1','P','C'),
 row('SID',10,'2','DEP1A','','DEP1','P','C','IF'),
 row('SID',20,'2','DEP1A','','ENTRY')
 ].join('\n')],
 ['BBBB',[
 row('STAR',10,'2','ARR1A','','EXIT','E','A','IF'),
 row('STAR',20,'2','ARR1A','','ARR1','P','C','TF','5000','-','220'),
 row('STAR',10,'3','ARR1A','RW09','ARR1','P','C','IF'),
 row('STAR',20,'3','ARR1A','RW09','IAF','P','C'),
 row('APPCH',10,'R','R09','','IAF','P','C','IF'),
 row('APPCH',20,'R','R09','','FAF','P','C','TF','','','180'),
 row('APPCH',30,'R','R09','','RW09','P','G'),
 row('APPCH',40,'R','R09','','MISSD','P','C','HM')
 ].join('\n')]
 ]);
 return d;
}
it('connects a same-cycle runway SID, directed airway, STAR and final approach without synthetic terminal turns',()=>{
 const d=db(),m=missionRoute(req,resolve,0,d),p=m.info.plan!;
 expect(p.navigation?.procedures?.sid).toBe('DEP1A');
 expect(p.navigation?.procedures?.star).toBe('ARR1A');
 expect(p.navigation?.procedures?.approach).toBe('R09');
 expect(p.navigation?.fixes.map(f=>f.id)).toEqual(['ENTRY K1','MID K1','EXIT K1']);
 const r=new FlightRoute(m.points,p,false,true);
 const fixes=buildFms(r);
 for(const id of ['DEP1 K1','ENTRY K1','MID K1','EXIT K1','ARR1 K1','IAF K1','FAF K1','RW09'])
   expect(fixes.some(f=>f.ident===id)).toBe(true);
 expect(fixes.find(f=>f.ident==='ARR1 K1')!.altitude).toBeLessThanOrEqual(5000);
 expect(fixes.find(f=>f.ident==='ENTRY K1')!.altitude).toBe(10000);
 const at=r.publishedSpeedStations.find(x=>x.maxKt===220)!.distance;
 expect(publishedSpeedLimit(r.publishedSpeedStations,at)).toBeLessThanOrEqual(220);
 expect(r.points).toEqual(m.points);
});
it('imports an expanded named route and rejects wrong airways, fix omissions and mismatched procedure identity',()=>{
 const d=db();
 expect(publishedCandidates(d,dep,arr,10000,{enroute:'ENTRY V1 MID V1 EXIT'})[0].importedRoute).toBe('ENTRY V1 MID V1 EXIT');
 for(const enroute of ['ENTRY V9 MID V1 EXIT','ENTRY V1 EXIT','EXIT V1 MID V1 ENTRY','ENTRY DCT MID V1 EXIT'])
  expect(()=>publishedCandidates(d,dep,arr,10000,{enroute})).toThrow();
 expect(()=>publishedCandidates(d,dep,arr,10000,{sid:'MISSING'})).toThrow();
});
it('rejects unsupported legs, a different runway, infeasible restrictions and missing graph links',()=>{
 for(const mutate of [
  (d:ReturnType<typeof db>)=>d.procedures!.set('AAAA',d.procedures!.get('AAAA')!.replace(',TF,',',VA,')),
  (d:ReturnType<typeof db>)=>d.procedures!.set('AAAA',d.procedures!.get('AAAA')!.replaceAll('RW09','RW27')),
  (d:ReturnType<typeof db>)=>d.procedures!.set('BBBB',d.procedures!.get('BBBB')!.replace(',5000,',',1000,')),
  (d:ReturnType<typeof db>)=>d.edges.clear()
 ]){
  const d=db();mutate(d);expect(()=>missionRoute(req,resolve,0,d)).toThrow();
 }
});

it('validates X-Plane 1100 FMS import against local cycle, typed coordinates and procedure selection',()=>{
 const d=db(),fms=['I','1100 Version','CYCLE 2601','ADEP AAAA','DEPRWY RW09','SID DEP1A','ADES BBBB','DESRWY RW09','STAR ARR1A','APP R09','NUMENR 3',
  '11 ENTRY DRCT 10000 0 .700000','11 MID V1 10000 0 1.7','11 EXIT V1 10000 0 2.8'].join('\n').replace('0 .700000','0 0.700000');
 expect(publishedCandidates(d,dep,arr,10000,{enroute:fms})[0].importedRoute).toBe('ENTRY V1 MID V1 EXIT');
 for(const invalid of [fms.replace('2601','2602'),fms.replace('1.7','1.8'),fms.replace('NUMENR 3','NUMENR 4'),fms.replace('MID V1','MID DRCT')])
  expect(()=>publishedCandidates(d,dep,arr,10000,{enroute:invalid})).toThrow();
});

import {publishedPassageAssessment} from './mission-execution';
import type {MissionPlanEvidence} from '@xplane/shared';
it('requires actual passage observations and independently rejects lateral, speed and altitude violations',()=>{
 const m=missionRoute(req,resolve,0,db()).info.plan!,n=m.navigation!;
 const plan={version:'independent-mission-1',digest:'a'.repeat(64),source:'local-scenery',navigation:'airway',
  routeDistanceM:m.distanceM,fixCount:50,alternateRouteDistanceM:null,airwayPlan:n} as MissionPlanEvidence;
 const samples=n.waypointStations!.map(({fix,distanceM},i)=>({key:fix.key,clock:10+i*50,distanceM,lat:fix.lat,lon:fix.lon,altFt:fix.minFt??Math.min(fix.maxFt??10000,10000),iasKt:fix.maxKt??230}));
 expect(publishedPassageAssessment(plan,samples)).toEqual({missing:[],failures:[]});
 expect(publishedPassageAssessment(plan,samples.slice(1)).missing.length>0).toBe(true);
 expect(publishedPassageAssessment(plan,samples.map((s,i)=>i===0?{...s,lat:.02}:s)).failures.length>0).toBe(true);
 const restricted=n.waypointStations!.findIndex(s=>s.fix.maxKt===220);
 expect(publishedPassageAssessment(plan,samples.map((s,i)=>i===restricted?{...s,iasKt:240,altFt:6000}:s)).failures.length).toBe(2);
});

import {climbLimit} from './climb-profile';
it('moves high-altitude top of climb beyond the premature Tokyo FMC fix without changing initial climb',()=>{
 expect(climbLimit(0,50000)).toBe(4000);
 expect(climbLimit(0,132590-1400)/.3048).toBeGreaterThan(29000);
 expect(climbLimit(0,132590-1400)/.3048).toBeLessThan(30000);
 expect(climbLimit(0,174323-1400)/.3048).toBeGreaterThan(34400);
 expect(climbLimit(8000,10000)).toBe(8400);
 expect(climbLimit(climbLimit(0,90000),40000)).toBeCloseTo(climbLimit(0,130000),6);
 const leg=missionRoute({...req,navigationMode:'geometry'},resolve,0);
 const fms=buildFms(new FlightRoute(leg.points,leg.info.plan!,false,true));
 const toc=fms.find(f=>f.altitude>34000);
 expect(toc?.distance).toBeGreaterThan(168000);
 expect(toc?.distance).toBeLessThan(180000);
});

it('checks both final path altitude and procedure minima against the modeled approach',()=>{
 const withFinal=(alt:string,angle:string)=>{
  const d=db();
  const lines=d.procedures!.get('BBBB')!.split('\n');
  const faf=lines[5].split(',');
  faf[22]='H';faf[23]='01100';faf[24]=alt;faf[28]=angle;
  lines[5]=faf.join(',');d.procedures!.set('BBBB',lines.join('\n'));
  return missionRoute(req,resolve,0,d);
 };
 expect(withFinal('01197','-300').info.plan!.navigation!.procedures!.approachFixes[1].minFt).toBe(1100);
 expect(()=>withFinal('00900','-300')).toThrow();
 expect(()=>withFinal('02100','-300')).toThrow();
 expect(()=>withFinal('01197','-350')).toThrow();
});

it('surfaces database exclusions separately from procedure feasibility without switching navigation mode',()=>{
 const d=db();
 d.diagnostics={rejected:1,examples:['earth_fix.dat:6 unsupported identifier']};
 expect(missionRoute(req,resolve,0,d).info.plan?.navigation?.excludedData).toMatchObject({rejected:1,unresolved:0});
 expect(()=>missionRoute({...req,procedures:{sid:'MISSING'}},resolve,0,d))
  .toThrow(/AAAA 09 SID: 0.*AIRAC 2601.*earth_fix.dat:6/);
});

import {climbCommand,namedFixes} from './published-profile';
function gated(kind='VA',course='0900',turn=''){
 const d=db();
 const initial=row('SID',10,'4','CLIMB','RW09','','','',kind,'00700','+').split(',');
 initial[20]=course;
 const direct=row('SID',10,'5','CLIMB','','DEP1','P','C','DF').split(',');
 direct[9]=turn;
 d.procedures!.set('AAAA',[initial.join(','),direct.join(','),row('SID',20,'5','CLIMB','','ENTRY')].join('\r\n'));
 return d;
}
it('models initial CA/VA to DF and releases on measured MSL, never at the nominal map position',()=>{
 for(const kind of ['CA','VA']){
  const m=missionRoute(req,resolve,0,gated(kind)),n=m.info.plan!.navigation!;
  const gate=n.procedures!.departure[0].climbGate!;
  expect(gate.kind).toBe(kind);
  expect(climbCommand(gate,dep,gate.nominalDistanceM+300,210,94,92)).toEqual({course:92,headingHold:kind==='VA'});
  expect(climbCommand(gate,dep,3000,214,90,90)).toBe(null);
  expect(()=>climbCommand(gate,dep,3000,210,90,null)).toThrow(/magnetic/);
  expect(()=>climbCommand(gate,dep,3000,210,90,75)).toThrow(/alignment/);
  expect(()=>climbCommand(gate,dep,gate.nominalDistanceM+1600,200,90,90)).toThrow(/corridor/);
  expect(namedFixes(n).some(f=>!!f.climbGate)).toBe(false);
  expect(n.waypointStations!.some(s=>!!s.fix.climbGate)).toBe(false);
  expect(buildFms(new FlightRoute(m.points,m.info.plan!,false,true)).some(f=>f.ident==='DEP1 K1')).toBe(true);
 }
});
it('rejects vectors, incompatible turns and unsupported initial courses with procedure-specific diagnostics',()=>{
 const d=gated('VA','0900','L');
 d.terminalNodes!.get('AAAA:11:K1:DEP1')!.lat=-.01;
 expect(()=>missionRoute(req,resolve,0,d)).toThrow(/CLIMB Unsupported DF turn/);
 expect(()=>missionRoute(req,resolve,0,gated('VA','1230'))).toThrow(/CLIMB\/RW09 Unsupported initial VA/);
 expect(()=>missionRoute(req,resolve,0,gated('VM'))).toThrow(/CLIMB\/RW09 Unsupported procedure leg VM/);
});
it('retains an off-axis base before the straight suffix and prevents premature final capture',()=>{
 const d=db();
 d.terminalNodes!.get('BBBB:11:K1:IAF')!.lat=.04;
 d.procedures!.set('BBBB',d.procedures!.get('BBBB')!.replaceAll('R09,','R09Z,'));
 const p=missionRoute(req,resolve,0,d).info.plan!.navigation!.procedures!;
 expect(p.approach).toBe('R09Z');
 expect(p.finalCaptureM).toBeCloseTo(.06*111195,2);
 d.terminalNodes!.get('BBBB:11:K1:FAF')!.lat=.01;
 expect(()=>missionRoute(req,resolve,0,d)).toThrow(/R09Z straight final shorter/);
});
it('keeps the intercept altitude separate from the FAF crossing constraint',()=>{
 const approach=(code:string,crossing:string,intercept:string)=>{
  const d=db(),rows=d.procedures!.get('BBBB')!.split('\n');
  const f=rows[5].split(',');
  f[22]=code;f[23]=crossing;f[24]=intercept;
  rows[5]=f.join(',');
  d.procedures!.set('BBBB',rows.join('\n'));
  return missionRoute(req,resolve,0,d).info.plan!.navigation!.procedures!;
 };
 const j=approach('J','01100','02000');
 expect(j.approachFixes[1].minFt).toBe(1100);
 expect(j.finalCaptureM).toBeCloseTo((2000*.3048-15.24)/Math.tan(Math.PI/60),2);
 expect(approach('I','01197','02000').approachFixes[1].maxFt).toBe(1197);
 expect(()=>approach('J','01100','03500')).toThrow(/intercept/);
 expect(()=>approach('I','01400','02000')).toThrow(/path conflicts/);
});

import {station} from './route';
it('plans RJTT 34R to RJBB 24L at 20000 ft with illustrative CIFP and airway records, without a mode change',()=>{
 // Runway positions from the bundled airport table. Invented test points,
 // not the actual AIRAC 2406 procedures or an operational flight plan.
 const a={...dep,name:'RJTT 34R',lat:35.542496,lon:139.803149,course:330.0116,elevation:8.5344};
 const b={...arr,name:'RJBB 24L',lat:34.437199,lon:135.259003,course:231.0443,elevation:4.572};
 const start=station(b,-15000),faf=station(b,-9000);
 const d=parseNavData(head(1200)+[
  '35.55 138.7 ONE ENRT RJ','35.10 136.95 TWO ENRT RJ','34.86 135.88 THREE RJBB RJ',
  (start.lat+.03)+' '+start.lon+' BASE RJBB RJ',faf.lat+' '+faf.lon+' INNR RJBB RJ','99'].join('\n'),
  head(1200)+'99',head(1100)+'ONE RJ 11 TWO RJ 11 F 2 160 300 TEST\n99',
  head(1150)+[34,35].map(lat=>'+'+lat+' +120 '+Array(30).fill('090').join(' ')).join('\n')+'\n99');
 const first=row('SID',10,'4','TEST1','RW34R','','','','VA','00700','+').split(',');
 first[20]='3380';
 const last=row('APPCH',30,'I','I24LZ','','RW24L','P','G','CF').split(',');
 last[20]='2390';last[28]='-300';
 d.procedures=new Map([
  ['RJTT',[first.join(','),row('SID',10,'5','TEST1','','ONE','E','A','DF')].join('\n').replaceAll(',K1,',',RJ,')],
  ['RJBB',[row('STAR',10,'5','TEST2','','TWO','E','A','IF'),row('STAR',20,'5','TEST2','','THREE','P','C'),
    row('STAR',10,'6','TEST2','RW24B','BASE','P','C'),
    row('APPCH',10,'I','I24LZ','','BASE','P','C','IF'),row('APPCH',20,'I','I24LZ','','INNR','P','C'),last.join(',')].join('\n').replaceAll(',K1,',',RJ,')]
 ]);
 const result=missionRoute({...req,origin:'RJTT',destination:'RJBB',departureRunway:'34R',arrivalRunway:'24L',cruiseAltitudeFt:20000},
  airport=>airport==='RJTT'?a:b,0,d);
 expect(result.info.plan!.navigation!.procedures).toMatchObject({sid:'TEST1',star:'TEST2',approach:'I24LZ'});
 expect(result.info.plan!.navigation!.airways).toEqual(['TEST']);
 expect(result.info.plan!.navigation!.procedures!.finalCaptureM).toBeCloseTo(9000,1);
});
