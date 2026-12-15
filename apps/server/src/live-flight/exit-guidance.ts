import type {RouteRunway,SurfaceLeg,SurfacePoint} from '@xplane/shared';
import {delta,offset} from './route';
import {shortest} from './trajectory';
import {groundSlew,newTaxiMotion,taxiMotion,type TaxiMotion} from './ground-motion';
const clip=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export function exitTurnSpeed(runway:RouteRunway,leg:SurfaceLeg){
 const turn=Math.abs(shortest(delta(leg.nodes[0],leg.nodes[1]).course-runway.course));
 return clip(5-turn*.025,2.7,4.5);
}
// These are simulator guidance envelopes, not aircraft performance data.
// An unobserved braking coefficient is never reported as measured.
export function chooseRunwayExit(runway:RouteRunway,legs:SurfaceLeg[],position:SurfacePoint,speed:number,measured:number|null,prior?:SurfaceLeg){
 const along=offset(runway,position,runway.course).along;
 const decel=measured!==null&&Number.isFinite(measured)&&measured>.6?clip(measured*.85,.75,3.5):null;
 const effective=decel??2;
 const candidates=legs.filter(l=>l.nodes.length>=2).map(leg=>{
  const station=offset(runway,leg.nodes[0],runway.course).along,gap=station-along,turnSpeed=exitTurnSpeed(runway,leg);
  const braking=Math.max(0,(speed*speed-turnSpeed*turnSpeed)/(2*effective))+Math.max(12,speed*.8);
  return {leg,station,gap,turnSpeed,braking,margin:gap-braking};
 }).filter(x=>x.gap>=-5&&x.station<runway.length-20).sort((a,b)=>a.gap-b.gap);
 const current=candidates.find(x=>x.leg===prior);
 // A committed nearby exit must not jump to a later node solely because
 // steady taxi speed provides no fresh deceleration estimate.
 const reachable=candidates.find(x=>x.margin>=15||speed<=x.turnSpeed+.4&&x.gap>=-5);
 let selected=current??reachable??candidates.at(-1);
 if(current&&reachable&&reachable.leg!==current.leg){
  if(current.margin< -20&&reachable.gap>current.gap)selected=reachable;
  else if(current.gap>100&&reachable.gap+80<current.gap&&reachable.margin>60)selected=reachable;
 }
 return selected?{...selected,decel,candidateCount:candidates.length}:undefined;
}
export function exitApproachTarget(gap:number,turnSpeed:number){
 if(!Number.isFinite(gap)||!Number.isFinite(turnSpeed)||turnSpeed<2||turnSpeed>5)throw Error('Invalid simulator exit profile');
 return Math.min(11,Math.sqrt(turnSpeed*turnSpeed+1.5*Math.max(0,gap-22)));
}
export type ExitTravel={motion:TaxiMotion;spoiler:number};
export function newExitTravel(seed:{yaw:number;throttle:number;brakes:number;spoiler:number}):ExitTravel{
 return {motion:newTaxiMotion({...seed,throttle:0}),spoiler:clip(seed.spoiler,0,1)};
}
export function travelToExit(s:ExitTravel,t:{speed:number;gap:number;turnSpeed:number;dt:number;powerAllowed:boolean;remaining:number;emergency:boolean}){
 if(![t.speed,t.gap,t.turnSpeed,t.dt,t.remaining].every(Number.isFinite)||t.speed<0||t.dt<0||t.dt>.2)throw Error('Invalid measured runway exit feedback');
 const target=exitApproachTarget(t.gap,t.turnSpeed);
 s.spoiler=groundSlew(s.spoiler,0,1.2,t.dt);
 const stop=t.emergency||t.gap< -5||t.remaining< Math.max(40,t.speed*t.speed/4+20);
 const m=taxiMotion(s.motion,{speed:t.speed,target,headingError:0,yawRate:0,dt:t.dt,stop,powerAllowed:t.powerAllowed&&s.spoiler<=.05&&!stop});
 if(stop){s.motion.throttle=0;s.motion.brake=1;return {...m,brake:1,throttle:0,spoiler:s.spoiler,target,stop};}
 return {...m,spoiler:s.spoiler,target,stop};
}
