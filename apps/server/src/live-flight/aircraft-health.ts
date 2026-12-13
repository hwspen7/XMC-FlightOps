import type { FlightTelemetry, AircraftHealth, AircraftHealthStatus, AircraftPerformance } from '@xplane/shared';
type Channel={baseline?:number;seed?:number;seconds:number;bad:number;good:number;latched:boolean};
const valid=(x:unknown,lo:number,hi:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
const channel=():Channel=>({seconds:0,bad:0,good:0,latched:false});
function relative(s:Channel,v:number|null,dt:number,learn:boolean,limit:number):AircraftHealthStatus{
 if(s.baseline===undefined&&learn&&v!==null&&v>0&&dt>0){
   if(s.seed===undefined||Math.abs(v-s.seed)>s.seed*.1){s.seed=v;s.seconds=0;}
   s.seconds+=dt;if(s.seconds>=2)s.baseline=s.seed;
 }else if(s.baseline===undefined&&(!learn||v===null||v===0)){s.seed=undefined;s.seconds=0;}
 if(v===null||s.baseline===undefined){s.bad=s.good=0;return 'unknown';}
 if(v<s.baseline*limit){s.bad+=dt;s.good=0;if(s.bad>=4)s.latched=true;}
 else if(v>=s.baseline*.85){s.bad=0;s.good+=dt;if(s.good>=8)s.latched=false;}
 else{s.bad=s.good=0;}
 return s.latched?'degraded':v<s.baseline*.85?'suspect':'normal';
}
export class AircraftMonitor{
 private bus=channel();
 private hyd1=channel();
 private hyd2=channel();
 private cabinBad=0;
 private cabinGood=0;
 private cabinLatched=false;
 private lastMass?:number;
 private fuelStart?:number;
 private airborne=false;
 observe(t:FlightTelemetry,dt:number):AircraftHealth{
  const step=valid(dt,0,.2)?dt:0;
  if(step===0){for(const c of [this.bus,this.hyd1,this.hyd2]){c.bad=c.good=0;if(c.baseline===undefined){c.seed=undefined;c.seconds=0;}}this.cabinBad=this.cabinGood=0;}
  if(t.onGround===0)this.airborne=true;
  const learn=!this.airborne&&t.onGround===1&&t.engineRunningLeft===1&&t.engineRunningRight===1&&valid(t.groundSpeedKnots,0,2);
  const bus=valid(t.electricalBusVolts,0,1000)?t.electricalBusVolts:null;
  const h1=valid(t.hydraulicPressure1Raw,0,1e8)?t.hydraulicPressure1Raw:null;
  const h2=valid(t.hydraulicPressure2Raw,0,1e8)?t.hydraulicPressure2Raw:null;
  const electrical=relative(this.bus,bus,step,learn,.65);
  const hydraulic1=relative(this.hyd1,h1,step,learn,.45);
  const hydraulic2=relative(this.hyd2,h2,step,learn,.45);
  const cabin=valid(t.cabinAltitudeFeet,-2000,60000)?t.cabinAltitudeFeet:null;
  const cabinApplicable=t.onGround===0&&valid(t.altitudeFeet,13000,60000)&&cabin!==null;
  if(!cabinApplicable){this.cabinBad=this.cabinGood=0;}
  else if(cabin! >11000){this.cabinBad+=step;this.cabinGood=0;if(this.cabinBad>=4)this.cabinLatched=true;}
  else if(cabin! <10000){this.cabinBad=0;this.cabinGood+=step;if(this.cabinGood>=8)this.cabinLatched=false;}
  else{this.cabinBad=this.cabinGood=0;}
  const pressurization:AircraftHealthStatus=!cabinApplicable?'unknown':this.cabinLatched?'degraded':cabin! >11000?'suspect':'normal';
  const massValid=valid(t.grossWeightKg,42000,82000);
  if(massValid)this.lastMass=t.grossWeightKg!;
  const mass=this.lastMass??65000;
  const massSource:AircraftPerformance['massSource']=massValid?'measured':this.lastMass!==undefined?'last-valid':'nominal';
  const fuel=valid(t.fuelWeightKg,0,30000)&&(!massValid||t.fuelWeightKg<=mass-35000)?t.fuelWeightKg:null;
  if(fuel!==null&&this.fuelStart===undefined)this.fuelStart=fuel;
  const flow=valid(t.fuelFlowLeftKgS,0,5)&&valid(t.fuelFlowRightKgS,0,5)?t.fuelFlowLeftKgS+t.fuelFlowRightKgS:null;
  const performance:AircraftPerformance={massKg:mass,massSource,fuelKg:fuel,fuelFlowKgS:flow,fuelUsedKg:fuel!==null&&this.fuelStart!==undefined&&fuel<=this.fuelStart?this.fuelStart-fuel:null,instantEnduranceMin:fuel!==null&&flow!==null&&flow>.05?fuel/flow/60:null};
  const flags:string[]=[];
  if(electrical==='degraded')flags.push('Low measured electrical bus');
  if(hydraulic1==='degraded'&&hydraulic2==='degraded')flags.push('Both hydraulic indications low');
  if(pressurization==='degraded')flags.push('High cabin altitude');
  if(fuel===0)flags.push('Zero measured fuel');
  const coverage=[electrical,hydraulic1,hydraulic2,pressurization].filter(x=>x!=='unknown').length;
  return {electrical,hydraulic1,hydraulic2,pressurization,coverage,flags,performance};
 }
}

