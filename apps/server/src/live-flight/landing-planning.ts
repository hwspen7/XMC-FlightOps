// X-Plane simulator planning only, not a certified aircraft performance model.
// Retain the existing stopping allowance as an upper bound on assumed braking
// capability. Never credit an unobserved reverse or improve reserve on prediction.
const c=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export type LandingPlan={decel:number;touchdownBudgetM:number;speedBudgetMps:number;short:boolean;degradedSurface:boolean;retryLevel:number};
export function landingPlan(length:number,mass:number,speed:number,friction:number|null|undefined,retries:number):LandingPlan{
 if(![length,mass,speed,retries].every(Number.isFinite)||length<=0||mass<=0||speed<0||retries<0)throw Error('Invalid simulator landing plan');
 // Unknown surface is kept explicitly unverified; nonzero wet/contaminated
 // codes use a conservative penalty rather than a fabricated friction table.
 const degradedSurface=friction!=null&&friction>0;
 const decel=2.7*c(77000/mass,.8,1)*(degradedSurface?.75:1);
 const retryLevel=c(Math.floor(retries),0,4);
 const touchdownBudgetM=Math.min(length*.45,Math.max(0,length-speed*speed/(2*decel)-2*speed-180));
 const available=Math.max(0,length-Math.min(350,length*.18)-180);
 const speedBudgetMps=Math.max(0,-2*decel+Math.sqrt(4*decel*decel+2*decel*available));
 return {decel,touchdownBudgetM,speedBudgetMps,short:touchdownBudgetM<850||length<2600,degradedSurface,retryLevel};
}
export function plannedReserve(along:number,length:number,speed:number,plan:LandingPlan){
 return length-Math.max(0,along)-speed*speed/(2*plan.decel)-2*speed-180;
}
export type ContactTrend={sink?:number;speed?:number;accel:number;speedRate:number;observed:number};
export const newContactTrend=():ContactTrend=>({accel:0,speedRate:0,observed:0});
export function updateContactTrend(s:ContactTrend,sink:number,speed:number,dt:number){
 if(![sink,speed,dt].every(Number.isFinite)||dt<0||dt>.2)throw Error('Invalid simulator contact trend');
 if(dt===0)return;
 if(s.sink!==undefined&&s.speed!==undefined){
  const a=dt/(.45+dt);
  s.accel+=a*(c((sink-s.sink)/dt,-5,5)-s.accel);
  s.speedRate+=a*(c((speed-s.speed)/dt,-4,4)-s.speedRate);
  s.observed+=dt;
 }
 s.sink=sink;s.speed=speed;
}
// Estimate a short measured-acceleration horizon and then constant descent.
// A trend that arrests descent before contact has no finite verified contact
// projection. Retain the constant-rate result as an independent diagnostic.
export function dynamicContact(t:{height:number;sink:number;speed:number;along:number;length:number},s:ContactTrend,plan:LandingPlan){
 const unknown={seconds:null,stationM:null,reserveM:null,status:'unverified' as const,trendSeconds:null,trendStationM:null,trendReserveM:null,accel:s.accel};
 if(!Object.values(t).every(Number.isFinite)||t.height<0||t.speed<=0||t.length<=0||t.sink>=-.3)return unknown;
 const seconds=t.height/-t.sink,stationM=t.along+t.speed*seconds,reserveM=plannedReserve(stationM,t.length,t.speed,plan);
 const horizon=s.observed>=.35?Math.min(1,seconds):0;
 const accel=c(s.accel,-1.5,1.5),a=accel;
 const endSink=t.sink+a*horizon,remaining=t.height+t.sink*horizon+.5*a*horizon*horizon;
 let trendSeconds:number|null=null;
 if(remaining<=0){
  // Bisection is stable at zero acceleration and near a repeated root.
  let lo=0,hi=horizon;for(let i=0;i<24;i++){const m=(lo+hi)/2;if(t.height+t.sink*m+.5*a*m*m>0)lo=m;else hi=m;}
  trendSeconds=hi;
 }else if(endSink<-.3)trendSeconds=horizon+remaining/-endSink;
 const trendStationM=trendSeconds===null?null:t.along+t.speed*trendSeconds;
 const trendReserveM=trendStationM===null?null:plannedReserve(trendStationM,t.length,t.speed,plan);
 const outside=(x:number,r:number)=>x<0||x>t.length*.45||r<0;
 const status=outside(stationM,reserveM)||trendStationM!==null&&trendReserveM!==null&&outside(trendStationM,trendReserveM)?'outside-window' as const:seconds>8||trendSeconds===null||trendSeconds>8?'unverified' as const:'within-window' as const;
 return {seconds,stationM,reserveM,status,trendSeconds,trendStationM,trendReserveM,accel:a};
}
export function approachAdaptation(plan:LandingPlan,reference:number,remaining:number,headwind:number){
 const level=plan.short?1:0;
 const retry=plan.retryLevel;
 // Earlier energy/configuration stabilization; never command below reference.
 const addition=Math.max(1,5-level*2-retry);
 const distance=Math.max(0,remaining-(6000+level*3000+retry*1000));
 const target=c(reference+addition+distance*.0035,reference+addition,220);
 return {targetKt:target,windAddition:c((headwind-10)*.35,0,10),gearDistanceM:15000+level*3000+retry*1500,flareSinkBlend:Math.min(.35,level*.15+retry*.05)};
}
// Shape the late sink target without lowering its original near-contact floor.
// Earlier in the flare, a less abrupt reduction is requested on a constrained
// runway; the measured sink and stopping guards remain authoritative.
export function plannedFlareSink(base:number,entry:number,height:number,start:number,blend:number){
 if(![base,entry,height,start,blend].every(Number.isFinite)||start<=0)throw Error('Invalid planned simulator flare sink');
 const f=c(height/start,0,1);
 return Math.min(-.75,base+Math.min(0,entry-base)*c(blend,0,.35)*4*f*(1-f));
}
