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
