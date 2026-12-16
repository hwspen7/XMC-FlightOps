// Local simulator-only sensitivity screen; NOT an independently validated
// 737 model. A frozen plant evolves from commands, not guidance targets.
// Its absolute contact speed is not a flight-quality prediction.
import {precisionAllowance} from './landing-precision';
import {describe,expect,it} from 'vitest';
import {measuredFlare,newFlareResponse} from './guidance-shaping';
import {assessContactForecast,dynamicContact,flareRoomSeconds,landingPlan,newContactTrend,updateContactTrend} from './landing-planning';
const clip=(x:number,l:number,h:number)=>Math.max(l,Math.min(h,x));
function plant(gain:number,loadGain:number,engineLag:number,step=.05,available=true){
 const st=newFlareResponse(),trend=newContactTrend();
 let h=87.20165*.3048,v=-938.2573*.00508,p=.7260958,q=-.06389433,ias=163.1462,th=49.3318,gload=.9942096;
 let u=.18929348942833366,power=.2465401674119575,maxP=p,peakDemand=0;
 // Synthetic runway placement for a long-runway sensitivity case. The plant
 // never uses the commanded sink, forecast or runway room to evolve motion.
 const start=h,entry=v,length=4006.38;
 let along=-210;
 for(let i=0;i*step<15;i++){
  const dt=step,gs=ias/1.94384449;
  const target=-.75+(entry+.75)*Math.max(0,Math.min(1,h/start));
  const plan=landingPlan(length,76955,gs,0,0);
  updateContactTrend(trend,v,gs,dt);
  const w=dynamicContact({height:h,sink:v,speed:gs,along,length},trend,plan);
  const forecast=assessContactForecast(w,length,h);
  if(along>0&&forecast.mode==='outside')return null;
  const room=available&&forecast.mode==='within'?flareRoomSeconds(w,length,gs):null;
  const o=measuredFlare(st,{dt,height:h,start,sink:v,target,pitch:p,rate:q,g:gload,ias,reference:158,power:.2465401674119575,
    command:u,normalLanding:true,thrustN:th*1000,previousRequest:{pitch:u,power},runwayRoomSec:room,precisionAllowance:precisionAllowance(length,w.stationM,w.trendStationM)});
  peakDemand=Math.max(peakDemand,st.landingDemand??0);
  const angle=p-Math.atan2(v,ias/1.94384449)*180/Math.PI,ge=Math.exp(-h/8);
  const dq=1.20468+10.50791*u*gain-.56334*q-.68549*angle-5.01721*ge;
  const dv=loadGain*(-1.55506+.42176*angle-.20838*ge-.04624*th/50-.33346*q);
  const di=-.66795-.16657*angle+1.68867*th/50+.07867*v,dth=(.87513+189.46778*power-48.64307*th/50)/engineLag;
  q+=dq*dt;p+=q*dt;v+=dv*dt;ias+=di*dt;th=Math.max(0,th+dth*dt);
  along+=gs*dt;h+=v*dt;gload=1+dv/9.81;
  u=clip(o.command,u-.85*dt,u+.85*dt);power=clip(o.power,power-.45*dt,power+.45*dt);maxP=Math.max(maxP,p);
  if(![h,v,p,q,ias,th].every(Number.isFinite)||p>8||p<-.5||ias<145)return null;
  if(h<=.55)return {sink:v/.00508,pitch:p,time:(i+1)*dt,maxP,along,peakDemand};
 }
 return null;
}

describe('Terminal longitudinal surrogate sensitivity (not flight qualification)',()=>{
 const prior=[
  [0.95,0.9,0.8,-300.17985821488423],
  [0.95,0.9,1,-303.4518362691726],
  [0.95,0.9,1.2,-303.7533323839385],
  [0.95,1,0.8,-272.60724934693],
  [0.95,1,1,-272.94459641391865],
  [0.95,1,1.2,-273.2907950487126],
  [0.95,1.1,0.8,-267.91906138712073],
  [0.95,1.1,1,-267.9447628398209],
  [0.95,1.1,1.2,-268.2102901613373],
  [1,0.9,0.8,-278.538668992811],
  [1,0.9,1,-278.8719687962898],
  [1,0.9,1.2,-279.2097456643212],
  [1,1,0.8,-256.15809469363353],
  [1,1,1,-256.5029921735391],
  [1,1,1.2,-256.8506412189227],
  [1,1.1,0.8,-261.2876595457331],
  [1,1.1,1,-261.56863686344684],
  [1,1.1,1.2,-261.8802852681548],
  [1.05,0.9,0.8,-256.8434410607251],
  [1.05,0.9,1,-257.25611520067935],
  [1.05,0.9,1.2,-257.65959080700566],
  [1.05,1,0.8,-246.17814596051807],
  [1.05,1,1,-246.4493224290764],
  [1.05,1,1.2,-246.73645117115763],
  [1.05,1.1,0.8,-257.6810155875946],
  [1.05,1.1,1,-257.9002015194442],
  [1.05,1.1,1.2,-258.15455462549016]
 ];
 for(const [gain,load,lag,oldSink] of prior)it('bounds contact at '+gain+'/'+load+'/'+lag,()=>{
  const result=plant(gain,load,lag);
  expect(result).not.toBeNull();
  expect(result!.sink).toBeGreaterThanOrEqual(-360);expect(result!.sink).toBeLessThanOrEqual(0);
  expect(result!.pitch).toBeGreaterThanOrEqual(0);expect(result!.maxP).toBeLessThanOrEqual(8);
  // No more than the measured integration-grid sensitivity versus the
  // preceding source version in this fixed illustrative model.
  expect(Math.abs(result!.sink)).toBeLessThanOrEqual(Math.abs(oldSink)+10);
 });
});

// Paired tests of the same fixed surrogate. A successful case requires
// improvement without prolonged float, excessive pitch or reserve loss.
describe('Terminal descent response across controller periods',()=>{
 for(const dt of [.025,.05,.0625,.08,.1,.125,.2])it('preserves contact and runway margins at '+dt+' s',()=>{
  for(const gain of [.95,1,1.05])for(const load of [.9,1,1.1])for(const lag of [.8,1,1.2]){
   const baseline=plant(gain,load,lag,dt,false),current=plant(gain,load,lag,dt);
   expect(baseline).not.toBeNull();expect(current).not.toBeNull();
   expect(baseline!.peakDemand).toBe(0);
   expect(current!.peakDemand).toBeGreaterThan(0);
   expect(current!.sink).toBeGreaterThan(baseline!.sink);
   expect(current!.sink).toBeGreaterThanOrEqual(-360);
   expect(current!.sink).toBeLessThan(0);
   expect(current!.maxP).toBeLessThanOrEqual(8);
   expect(current!.along).toBeLessThan(baseline!.along+50);
   expect(current!.time).toBeLessThan(12);
  }
 });
});
