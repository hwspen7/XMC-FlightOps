export function smoothTarget(state:{value:number;rate:number}, demand:number, dt:number, rate:number, accel:number, lag:number) {
    if (!(dt > 0)) return state.value;
    const desired = Math.max(-rate, Math.min(rate, (demand-state.value)/lag));
    state.rate = Math.max(state.rate-accel*dt,Math.min(state.rate+accel*dt,desired));
    state.value += state.rate*dt;
    return state.value;
}
export function controlGains(ias:number,mass:number,flap:number) {
    const q=Math.max(.78,Math.min(1.20,Math.pow(170/Math.max(125,ias),.55)));
    const inertia=Math.max(.9,Math.min(1.1,mass/65000));
    return {p:q*inertia*(1-.05*flap),d:Math.sqrt(q*inertia)};
}
export function flareBlend(height:number,start:number) {
    const x=Math.max(0,Math.min(1,1-height/Math.max(1,start)));
    return x*x*(3-2*x);
}
export function scheduledFlap(previous:number,demand:number,ias:number,approach:boolean,missed:boolean) {
    if(!approach || missed) return demand;
    if(demand===previous)return previous;
    const threshold=previous>=7?165:previous>=5?185:previous>=3?210:235;
    if(demand<previous) return ias>threshold+3?demand:previous;
    const next=previous<1?1:previous<3?3:previous<5?5:7;
    const extend=next===1?235:next===3?210:next===5?185:165;
    return ias<extend-3?Math.min(next,demand):previous;
}

export function energyGuard(ias:number,target:number,reference:number,final:boolean) {
  // Only act outside the ordinary tracking band. The approach reference
  // remains a modeled reference, not an aircraft-certified Vref schedule.
  const floor=final?reference-8:Math.max(reference, target-24);
  const low=Math.max(0,Math.min(1,(floor-ias)/18));
  return {low, maxClimbMps:18-22*low, minThrottle:0.78*low};
}
export function crosswindBlend(wind:number,fromTrue:number,courseTrue:number,blend:number) {
  const cross=wind*Math.sin((fromTrue-courseTrue)*Math.PI/180);
  // Small, bounded bank feedforward only during decrab. Ground-track
  // feedback still provides the primary correction.
  return (Math.max(-2.5,Math.min(2.5,cross*.12))*Math.max(0,Math.min(1,blend))) || 0;
}

export function speedEnvelope(ias:number,mach:number|null|undefined,altitudeM:number,flap:number,gear:number,vfe:number|null|undefined,vne:number|null|undefined){
  const valid=(x:number|null|undefined,lo:number,hi:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
  let ceiling=altitudeM<3050?250:315;
  if(valid(vne,200,450))ceiling=Math.min(ceiling,vne-10);
  if(valid(mach,.1,1)&&ias>0)ceiling=Math.min(ceiling,ias*.79/mach);
  const configuredFlap=flap>.04,configuredGear=gear>.05;
  if(configuredGear)ceiling=Math.min(ceiling,245);
  // Single simulator Vfe is advisory, not a certified detent table.
  const flapLimit=valid(vfe,100,270)?vfe:235;
  if(configuredFlap){const detent=flap*8;const modeled=detent>5.1?165:detent>3.1?185:detent>1.1?210:235;ceiling=Math.min(ceiling,flapLimit-3,modeled-3);}
  ceiling=Math.max(60,ceiling);
  const high=Math.max(0,Math.min(1,(ias-ceiling-3)/18));
  return {ceiling,high,flapLimit,configuredFlap,configuredGear};
}
export function limitSpeedTarget(state:{value:number;rate:number},demand:number,dt:number,ceiling:number,reset:boolean){
  const bound=Math.min(demand,ceiling);
  if(reset||state.value===0){state.value=bound;state.rate=0;return bound;}
  const next=smoothTarget(state,bound,dt,5,4,1);
  if(next>ceiling){state.value=ceiling;state.rate=Math.min(0,state.rate);}
  return state.value;
}
export function landingReserve(along:number,runwayLength:number,gs:number){
  const stop=gs*gs/(2*2.7)+gs*2+180;
  return runwayLength-Math.max(0,along)-stop;
}
export function energyAllocation(low:number,high:number,vs:number,power:number,allowDescent:boolean){
  // Resolve competing speed priorities only outside the ordinary band.
  // Never command a descent solely because of overspeed.
  const vertical=low>0?Math.min(vs,18-22*low):high>0&&allowDescent?Math.max(vs,-17+13*high):vs;
  return {vertical,throttle:low>0?Math.max(power,.78*low):Math.min(power,1-.92*high)};
}

export function goAroundFlap(previous:number,demand:number,actual:number,climb:number,agl:number,ias:number){
  if(demand>=previous||climb<=.5||agl<10||Math.abs(previous-actual*8)>.4)return previous;
  const next=previous>=7?5:previous>=5?3:previous>=3?1:0;
  const minimum=next===5?135:next===3?145:next===1?175:190;
  return ias>=minimum?Math.max(next,demand):previous;
}
