import {describe,it,expect} from 'vitest';
import {HgtTerrain,hgtName,parseHgt,screenTerrain} from './terrain-corridor';
import {prepareIndependentMission,missionDigest} from './mission-preparation';
import {parseLocalRunway} from './surface';
import {parseNavData} from './nav-data';
import type {LivePoint} from '@xplane/shared';
const tile=()=>Buffer.alloc(1201*1201*2);
const dep={name:'AAAA 09',lat:.5,lon:.5,course:90,elevation:0,length:3200,width:45};
const arr={...dep,name:'BBBB 09',lon:2.3};
const request={origin:'AAAA',departureRunway:'09',destination:'BBBB',arrivalRunway:'09'};
const resolve=(code:string)=>code==='AAAA'?dep:arr;
const pt=(lon:number,mslM:number)=>({lat:.5,lon,mslM,at:0,track:90,speedMps:120,climbMps:0,ground:false}) as LivePoint;
describe('MIS-02 conservative local DEM coverage',()=>{
 it('reads signed north-first HGT and rejects voids and wrong dimensions',async()=>{
  expect(hgtName(-1,-2)).toBe('S01W002.hgt');expect(()=>parseHgt(Buffer.alloc(2),'bad')).toThrow();
  const b=tile();b.writeInt16BE(123,(600*1201+600)*2);
  expect(await new HgtTerrain(async()=>b).max(.4999,.4999,.5001,.5001)).toBe(123);
  b.writeInt16BE(-32768,(600*1201+600)*2);
  await expect(new HgtTerrain(async()=>b).max(.4999,.4999,.5001,.5001)).rejects.toThrow(/Missing/);
 });
 it('covers the entire buffered segment including off-center peaks and rejects insufficient clearance',async()=>{
  const b=tile();b.writeInt16BE(1000,(598*1201+720)*2);
  const p=[pt(.59,500),pt(.61,500)];
  await expect(screenTerrain(p,dep,arr,new HgtTerrain(async()=>b))).rejects.toThrow(/conflict/);
  const r=await screenTerrain([pt(.59,2000),pt(.61,2000)],dep,arr,new HgtTerrain(async()=>b));
  expect(r.segments.length).toBeGreaterThan(1);expect(r.tiles[0].sha256).toHaveLength(64);expect(r.obstacleClearance).toBe('unverified');
 });
 it('rejects missing tiles at a degree boundary instead of silently skipping them',async()=>{
  await expect(new HgtTerrain(async n=>{if(n.includes('E001'))throw Error('missing');return tile();}).max(.5,.999,.501,1.001)).rejects.toThrow(/missing/);
 });
 it('uses local apt runway coordinates and displaced thresholds',()=>{
  const r=parseLocalRunway('1 100 0 0 AAAA Test\n100 45 1 0 0.25 1 2 0 09 0.5 0.5 100 0 3 0 0 0 27 0.5 0.54 0 0 3 0 0 0','AAAA','09');
  expect(r.elevation).toBeCloseTo(30.48);expect(r.lon).toBeGreaterThan(.5);expect(r.length).toBeGreaterThan(4000);
 });
 it('fails closed for required terrain when unavailable, and records deterministic independent mission geometry',async()=>{
  await expect(prepareIndependentMission({...request,terrainMode:'required'},resolve,undefined,undefined)).rejects.toThrow(/XMC_TERRAIN_ROOT/);
  const a=await prepareIndependentMission(request,resolve,undefined,undefined,1000),b=await prepareIndependentMission(request,resolve,undefined,undefined,2000);
  expect(a.info.plan!.missionEvidence!.digest).toBe(b.info.plan!.missionEvidence!.digest);
  expect(a.info.plan!.missionEvidence!.digest).toBe(missionDigest(a.points,a.info.plan!));
 });
});

it('screens a complete generated primary and alternate route, with exact continuous profile distances',async()=>{
 const alt={...arr,name:'CCCC 09',lon:3.4};
 const m=await prepareIndependentMission({...request,alternate:'CCCC',alternateRunway:'09',terrainMode:'required'},code=>code==='AAAA'?dep:code==='BBBB'?arr:alt,undefined,undefined,1000,()=>new HgtTerrain(async()=>tile()));
 const p=m.info.plan!,e=p.missionEvidence!;
 expect(p.terrain!.segments[0].fromM).toBe(0);
 expect(p.terrain!.segments.at(-1)!.toM).toBeCloseTo(p.distanceM,3);
 expect(e.alternateTerrain!.segments.at(-1)!.toM).toBeCloseTo(e.alternateRouteDistanceM!,3);
 expect(e.digest).toBe(missionDigest(m.points,p));
});

it('binds alternate route, phase geometry and terrain evidence to the primary mission identity',async()=>{
 const alt={...arr,name:'CCCC 09',lon:3.4};
 const m=await prepareIndependentMission({...request,alternate:'CCCC',alternateRunway:'09'},code=>code==='AAAA'?dep:code==='BBBB'?arr:alt,undefined,undefined,1000);
 const p=m.info.plan!,e=p.missionEvidence!;
 expect(e.alternateDigest).toHaveLength(64);expect(Object.values(e.alternatePhaseDistances!).reduce((a,b)=>a+b,0)).toBeCloseTo(e.alternateRouteDistanceM!,3);
 const hash=e.digest;e.alternatePhaseDistances!.climb+=100;expect(missionDigest(m.points,p)).not.toBe(hash);
});

it('integrates same-cycle directed airways, MORA and full DEM terrain screening into one generated mission',async()=>{
 const h=(v:number)=>'I\n'+v+' Version - data cycle 2601, build 20260101\n';
 const fix=h(1200)+'0 0.6 AAAAA ENRT K1 4530263 AAAAA\n0 1.5 BBBBB ENRT K1 4530263 BBBBB\n99\n';
 const nav=h(1200)+'3 0 2.4 0 11680 130 0 CCC ENRT K1 TEST VOR\n99\n';
 const awy=h(1100)+'AAAAA K1 11 BBBBB K1 11 F 1 80 200 V1\nBBBBB K1 11 CCC K1 3 F 1 80 200 V1\n99\n';
 const mora=h(1150)+'+00 +000 '+Array(30).fill('060').join(' ')+'\n99\n';
 const db=parseNavData(fix,nav,awy,mora);
 const d={...dep,lat:0,lon:0},a={...arr,lat:0,lon:3.7};
 const m=await prepareIndependentMission({...request,navigationMode:'airway',cruiseAltitudeFt:10000,terrainMode:'required'},code=>code==='AAAA'?d:a,db,undefined,1000,()=>new HgtTerrain(async()=>tile()));
 expect(m.info.plan!.missionEvidence!.airwayPlan?.terminalClearance).toBe('terrain-screened-synthetic');
 expect(m.info.plan!.navigation?.airways).toContain('V1');
 expect(m.info.plan!.terrain?.segments.at(-1)?.toM).toBeCloseTo(m.info.plan!.distanceM,3);
});
