// Bounded simulator approach observation; no aircraft-performance certification.
// Hard conditions never consume a grace interval. Moderate deviations above
// the near-ground gate accumulate across brief apparently healthy samples.
export type ApproachGuardState={seconds:number;previous:boolean;observed?:boolean;reasons:string[]};
export function newApproachGuard():ApproachGuardState{return {seconds:0,previous:false,reasons:[]};}
export function assessApproach(s:ApproachGuardState,t:{hard:string[];moderate:string[];height:number;distance:number;flaring:boolean;dt:number}){
 if(![t.height,t.distance,t.dt,s.seconds].every(Number.isFinite)||t.dt<0||t.dt>.2||s.seconds<0)throw Error('Invalid simulator approach observation');
 const immediate=t.flaring||t.height<=45||t.distance<=650;
 const hard=[...t.hard,...(immediate?t.moderate:[])];
 const moderate=immediate?[]:t.moderate;
 const limit=t.height>=100&&t.distance>=1000?1.2:.65;
 // A duplicate physics instant must not create a new timing baseline.
 // Charge a bounded half interval on a transition into a deviation,
 // after an independently observed baseline. A single good observation
 // does not erase the accumulated exposure. Fully healthy intervals decay.
 if(t.dt>0){
  if(moderate.length){
   if(s.previous)s.seconds+=t.dt;
   else if(s.observed)s.seconds+=.5*t.dt;
   s.reasons=[...new Set([...s.reasons,...moderate])].sort();
  }else if(!s.previous){
   s.seconds=Math.max(0,s.seconds-.5*t.dt);
   if(s.seconds<=1e-9){s.seconds=0;s.reasons=[];}
  }
  s.previous=moderate.length>0;s.observed=true;
 }
 const expired=moderate.length>0&&s.seconds>=limit-1e-9;
 return {revision:'approach-observation-1' as const,mode:hard.length||expired?'go-around' as const:moderate.length?'correcting' as const:s.seconds>0?'settling' as const:'stable' as const,
  seconds:s.seconds,limitSeconds:limit,reasons:hard.length?hard:expired?s.reasons:moderate.length?moderate:s.reasons};
}
