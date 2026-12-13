import { describe, expect, it } from 'vitest';
import { emptyTelemetry } from '../xplane/telemetry';
import { AircraftMonitor } from './aircraft-health';

describe('P0 aircraft health regression',()=>{
  it('PERF-04 does not bridge invalid time intervals in measured fuel integration',()=>{
    const m=new AircraftMonitor();
    const t={...emptyTelemetry(),fuelFlowLeftKgS:1,fuelFlowRightKgS:1};
    m.observe(t,.1);
    expect(m.observe(t,.1).performance.flowIntegratedKg).toBeCloseTo(.2);
    m.observe(t,1);
    expect(m.observe(t,.1).performance.flowIntegratedKg).toBeCloseTo(.2);
    expect(m.observe(t,.1).performance.flowIntegratedKg).toBeCloseTo(.4);
  });
  it('PERF-01 rejects discontinuous airborne mass',()=>{
    const m=new AircraftMonitor();
    m.observe({...emptyTelemetry(),onGround:1,grossWeightKg:65000},.1);
    const p=m.observe({...emptyTelemetry(),onGround:0,grossWeightKg:70000},.1).performance;
    expect(p.massKg).toBe(65000);
    expect(p.massSource).toBe('last-valid');
    expect(p.massDiscontinuity).toBe(true);
  });
  it('SYS-03 retains confirmed gear mismatch through missing observations',()=>{
    const m=new AircraftMonitor();
    const t={...emptyTelemetry(),gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0};
    const command={gear:1,flap:0};
    for(let i=0;i<100;i++)m.observe(t,.2,command);
    expect(m.observe(t,.2,command).flags).toContain('Gear readback mismatch');
    const lost=m.observe(emptyTelemetry(),.1,command);
    expect(lost.gear).toBe('unknown');
    expect(lost.flags).toContain('Gear readback mismatch');
  });
});
