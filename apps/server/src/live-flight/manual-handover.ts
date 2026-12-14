import type {FlightTelemetry,RouteRunway,SurfacePoint} from '@xplane/shared';
import {gearContact} from './gear-evidence';
import {offset} from './route';
const bounded=(v:unknown,lo:number,hi:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
export function onHandoverRunway(r:RouteRunway,p:SurfacePoint){
 if(!r||!p||![r.lat,r.lon,r.course,r.length,r.width,p.lat,p.lon].every(Number.isFinite)||r.length<=0||r.width<=0)return false;
 const q=offset(r,p,r.course);
 return q.along>=0&&q.along<=r.length-40&&Math.abs(q.lateral)<=r.width*.35;
}
export function manualHandoverReady(r:RouteRunway,t:FlightTelemetry){
 const w=gearContact(t);
 return t.routeActive===1&&((t.routeChecks??0)&29)===9&&t.routeFault===0&&t.onGround===1&&t.autopilotServosOn===0&&t.autothrottleOn===0&&!!w?.nose&&w.left&&w.right&&bounded(t.groundSpeedKnots,0,15)&&bounded(t.pitchRateDegreesPerSecond,-2,2)&&bounded(t.yawRateDegreesPerSecond,-3,3)&&bounded(t.throttleRatio,0,.025)&&bounded(t.leftBrakeRatio,0,.12)&&bounded(t.rightBrakeRatio,0,.12)&&bounded(t.speedbrakeRatio,0,.05)&&t.routeReverseReady===1&&t.routeReverseStowed===1&&t.routeReverseDemand===0&&bounded(t.routeReverseHandle,-.02,.025)&&bounded(t.routeReverseLeft,0,.02)&&bounded(t.routeReverseRight,0,.02)&&onHandoverRunway(r,{lat:t.latitudeDegrees??NaN,lon:t.longitudeDegrees??NaN});
}
