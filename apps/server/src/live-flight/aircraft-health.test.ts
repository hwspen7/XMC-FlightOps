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

describe('SYS-03 and PERF-01 extended continuity',()=>{
  it('retains an empty-fuel observation until two continuous seconds of valid recovery',()=>{
    const m=new AircraftMonitor();
    const t={...emptyTelemetry(),onGround:0,grossWeightKg:65000,fuelWeightKg:0};
    expect(m.observe(t,.1).flags).toContain('Zero measured fuel');
    expect(m.observe({...t,fuelWeightKg:null},.1).flags).toContain('Zero measured fuel');
    for(let i=0;i<15;i++)expect(m.observe({...t,fuelWeightKg:100},.1).flags).toContain('Zero measured fuel');
    expect(m.observe({...t,fuelWeightKg:100},1).flags).toContain('Zero measured fuel');
    for(let i=0;i<19;i++)expect(m.observe({...t,fuelWeightKg:100},.1).flags).toContain('Zero measured fuel');
    expect(m.observe({...t,fuelWeightKg:100},.1).flags).not.toContain('Zero measured fuel');
  });
  it('uses accepted mass to reject impossible fuel even when new mass is invalid',()=>{
    const m=new AircraftMonitor();
    m.observe({...emptyTelemetry(),onGround:1,grossWeightKg:42000},.1);
    const p=m.observe({...emptyTelemetry(),onGround:0,grossWeightKg:82000,fuelWeightKg:20000},.1).performance;
    expect(p.massKg).toBe(42000);
    expect(p.massSource).toBe('last-valid');
    expect(p.fuelKg).toBeNull();
  });
  it('keeps nominal, last-valid and measured mass provenance distinct',()=>{
    const m=new AircraftMonitor();
    expect(m.observe(emptyTelemetry(),.1).performance.massSource).toBe('nominal');
    expect(m.observe({...emptyTelemetry(),grossWeightKg:64000},.1).performance.massSource).toBe('measured');
    expect(m.observe(emptyTelemetry(),.1).performance).toMatchObject({massKg:64000,massSource:'last-valid'});
    expect(m.observe({...emptyTelemetry(),onGround:0,grossWeightKg:63990},.1).performance).toMatchObject({massKg:63990,massSource:'measured'});
  });
});
