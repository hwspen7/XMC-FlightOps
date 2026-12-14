import type {FlightTelemetry,RouteProgress,PerformanceTrace,PerformanceObservation,FuelPlan} from '@xplane/shared';
const valid=(x:unknown,lo:number,hi:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
const value=(x:unknown,lo:number,hi:number):number|null=>valid(x,lo,hi)?x:null;
const sum=(a:unknown,b:unknown,max:number)=>valid(a,0,max)&&valid(b,0,max)?a+b:null;
const phases=['taxi','climb','cruise','descent','approach'] as const;
type Phase=typeof phases[number];
export function fuelPhase(stage:string):Phase{
 if(['Preparing','Takeoff roll','Rotation','Initial climb','Climb','Go-around'].includes(stage))return 'climb';
 if(['Cruise','Route rejoin'].includes(stage))return 'cruise';
 if(stage==='Descent')return 'descent';
 if(['Approach','Final approach','Flare','Landing bounce','Crosswind','Downwind','Base','Final intercept'].includes(stage))return 'approach';
 return 'taxi';
}
export class PerformanceRecorder{
 readonly report:PerformanceTrace={version:1,samples:[],rejected:0,gaps:0,truncated:false};
 private lastClock?:number;
 private lastSample?:number;
 observe(t:FlightTelemetry,p:RouteProgress){
  const c=t.routeSimTimeSec;
  if(!valid(c,0,1e9)){this.report.rejected++;this.lastClock=undefined;return;}
  if(this.lastClock!==undefined){
   if(c===this.lastClock)return;
   if(c<this.lastClock){this.report.rejected++;this.report.gaps++;return;}
   if(c-this.lastClock>.3)this.report.gaps++;
  }
  this.lastClock=c;
  if(this.lastSample!==undefined&&c-this.lastSample<.999)return;
  if(typeof p.actual.ground!=='boolean'||!valid(t.grossWeightKg,42000,82000)||!valid(t.indicatedAirspeedKnots,0,500)||!valid(t.altitudeFeet,-2000,60000)||!valid(t.flapDeployRatio,0,1)||!valid(p.actual.speedMps,0,450)||!valid(p.distanceM,0,1e7)||p.aircraftHealth?.performance.massSource==='last-valid'){
   this.report.rejected++;return;
  }
  if(this.report.samples.length>=21600){this.report.truncated=true;return;}
  const row:PerformanceObservation={clock:c,stage:p.stage,massKg:t.grossWeightKg,cgMac:value(t.cgPercentMac,-20,80),iasKt:t.indicatedAirspeedKnots,altitudeFt:t.altitudeFeet,density:value(t.airDensity,.05,2),flap:t.flapDeployRatio,throttle:value(t.throttleRatio,0,1),thrustN:sum(t.engThrust0,t.engThrust1,250000),trim:value(t.elevatorTrimRatio,-1,1),fuelFlowKgS:sum(t.fuelFlowLeftKgS,t.fuelFlowRightKgS,5),groundSpeedMps:p.actual.speedMps,ground:p.actual.ground===true,distanceM:p.distanceM,pitchRateDegS:value(t.pitchRateDegreesPerSecond,-100,100),rollRateDegS:value(t.rollRateDegreesPerSecond,-100,100),verticalSpeedFpm:value(t.verticalSpeedFpm,-15000,15000),bothEnginesRunning:t.engineRunningLeft===1&&t.engineRunningRight===1};
  this.report.samples.push(row);this.lastSample=c;
 }
}
type Rates=Record<Phase,number>;
const initialRates:Rates={taxi:.25,climb:1.6,cruise:.8,descent:.45,approach:.7};
export interface FuelRequest {
 distanceM:number;availableKg:number|null;departureTaxiMin:number;arrivalTaxiMin:number;alternateDistanceM:number|null;
 phaseDistances?:Record<Exclude<Phase,'taxi'>,number>; alternatePhaseDistances?:Record<Exclude<Phase,'taxi'>,number>; observedPhases?:Phase[];
 inputCoverage?:{mass:boolean;wind:boolean};
 massKg:number;headwindKt:number;rates?:Rates;
}
// Experimental simulator budget; default rates are explicitly assumptions.
// An absent alternate remains unknown, never silently zero. No real aircraft use.
export function planFuel(q:FuelRequest):FuelPlan{
 if(!valid(q.distanceM,0,1e7)||!valid(q.massKg,42000,82000)||!valid(q.headwindKt,-100,100)||![q.departureTaxiMin,q.arrivalTaxiMin].every(x=>valid(x,0,120))||(q.alternateDistanceM!==null&&!valid(q.alternateDistanceM,0,1e7)))throw Error('Invalid simulator fuel planning inputs');
 const rates=q.rates??initialRates;
 if(phases.some(k=>!valid(rates[k],.01,10)))throw Error('Invalid simulator fuel-rate profile');
 const groundSpeed=Math.max(75,145-q.headwindKt/1.94384449);
 const climb=Math.min(q.distanceM*.32,65000),approach=Math.min(q.distanceM*.18,25000),descent=Math.min(q.distanceM*.22,50000),cruise=Math.max(0,q.distanceM-climb-approach-descent);
 const scale=Math.sqrt(q.massKg/65000);
 const distances=q.phaseDistances??{climb,cruise,descent,approach};
 if(Object.values(distances).some(v=>!valid(v,0,1e7))||Math.abs(Object.values(distances).reduce((a,b)=>a+b,0)-q.distanceM)>Math.max(1,q.distanceM*.001))throw Error('Incomplete fuel route phase distances');
 const phaseKg={taxi:(q.departureTaxiMin+q.arrivalTaxiMin)*60*rates.taxi,climb:scale*distances.climb/Math.min(groundSpeed,110)*rates.climb,cruise:scale*distances.cruise/groundSpeed*rates.cruise,descent:scale*distances.descent/Math.min(groundSpeed,125)*rates.descent,approach:scale*distances.approach/Math.min(groundSpeed,80)*rates.approach};
 const trip=phaseKg.climb+phaseKg.cruise+phaseKg.descent+phaseKg.approach;
 const taxi=phaseKg.taxi,contingency=trip*.05,reserve=30*60*rates.cruise*scale;
 const ad=q.alternatePhaseDistances;
 if(ad&&(q.alternateDistanceM===null||Object.values(ad).some(v=>!valid(v,0,1e7))||Math.abs(Object.values(ad).reduce((a,b)=>a+b,0)-q.alternateDistanceM)>Math.max(1,q.alternateDistanceM*.001)))throw Error('Incomplete alternate fuel phase distances');
 const alternatePhaseKg=ad?{climb:scale*ad.climb/Math.min(groundSpeed,110)*rates.climb,cruise:scale*ad.cruise/groundSpeed*rates.cruise,descent:scale*ad.descent/Math.min(groundSpeed,125)*rates.descent,approach:scale*ad.approach/Math.min(groundSpeed,80)*rates.approach}:undefined;
 const alternate=alternatePhaseKg?Object.values(alternatePhaseKg).reduce((a,b)=>a+b,0):q.alternateDistanceM===null?null:scale*(q.alternateDistanceM/groundSpeed*rates.cruise+300*rates.approach);
 const available=value(q.availableKg,0,30000),required=alternate===null?null:taxi+trip+contingency+reserve+alternate;
 return {phaseKg,alternatePhaseKg,inputCoverage:q.inputCoverage??{mass:true,wind:true},modelCoverage:q.observedPhases??[],scope:'Simulator planning estimate; not aircraft dispatch or certified data',status:available===null||required===null||q.inputCoverage?.mass===false||q.inputCoverage?.wind===false?'unverified':available>=required?'adequate':'below-plan',taxiKg:taxi,tripKg:trip,contingencyKg:contingency,alternateKg:alternate,reserveKg:reserve,requiredKg:required,availableKg:available,estimatedArrivalKg:available===null?null:available-trip-taxi,model:q.rates?'observed-phase':'experimental-default'};
}
export class FuelPlanner{
 private stats=Object.fromEntries(phases.map(k=>[k,{seconds:0,integral:0}])) as Record<Phase,{seconds:number;integral:number}>;
 private previous?:{phase:Phase;flow:number};
 constructor(private readonly alternateDistanceM:number|null=null,private readonly departureTaxiMin=10,private readonly arrivalTaxiMin=8,private readonly alternatePhaseDistances?:FuelRequest['alternatePhaseDistances']){}
 update(t:FlightTelemetry,p:RouteProgress,dt:number,totalM:number,phaseDistances?:FuelRequest['phaseDistances']):FuelPlan{
  const phase=fuelPhase(p.stage),rawFlow=sum(t.fuelFlowLeftKgS,t.fuelFlowRightKgS,5);
  const observedMass=value(t.grossWeightKg,42000,82000);
  const flow=rawFlow===null||observedMass===null?null:phase==='taxi'?rawFlow:rawFlow/Math.sqrt(observedMass/65000);
  if(valid(dt,.001,.2)&&flow!==null){
   if(this.previous?.phase===phase){const s=this.stats[phase];s.seconds+=dt;s.integral+=(this.previous.flow+flow)*.5*dt;}
   this.previous={phase,flow};
  }else this.previous=undefined;
  const rates={...initialRates};let measured=false;const observedPhases:Phase[]=[];
  for(const k of phases){const s=this.stats[k];if(s.seconds>=30&&valid(s.integral/s.seconds,.01,10)){rates[k]=s.integral/s.seconds;measured=true;observedPhases.push(k);}}
  const mass=p.aircraftHealth?.performance.massKg??value(t.grossWeightKg,42000,82000)??65000;
  const remaining=phaseDistances?Object.values(phaseDistances).reduce((a,b)=>a+b,0):value(p.remainingM,0,1e7)??totalM;
  const direction=valid(p.targetCourseTrue,0,360)?p.targetCourseTrue:p.actual.track;
  const windMeasured=valid(t.windSpeedKnots,0,100)&&valid(t.windFromTrueDegrees,0,360)&&valid(direction,0,360);
  const wind=windMeasured?t.windSpeedKnots!*Math.cos((t.windFromTrueDegrees!-direction)*Math.PI/180):0;
  return planFuel({distanceM:remaining,availableKg:value(t.fuelWeightKg,0,30000),departureTaxiMin:p.actual.ground&&p.distanceM<100?this.departureTaxiMin:0,arrivalTaxiMin:p.stage==='Parked'?0:this.arrivalTaxiMin,alternateDistanceM:this.alternateDistanceM,massKg:mass,headwindKt:wind,phaseDistances,alternatePhaseDistances:this.alternatePhaseDistances,inputCoverage:{mass:observedMass!==null&&p.aircraftHealth?.performance.massSource!=='last-valid',wind:windMeasured},observedPhases,...(measured?{rates}:{})});
 }
}
