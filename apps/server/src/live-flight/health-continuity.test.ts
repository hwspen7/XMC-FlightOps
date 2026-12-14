import {it,expect} from 'vitest';
import {HealthContinuityAudit} from './health-continuity';
import {AircraftMonitor} from './aircraft-health';
import {emptyTelemetry} from '../xplane/telemetry';
const t={...emptyTelemetry(),grossWeightKg:65000,fuelWeightKg:1000,onGround:1,groundSpeedKnots:0,engineRunningLeft:1,engineRunningRight:1,electricalBusVolts:28,hydraulicPressure1Raw:3000,hydraulicPressure2Raw:3000};
it('records independent fault retention across missing channel samples and subsequent recovery',()=>{
 const a=new HealthContinuityAudit(),m=new AircraftMonitor();let clock=0;
 const step=(fuel:number|null)=>{const v={...t,fuelWeightKg:fuel,routeSimTimeSec:clock+=.1};a.observe(v,m.observe(v,.1),true);};
 for(let i=0;i<30;i++)step(1000);step(0);for(let i=0;i<10;i++)step(null);for(let i=0;i<25;i++)step(1000);
 expect(a.report.channels['Zero measured fuel']).toMatchObject({confirmed:1,missingWhileConfirmed:10,lostLatch:0,recoveredAfterMissing:1});
 expect(a.report.massViolations).toBe(0);
});
it('detects a falsely cleared latch and wrong mass provenance',()=>{
 const a=new HealthContinuityAudit(),m=new AircraftMonitor();const v={...t,fuelWeightKg:0,routeSimTimeSec:1};const h=m.observe(v,.1);
 a.observe(v,h,true);a.observe({...v,routeSimTimeSec:1.1,fuelWeightKg:null,grossWeightKg:null},{...h,flags:[]},true);
 expect(a.report.channels['Zero measured fuel'].lostLatch).toBe(1);expect(a.report.massViolations).toBe(1);
});
it('does not credit stale or gapped samples as a complete retention episode',()=>{
 const a=new HealthContinuityAudit(),m=new AircraftMonitor(),v={...t,fuelWeightKg:0,routeSimTimeSec:1};const h=m.observe(v,.1);
 a.observe(v,h,true);a.observe({...v,fuelWeightKg:null},h,true);a.observe({...v,routeSimTimeSec:3,fuelWeightKg:null},h,true);
 expect(a.report.gaps).toBe(1);expect(a.report.channels['Zero measured fuel'].missingWhileConfirmed).toBe(0);
});
