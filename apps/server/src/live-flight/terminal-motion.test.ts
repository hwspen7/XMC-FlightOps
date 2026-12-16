import {expect,it} from 'vitest';
import {finalTrim,motionCommand,verifiedVertical} from './terminal-motion';
import {measuredFlare,newFlareResponse} from './guidance-shaping';
import {stationFlareSink,precisionAllowance,mainGearPitch} from './landing-precision';
import {assessContactForecast,dynamicContact,flareRoomSeconds,landingPlan,newContactTrend,updateContactTrend,normalFlareSink} from './landing-planning';

it('requires consistent altitude and velocity history, never advances on duplicate samples',()=>{
 const s={};
 for(let i=0;i<3;i++)expect(verifiedVertical(s,100-.06*i,-1,-1.4,.06)).toBeNull();
 expect(verifiedVertical(s,99.82,-1,-1.4,.06)).toBe(-1);
 const saved={...s};
 expect(verifiedVertical(s,0,0,0,0)).toBeNull();
 expect(s).toEqual(saved);
 for(const [alt,v] of [[85,-1],[99.76,0],[99.76,NaN],[99.76,-9]]){
  const bad={...s};
  expect(verifiedVertical(bad,alt,v,-1.4,.06)).toBeNull();
  expect(verifiedVertical(bad,99.70,-1,-1.4,.06)).toBeNull();
 }
});

it('corrects persistent signed path errors and freezes lateral trim before contact',()=>{
 for(const sign of [-1,1]){
  const s={course:0,descent:0};
  const t={dt:.1,lateral:sign*3.7,distance:1800,vertical:-5,gs:84,vy:-4.4,speedMargin:4,flare:false};
  for(let i=0;i<300;i++)finalTrim(s,t);
  const r=finalTrim(s,t);
  expect(sign*r.course).toBeLessThan(-.25);
  expect(Math.abs(r.course)).toBeLessThanOrEqual(.32);
  expect(r.descent).toBeGreaterThan(.55);
  for(const change of [{distance:150},{vertical:2},{speedMargin:0},{vy:-6}])
   expect(finalTrim({...s},{...t,...change}).descent).toBe(0);
  const copy={...s};finalTrim(s,{...t,flare:true});
  expect(s).toEqual(copy);
 }
});

it('maintains rate damping through a shallow indicated descent, then releases on invalid geometry or float',()=>{
 const t={vy:-.81,along:605,gs:82,aimM:500,height:2.81,pitch:2.61,rate:-1.55,load:.938,
  previous:.35,room:9,speedMargin:1.5,dt:.06};
 const state=newFlareResponse();
 let command=t.previous;
 for(const fpm of [-211,-200,-185,-169,-171,-182,-205]){
  const o=measuredFlare(state,{motion:t,dt:t.dt,height:t.height,start:22.69,sink:fpm*.00508,target:-1.2,
   pitch:t.pitch,rate:t.rate,g:t.load,ias:159.5,reference:158,power:.25,command,
   normalLanding:true,previousRequest:{pitch:command,power:.1},runwayRoomSec:t.room});
  expect(state.motion?.active).toBe(true);
  expect(state.motion?.stationBias).toBe(0);
  expect(o.command).toBeGreaterThan(command);
  expect(o.command-command).toBeLessThanOrEqual(.85*t.dt+1e-8);
  command=o.command;
 }
 for(const change of [{room:3},{vy:0},{speedMargin:8},{load:1.15},{pitch:6.3},{height:NaN},{dt:0}]){
  expect(motionCommand({},{...t,...change})).toBeNull();
 }
 const early={...t,vy:-3.5,rate:.55,load:1.05,along:180,height:12};
 const active={stationBias:0};
 motionCommand(active,early);
 expect(active.stationBias).toBeGreaterThan(.05);
 motionCommand(active,{...early,vy:-5});
 expect(active.stationBias).toBe(0);
});

it('retains compression support but avoids forcing the limiter during a controlled nose descent',()=>{
 expect(mainGearPitch(1.2,.35,-.7,.44,1.6,1.02)).toBeLessThan(.85);
 expect(mainGearPitch(1.2,.35,-2.5,.44,1.6,1.02)).toBe(.95);
});

