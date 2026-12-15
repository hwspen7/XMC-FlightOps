import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import type {LivePoint,RouteRunway,TerrainRoutePlan} from '@xplane/shared';
import {delta,offset} from './route';
import {shortest,separationM} from './trajectory';
type Tile={data:Buffer;side:number;name:string;sha256:string};
const signed=(v:number,w:number,p:string,n:string)=>(v<0?n:p)+String(Math.abs(v)).padStart(w,'0');
export const hgtName=(lat:number,lon:number)=>signed(lat,2,'N','S')+signed(lon,3,'E','W')+'.hgt';
export function parseHgt(data:Buffer,name:string):Tile{
 const side=Math.sqrt(data.length/2);
 if(side!==1201&&side!==3601)throw Error('Invalid HGT resolution: '+name);
 return {data,side,name,sha256:createHash('sha256').update(data).digest('hex')};
}
export class HgtTerrain {
 private cache=new Map<string,Tile>();
 private budget=0;
 constructor(private readonly load:(name:string)=>Promise<Buffer>){}
 async max(lat0:number,lon0:number,lat1:number,lon1:number){
  if(![lat0,lon0,lat1,lon1].every(Number.isFinite)||lat0>lat1||lon0>lon1||lat0< -70||lat1>70||lon1-lon0>1||lat1-lat0>1)throw Error('Invalid bounded DEM corridor');
  let top=-Infinity;
  for(let y=Math.floor(lat0);y<=Math.floor(lat1);y++)for(let x=Math.floor(lon0);x<=Math.floor(lon1);x++){
   const wrapped=((x+180)%360+360)%360-180,name=hgtName(y,wrapped);
   let tile=this.cache.get(name);
   if(!tile){if(this.cache.size>=48)throw Error('DEM tile budget exhausted');tile=parseHgt(await this.load(name),name);this.cache.set(name,tile);}
   const n=tile.side-1;
   // HGT is north-first. Cover every interpolation vertex in the bounding
   // box, including cell boundaries. No void filling or point-only sampling.
   const row0=Math.max(0,Math.floor((y+1-Math.min(y+1,lat1))*n)),row1=Math.min(n,Math.ceil((y+1-Math.max(y,lat0))*n));
   const col0=Math.max(0,Math.floor((Math.max(x,lon0)-x)*n)),col1=Math.min(n,Math.ceil((Math.min(x+1,lon1)-x)*n));
   this.budget+=(row1-row0+1)*(col1-col0+1);
   if(this.budget>30_000_000)throw Error('DEM sample budget exhausted');
   for(let r=row0;r<=row1;r++)for(let c=col0;c<=col1;c++){
    const h=tile.data.readInt16BE((r*tile.side+c)*2);
    if(h===-32768||h< -500||h>9000)throw Error('Missing or invalid DEM elevation in '+name);
    top=Math.max(top,h);
   }
  }
  if(!Number.isFinite(top))throw Error('DEM coverage unavailable');
  return top;
 }
 inventory(){return [...this.cache.values()].map(t=>({name:t.name,sha256:t.sha256,resolution:t.side})).sort((a,b)=>a.name.localeCompare(b.name));}
}
export function localTerrain(root:string){
 return new HgtTerrain(async name=>{const p=join(root,name);const s=await stat(p).catch(()=>null);if(!s?.isFile()||![1201*1201*2,3601*3601*2].includes(s.size))throw Error('Missing or invalid local terrain tile '+name);return readFile(p);});
}
export async function screenTerrain(points:readonly LivePoint[],departure:RouteRunway,arrival:RouteRunway,terrain:HgtTerrain,airborneRecovery=false):Promise<TerrainRoutePlan>{
 if(points.length<2||points.length>1000)throw Error('Invalid terrain route geometry');
 const segments:TerrainRoutePlan['segments']=[];let distance=0,minMarginM=Infinity;
 const mix=(a:LivePoint,b:LivePoint,f:number)=>({lat:a.lat+(b.lat-a.lat)*f,lon:shortest(a.lon+shortest(b.lon-a.lon)*f),mslM:a.mslM+(b.mslM-a.mslM)*f});
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],len=separationM(a,b);
  if(!Number.isFinite(len)||len<=0||![a.mslM,b.mslM].every(Number.isFinite))throw Error('Invalid terrain route segment');
  const steps=Math.ceil(len/500);
  for(let k=0;k<steps;k++){
   if(airborneRecovery&&segments.length%12===0)await new Promise<void>(resolve=>setImmediate(resolve));
   if(segments.length>=6000)throw Error('Terrain segment budget exhausted');
   const p=mix(a,b,k/steps),q=mix(a,b,(k+1)/steps);
   const dep=[p,q].map(x=>offset(departure,x,departure.course)),arr=[p,q].map(x=>offset(arrival,x,arrival.course));
   const depNear=!airborneRecovery&&dep.every(x=>x.along>=-20&&x.along<=departure.length+2000&&Math.abs(x.lateral)<=50);
   const arrNear=arr.every(x=>x.along>=-4000&&x.along<=arrival.length&&Math.abs(x.lateral)<=50);
   const near=depNear||arrNear;
   const halfWidthM=near?60:airborneRecovery?1000:Math.min(delta(departure,p).distance,delta(arrival,p).distance)<30000?300:1000;
   const dy=halfWidthM/111195,dx=dy/Math.cos(Math.max(Math.abs(p.lat),Math.abs(q.lat))*Math.PI/180);
   const lon2=p.lon+shortest(q.lon-p.lon);
   const terrainMaxM=await terrain.max(Math.min(p.lat,q.lat)-dy,Math.min(p.lon,lon2)-dx,Math.max(p.lat,q.lat)+dy,Math.max(p.lon,lon2)+dx);
   const plannedMinM=Math.min(p.mslM,q.mslM);
   // Only the narrow, explicitly aligned synthetic runway corridor may
   // taper to runway elevation. A 15 m DEM uncertainty allowance there
   // is not an obstacle-clearance certificate.
   const requiredClearanceM=near?Math.min(120,Math.max(-15,(depNear?plannedMinM-departure.elevation:plannedMinM-arrival.elevation)*.5-15)):150;
   const margin=plannedMinM-terrainMaxM-requiredClearanceM;
   if(margin< -1e-6)throw Error('Terrain corridor conflict at segment '+segments.length+' (margin '+Math.round(margin)+' m)');
   minMarginM=Math.min(minMarginM,margin);
   segments.push({fromM:distance+len*k/steps,toM:distance+len*(k+1)/steps,lat:p.lat,lon:p.lon,endLat:q.lat,endLon:q.lon,halfWidthM,terrainMaxM,plannedMinM,requiredClearanceM});
  }
  distance+=len;
 }
 return {version:'hgt-corridor-1',source:'local-hgt',tiles:terrain.inventory(),segments,minMarginM,terminalScope:'synthetic-runway-aligned',obstacleClearance:'unverified'};
}
