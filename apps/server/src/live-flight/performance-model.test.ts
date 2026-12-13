import {describe,it,expect} from 'vitest';
import {PerformanceRecorder,planFuel,FuelPlanner} from './performance-model';
import {emptyTelemetry} from '../xplane/telemetry';
import {initialInputs} from './route';
import type {RouteProgress} from '@xplane/shared';
const t={...emptyTelemetry(),grossWeightKg:65000,cgPercentMac:25,indicatedAirspeedKnots:230,altitudeFeet:18000,flapDeployRatio:0,airDensity:.8,throttleRatio:.5,engThrust0:50000,engThrust1:51000,elevatorTrimRatio:.1,fuelFlowLeftKgS:.4,fuelFlowRightKgS:.4,fuelWeightKg:5000};
const p:RouteProgress={stage:'Cruise',elapsed:0,distanceM:10000,remainingM:100000,lateralM:0,verticalM:0,targetKt:230,targetBank:0,targetPitch:3,inputs:initialInputs(),actual:{at:0,lat:0,lon:0,mslM:5000,track:0,speedMps:120,climbMps:0,ground:false}};
describe('Simulator performance observations and fuel planning',()=>{
 it('records CG, thrust, mass and fuel observations without inventing unavailable values',()=>{
  const a=new PerformanceRecorder();a.observe({...t,routeSimTimeSec:0},p);a.observe({...t,routeSimTimeSec:.1},p);
  a.observe({...t,routeSimTimeSec:1,engThrust1:null,cgPercentMac:null},p);
  expect(a.report.samples).toHaveLength(2);
  expect(a.report.samples[0]).toMatchObject({cgMac:25,thrustN:101000,fuelFlowKgS:.8});
  expect(a.report.samples[1]).toMatchObject({cgMac:null,thrustN:null});
  expect(a.report.gaps).toBe(1);
 });
 const request={distanceM:200000,availableKg:6000,departureTaxiMin:10,arrivalTaxiMin:8,alternateDistanceM:80000,massKg:65000,headwindKt:0};
 it('budgets taxi, trip, contingency, alternate and final reserve and checks available mass',()=>{
  const a=planFuel(request);expect(a.status).toBe('adequate');
  expect(a.requiredKg).toBeCloseTo(a.taxiKg+a.tripKg+a.contingencyKg+a.alternateKg!+a.reserveKg);
  expect(planFuel({...request,availableKg:1}).status).toBe('below-plan');
  expect(planFuel({...request,alternateDistanceM:null})).toMatchObject({status:'unverified',requiredKg:null,alternateKg:null});
 });
 it('responds to headwind, weight and route length and rejects invalid assumptions',()=>{
  const a=planFuel(request);expect(planFuel({...request,headwindKt:30}).tripKg).toBeGreaterThan(a.tripKg);
  expect(planFuel({...request,massKg:80000}).tripKg).toBeGreaterThan(a.tripKg);
  expect(planFuel({...request,distanceM:400000}).tripKg).toBeGreaterThan(a.tripKg);
  expect(()=>planFuel({...request,distanceM:NaN})).toThrow();
 });
 it('learns phase fuel flow only from continuous valid samples and preserves unavailable alternate',()=>{
  const f=new FuelPlanner();
  for(let i=0;i<400;i++)f.update({...t,fuelFlowLeftKgS:.6,fuelFlowRightKgS:.6},p,.1,110000);
  const a=f.update(t,p,.1,110000);expect(a.model).toBe('observed-phase');expect(a.requiredKg).toBeNull();
 });
});

it('propagates resolved alternate and reflects progress even if fuel-flow data is absent',()=>{
 const f=new FuelPlanner(80000,0,0);
 const a=f.update({...t,fuelFlowLeftKgS:null},p,.1,110000);
 const b=f.update({...t,fuelFlowLeftKgS:null},{...p,remainingM:20000},.1,110000);
 expect(a.requiredKg).not.toBeNull();expect(a.taxiKg).toBe(0);
 expect(b.tripKg).toBeLessThan(a.tripKg);
});
