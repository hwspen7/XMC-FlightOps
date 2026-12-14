import {createHash} from 'node:crypto';
import type {RouteRunway,LivePoint,RoutePlan} from '@xplane/shared';
import {missionRoute} from './mission';
import type {NavData} from './nav-data';
import {localTerrain,screenTerrain,HgtTerrain} from './terrain-corridor';
export function missionDigest(points:readonly LivePoint[],plan:RoutePlan){
 return createHash('sha256').update(JSON.stringify({departure:plan.departure,arrival:plan.arrival,navigation:plan.navigation??null,geometry:points.map(p=>[p.lat,p.lon,p.mslM]),terrain:plan.terrain??null})).digest('hex');
}
export async function prepareIndependentMission(request:unknown,resolve:(icao:string,id:string)=>RouteRunway,nav:NavData|undefined,root:string|undefined,now=Date.now(),provider?:()=>HgtTerrain){
 const q=request as {origin:string;destination:string;departureRunway:string;arrivalRunway:string;alternate?:string;alternateRunway?:string;navigationMode?:string;cruiseAltitudeFt?:number;terrainMode?:unknown};
 if(!q||q.terrainMode!==undefined&&q.terrainMode!=='required'&&q.terrainMode!=='preview')throw Error('Invalid terrain planning mode');
 const leg=missionRoute(q,resolve,now,nav),plan=leg.info.plan!;
 const strict=q.terrainMode==='required';
 if(strict&&!root&&!provider)throw Error('Set XMC_TERRAIN_ROOT to a local HGT elevation dataset for required terrain screening');
 const make=provider??(()=>localTerrain(root!));
 if(strict){
  plan.terrain=await screenTerrain(leg.points,plan.departure,plan.arrival,make());
  if(plan.navigation)plan.navigation.terminalClearance='terrain-screened-synthetic';
 }
 let alternateTerrain:RoutePlan['terrain'],alternateRouteDistanceM:number|null=null;
 if(q.alternate&&q.alternateRunway){
  // Build a complete independent missed-destination-to-alternate route,
  // using the selected destination runway as the synthetic departure.
  const alt=missionRoute({origin:q.destination,departureRunway:q.arrivalRunway,destination:q.alternate,arrivalRunway:q.alternateRunway,navigationMode:q.navigationMode,cruiseAltitudeFt:q.cruiseAltitudeFt},resolve,now,nav);
  alternateRouteDistanceM=alt.info.plan!.distanceM;
  leg.info.missionAlternate={runway:alt.info.plan!.arrival.name,distanceM:alternateRouteDistanceM};
  if(strict)alternateTerrain=await screenTerrain(alt.points,alt.info.plan!.departure,alt.info.plan!.arrival,make());
 }
 plan.missionEvidence={version:'independent-mission-1',digest:missionDigest(leg.points,plan),routeDistanceM:plan.distanceM,fixCount:leg.points.length,source:'local-scenery',navigation:plan.navigation?'airway':'geometry',alternateRouteDistanceM,...(plan.terrain?{terrain:plan.terrain}:{}),...(alternateTerrain?{alternateTerrain}:{})};
 return leg;
}
