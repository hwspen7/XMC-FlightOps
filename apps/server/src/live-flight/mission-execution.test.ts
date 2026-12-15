import {describe,it,expect} from 'vitest';
import {MissionExecutionAudit,qualifyIndependentMission,qualifyMissionMatrix} from './mission-execution';
import {emptyTelemetry} from '../xplane/telemetry';
import type {MissionPlanEvidence,RoutePlan,RouteProgress,FlightEvidence} from '@xplane/shared';
const terrain={version:'hgt-corridor-1',source:'local-hgt',tiles:[{name:'N00E000.hgt',sha256:'a'.repeat(64),resolution:1201}],segments:[{fromM:0,toM:1000,lat:0,lon:0,endLat:0,endLon:1000/111195,halfWidthM:100,terrainMaxM:0,plannedMinM:200,requiredClearanceM:100}],minMarginM:100,terminalScope:'synthetic-runway-aligned',obstacleClearance:'unverified'} as const;
const plan={version:'independent-mission-1',digest:'a'.repeat(64),routeDistanceM:1000,fixCount:5,source:'local-scenery',navigation:'geometry',alternateRouteDistanceM:null,terrain} as unknown as MissionPlanEvidence;
const route={distanceM:1000,missionEvidence:plan} as RoutePlan;
function run(bad=false,missing=false,replan=false){const a=new MissionExecutionAudit(plan);for(let i=0;i<=100;i++){const stage=['Takeoff roll','Rotation','Initial climb','Cruise','Final approach','Flare','Rollout'][Math.min(6,Math.floor(i/15))];a.observe({...emptyTelemetry(),routeSimTimeSec:i*.1,routeClearance:missing?null:200,routeSceneryStatus:1},{stage,distanceM:i*10,actual:{lat:bad?.01:0,lon:i*10/111195,mslM:200,ground:i<15||i>=90,speedMps:100}} as RouteProgress,replan?{...route,distanceM:1100}:route);}return a.finish(true);}
describe('MIS-01/02 independent route execution evidence',()=>{
 it('requires continuous measured coverage and stage transitions',()=>{const q=run();expect(q.verdict.status).toBe('pass');expect(q.coveredM).toBe(1000);});
 it('rejects flown positions outside the independently screened corridor',()=>expect(run(true).verdict.status).toBe('fail'));
 it('never counts missing terrain probe or changed route as qualified',()=>{expect(run(false,true).verdict.status).toBe('unverified');expect(run(false,false,true).verdict.status).toBe('unverified');});
 it('does not credit historical playback or missing full simulator evidence',()=>expect(qualifyIndependentMission({plannedMission:false,missionExecution:run()} as FlightEvidence).status).toBe('unverified'));
});

it('requires geometry and airway missions on distinct same-build sessions, with terrain-screened alternate',()=>{
 const distance=80000,segments=Array.from({length:160},(_,i)=>({...terrain.segments[0],fromM:i*500,toM:(i+1)*500,lon:i*500/111195,endLon:(i+1)*500/111195}));
 const screen={...terrain,segments};
 const navigation={cycle:'2601',source:'default',cruiseAltitudeFt:10000,fixes:[{id:'A',lat:0,lon:.2},{id:'B',lat:0,lon:.5}],airways:['V1'],minAltitudeFt:8000,maxAltitudeFt:20000,moraMaxFt:6000,terminalClearance:'terrain-screened-synthetic'};
 const r=(session:number,airway=false)=>({session,sourceCommit:'a'.repeat(40),plannedMission:true,missionProfile:'geometry-based',weatherSource:'simulator',playerModel:'Laminar Research 737-800',completed:true,stopConfirmed:true,gaps:[],flightQuality:{landingQualification:{status:'pass'}},missionExecution:{...run(),coveredM:distance,maxDistanceM:distance,plan:{...plan,routeDistanceM:distance,terrain:screen,navigation:airway?'airway':'geometry',...(airway?{airwayPlan:navigation,alternateRouteDistanceM:distance,alternateDigest:'b'.repeat(64),alternateRunway:'CCCC 09',alternatePhaseDistances:{climb:20000,cruise:20000,descent:20000,approach:20000},alternateTerrain:screen,alternateAirwayPlan:navigation}:{})}}} as unknown as FlightEvidence);
 const a=r(1),b=r(2,true);
 expect(qualifyIndependentMission(a).status).toBe('pass');
 expect(qualifyMissionMatrix([a,b]).status).toBe('pass');
 expect(qualifyMissionMatrix([a]).status).toBe('unverified');
 expect(qualifyMissionMatrix([a,{...b,session:1}]).status).toBe('unverified');
 // Geometry is independently checked; cumulative station labels cannot
 // conceal a disconnected, stationary or falsely summarized corridor.
 for(const modify of [
  (t:NonNullable<typeof a.missionExecution>['plan']['terrain'])=>{t!.segments[10].lat=.1;t!.segments[10].endLat=.1;},
  (t:NonNullable<typeof a.missionExecution>['plan']['terrain'])=>{t!.segments[10].endLon=t!.segments[10].lon;},
  (t:NonNullable<typeof a.missionExecution>['plan']['terrain'])=>{t!.minMarginM=999;},
 ]){
  const copy=structuredClone(a);modify(copy.missionExecution!.plan.terrain);
  expect(qualifyIndependentMission(copy).missing).toContain('Terrain corridor coverage missing');
 }
 b.missionExecution!.plan.airwayPlan!.moraMaxFt=15000;
 expect(qualifyMissionMatrix([a,b]).status).toBe('unverified');
});