// Local sensitivity model fitted to three dry simulator captures. Estimate
// vertical velocity from the indicated signal and its smoothed derivative,
// then fit acceleration and pitch response separately. Only the plant has
// these fitted coefficients. It has no wheel or structural load model.
function model(gain=1,lift=1,lag=1,dt=.06,enabled=true,established=false){
 const st=newFlareResponse(),trend=newContactTrend();
 if(established)Object.assign(trend,{sink:-4.31,speed:84,observed:1,accel:-.16});
 const start=22.69;
 let along=-21.69,h=start,v=-4.5,ind=v+.174,p=.768,q=-.148,ias=162.924,th=1.028,gload=.982;
 let u=.181124,power=.256303,maxP=p,minQ=0,maxU=0;
 const entry=ind,length=4006.38;

 for(let i=0;i*dt<15;i++){
  const gs=ias/1.94384449+0.6;
  const base=normalFlareSink(h,start,entry);
  const plan=landingPlan(length,76955,gs,0,0);
  updateContactTrend(trend,ind,gs,dt);
  const w=dynamicContact({height:h,sink:ind,speed:gs,along,length},trend,plan);
  const forecast=assessContactForecast(w,length,h);
  if(along>0&&forecast.mode==='outside')throw Error('Outside simulated landing envelope');
  const room=forecast.mode==='within'?flareRoomSeconds(w,length,gs):null;
  const target=room!=null&&room>6&&w.stationM!=null&&w.trendStationM!=null?stationFlareSink(base,{length,along,gs,height:h,start,down:-ind,rate:q,accel:w.accel,load:gload,constant:w.stationM,trend:w.trendStationM,room,speedMargin:ias-158}):base;
  const o=measuredFlare(st,{dt,height:h,start,sink:ind,target,pitch:p,rate:q,g:gload,ias,reference:158,power:.256303,
    command:u,motion:enabled?{vy:v,along,gs,aimM:500}:undefined,normalLanding:true,thrustN:th*50000,previousRequest:{pitch:u,power},runwayRoomSec:room,precisionAllowance:precisionAllowance(length,w.stationM,w.trendStationM)});
  const angle=p-Math.atan2(v,ias/1.94384449)*180/Math.PI,ge=Math.exp(-h/8);
  const dq=1.17848+10.73311*u*gain-.41579*q-.96905*angle-4.16416*ge+1.05847*th;
  const dv=lift*(-3.77053+.68863*angle-.10912*q+1.00412*ge+.27541*th+.18018*(ias-160));
  const di=-.64613-.19690*angle+1.36744*th-.00651*v,dth=(-.00628+3.30490*power-.83256*th)/lag;
  q+=dq*dt;p+=q*dt;ind+=(v-ind)*dt;v+=dv*dt;ias+=di*dt;th=Math.max(0,th+dth*dt);
  along+=gs*dt;h+=v*dt;gload=1+(-3.1973+.59526*angle-.03629*q+.91069*ge+.17986*th+.15767*(ias-160))/9.81;
  u=o.command;power=o.power;maxP=Math.max(maxP,p);maxU=Math.max(maxU,u);minQ=Math.min(minQ,q);
  if(h<=.45)return {along,ind:ind/.00508,v:v/.00508,p,q,u,maxP,minQ,maxU};
 }
 throw Error('No simulated touchdown');
}

it('bounds sink and actuator peaks across lag, lift, pitch gain and sample period perturbations',()=>{
 const baseline=model(1,1,1,.06,false);
 expect(baseline.along).toBeGreaterThan(700);
 expect(baseline.v).toBeLessThan(-360);
 let band=0,earlier=0;
 for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])for(const lag of [.8,1,1.2])for(const dt of [.04,.06,.1]){
  const old=model(gain,lift,lag,dt,false),r=model(gain,lift,lag,dt);
  expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
  expect(r.ind).toBeGreaterThan(-360);
  expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
  expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
  expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(650);
  if(r.along<=600)band++;
  if(r.along<old.along)earlier++;
 }
 expect(band).toBeGreaterThanOrEqual(70);
 expect(earlier).toBe(81);
});

it('does not learn pitch equilibrium from the first flare frame when final approach has already established a trend',()=>{
 let inside=0;
 for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])for(const lag of [.8,1,1.2]){
  for(const dt of [.025,.04,.05,.06,.0625,.08,.1,.125,.2]){
   const r=model(gain,lift,lag,dt,true,true);
   expect(r.ind).toBeGreaterThanOrEqual(-360);
   expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
   expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
   expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
   expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(700);
   if(r.along<=600)inside++;
  }
 }
 expect(inside).toBeGreaterThanOrEqual(200);
});
