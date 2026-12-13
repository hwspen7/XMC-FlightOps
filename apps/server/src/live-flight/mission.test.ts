import {expect,it} from 'vitest';
import {missionRoute} from './mission';
import {FlightRoute} from './route';
const dep={name:'AAAA 09',lat:0,lon:0,course:90,elevation:0,length:3200,width:45};
const arr={...dep,name:'BBBB 09',lon:1.8};
const resolve=(icao:string,_id:string)=>icao==='AAAA'?dep:arr;
const request={origin:'AAAA',departureRunway:'09',destination:'BBBB',arrivalRunway:'09'};
it('generates an independent runway-to-runway mission without archive input',()=>{
 const a=missionRoute(request,resolve,1700000000000),b=missionRoute(request,resolve,1700000000000);
 expect(a.info.plannedMission).toBe(true);expect(a.info.scenarioId).toBeUndefined();
 expect(a.points).toEqual(b.points);expect(a.info.hex).toBe('');
 expect(a.points[0].ground).toBe(true);expect(a.points.at(-1)?.ground).toBe(true);
 expect(a.info.plan!.distanceM).toBeGreaterThan(190000);
 expect(new FlightRoute(a.points,a.info.plan!,false,true).total).toBeCloseTo(a.info.plan!.distanceM,0);
});
it('rejects invalid or unsupported mission geometry',()=>{
 expect(()=>missionRoute({...request,arrivalRunway:'99'},resolve)).toThrow();
 expect(()=>missionRoute({...request,destination:'AAAA'},resolve)).toThrow();
 expect(()=>missionRoute(request,()=>dep)).toThrow();
});

it('MIS-01 rejects invalid runway coordinates, course and length',()=>{
 for(const bad of [{lat:NaN},{lon:Infinity},{course:-1},{course:360},{length:Infinity},{width:0}]){
  expect(()=>missionRoute(request,(icao)=>icao==='AAAA'?{...dep,...bad}:arr)).toThrow(/Runway geometry/);
 }
});

it('validates a distinct fuel-planning alternate and records its resolved distance',()=>{
 const alt={...arr,name:'CCCC 09',lon:2.5};
 const lookup=(icao:string)=>icao==='AAAA'?dep:icao==='BBBB'?arr:alt;
 const m=missionRoute({...request,alternate:'CCCC',alternateRunway:'09'},lookup);
 expect(m.info.missionAlternate?.runway).toBe('CCCC 09');
 expect(m.info.missionAlternate?.distanceM).toBeGreaterThan(70000);
 expect(()=>missionRoute({...request,alternate:'BBBB',alternateRunway:'09'},lookup)).toThrow(/distinct alternate/);
 expect(()=>missionRoute({...request,alternate:'CCCC'},lookup)).toThrow(/alternate runway/);
});
