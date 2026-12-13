import {describe,expect,it} from 'vitest';
import {smoothTarget,disturbanceStep,verticalDisturbanceStep} from './guidance-shaping';

describe('FC-03 / FC-04 invalid sample regression',()=>{
  it('keeps guidance finite across invalid and discontinuous samples',()=>{
    const s={value:2,rate:0};
    for(const [dt,target] of [[NaN,5],[Infinity,5],[1,5],[.05,NaN],[-.1,5]]){
      expect(smoothTarget(s,target,dt,8,12,.6)).toBe(2);
      expect(s.rate).toBe(0);
    }
    expect(smoothTarget(s,5,.05,8,12,.6)).toBeGreaterThan(2);
  });
  it('clears wind-rate history on missing indicated airspeed',()=>{
    const s={iasRate:0,windRate:0,seconds:0};
    disturbanceStep(s,.1,150,20,143,-3,true);
    expect(disturbanceStep(s,.1,NaN,20,143,-3,true)).toBe(false);
    expect(s.iasRate).toBe(0);
    expect(disturbanceStep(s,.1,149,19,143,-3,true)).toBe(false);
    expect(Number.isFinite(s.iasRate)).toBe(true);
  });
  it('clears disturbance history on a non-finite clock interval',()=>{
    const h={iasRate:0,windRate:0,seconds:1};
    const v={filtered:-11,seconds:2};
    expect(disturbanceStep(h,NaN,140,10,143,-6,true)).toBe(false);
    expect(verticalDisturbanceStep(v,NaN,-11,-4,true)).toBe(false);
    expect(h.seconds).toBe(0);
    expect(v.seconds).toBe(0);
  });
});
