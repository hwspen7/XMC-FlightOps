import {describe,it,expect} from 'vitest';
import {parseNavData,planAirway} from './nav-data';
const header=(v:number)=>'I\n'+v+' Version - data cycle 2601, build 20260101\n';
const fix=header(1200)+'0 0.6 AAAAA ENRT K1 4530263 AAAAA\n0 1.5 BBBBB ENRT K1 4530263 BBBBB\n99\n';
const nav=header(1200)+'3 0 2.4 0 11680 130 0 CCC ENRT K1 TEST VOR\n99\n';
const awy=header(1100)+'AAAAA K1 11 BBBBB K1 11 F 1 80 200 V1\nBBBBB K1 11 CCC K1 3 F 1 80 200 V1\n99\n';
const mora=header(1150)+'+00 +000 '+Array(30).fill('060').join(' ')+'\n99\n';
const dep={name:'AAAA 09',lat:0,lon:0,course:90,length:3500,width:50,elevation:0};
const arr={...dep,name:'BBBB 09',lon:3.7};
describe('MIS-02 local enroute graph and terrain grid',()=>{
 it('loads same-cycle typed fixes, VORs, direction, altitude and MORA',()=>{
  const d=parseNavData(fix,nav,awy,mora);
  expect(d.nodes.size).toBe(3);expect(d.unresolved).toBe(0);
  const r=planAirway(d,dep,arr,10000);
  expect(r.airways).toContain('V1');expect(r.moraMaxFt).toBe(6000);expect(r.terminalClearance).toBe('unverified');
 });
 it('rejects mixed cycles and truncated source data',()=>{
  expect(()=>parseNavData(fix,nav.replace('2601','2602'),awy,mora)).toThrow(/Mixed AIRAC/);
  expect(()=>parseNavData(fix.replace('99\n',''),nav,awy,mora)).toThrow(/terminator/);
 });
 it('never routes below airway/MORA minimum or against direction',()=>{
  const d=parseNavData(fix,nav,awy,mora.replace(/060/g,'150'));
  expect(()=>planAirway(d,dep,arr,10000)).toThrow();
  const reverse=parseNavData(fix,nav,awy.replace(/ F /g,' B '),mora);
  expect(()=>planAirway(reverse,dep,arr,10000)).toThrow();
  expect(()=>planAirway(parseNavData(fix,nav,awy,mora),dep,arr,25000)).toThrow();
 });
 it('rejects missing intermediate terrain cells instead of inferring zero elevation',()=>{
  const sparse=header(1150)+'+00 +000 060 '+Array(29).fill('999').join(' ')+'\n99\n';
  expect(()=>planAirway(parseNavData(fix,nav,awy,sparse),dep,arr,10000)).toThrow();
 });
});

describe('world database isolation',()=>{
 const append=(s:string,records:string)=>s.replace(/99\n$/,records+'\n99\n');
 it('keeps an unrelated malformed world record out of the active airway graph and reports physical line numbers',()=>{
  const d=parseNavData(append(fix,'\n54.2 -3.0 INVALID ENRT EG\n0.0 5.1 BAD ENRT\n0.5 5.2 ZZZ ENRT ZZ'),
    append(nav,'2 NaN 1.0 0 362 25 0.0 XYZ ENRT EG TEST NDB'),awy,mora);
  expect(d.nodes.size).toBe(3);
  expect(d.diagnostics?.rejected).toBe(4);
  expect(d.diagnostics?.examples[0]).toContain('earth_fix.dat:6');
  expect(d.diagnostics?.examples.join(' ')).toContain('earth_nav.dat:4');
  expect(planAirway(d,dep,arr,10000).airways).toContain('V1');
 });
 it('does not allow a later duplicate to reintroduce ambiguous positions or DME fallback',()=>{
  const d=parseNavData(fix,append(nav,'3 0 5 0 11680 130 0 CCC ENRT K1 SECOND\n3 0 2.4 0 11680 130 0 CCC ENRT K1 THIRD\n13 0 2.4 0 11680 130 0 CCC ENRT K1 DME'),awy,mora);
  expect(d.nodes.has('3:K1:CCC')).toBe(false);
  expect(d.edges.has('11:K1:BBBBB')).toBe(false);
  expect(d.unresolved).toBe(1);
  expect(()=>planAirway(d,dep,arr,10000)).toThrow();
 });
 it('keeps invalid airway rows unusable and never fills a conflicting MORA cell',()=>{
  const d=parseNavData(fix,nav,append(awy,'CCC K1 3 AAAAA K1 11 X 1 0 200 V1'),
    append(mora,'+00 +000 090 '+Array(29).fill('060').join(' ')));
  expect(d.edges.has('3:K1:CCC')).toBe(false);
  expect(d.mora.has('0,0')).toBe(false);
  expect(()=>planAirway(d,dep,arr,10000)).toThrow();
 });
 it('rejects an unusable database and names the bad input',()=>{
  expect(()=>parseNavData(fix.replace('0 1.5','91 1.5'),nav,awy,mora)).toThrow(/earth_fix.dat:4/);
  expect(()=>parseNavData(fix,nav,awy.replaceAll(' F ',' X '),mora)).toThrow(/earth_awy.dat:3/);
  expect(()=>parseNavData(fix,nav,awy,mora.replace('1150','1200'))).toThrow(/earth_mora.dat/);
 });
});

import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadNavData} from './nav-data';
it('loads selected airport data from a Windows-style world database with unrelated bad records',async()=>{
 const root=await mkdtemp(join(tmpdir(),'xmc-db-'));
 try{
  const dir=join(root,'Resources','default data');
  await mkdir(join(dir,'CIFP'),{recursive:true});
  for(const [file,text] of Object.entries({
   'earth_fix.dat':fix.replace('99\n','0 0.1 KANTO RJTT RJ\n52 1 BAD! ENRT EG\n99\n'),
   'earth_nav.dat':nav,'earth_awy.dat':awy,'earth_mora.dat':mora,
   'CIFP/RJTT.dat':'TEST DEPARTURE','CIFP/RJBB.dat':'TEST ARRIVAL'}))
   await writeFile(join(dir,file),'\uFEFF'+text.replaceAll('\n','\r\n'));
  const d=await loadNavData(root,['RJTT','RJBB']);
  expect(d.source).toBe('default');
  expect(d.terminalNodes?.has('RJTT:11:RJ:KANTO')).toBe(true);
  expect(d.procedures?.size).toBe(2);
  expect(d.diagnostics?.rejected).toBe(1);
  expect(planAirway(d,dep,arr,10000).airways).toContain('V1');
 }finally{await rm(root,{recursive:true,force:true});}
});

it('groups global rejections by reason with line number and raw altitude pair while keeping bad edges out',()=>{
 const d=parseNavData(fix,nav,awy.replace('99\n','CCC K1 3 AAAAA K1 11 F 1 200 080 V1\nCCC K1 3 BBBBB K1 11 F 1 400 100 V1\n99\n'),mora);
 expect(d.diagnostics?.examples).toEqual(['earth_awy.dat:5 invalid airway altitude [200/080] ×2']);
 expect(d.edges.has('3:K1:CCC')).toBe(false);
});

it('separates eligible entry costs from real airway arrivals when both endpoints could be entries',()=>{
 const d=parseNavData(fix,nav,awy,mora);
 const near={...arr,lon:2.9};
 const r=planAirway(d,dep,near,10000);
 expect(r.airways.length).toBeGreaterThan(0);
 expect(r.fixes.length).toBe(r.airways.length+1);
 d.edges.clear();
 expect(()=>planAirway(d,dep,near,10000)).toThrow();
});
