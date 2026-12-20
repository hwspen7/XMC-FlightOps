import {publishedCandidates,type ProcedureSelection} from './published-route';
import {publishedGeometry,waypointStations} from './published-profile';
import {randomUUID} from 'node:crypto';
import type {LivePoint,RouteRunway,RoutePlan} from '@xplane/shared';
import type {Leg} from './history';
import {namedRunway} from './review';
import {delta,station,FlightRoute} from './route';
import {diversionTrack} from './recovery';
import {planAirway, type NavData} from './nav-data';
const valid=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z0-9]{4}$/.test(v);
const runway=(v:unknown):v is string=>typeof v==='string'&&/^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/.test(v);
// Simulation-only route geometry, not a navigational clearance or airport performance release.
export function missionRoute(request:unknown,resolve=namedRunway,now=Date.now(),nav?:NavData):Leg{
 try{return resolveMission(request,resolve,now,nav);}
 catch(e){
  if(!nav||!(e instanceof Error))throw e;
  const invalid=nav.diagnostics?.rejected??0;
  const detail=invalid?' Excluded '+invalid+' records. '+nav.diagnostics!.examples.slice(0,3).join(' · '):'';
  throw Error(e.message+' · AIRAC '+nav.cycle+' ('+nav.source+'), '+nav.nodes.size+' enroute nodes, '+nav.unresolved+' unresolved airway segments.'+detail);
 }
}
function resolveMission(request:unknown,resolve:typeof namedRunway,now:number,nav?:NavData):Leg{
 const q=request as {origin?:unknown;destination?:unknown;departureRunway?:unknown;arrivalRunway?:unknown;alternate?:unknown;alternateRunway?:unknown;navigationMode?:unknown;cruiseAltitudeFt?:unknown;procedures?:ProcedureSelection};
 if(!q||!valid(q.origin)||!valid(q.destination)||!runway(q.departureRunway)||!runway(q.arrivalRunway)||q.origin===q.destination)throw Error('Enter distinct ICAO airports and explicit runway identifiers.');
 const {origin,destination}=q;
 const dep=resolve(q.origin,q.departureRunway),arr=resolve(q.destination,q.arrivalRunway);
 for(const r of [dep,arr])if(![r.lat,r.lon,r.course,r.elevation,r.length,r.width].every(Number.isFinite)||Math.abs(r.lat)>70||Math.abs(r.lon)>180||r.course<0||r.course>=360||r.length<1800||r.width<29)throw Error('Runway geometry outside the experimental mission model.');
 let missionAlternate:Leg['info']['missionAlternate'];
 if(q.alternate!=null&&q.alternate!==''||q.alternateRunway!=null&&q.alternateRunway!==''){
  if(!valid(q.alternate)||!runway(q.alternateRunway)||q.alternate===q.destination)throw Error('Enter a distinct alternate ICAO and explicit alternate runway.');
  const alternate=resolve(q.alternate,q.alternateRunway);
  if(![alternate.lat,alternate.lon,alternate.course,alternate.elevation,alternate.length,alternate.width].every(Number.isFinite)||Math.abs(alternate.lat)>70||Math.abs(alternate.lon)>180||alternate.course<0||alternate.course>=360||alternate.length<1800||alternate.width<29)throw Error('Alternate runway geometry unavailable.');
  const distanceM=delta(arr,alternate).distance;
  if(!Number.isFinite(distanceM)||distanceM<10000||distanceM>900000)throw Error('Alternate distance outside the simulator planning range.');
  missionAlternate={runway:alternate.name,distanceM};
 }
 const direct=delta(dep,arr).distance;
 if(!Number.isFinite(direct)||direct<70000||direct>900000)throw Error('Experimental mission distance must be 70–900 km.');
 const start:LivePoint={...station(dep,10000),at:now,mslM:dep.elevation+700,speedMps:120,climbMps:0,track:dep.course,ground:false};
 if(q.navigationMode!==undefined&&q.navigationMode!=='geometry'&&q.navigationMode!=='airway'&&q.navigationMode!=='procedure')throw Error('Unsupported mission navigation mode.');
 if(q.navigationMode==='procedure'){
  if(!nav||typeof q.cruiseAltitudeFt!=='number')throw Error('Local navigation data and cruise altitude required');
  if(q.procedures!==undefined&&(typeof q.procedures!=='object'||!q.procedures||Object.entries(q.procedures).some(([k,v])=>!['sid','star','approach','sidTransition','starTransition','approachTransition','enroute'].includes(k)||typeof v!=='string'||v.length>(k==='enroute'?16384:8))))throw Error('Invalid procedure selection');
  let lastError='No feasible published profile';
  for(const navigation of publishedCandidates(nav,dep,arr,q.cruiseAltitudeFt,q.procedures)){
   try{return materialize(publishedGeometry(dep,arr,navigation),navigation);}catch(e){lastError=(e as Error).message;}
  }
  throw Error(lastError);
 }
 const navigation=q.navigationMode==='airway'?(()=>{if(!nav)throw Error('Local simulator navigation data unavailable.');if(typeof q.cruiseAltitudeFt!=='number'||!Number.isInteger(q.cruiseAltitudeFt)||q.cruiseAltitudeFt<8000||q.cruiseAltitudeFt>34000)throw Error('Select a simulator cruise altitude from 8000 to 34000 ft.');return planAirway(nav,dep,arr,q.cruiseAltitudeFt);})():undefined;
 const last=navigation?.fixes.at(-1),prior=navigation?.fixes.at(-2)??start;
 const connected=diversionTrack(last?{...start,...last,track:delta(prior,last).course,mslM:navigation!.cruiseAltitudeFt*.3048}:start,arr,false);
 if(!connected||!Number.isFinite(connected.length)||connected.length<=0||connected.length>direct*2.5||connected.fixes.length>800||connected.fixes.some(p=>!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||Math.abs(p.lat)>85||Math.abs(p.lon)>180))throw Error('No bounded synthetic runway-aligned connection.');
 const coords=[station(dep,0),station(dep,1500),station(dep,4000),station(dep,7000),...(navigation?[start,...navigation.fixes]:[]),...connected.fixes.map(p=>({lat:p.lat,lon:p.lon}))];
 return materialize(coords,navigation);
 function materialize(coords:{lat:number;lon:number}[],navigation:RoutePlan['navigation']):Leg{
 const points:LivePoint[]=[];
 let distanceM=0,at=now;
 for(let i=0;i<coords.length;i++){
  const pos=coords[i],d=i?delta(coords[i-1],pos).distance:0;
  if(i&&d<1)continue;
  distanceM+=d;at+=i?Math.max(1000,Math.round(d/120*1000)):0;
  points.push({...pos,at,mslM:0,speedMps:0,climbMps:0,track:i===coords.length-1?arr.course:delta(pos,coords[i+1]).course,ground:false});
 }
 if(points.length<5||!Number.isFinite(distanceM)||distanceM>direct*3)throw Error('Synthetic geometry is incomplete.');
 points[0].ground=true;points[points.length-1].ground=true;
 if(navigation&&nav&&(nav.diagnostics?.rejected||nav.unresolved)){
  navigation.excludedData={rejected:nav.diagnostics?.rejected??0,examples:nav.diagnostics?.examples??[],unresolved:nav.unresolved};
 }
 const plan:RoutePlan={departure:dep,arrival:arr,distanceM,first:1,last:points.length-2,navigation};
 const profile=new FlightRoute(points,plan,false,true);
 const modeled=profile.points;
 if(navigation?.procedures)navigation.waypointStations=waypointStations(navigation,modeled,profile.distances);
 if(navigation&&navigation.fixes.some(f=>!modeled.some(p=>delta(p,f).distance<1&&p.mslM>=navigation.cruiseAltitudeFt*.3048-1)))throw Error('Selected airway profile cannot reach its enroute altitude within the available geometry.');
 plan.distanceM=profile.total;plan.last=modeled.length-2;
 return {points:modeled,info:{id:randomUUID(),plannedMission:true,missionAlternate,callsign:'SIM '+q.origin+'-'+q.destination,registration:'',hex:'',start:modeled[0].at,end:modeled[modeled.length-1].at,count:modeled.length,ground:true,barometric:false,preview:modeled,plan,route:{origin,destination,departure:true,arrival:true,maxGap:0,aircraft:'B738',airline:'Planned simulation mission',number:''}}};
 }
}

