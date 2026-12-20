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
