import type {FlightTelemetry,RouteProgress,RoutePlan,MissionPlanEvidence,MissionExecutionEvidence,FlightEvidence} from '@xplane/shared';
import {delta} from './route';
const valid=(x:unknown,a:number,b:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const required=['Takeoff roll','Rotation','Initial climb','Final approach','Flare'];
export class MissionExecutionAudit{
 private samples=0;private air=0;private max=0;private covered=0;private breaks=0;private missing=0;private off=0;private low=0;private replan=false;private stages=new Set<string>();
 private clock?:number;private previousDistance?:number;private segment=0;
 constructor(private readonly plan:MissionPlanEvidence){}
 observe(t:FlightTelemetry,p:RouteProgress,actualPlan:RoutePlan){
  const clock=t.routeSimTimeSec,d=p.distanceM;
  if(!valid(clock,0,1e9)||!valid(d,0,1e7)){this.breaks++;this.previousDistance=undefined;return;}
  if(this.clock===clock)return;
  const dt=this.clock===undefined?0:clock-this.clock;
  if(this.clock!==undefined&&(dt<=0||dt>.3)){this.breaks++;this.previousDistance=undefined;}
  this.clock=clock;this.samples++;this.stages.add(p.stage);
  if(actualPlan.missionEvidence?.digest!==this.plan.digest||Math.abs(actualPlan.distanceM-this.plan.routeDistanceM)>1)this.replan=true;
  if(this.previousDistance!==undefined){const diff=d-this.previousDistance;
   if(diff<-.5||diff>Math.max(25,p.actual.speedMps*Math.max(0,dt)*4+10))this.breaks++;
   else if(diff>0)this.covered+=diff;
  }
  this.previousDistance=d;this.max=Math.max(this.max,d);
  if(p.actual.ground)return;
  this.air++;
  if(!valid(t.routeClearance,-1e5,1e5)||t.routeSceneryStatus!==1&&t.routeSceneryStatus!==2)this.missing++;
  const segments=this.plan.terrain?.segments;
  if(!segments?.length)return;
  while(this.segment+1<segments.length&&d>segments[this.segment].toM)this.segment++;
  while(this.segment>0&&d<segments[this.segment].fromM)this.segment--;
  const s=segments[this.segment],a={lat:s.lat,lon:s.lon},b={lat:s.endLat,lon:s.endLon};
  const line=delta(a,b),q=delta(a,p.actual),len2=line.east**2+line.north**2;
  const u=len2>0?Math.max(0,Math.min(1,(q.east*line.east+q.north*line.north)/len2)):0;
  const lateral=Math.hypot(q.east-u*line.east,q.north-u*line.north);
  if(!Number.isFinite(lateral)||lateral>s.halfWidthM)this.off++;
  if(!valid(p.actual.mslM,-1000,30000)||p.actual.mslM-s.terrainMaxM<s.requiredClearanceM-1)this.low++;
 }
 finish(completed:boolean,needsParking=false,parked=false):MissionExecutionEvidence{
  const missing:string[]=[],failures:string[]=[];
  if(!completed||needsParking&&!parked)missing.push('Complete selected mission and parking evidence required');
  if(this.samples<100||this.air<20||this.breaks||this.max<this.plan.routeDistanceM*.95||this.covered<this.plan.routeDistanceM*.9)missing.push('Continuous independent route execution coverage insufficient');
  if(required.some(x=>!this.stages.has(x))||![...this.stages].some(x=>x.startsWith('Rollout')))missing.push('Required measured flight stages absent');
  if(this.missing)missing.push('Native terrain probe unavailable during flight');
  if(this.replan)missing.push('Mission changed after independent plan verification');
  if(this.off||this.low)failures.push('Actual flight outside screened terrain corridor or below planned terrain margin');
  if(!this.plan.terrain)missing.push('Local terrain corridor not independently screened');
  return {plan:this.plan,samples:this.samples,airborneSamples:this.air,coveredM:this.covered,maxDistanceM:this.max,continuityBreaks:this.breaks,missingProbeSamples:this.missing,offCorridorSamples:this.off,lowTerrainSamples:this.low,replanDetected:this.replan,stages:[...this.stages],verdict:{status:failures.length?'fail':missing.length?'unverified':'pass',missing,failures,scope:'Independent simulator mission geometry and measured corridor execution; synthetic terminal terrain only, not obstacle or procedural clearance'}};
 }
}
export function qualifyIndependentMission(r:FlightEvidence){
 const missing:string[]=[],failures:string[]=[];
 const e=r?.missionExecution,terrain=e?.plan.terrain;
 if(!r||r.plannedMission!==true||r.missionProfile!=='geometry-based'||r.weatherSource!=='simulator'||r.historicalClock||r.incident||r.gainTrial||r.playerModel!=='Laminar Research 737-800'||typeof r.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(r.sourceCommit))missing.push('Independent same-build native simulation mission required');
 if(!r?.completed||!r?.stopConfirmed||!Array.isArray(r.gaps)||r.gaps.length)missing.push('Completed continuous simulator outcome required');
 if(!e||e.plan.version!=='independent-mission-1'||!(/^[a-f0-9]{64}$/.test(e.plan.digest))||e.plan.source!=='local-scenery'||!valid(e.plan.routeDistanceM,70000,2700000)||!valid(e.plan.fixCount,5,1000))missing.push('Independent plan evidence missing');
 if(e?.verdict.status==='fail')failures.push('Measured corridor violation');else if(e?.verdict.status!=='pass')missing.push('Measured independent mission execution not qualified');
 const complete=(t:typeof terrain,distance:number)=>{
  if(!t||t.version!=='hgt-corridor-1'||t.source!=='local-hgt'||!Array.isArray(t.tiles)||!t.tiles.length||!Array.isArray(t.segments)||!t.segments.length||t.segments.length>6000||!valid(t.minMarginM,0,30000))return false;
  if(t.tiles.some(v=>!/^([NS]\\d{2}[EW]\\d{3})\\.hgt$/.test(v.name)||!(/^[a-f0-9]{64}$/.test(v.sha256))||![1201,3601].includes(v.resolution))||new Set(t.tiles.map(v=>v.name)).size!==t.tiles.length)return false;
  let end=0;
  for(const s of t.segments){
   if(![s.fromM,s.toM,s.terrainMaxM,s.plannedMinM,s.requiredClearanceM,s.halfWidthM,s.lat,s.lon,s.endLat,s.endLon].every(Number.isFinite)||Math.abs(s.fromM-end)>1e-5||s.toM<=s.fromM||s.toM-s.fromM>501||s.halfWidthM<=0||s.plannedMinM-s.terrainMaxM-s.requiredClearanceM< -1e-6)return false;
   end=s.toM;
  }
  return Math.abs(end-distance)<=Math.max(1,distance*.0001);
 };
 if(!e||!complete(terrain,e.plan.routeDistanceM))missing.push('Terrain corridor coverage missing');
 if(e?.plan.alternateRouteDistanceM!==null&&e?.plan.alternateRouteDistanceM!==undefined&&!complete(e.plan.alternateTerrain,e.plan.alternateRouteDistanceM))missing.push('Alternate route terrain screening unavailable');
 if(r?.flightQuality?.landingQualification?.status==='fail')failures.push('Landing qualification failed');else if(r?.flightQuality?.landingQualification?.status!=='pass')missing.push('Independent landing qualification unavailable');
 return {status:failures.length?'fail':missing.length?'unverified':'pass',missing,failures,scope:'Offline simulator mission evidence; no report authentication or actual aviation use'};
}
