import {describe,it,expect} from 'vitest';
import {newTaxiMotion,taxiMotion,groundHeadingError,observeStop,stoppingMargin} from './ground-motion';
describe('LD-R46–50 simulator ground motion',()=>{
 it('keeps exclusive, bounded ground commands over noisy speed and variable frame periods',()=>{
  const s=newTaxiMotion();let elapsed=0;
  for(let i=0;i<6000;i++){
   const dt=[.025,.05,.1,.2][i%4];elapsed+=dt;
   const speed=4+Math.sin(i*.61)*.18,old={...s};
   const out=taxiMotion(s,{speed,target:4,headingError:Math.sin(i*.17)*12,yawRate:Math.sin(i*.5)*2,dt,stop:false,powerAllowed:true});
   expect(out.throttle*out.brake).toBe(0);expect(Math.abs(out.yaw-old.yaw)).toBeLessThanOrEqual(.7*dt+1e-9);
   expect(Math.abs(out.brake-old.brake)).toBeLessThanOrEqual(.7*dt+1e-9);
   expect(out.target).toBeGreaterThanOrEqual(0);
  }
  const before={...s};taxiMotion(s,{speed:6,target:0,headingError:80,yawRate:5,dt:0,stop:true,powerAllowed:false});expect(s).toEqual(before);
 });
 it('does not provide power with an unresolved brake or reverse readback, and latches a stopped request',()=>{
  const s=newTaxiMotion({yaw:0,throttle:.1,brakes:0});
  for(let i=0;i<60;i++)expect(taxiMotion(s,{speed:0,target:4,headingError:0,yawRate:0,dt:.1,stop:false,powerAllowed:false}).throttle).toBe(0);
  for(let i=0;i<25;i++){const o=taxiMotion(s,{speed:0,target:4,headingError:0,yawRate:0,dt:.1,stop:true,powerAllowed:true});expect(o.throttle).toBe(0);expect(o.brake).toBe(1);}
 });
 it('uses signed cross-track correction and wraps heading without a 360-degree jump',()=>{
  expect(groundHeadingError(90,90,4,5,20)).toBeLessThan(0);
  expect(groundHeadingError(90,90,-4,5,20)).toBeGreaterThan(0);
  expect(groundHeadingError(1,359,0,5,20)).toBe(2);
 });
 it('requires measured braking history and penalizes a variable deceleration observation',()=>{
  const calm={decel:0},variable={decel:0};expect(stoppingMargin(calm,60,2000)).toBeNull();
  for(let i=0;i<30;i++){observeStop(calm,60-i*.25,.1);observeStop(variable,60-i*.25+Math.sin(i*2)*.15,.1);}
  expect(stoppingMargin(calm,52.5,2000)).not.toBeNull();expect(stoppingMargin(variable,52.5,2000)!).toBeLessThan(stoppingMargin(calm,52.5,2000)!);
  expect(stoppingMargin(calm,52.5,300)!).toBeLessThan(0);
 });
});
