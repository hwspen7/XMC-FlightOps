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
