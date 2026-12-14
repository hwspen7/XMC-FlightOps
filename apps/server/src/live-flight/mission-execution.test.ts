import {describe,it,expect} from 'vitest';
import {MissionExecutionAudit,qualifyIndependentMission} from './mission-execution';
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
