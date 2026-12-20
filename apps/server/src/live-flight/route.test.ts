import { AircraftMonitor } from './aircraft-health';
import { missionRoute } from './mission';
import { screenGain } from './gain-screening';
import { CoupledIdentifier } from './coupled-identification';
import { ResponseIdentifier } from './response-identification';
import { qualifyLanding } from './landing-qualification';
import type { FlightQuality } from '@xplane/shared';
import { describe, expect, it } from 'vitest';
import { emptyTelemetry } from '../xplane/telemetry';
import { encodeRoute, parseNativeTelemetry } from '../native/native-protocol';
import { recoveryDistance,recoveryPath,FlightRoute, RoutePilot, initialInputs, measured, onRunway, planRoute, station, smoothTarget, controlGains, flareBlend, scheduledFlap } from './route';
import type { LivePoint, FlightTelemetry } from '@xplane/shared';
import { RouteExecution, buildFms } from './execution';
import { groundPlan, SurfaceDriver } from './surface';
import { FlightAudit } from './evidence';
import { gearContact } from './gear-evidence';
import { energyGuard, crosswindBlend, speedEnvelope, limitSpeedTarget, landingReserve, energyAllocation, goAroundFlap, disturbanceStep, rolloutBrake, bounceRecoverable, boundTarget, flapExtensionAllowed, exitControl, verticalDisturbanceStep } from './guidance-shaping';

const runway = { lat: 0, lon: 0, course: 90, length: 3500, width: 50, elevation: 0, name: 'A' };
const plan = {
  departure: runway,
  arrival: { ...runway, lon: 60000 / 111195, name: 'B' },
  distanceM: 60000,
  first: 1,
  last: 0,
};
const path: LivePoint[] = [];
function fix(x: number, ground = false) {
  path.push({
    lat: 0,
    lon: x / 111195,
    at: 1000000 + 10 * x,
    mslM: ground ? 0 : Math.min((x - 1400) * 0.08, 2000, 15 + (60000 - x) * 0.0524),
    track: 90,
    speedMps: Math.min(80 + (x - 1500) * 0.004, 130, 75 + (60000 - x) * 0.003),
    climbMps: 0,
    ground,
  });
}
fix(1200, true);
for (let x = 1600; x < 60000; x += 500) fix(x);
plan.last = path.length - 1;
fix(60350, true);
const dt = 0.1,
  kt = 1.94384449;
function telemetry(): FlightTelemetry {
  return {
    ...emptyTelemetry(),
    routeChecks: 9,
    latitudeDegrees: 0,
    longitudeDegrees: 55 / 111195,
    groundSpeedKnots: 0,
    indicatedAirspeedKnots: 0,
    altitudeFeet: 0,
    aglFeet: 0,
    verticalSpeedFpm: 0,
    rollDegrees: 0,
    pitchDegrees: 0,
    headingDegrees: 90,
    pitchRateDegreesPerSecond: 0,
    rollRateDegreesPerSecond: 0,
    yawRateDegreesPerSecond: 0,
    groundTrackTrue: 90,
    onGround: 1,
    flapDeployRatio: 0.375,
    gearDeploy0Ratio: 1,
    gearDeploy1Ratio: 1,
    gearDeploy2Ratio: 1,
    engineRunningLeft: 1,
    engineRunningRight: 1,
    autopilotServosOn: 0,
    autothrottleOn: 0,
  };
}

// Simple longitudinal test plant with actuator lag. State evolves only from
// pilot commands, with no access to targets or route progress.
type MeasuredPlantCase={length:number;mass:number;reject:boolean};
function fly(windInput: number|((seconds:number,x:number)=>number),loss=0,independent=false,generated=false,probe?:MeasuredPlantCase) {
  const destination=generated?80000:60000;
  const planned=generated?missionRoute({origin:'AAAA',destination:'BBBB',departureRunway:'09',arrivalRunway:'09'},code=>code==='AAAA'?{...runway,name:'AAAA 09'}:{...runway,name:'BBBB 09',lon:destination/111195},1000):undefined;
  const modelPlan=probe?{...plan,arrival:{...plan.arrival,length:probe.length}}:plan;
  const pilot = new RoutePilot(planned?.points??path,planned?.info.plan??modelPlan,false,independent);
  if(probe)pilot.manualHandover=true;
  let x = 55,
    v = 0,
    alt = 0,
    vs = 0,
    q = 0,
    theta = 0,
    air = false,
    touch = 0;
  const stages = new Set<string>(),
    t = telemetry();
  for (let i = 0; i < 11000; i++) {
    const wind=typeof windInput==='number'?windInput:windInput(i*dt,x);
    const ias = Math.max(0, (v + wind) * kt);
    const failed=x>=10000 && loss;
    if(failed===1)t.engineRunningLeft=0;
    if(failed===2)t.engineRunningRight=0;
    Object.assign(t, {
      longitudeDegrees: x / 111195,
      groundSpeedKnots: v * kt,
      indicatedAirspeedKnots: ias,
      trueAirspeedKnots: ias,
      windSpeedKnots: Math.abs(wind) * kt,
      windFromTrueDegrees: wind >= 0 ? 90 : 270,
      altitudeFeet: alt / 0.3048,
      aglFeet: alt / 0.3048,
      verticalSpeedFpm: (vs * 60) / 0.3048,
      pitchDegrees: theta,
      pitchRateDegreesPerSecond: q,
      onGround: Number(!air),
      flapDeployRatio: pilot.inputs.flap,
      gearDeploy0Ratio: pilot.inputs.gear,
      gearDeploy1Ratio: pilot.inputs.gear,
      gearDeploy2Ratio: pilot.inputs.gear,
    });
    if(probe){
      // Supply the inputs required to actually select measured flare mode.
      // The plant models neither tire dynamics nor post-contact rollout.
      Object.assign(t,{regionRunwayFrictionCode:0,grossWeightKg:probe.mass,normalLoadG:1,angleOfAttackDegrees:3,
        simJoystickPitchRatio:pilot.inputs.pitch,throttleRatio:pilot.inputs.throttle});
      if(i===0)for(let j=0;j<10;j++)Object.assign(t,{['wheelRadius'+j]:j===0?.347472:j<3?.56388:0,
        ['wheelX'+j]:j===1?-2.84988:j===2?2.84988:0,['wheelAttachX'+j]:j===1?-2.84988:j===2?2.84988:0,
        ['wheelDeploy'+j]:1,['wheelGround'+j]:0});
      t.wheelGround0=air||touch?0:1;t.wheelGround1=t.wheelGround2=air?0:1;
    }
    pilot.update(t, dt);
    if(probe&&pilot.recoveryAttempts){
      expect(probe.reject,pilot.progress?.recovery).toBe(true);
      expect(pilot.progress?.landingDecision?.reasons).toContain('Projected touchdown outside landing window');
      expect(pilot.progress?.landingDecision?.performance?.limitingReserveM).toBeLessThan(0);
      return i*dt;
    }
    if(probe&&touch){
      expect(probe.reject).toBe(false);
      expect(stages.has('Flare')).toBe(true);
      expect(pilot.progress?.stage).toBe('Rollout');
      expect(pilot.progress?.landingDecision?.outcome).toBe('touchdown');
      expect(pilot.progress?.landingDecision?.performance?.actualReserveM).toBeGreaterThan(0);
      expect(touch-destination).toBeGreaterThan(0);
      expect(touch-destination).toBeLessThan(.45*probe.length);
      expect(touch-destination).toBeLessThanOrEqual(Math.min(900,probe.length/3));
      // The preceding 3500 m measured-input test plant reached 720.9 m
      // in tailwind and 673.2 m in calm conditions at 76.2 tonnes.
      if(probe.length===3500&&probe.mass===76200){
        expect(touch-destination).toBeLessThan(wind<0?690:wind===0?650:600);
      }
      return i*dt;
    }
    const u = pilot.inputs;
    stages.add(pilot.progress!.stage);
    if (!Object.values(u).every(Number.isFinite)) throw Error('Invalid command');
    if (pilot.finished) {
      expect(probe).toBeUndefined();
      expect(x).toBeGreaterThan(touch);
      expect(x).toBeLessThan(destination+3500);
      expect(touch).toBeGreaterThan(destination);
      expect(u.brakes).toBeGreaterThan(0);
      expect(u.throttle).toBe(0);
      expect([...stages]).toEqual(
        expect.arrayContaining([
          'Preparing',
          'Takeoff roll',
          'Rotation',
          'Initial climb',
          'Climb',
          ...(!independent?[loss ? 'Cruise' : 'Descent']:[]),
          'Approach',
          'Final approach',
          'Flare',
          'Rollout',
        ]),
      );
      return i * dt;
    }
    q += dt * (12 * u.pitch - 2 * q - 0.05 * theta);
    theta += dt * q;
    if (!air && theta > 4 && ias > 130 && !touch) air = true;
    if (air) {
      vs += dt * ((v + wind) * Math.sin(((theta - 3) * Math.PI) / 180) - vs) * 0.8;
      alt += dt * vs;
      if (alt <= 0) {
        if(probe){
          expect(pilot.progress?.flareReferenceKt).toBeGreaterThan(0);
          // Report the independently evolved plant result; never substitute
          // a recorded target or post-contact reset for the actual sink.
          console.info('NORMAL_FLARE_CONTACT',JSON.stringify({runwayM:probe.length,massKg:probe.mass,windMps:wind,verticalFpm:vs*60/.3048,pitchDeg:theta,stationM:x-destination}));
        }
        // Assert the airborne plant state before contact resets vertical velocity.
        expect(vs * 60 / 0.3048).toBeGreaterThanOrEqual(-360);
        expect(vs * 60 / 0.3048).toBeLessThanOrEqual(0);
        expect(theta).toBeGreaterThanOrEqual(0);
        expect(theta).toBeLessThanOrEqual(8);
        touch = x;
        alt = 0;
        vs = 0;
        air = false;
      }
    }
    v = Math.max(
      0,
      v +
        dt *
          ((failed ? 2.5 : 4) * u.throttle -
            (air ? 1.6 : 0.3) -
            0.00002 * v * v -
            (9.81 * vs) / Math.max(45, v + wind) -
            u.brakes * 5 -
            u.spoiler * 1.6),
    );
    x += dt * v;
  }
  throw Error('Did not stop');
}


describe('Measured normal flare longitudinal regression',()=>{
 for(const length of [2220.6,3500])for(const mass of [65000,76200])for(const wind of [-3,0,4]){
  it('reaches verified main contact with reserve at '+length+' m, '+mass+' kg, wind '+wind+' m/s',()=>{
   expect(fly(wind,0,true,false,{length,mass,reject:false})).toBeGreaterThan(0);
  });
 }
 for(const wind of [-3,0,4])it('retains measured contact at 4006 m and 76960 kg, wind '+wind+' m/s',()=>{
   expect(fly(wind,0,true,false,{length:4006.38,mass:76960,reject:false})).toBeGreaterThan(0);
 });
 for(const length of [1850,2000])for(const wind of [-5,-3,0]){
  it('preserves runway protection at '+length+' m and wind '+wind+' m/s',()=>{
   expect(fly(wind,0,true,false,{length,mass:76200,reject:true})).toBeGreaterThan(0);
  });
 }
});

function identifyFixture(ResponseIdentifier:typeof import('./response-identification').ResponseIdentifier, mode='normal') {
 const id=new ResponseIdentifier(),rates=[0,0,0],angles=[0,0,0],dt=.05;
 for(let i=0;i<4000;i++){
   const clock=i*dt,u=mode==='quiet'?[0,0,0]:[.22*Math.sin(clock*.83)+.13*Math.sin(clock*1.7),.25*Math.sin(clock*.67)+.12*Math.cos(clock*1.37),.19*Math.sin(clock*1.07)+.15*Math.cos(clock*.41)];
   id.observe({...emptyTelemetry(),routeSimTimeSec:clock,indicatedAirspeedKnots:225,grossWeightKg:65000,flapDeployRatio:0,elevatorTrimRatio:0,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],pitchRateDegreesPerSecond:rates[0],rollRateDegreesPerSecond:rates[1],yawRateDegreesPerSecond:rates[2],pitchDegrees:angles[0],rollDegrees:angles[1],sideslipDegrees:angles[2],gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,onGround:0,aglFeet:5000,routeActive:1,routeChecks:9,autopilotServosOn:mode==='ap'?1:0,autothrottleOn:0,routeDirector:0});
   for(let k=0;k<3;k++){rates[k]+=dt*((mode==='reverse'?-1:1)*(12+4*k)*u[k]-(1.5+.2*k)*rates[k]-.35*angles[k]);angles[k]+=dt*rates[k];}
 }
 return id.report();
}

function landingFixture():FlightQuality{
 const p={samples:100,seconds:10,maxPitchRate:2,maxRollRate:3,maxYawRate:1,maxAngularAcceleration:2,maxNormalG:1.1,maxNormalJerkGPerSec:.2,maxPitchTrackingError:1,maxBankTrackingError:1,maxIasError:2,maxGlideErrorM:1,maxLateralM:2,controlReversals:0,continuityBreaks:0};
 return {phases:{'Final approach':{...p},Flare:{...p},Rollout:{...p}},warnings:[],touchdown:{pitchDeg:4,bankDeg:1,headingErrorDeg:1,sinkFpm:-180,normalG:1.2},derotationSource:'wheel contact',derotationSeconds:3,gearEvidence:{layout:{nose:0,left:1,right:2},mainContactSeconds:10,bothMainContactSeconds:10.1,noseContactSeconds:13,bounces:0,continuityBreaks:0,noseFirst:false}};
}
function coupledFixture(CoupledIdentifier:typeof import('./coupled-identification').CoupledIdentifier,quiet=false){
 const id=new CoupledIdentifier(),dt=.05,x=[110,0,3,0,0,0];
 let seed=92813,command=[0,0,0,.5],att=[3,0];
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
 for(let i=0;i<12000;i++){
  const clock=i*dt;
  if(!quiet){for(let j=0;j<4;j++)if(i%[11,17,23,37][j]===0)command[j]=(j===3?.5:0)+(j===3?.23:.42)*random();
   if(i%31===0)att[0]=3+4*random();if(i%43===0)att[1]=7*random();}
  const tas=Math.hypot(x[0],x[1],x[2]),u=command,pitch=att[0],bank=att[1];
  id.observe({...emptyTelemetry(),routeSimTimeSec:clock,indicatedAirspeedKnots:220,trueAirspeedKnots:tas*1.94384449,angleOfAttackDegrees:Math.atan2(x[2],x[0])*180/Math.PI,sideslipDegrees:Math.asin(x[1]/tas)*180/Math.PI,
    grossWeightKg:65000,flapDeployRatio:0,elevatorTrimRatio:0,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],throttleRatio:u[3],pitchDegrees:pitch,rollDegrees:bank,
    rollRateDegreesPerSecond:x[3],pitchRateDegreesPerSecond:x[4],yawRateDegreesPerSecond:x[5],gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,onGround:0,aglFeet:5000,routeActive:1,routeChecks:9,autopilotServosOn:0,autothrottleOn:0,routeDirector:0});
  const d=[-.6*(x[0]-110)+.3*x[2]+5*(u[3]-.5)+.5*u[0]-.15*pitch,-.8*x[1]+.15*x[3]+2*u[2]+.4*u[1]+.04*bank,-.9*(x[2]-3)+.07*x[4]+2*u[0]-.08*pitch,
    -1.1*x[3]+.12*x[5]+13*u[1]+2*u[2]+.03*bank,-1.3*x[4]+.1*x[2]+16*u[0]+.9*u[1]-.08*pitch,-1.2*x[5]+.18*x[3]+11*u[2]+1.7*u[1]+.08*x[1]];
  for(let k=0;k<6;k++)x[k]+=dt*d[k];
 }
 return id.report();
}
function nonlinearFixture(CoupledIdentifier:typeof import('./coupled-identification').CoupledIdentifier,quiet=false){
 const id=new CoupledIdentifier(),dt=.05,x=[110,0,3,0,0,0];
 let seed=92813,command=[0,0,0,.5],att=[3,0];
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
 for(let i=0;i<12000;i++){
  const clock=i*dt;
  if(!quiet){for(let j=0;j<4;j++)if(i%[11,17,23,37][j]===0)command[j]=(j===3?.5:0)+(j===3?.23:.42)*random();
   if(i%31===0)att[0]=3+4*random();if(i%43===0)att[1]=7*random();}
  const tas=Math.hypot(x[0],x[1],x[2]),u=command,pitch=att[0],bank=att[1];
  id.observe({...emptyTelemetry(),routeSimTimeSec:clock,indicatedAirspeedKnots:220,trueAirspeedKnots:tas*1.94384449,angleOfAttackDegrees:Math.atan2(x[2],x[0])*180/Math.PI,sideslipDegrees:Math.asin(x[1]/tas)*180/Math.PI,
    grossWeightKg:65000,flapDeployRatio:0,elevatorTrimRatio:0,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],throttleRatio:u[3],pitchDegrees:pitch,rollDegrees:bank,
    rollRateDegreesPerSecond:x[3],pitchRateDegreesPerSecond:x[4],yawRateDegreesPerSecond:x[5],gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,onGround:0,aglFeet:5000,routeActive:1,routeChecks:9,autopilotServosOn:0,autothrottleOn:0,routeDirector:0});
  const d=[-.6*(x[0]-110)+.3*x[2]+5*(u[3]-.5)+.5*u[0]-.15*pitch,-.8*x[1]+.15*x[3]+2*u[2]+.4*u[1]+.04*bank,-.9*(x[2]-3)+.07*x[4]+2*u[0]-.08*pitch,
    -1.1*x[3]+.12*x[5]+13*u[1]+2*u[2]+.03*bank,-1.3*x[4]+.1*x[2]+16*u[0]+.9*u[1]-.08*pitch,-1.2*x[5]+.18*x[3]+11*u[2]+1.7*u[1]+.08*x[1]];
  d[3]+=16*u[1]*u[2];d[4]+=18*u[0]*u[3];d[5]+=13*u[1]*u[2];
  for(let k=0;k<6;k++)x[k]+=dt*d[k];
 }
 return id.report();
}
describe('Physics flight', () => {
 it('preserves confirmed faults across missing telemetry and rejects discontinuous airborne mass samples',()=>{
 const eq=(a:unknown,b:unknown)=>expect(a).toBe(b);
 const m=new AircraftMonitor();
 const ground={...telemetry(),onGround:1,groundSpeedKnots:0,engineRunningLeft:1,engineRunningRight:1,electricalBusVolts:28,hydraulicPressure1Raw:3000,hydraulicPressure2Raw:3000,grossWeightKg:68000};
 for(let i=0;i<25;i++)m.observe(ground,.1);
 const air={...ground,onGround:0,groundSpeedKnots:230,altitudeFeet:20000,cabinAltitudeFeet:7000};
 for(let i=0;i<45;i++)m.observe({...air,electricalBusVolts:5,hydraulicPressure1Raw:500,hydraulicPressure2Raw:500},.1);
 const lost=m.observe({...air,electricalBusVolts:null,hydraulicPressure1Raw:null,hydraulicPressure2Raw:null,grossWeightKg:42000},.1);
 eq(lost.electrical,'unknown');eq(lost.hydraulic1,'unknown');
 eq(lost.flags.includes('Low measured electrical bus'),true);eq(lost.flags.includes('Both hydraulic indications low'),true);
 eq(lost.performance.massSource,'last-valid');eq(lost.performance.massKg,68000);eq(lost.performance.massDiscontinuity,true);
 for(let i=0;i<40;i++)m.observe(air,.1);
 eq(m.observe(air,.1).flags.length,2);
 for(let i=0;i<45;i++)m.observe(air,.1);
 eq(m.observe({...air,grossWeightKg:67999},.1).flags.length,0);
 eq(m.observe({...air,grossWeightKg:67999},.1).performance.massSource,'measured');
 });
 it('distinguishes pending configuration, sustained mismatch, missing readback and recovery',()=>{
 const eq=(a:unknown,b:unknown)=>expect(a).toBe(b);
 const m=new AircraftMonitor();
 const t={...telemetry(),gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,flapDeployRatio:0,fuelFlowLeftKgS:.4,fuelFlowRightKgS:.6};
 const command={gear:1,flap:.375};
 for(let i=0;i<100;i++)eq(m.observe(t,.1,command).gear,'suspect');
 for(let i=0;i<170;i++)m.observe(t,.1,command);
 let h=m.observe(t,.1,command);eq(h.gear,'degraded');eq(h.flap,'degraded');
 eq(h.flags.includes('Gear readback mismatch'),true);
 eq(Math.abs(h.performance.flowIntegratedKg!-h.performance.flowObservedSeconds!)<1e-6,true);
 eq(m.observe({...t,gearDeploy2Ratio:null},.1,command).gear,'unknown');
 for(let i=0;i<25;i++)h=m.observe({...t,gearDeploy0Ratio:1,gearDeploy1Ratio:1,gearDeploy2Ratio:1,flapDeployRatio:.375},.1,command);
 eq(h.gear,'normal');eq(h.flap,'normal');
 const old=h.performance.flowIntegratedKg;
 h=m.observe({...t,fuelFlowLeftKgS:null},.1,command);
 eq(h.performance.flowIntegratedKg,old);eq(h.performance.flowGapSamples!>0,true);
 });
 it('learns stable ground references and rejects unmeasured or transient degradation',()=>{
 const eq=(a:unknown,b:unknown)=>expect(a).toBe(b);
 const m=new AircraftMonitor(),t={...telemetry(),onGround:1,groundSpeedKnots:0,engineRunningLeft:1,engineRunningRight:1,electricalBusVolts:28,hydraulicPressure1Raw:3000,hydraulicPressure2Raw:3000,grossWeightKg:68000,fuelWeightKg:9000,fuelFlowLeftKgS:.4,fuelFlowRightKgS:.4};
  eq(m.observe(t,0).electrical,'unknown');
  for(let i=0;i<25;i++)m.observe(t,.1);
  eq(m.observe(t,.1).electrical,'normal');
  const air={...t,onGround:0,groundSpeedKnots:220,altitudeFeet:20000,cabinAltitudeFeet:7000};
  const bad={...air,electricalBusVolts:10,hydraulicPressure1Raw:500,hydraulicPressure2Raw:500};
  for(let i=0;i<20;i++)eq(m.observe(bad,.1).flags.length,0);
  for(let i=0;i<25;i++)m.observe(bad,.1);
  eq(m.observe(bad,0).flags.includes('Both hydraulic indications low'),true);
  eq(m.observe({...bad,electricalBusVolts:null},.1).electrical,'unknown');
  const perf=m.observe({...air,grossWeightKg:NaN,fuelWeightKg:-1},.1).performance;
  eq(perf.massSource,'last-valid');eq(perf.massKg,68000);eq(perf.fuelKg,null);
  for(let i=0;i<85;i++)m.observe(air,.1);
  eq(m.observe(air,.1).flags.length,0);
 });
 it('does not derive nominal health from absent data',()=>{
  const m=new AircraftMonitor();expect(m.observe(telemetry(),.1).coverage).toBe(0);
  expect(m.observe(telemetry(),.1).performance.massSource).toBe('nominal');
 });
  it('generates identical mission altitude and speed from identical geometry with conflicting archived profiles',()=>{
    const altered=path.map(p=>({...p,mslM:p.mslM+9000,speedMps:200,climbMps:25}));
    const a=new RoutePilot(path,plan,false,true),b=new RoutePilot(altered,plan,false,true);
    expect(a.path.points.map(p=>[p.mslM,p.speedMps])).toEqual(b.path.points.map(p=>[p.mslM,p.speedMps]));
    expect(buildFms(a.path)).toEqual(buildFms(b.path));
    for(const [wind,loss] of [[-4,0],[0,0],[7,0],[0,1],[0,2]])expect(fly(wind,loss,true)).toBeGreaterThan(0);
  });
 it('detects sustained abnormal descent independently of horizontal wind telemetry',()=>{
  const s={seconds:0};let detected=false;
  for(let i=0;i<40;i++)expect(verticalDisturbanceStep(s,.05,-4,-4,true)).toBe(false);
  for(let i=0;i<10;i++)expect(verticalDisturbanceStep(s,.05,-10,-4,true)).toBe(false);
  for(let i=0;i<60;i++){const d=verticalDisturbanceStep(s,.05,-11,-4,true);detected=detected||d;}
  expect(detected).toBe(true);
  expect(verticalDisturbanceStep(s,0,-11,-4,true)).toBe(true);
  expect(verticalDisturbanceStep(s,.05,-11,-4,false)).toBe(false);
 });
 it('validates sparse nonlinear interactions against a linear baseline',()=>{
  const m=nonlinearFixture(CoupledIdentifier).regimes['clean/180-250/60-72t'];
  expect(m.nonlinear?.status).toBe('observed-fit');expect(m.preferred).toBe('nonlinear');
  expect(m.nonlinear?.coefficients?.[0].length).toBe(15);
  expect(m.nonlinear?.reference).toHaveLength(15);expect(m.nonlinear?.predictorMin).toHaveLength(15);expect(m.nonlinear?.predictorMax).toHaveLength(15);
 });
 it('keeps arrival exit brake commands continuous and inhibits simultaneous taxi thrust',()=>{
  const s={decel:0,brake:0,throttle:0};
  for(let i=0;i<20;i++){
   const before=s.brake,c=exitControl(s,45-i*.3,900-i*4,1800,.1,true);
   expect(c.brake-before).toBeLessThanOrEqual(.085001);expect(c.throttle).toBe(0);
  }
  const old=s.brake;expect(exitControl(s,35,800,1600,0,true).brake).toBe(old);
  expect(exitControl(s,45,100,500,.1,true).brake).toBe(1);
  expect(exitControl(s,45,100,500,.1,false)).toEqual({brake:0,throttle:0,spoiler:0});
 });
 it('prevents target state windup and enforces actual deployment before further flap extension',()=>{
  const state={value:25,rate:10};
  expect(boundTarget(state,-3,3)).toBe(3);expect(state).toEqual({value:3,rate:0});
  const low={value:-12,rate:-4};expect(boundTarget(low,-4,18)).toBe(-4);expect(low.rate).toBe(0);
  expect(flapExtensionAllowed(3,5,.375,180,235)).toBe(5);
  expect(flapExtensionAllowed(5,7,.375,155,235)).toBe(5);
  expect(flapExtensionAllowed(5,7,.625,164,235)).toBe(5);
  expect(flapExtensionAllowed(5,7,.625,160,235)).toBe(7);
  expect(flapExtensionAllowed(5,3,.625,200,235)).toBe(3);
 });
 it('detects sustained measured wind and airspeed loss without tripping on a constant headwind',()=>{
  const state={iasRate:0,windRate:0,seconds:0};
  for(let i=0;i<30;i++)expect(disturbanceStep(state,.1,150,20,143,-3,true)).toBe(false);
  let loss=false;
  for(let i=0;i<30;i++)loss ||= disturbanceStep(state,.1,150-i*.8,20-i*.75,143,-6.5,true);
  expect(loss).toBe(true);
  expect(disturbanceStep(state,.1,140,NaN,143,-6,true)).toBe(false);
 });
 it('smooths ordinary rollout brake buildup but prioritizes a short runway reserve',()=>{
  const s={decel:0};
  let brake=0;
  for(let i=0;i<10;i++){const next=rolloutBrake(s,65-i*.2,2500-i*6,brake,.1,true);expect(next-brake).toBeLessThanOrEqual(.080001);brake=next;}
  expect(brake).toBeGreaterThan(0);
  expect(rolloutBrake(s,65,2500,brake,0,true)).toBe(brake);
  expect(rolloutBrake(s,65,400,brake,.1,true)).toBe(1);
  expect(rolloutBrake(s,65,400,1,.1,false)).toBe(0);
 });
 it('requires positive evidence and runway margin before a bounded rejected-landing recovery',()=>{
  expect(bounceRecoverable(148,143,5,1,2200,70,2,5,0,false,0,true,1,0,50)).toBe(true);
  expect(bounceRecoverable(148,143,5,1,700,70,2,5,0,false,0,true,1,0,50)).toBe(false);
  expect(bounceRecoverable(148,143,5,1,2200,70,2,5,NaN,false,0,true,1,0,50)).toBe(false);
  expect(bounceRecoverable(148,143,5,1,2200,70,2,5,0,true,0,true,1,0,50)).toBe(false);
  expect(bounceRecoverable(148,143,5,1,2200,70,2,5,0,false,1,true,1,0,50)).toBe(false);
 });
 it('screens bounded gain candidates only from validated response fits',()=>{
  const m=identifyFixture(ResponseIdentifier).regimes['clean/180-250/60-72t'].pitch;
  const base={p:.065,d:.08},screen=screenGain(m,base,'pitch');
  expect(screen.status).not.toBe('unverified');
  expect(screen.cases).toBe(54);
  if(screen.candidate){
   expect(screen.candidate.p).toBeGreaterThanOrEqual(base.p*.8);
   expect(screen.candidate.p).toBeLessThanOrEqual(base.p*1.2);
   expect(screen.candidateScore?.passed).toBe(true);
  }
  expect(screenGain({...m,status:'rejected'},base,'pitch').status).toBe('unverified');
 });
 it('fits a coupled six-state observational response and rejects unobservable quiet data',()=>{
  const m=coupledFixture(CoupledIdentifier).regimes['clean/180-250/60-72t'];
  expect(m.status).toBe('observed-fit');expect(m.validation?.every(x=>(x.r2??0)>.85)).toBe(true);
  expect(Math.abs(m.coefficients![3][8]-13)).toBeLessThan(2);
  expect(Math.abs(m.coefficients![3][9]-2)).toBeLessThan(1);
  expect(coupledFixture(CoupledIdentifier,true).regimes['clean/180-250/60-72t'].status).not.toBe('observed-fit');
 });
  it('holds go-around configuration until positive climb and verified deployment, then retracts one modeled detent at a time',()=>{
    expect(goAroundFlap(7,3,.875,-1,20,160)).toBe(7);
    expect(goAroundFlap(7,3,.875,2,5,160)).toBe(7);
    expect(goAroundFlap(7,3,.875,2,20,160)).toBe(5);
    expect(goAroundFlap(5,3,.875,2,20,160)).toBe(5);
    expect(goAroundFlap(5,3,.625,2,20,160)).toBe(3);
    expect(goAroundFlap(3,0,.375,2,100,190)).toBe(1);
    expect(goAroundFlap(1,0,.125,2,100,189)).toBe(1);
    expect(goAroundFlap(1,0,.125,2,100,190)).toBe(0);
  });
  it('keeps bounce evidence and rejects an absent measured sink bracket',()=>{
    const audit=new FlightAudit(new RouteExecution(new RoutePilot(path,plan),[]),'BOUNCE',1000);
    const t={...telemetry(),routeSimTimeSec:10,verticalSpeedFpm:null};
    const p={stage:'Flare',distanceM:60000,remainingM:350,lateralM:0,verticalM:0,targetKt:150,targetBank:0,targetPitch:4,actual:{...path[0],ground:false,pitch:4,roll:0,heading:90},inputs:initialInputs(),elapsed:0};
    audit.record(t,p,1000,950);
    const rollout={...p,stage:'Rollout',actual:{...p.actual,ground:true}};
    audit.record({...t,routeSimTimeSec:10.1},rollout,1100,1050);
    expect(audit.report.flightQuality?.touchdown).toBeUndefined();
    expect(audit.report.flightQuality?.landingTrace?.map(x=>[x.stage,x.sinkFpm])).toEqual([['Flare',null],['Rollout',null]]);
    expect(audit.report.flightQuality?.landingControlRevision).toBe('flare-response-29');
    audit.record({...t,routeSimTimeSec:10.2},{...p,stage:'Landing bounce'},1200,1150);
    expect(qualifyLanding(audit.report.flightQuality!,true).failures).toContain('Airborne interval after touchdown observed');
  });
  it('enforces the last speed ceiling after shaping and gives low energy priority',()=>{
    const state={value:300,rate:5};
    const e=speedEnvelope(240,.8,10000,.375,1,210,340);
    expect(e.ceiling).toBe(207);
    expect(limitSpeedTarget(state,315,.05,e.ceiling,false)).toBe(207);
    expect(state.rate).toBeLessThanOrEqual(0);
    expect(speedEnvelope(300,.9,10000,0,0,null,null).ceiling).toBeCloseTo(263.333);
    expect(energyAllocation(0,1,-15,.8,true).vertical).toBe(-4);
    expect(energyAllocation(0,1,-15,.8,false).vertical).toBe(-15);
    expect(energyAllocation(1,1,10,.1,true)).toEqual({vertical:-4,throttle:.78});
    expect(landingReserve(1000,1500,70)).toBeLessThan(0);
    expect(landingReserve(400,3500,70)).toBeGreaterThan(0);
  });
  it('permits pre-contact flare recovery and prevents brief bounce taxi handoff',()=>{
    const pilot=new RoutePilot(path,plan);
    Object.assign(pilot,{final:true,flare:true});
    expect(pilot.goAround()).toBe(true);
    const f=new RoutePilot(path,plan),e=new RouteExecution(f,[],{inbound:{gate:'A',heading:90,nodes:[station(plan.arrival,1400),station(plan.arrival,1455)],via:[]}});
    const p={...path[0],...station(plan.arrival,1300),speedMps:60,ground:false};
    Object.assign(f,{update:()=>p,progress:{stage:'Landing bounce',actual:p},inputs:{...initialInputs(),brakes:0,spoiler:0,throttle:0}});
    e.update(telemetry(),dt);
    expect(e.finished).toBe(false);expect(e.progress?.stage).toBe('Landing bounce');expect(e.inputs.brakes).toBe(0);
  });
  it('recovers three local response coefficients on held-out blocks and rejects non-identification',()=>{
    const normal=identifyFixture(ResponseIdentifier).regimes['clean/180-250/60-72t'];
    for(const [axis,k] of [['pitch',0],['roll',1],['yaw',2]] as const){
      expect(normal[axis].status).toBe('observed-fit');
      expect(normal[axis].coefficients!.input).toBeCloseTo(12+4*k,1);
      expect(normal[axis].validationR2).toBeGreaterThan(.99);
    }
    expect(identifyFixture(ResponseIdentifier,'quiet').regimes['clean/180-250/60-72t'].pitch.status).toBe('low-excitation');
    expect(identifyFixture(ResponseIdentifier,'reverse').regimes['clean/180-250/60-72t'].pitch.status).toBe('rejected');
    expect(identifyFixture(ResponseIdentifier,'ap').acceptedPairs).toBe(0);
  });
  it('separates a completed route from a measured landing-quality pass',()=>{
    const q=landingFixture();
    expect(qualifyLanding(q,true).status).toBe('pass');
    expect(qualifyLanding(q,false).status).toBe('unverified');
    expect(qualifyLanding({...q,derotationSource:'pitch proxy'},true).status).toBe('unverified');
    expect(qualifyLanding({...q,touchdown:{...q.touchdown!,sinkFpm:-500}},true).status).toBe('fail');
    expect(qualifyLanding({...q,gearEvidence:{...q.gearEvidence!,bounces:1}},true).status).toBe('fail');
    expect(qualifyLanding({...q,phases:{...q.phases,Flare:{...q.phases.Flare,continuityBreaks:1}}},true).status).toBe('unverified');
  });
  it.each([-10,0,10].flatMap(wind=>[-80,80].map(offset=>[wind,offset] as const)))(
    'rejects cross-track disturbance with wind %s m/s and initial offset %s m in the lateral surrogate',(wind,offset)=>{
      const step=.05,rad=Math.PI/180,pilot=new RoutePilot(path,plan),t=telemetry();
      for(let i=0;i<60;i++)pilot.update(t,step);
      let x=55,y=offset,bank=0,rate=0,heading=90,maxBank=0,maxRate=0,tailMax=0;
      for(let i=0;i<1800;i++){
        const v=100,ve=v*Math.sin(heading*rad),vn=v*Math.cos(heading*rad)+wind,gs=Math.hypot(ve,vn);
        Object.assign(t,{latitudeDegrees:y/111195,longitudeDegrees:x/111195,groundSpeedKnots:gs*kt,
          indicatedAirspeedKnots:v*kt,trueAirspeedKnots:v*kt,altitudeFeet:2000,aglFeet:2000,
          headingDegrees:heading,rollDegrees:bank,rollRateDegreesPerSecond:rate,
          groundTrackTrue:((Math.atan2(ve,vn)/rad)%360+360)%360,onGround:0,
          flapDeployRatio:pilot.inputs.flap,gearDeploy0Ratio:pilot.inputs.gear,gearDeploy1Ratio:pilot.inputs.gear,gearDeploy2Ratio:pilot.inputs.gear,
          windSpeedKnots:Math.abs(wind)*kt,windFromTrueDegrees:wind>0?180:0});
        pilot.update(t,step);
        rate+=step*(35*pilot.inputs.roll-1.5*rate-.08*bank);
        bank+=step*rate;heading=((heading+step*(9.81*Math.tan(bank*rad)/v/rad))%360+360)%360;
        x+=ve*step;y+=vn*step;maxBank=Math.max(maxBank,Math.abs(bank));maxRate=Math.max(maxRate,Math.abs(rate));
        if(i>=1600)tailMax=Math.max(tailMax,Math.abs(y));
      }
      expect(tailMax).toBeLessThan(1);expect(maxBank).toBeLessThan(15);expect(maxRate).toBeLessThan(6);
      expect(Math.abs(heading-(90+Math.asin(wind/100)/rad))).toBeLessThan(.15);
    });
  it('seeds feedback at the measured authority release without a target or throttle step',()=>{
    const pilot=new RoutePilot(path,plan,true),t=telemetry();
    for(let i=0;i<30;i++)pilot.update(t,dt);
    const air={...t,onGround:0,aglFeet:500,altitudeFeet:500,groundSpeedKnots:170,indicatedAirspeedKnots:170,pitchDegrees:5,rollDegrees:3,throttleRatio:.6,simJoystickPitchRatio:.12,simJoystickRollRatio:.08,routeDirector:2,autopilotServosOn:1,autothrottleOn:1};
    pilot.update(air,dt);
    pilot.update({...air,routeDirector:3,autopilotServosOn:0,autothrottleOn:0},dt);
    expect(Math.abs(pilot.progress!.targetPitch-5)).toBeLessThan(.3);
    expect(Math.abs(pilot.progress!.targetBank-3)).toBeLessThan(.3);
    expect(Math.abs(pilot.inputs.throttle-.6)).toBeLessThanOrEqual(.026);
    expect(Math.abs(pilot.inputs.pitch-.12)).toBeLessThanOrEqual(.061);
  });
  it('distinguishes main and nose contact using geometry rather than array order',()=>{
    const t=telemetry();
    for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:0,['wheelDeploy'+i]:0,['wheelGround'+i]:0,['wheelX'+i]:0});
    for(const [i,x] of [[2,4],[5,0],[8,-4]])Object.assign(t,{['wheelRadius'+i]:.5,['wheelDeploy'+i]:1,['wheelX'+i]:x});
    expect(gearContact(t)?.layout).toEqual({nose:5,left:8,right:2});
    expect(gearContact({...t,wheelGround8:1})?.left).toBe(true);
    expect(gearContact({...t,wheelRadius9:null})).toBeUndefined();
    expect(gearContact({...t,wheelX5:3})).toBeUndefined();
    const audit=new FlightAudit(new RouteExecution(new RoutePilot(path,plan),[]),'GEAR',1000);
    const p={stage:'Flare',distanceM:60000,remainingM:350,lateralM:0,verticalM:0,targetKt:150,targetBank:0,targetPitch:4,actual:{...path[0],ground:false,pitch:4,roll:0,heading:90},inputs:initialInputs(),elapsed:0};
    audit.record({...t,routeSimTimeSec:10},p,1000,950);
    const rollout={...p,stage:'Rollout',actual:{...p.actual,ground:true}};
    audit.record({...t,routeSimTimeSec:10.1,wheelGround8:1},rollout,1100,1050);
    audit.record({...t,routeSimTimeSec:10.2,wheelGround8:1,wheelGround2:1},rollout,1200,1150);
    audit.record({...t,routeSimTimeSec:10.3,wheelGround8:1,wheelGround2:1,wheelGround5:1},rollout,1300,1250);
    expect(audit.report.flightQuality?.derotationSource).toBe('wheel contact');
    expect(audit.report.flightQuality?.derotationSeconds).toBeCloseTo(.2);
    expect(audit.report.flightQuality?.gearEvidence?.bothMainContactSeconds).toBe(10.2);
    audit.record({...t,routeSimTimeSec:10.4,wheelGround8:1,wheelGround2:1,wheelGround5:0},rollout,1400,1350);
    audit.record({...t,routeSimTimeSec:10.5,wheelGround8:1,wheelGround2:1,wheelGround5:1},rollout,1500,1450);
    expect(audit.report.flightQuality?.derotationSeconds).toBeCloseTo(.2);
    expect(audit.report.flightQuality?.gearEvidence).toMatchObject({noseContactSeconds:10.3,noseRecontacts:1});
  });
  it('prioritizes energy recovery and applies symmetric bounded decrab feedforward',()=>{
    expect(energyGuard(150,150,143,true).low).toBe(0);
    const low=energyGuard(117,150,143,true);
    expect(low.low).toBe(1);expect(low.maxClimbMps).toBe(-4);
    expect(low.minThrottle).toBeGreaterThan(.7);
    expect(crosswindBlend(20,180,90,0)).toBe(0);
    expect(crosswindBlend(20,180,90,1)).toBeCloseTo(2.4);
    expect(crosswindBlend(20,0,90,1)).toBeCloseTo(-2.4);
    expect(crosswindBlend(100,180,90,1)).toBe(2.5);
  });
  it('records measured landing quality without interpolating a missing contact bracket',()=>{
    const pilot=new RouteExecution(new RoutePilot(path,plan),[]);
    const audit=new FlightAudit(pilot,'TEST',1000);
    const p={stage:'Final approach',distanceM:59000,remainingM:1000,lateralM:2,verticalM:1,targetKt:150,targetBank:0,targetPitch:3,actual:{...path[0],ground:false,pitch:3,roll:1,heading:90},inputs:initialInputs(),elapsed:0};
    const t={...telemetry(),routeSimTimeSec:10,normalLoadG:1,verticalSpeedFpm:-180};
    audit.record(t,p,1000,950);
    audit.record({...t,routeSimTimeSec:10.1,pitchRateDegreesPerSecond:2,normalLoadG:1.1},p,1100,1050);
    const roll={...p,stage:'Rollout',actual:{...p.actual,ground:true,pitch:4}};
    audit.record({...t,routeSimTimeSec:10.2,normalLoadG:1.3},roll,1200,1150);
    audit.record({...t,routeSimTimeSec:10.3}, {...roll,actual:{...roll.actual,pitch:1}},1300,1250);
    expect(audit.report.flightQuality?.touchdown).toMatchObject({pitchDeg:4,bankDeg:1,sinkFpm:-180,normalG:1.3});
    expect(audit.report.flightQuality?.derotationSeconds).toBeCloseTo(.1);
    expect(audit.report.flightQuality?.phases['Final approach'].maxAngularAcceleration).toBeCloseTo(20);
    expect(audit.report.flightQuality?.phases['Final approach'].maxNormalJerkGPerSec).toBeCloseTo(1);
    const gap=new FlightAudit(pilot,'GAP',1000);
    gap.record(t,p,1000,950);
    gap.record({...t,routeSimTimeSec:11},roll,2000,1950);
    expect(gap.report.flightQuality?.touchdown).toBeUndefined();
  });
  it('bounds command rates through reversals and schedules gains and flap hysteresis',()=>{
    for(const dt of [.025,.05,.1,.2]){
      const state={value:0,rate:0};
      for(let i=0;i<Math.round(20/dt);i++){
        const old=state.rate;
        smoothTarget(state,i*dt<10?20:-20,dt,8,12,.6);
        expect(Math.abs(state.rate)).toBeLessThanOrEqual(8.000001);
        expect(Math.abs(state.rate-old)).toBeLessThanOrEqual(12*dt+1e-8);
      }
      expect(state.value).toBeCloseTo(-20,0);
    }
    expect(controlGains(145,70000,.8).p).toBeGreaterThan(controlGains(300,60000,0).p);
    expect(flareBlend(7.5,15)).toBe(.5);
    expect(scheduledFlap(3,5,184,true,false)).toBe(3);
    expect(scheduledFlap(3,5,180,true,false)).toBe(5);
  });
  it('flies the test plant to a stop with timing dependent on the actual motion', () => {
    const calm = fly(0);
    expect(fly(7)).toBeGreaterThan(calm + 10);
    expect(fly(-4)).toBeLessThan(calm - 5);
  });
  it.each([-1,1])('FC-01/03 flies a varying-wind independent plant and meets pre-contact landing limits (%i)',sign=>{
    expect(fly((seconds,x)=>sign*(2+1.5*Math.sin(seconds*.4))*(x>45000?1:.5),0,true)).toBeGreaterThan(0);
  });
  it('SYS-01 prevents departure on a confirmed native subsystem request mismatch',()=>{
    const f=new RoutePilot(path,plan),t=telemetry();
    for(let i=0;i<35;i++)f.update({...t,routeSystemsExpected:1,routeSystemsMatched:0,routeSystemsMismatch:1,routeSystemsInhibited:0},dt);
    expect(f.inputs.throttle).toBe(0);
    for(let i=0;i<35;i++)f.update({...t,routeSystemsExpected:1,routeSystemsMatched:1,routeSystemsMismatch:0,routeSystemsInhibited:0},dt);
    expect(f.inputs.throttle).toBeGreaterThan(0);
  });
  it('requires complete flight coverage and aligned ground preparation', () => {
    expect(planRoute(path.slice(1)).plan).toBeUndefined();
    expect(planRoute(path.slice(0, -1)).plan).toBeUndefined();
    const t = telemetry();
    expect(onRunway(runway, t)).toBe(true);
    expect(onRunway(runway, { ...t, headingDegrees: 270 })).toBe(false);
    expect(onRunway(runway, { ...t, latitudeDegrees: 0.003 })).toBe(false);
    expect(() => measured({ ...t, groundTrackTrue: null }, 0)).toThrow(/telemetry/);
    expect(() => measured({ ...t, autothrottleOn: 1 }, 0)).toThrow(/autothrottle/);
    expect(() => measured({ ...t, autopilotServosOn: 1 }, 0)).toThrow(/autopilot/);
    expect(() => measured({ ...t, simRate: 1.7, routeSimRateSet: 1, routeGroundRateSet: 1 }, 0)).not.toThrow();
    expect(() => measured({ ...t, simRate: 0.4, routeSimRateSet: 1, routeGroundRateSet: 1 }, 0)).not.toThrow();
    expect(() => measured({ ...t, routeSimRateSet: 4 }, 0)).toThrow(/speed lock/);
    expect(() => measured({ ...t, routeGroundRateSet: 2 }, 0)).toThrow(/speed lock/);
  });
  it('waits for flap deployment and stops on sensor or ground position loss', () => {
    const pilot = new RoutePilot(path, plan),
      t = telemetry();
    for (let i = 0; i < 40; i++) pilot.update({ ...t, flapDeployRatio: 0 }, dt);
    expect(pilot.inputs.throttle).toBe(0);
    for (let i = 0; i < 30; i++) pilot.update(t, dt);
    expect(pilot.inputs.throttle).toBeGreaterThan(0);
    pilot.update({ ...t, engineRunningLeft: 0 }, dt);
    expect(pilot.inputs).toMatchObject({throttle:0,brakes:1});
    expect(pilot.progress?.stage).toBe('Rejected takeoff');
    expect(() => pilot.update({ ...t, latitudeDegrees: 0.01 }, dt)).toThrow(/runway/);
  });
  it('corrects cross-track error on either side and rejects a distant airborne position', () => {
    for (const side of [-1, 1]) {
      const pilot = new RoutePilot(path, plan),
        t = telemetry();
      for (let i = 0; i < 30; i++) pilot.update(t, dt);
      const air = {
        ...t,
        latitudeDegrees: side * 0.0007,
        onGround: 0,
        altitudeFeet: 500,
        aglFeet: 500,
        groundSpeedKnots: 170,
        indicatedAirspeedKnots: 170,
      };
      pilot.update(air, dt);
      expect(pilot.inputs.roll * side).toBeGreaterThan(0);
      expect(() => pilot.update({ ...air, latitudeDegrees: 1 }, dt)).toThrow(/tracking lost/);
    }
  });
  it('cannot skip forward at a crossing and wraps the date line', () => {
    const route = new FlightRoute(path, plan);
    route.advance(plan.arrival, 100, 0.1);
    expect(route.distance).toBeLessThan(50);
    const d = route.distance;
    route.advance(runway, 100, 0.1);
    expect(route.distance).toBe(d);
    expect(station({ ...runway, lon: 179.999 }, 400).lon).toBeLessThan(-179);
  });
  it('removes contradictory backtracks without losing genuine reversals', () => {
    const back = { ...path[3], lon: path[1].lon, at: path[3].at + 100 };
    const points = [...path.slice(0, 4), back, ...path.slice(4)];
    const build = () => new FlightRoute(points, { ...plan, last: plan.last + 1 });
    expect(build().points).not.toContain(back);
    back.track = 270;
    expect(build().points).toContain(back);
    const displaced = { ...path[1], lon: -0.001 };
    expect(new FlightRoute([path[0], displaced, ...path.slice(2)], plan).points).not.toContain(displaced);
  });
  it('encodes controls separately from the archived pose and speed', () => {
    const command = { start: runway, initialize: false, inputs: initialInputs() };
    const p = encodeRoute('token', 1, 2, command).toString().split('|');
    expect(p[2]).toBe('FLY');
    expect(p).toHaveLength(18);
    command.inputs.pitch = 0.25;
    const next = encodeRoute('token', 1, 3, command, {
      at: 0,
      cloud: 0,
      qnh: 1000,
      seaC: 15,
      rain: 0,
      winds: Array(4).fill({ speed: 2, direction: 20 }),
    })
      .toString()
      .split('|');
    expect(next).toHaveLength(30);
    expect(next.slice(5, 9)).toEqual(p.slice(5, 9));
    expect(Number(next[10])).toBe(0.25);
  });
});

describe('Managed route execution', () => {
  const apt = [
    '1201 0 0.001 both 0',
    '1201 0.0018 0.001 both 1',
    '1201 0.0018 0 both 2',
    '1201 0 0.008 both 3',
    '1202 2 1 oneway taxiway_c Alpha',
    '1202 1 0 oneway taxiway_d Bravo',
    '1202 0 3 twoway runway 09/27',
    '1300 0.00225 0 0 gate heavy|jets Stand A3',
    '1301 C airline',
  ].join('\n');
  it('preserves direction and excludes undersized taxiways, ramps and disconnected routes', () => {
    const leg = groundPlan(apt, runway, true, path[0]);
    expect(leg.via).toEqual(['Alpha', 'Bravo']);
    expect(leg.gate).toBe('Stand A3');
    for (const bad of [
      apt.replace('1301 C', '1301 A'),
      apt.replace('taxiway_c', 'taxiway_b'),
      apt.replace('2 1 oneway', '1 2 oneway'),
      apt.replace('gate heavy|jets', 'gate props'),
    ])
      expect(() => groundPlan(bad, runway, true, path[0])).toThrow();
    const tug = new SurfaceDriver(leg, true);
    const actual = { ...path[0], ...leg.nodes[0], heading: 0, speedMps: 0, ground: true };
    const misplaced = new SurfaceDriver(leg, true);
    expect(() => misplaced.step(telemetry(), { ...actual, lat: actual.lat - 0.0002 }, 0.1)).toThrow(/gate/);
    expect(() => misplaced.step(telemetry(), { ...actual, heading: 30 }, 0.1)).toThrow(/gate/);
    tug.step(telemetry(), actual, 0.1);
    expect(tug.tow).toBeGreaterThan(0);
    expect(tug.input.throttle).toBe(0);
    expect(() => tug.step(telemetry(), { ...actual, ground: false }, 0.1)).toThrow();
  });
  it('retains the top of climb, limits route size and holds the brakes for a verified FMS', () => {
    const f = new RoutePilot(path, plan, true),
      fixes = buildFms(f.path);
    expect(fixes.length).toBeLessThanOrEqual(96);
    expect(fixes.at(-1)?.distance).toBe(f.path.total);
    expect(Math.max(...fixes.map((x) => x.altitude))).toBe(
      Math.round(Math.max(...path.map((x) => x.mslM)) / 0.3048),
    );
    const e = new RouteExecution(f, fixes);
    const t = { ...telemetry(), routeFeatures: 3, routeLoaded: 0, routeDirector: 0 };
    for (let i = 0; i < fixes.length; i++) {
      t.routeLoaded = i;
      e.update(t, dt);
      expect(e.ops!.index).toBe(i);
      expect(e.inputs.brakes).toBe(1);
      expect(e.progress!.stage).toBe('Loading FMS');
    }
    const packet = encodeRoute('token', 1, 2, {
      initialize: true,
      inputs: e.inputs,
      start: e.start,
      ops: e.ops,
    })
      .toString()
      .split('|');
    expect(packet[2]).toBe('OPS');
    expect(packet).toHaveLength(30);
    t.routeLoaded = fixes.length;
    t.routeChecks = 11;
    e.update(t, dt);
    expect(e.progress!.stage).toBe('Preparing');
    t.routeLoaded = 0;
    expect(() => e.update(t, dt)).toThrow(/acknowledgement/);
  });
  it('requires actual authority and releases a divergent native flight', () => {
    const pilot = new RoutePilot(path, plan, true),
      fixes = buildFms(pilot.path);
    const e = new RouteExecution(pilot, fixes);
    const t = {
      ...telemetry(),
      routeFeatures: 3,
      routeLoaded: fixes.length,
      routeChecks: 11,
      routeDirector: 0,
      routeLeg: 2,
    };
    for (let i = 0; i < 30; i++) e.update(t, dt);
    const air = {
      ...t,
      onGround: 0,
      indicatedAirspeedKnots: 240,
      groundSpeedKnots: 240,
      flapDeployRatio: 0,
      gearDeploy0Ratio: 0,gearDeploy1Ratio: 0,gearDeploy2Ratio: 0,
      altitudeFeet: 2000,
      aglFeet: 2000,
    };
    for (let i = 0; i < 750; i++) {
      air.longitudeDegrees = (60 + 11 * i) / 111195;
      e.update(air, dt);
      if (e.ops!.engage) break;
    }
    expect(e.ops!.engage).toBe(true);
    Object.assign(air, {
      autopilotServosOn: 1,
      autothrottleOn: 1,
      routeDirector: 2,
      routeNavBits: 7,
      routeVertical: 1,
      routeChecks: 19,
      routeLeg: e.ops!.index + 1,
    });
    e.update(air, dt);
    expect(e.progress!.guidance).toBe('Native autopilot');
    air.altitudeFeet = 4000;
    for (let i = 0; i < 22; i++) e.update(air, dt);
    expect(e.ops!.engage).toBe(false);
    expect(() => e.update({ ...air, routeDirector: 0, routeChecks: 11 }, dt)).toThrow(/autopilot/);
  });
  it('keeps the virtual tug and simulator state separate from malformed messages', () => {
    const prefix =
      'XMT1|token|armed=0|routeFeatures=7|routeLoaded=41|routeDirector=2|routeLeg=4|routeNavBits=';
    expect(parseNativeTelemetry(Buffer.from(prefix + '7'), 'token')?.values.routeNavBits).toBe(7);
    expect(parseNativeTelemetry(Buffer.from(prefix + '8'), 'token')).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(prefix + '2.1'), 'token')).toBeNull();
  });
  it('changes power based on measured thrust and limits a missed approach to one circuit', () => {
    const weak = new RoutePilot(path, plan),
      strong = new RoutePilot(path, plan);
    for (const pilot of [weak, strong]) {
      const t = telemetry();
      for (let i = 0; i < 100; i++)
        pilot.update(
          { ...t, engThrust0: pilot === weak ? 40000 : 140000, engThrust1: pilot === weak ? 40000 : 140000 },
          dt,
        );
    }
    expect(weak.progress!.response!).toBeLessThan(strong.progress!.response!);
    expect(weak.inputs.throttle).toBeGreaterThan(strong.inputs.throttle);
    expect(weak.goAround()).toBe(false);
    const t = {
      ...telemetry(),
      onGround: 0,
      altitudeFeet: 1000,
      aglFeet: 1000,
      indicatedAirspeedKnots: 151,
      groundSpeedKnots: 151,
    };
    for (let i = 0; i < 7000; i++) {
      t.longitudeDegrees = (55 + i * 8) / 111195;
      weak.update(t, dt);
    }
    expect(weak.goAround()).toBe(true);
    weak.update(t, dt);
    expect(weak.progress!.stage).toBe('Go-around');
    expect(weak.goAround()).toBe(false);
    expect(weak.inputs.spoiler).toBe(0);
  });
});

describe('Simulator verification and interruptions', () => {
  it('requires consistent path ownership, FMS readback and monotone transfer', () => {
    const flight = new RoutePilot(path, plan);
    const fixes = buildFms(flight.path);
    const e = new RouteExecution(flight, fixes);
    const t = { ...telemetry(), routeFeatures: 7, routeLoaded: 1 };
    expect(() => e.update({ ...t, routeChecks: 8 }, dt)).toThrow(/path override/);
    expect(() => e.update({ ...t, routeChecks: 25 }, dt)).toThrow(/ownership/);
    e.update(t, dt);
    expect(() => e.update({ ...t, routeLoaded: 0 }, dt)).toThrow(/acknowledgement/);
    expect(() => e.update({ ...t, routeLoaded: fixes.length }, dt)).toThrow(/readback/);
  });
  it('rejects malformed verification and terrain fields', () => {
    const prefix = 'XMT1|token|armed=0|';
    for (const field of [
      'routeVertical=4',
      'routeChecks=32',
      'routeClearance=-9999',
      'routeRelease=5',
      'routeChecks=3.1',
    ]) {
      expect(parseNativeTelemetry(Buffer.from(prefix + field), 'token')).toBeNull();
    }
    expect(
      parseNativeTelemetry(
        Buffer.from(prefix + 'routeVertical=3|routeChecks=11|routeClearance=-25|routeRelease=2'),
        'token',
      )?.values.routeClearance,
    ).toBe(-25);
  });
  it('requires a sustained parking brake readback before parking', () => {
    const leg = { nodes: [station(runway, 0), station(runway, 20)], heading: 90, gate: 'Test', via: [] };
    const atGate = { ...path[0], ...leg.nodes[1], speedMps: 0, heading: 90 };
    for (const brake of [false, true]) {
      const d = new SurfaceDriver(leg, false);
      for (let i = 0; i < 20; i++) d.step(telemetry(), atGate, dt);
      expect(d.done).toBe(false);
      expect(d.park).toBe(true);
      if (!brake) {
        expect(() => {
          for (let i = 0; i < 50; i++) d.step(telemetry(), atGate, dt);
        }).toThrow(/Parking brake/);
      } else {
        for (let i = 0; i < 8; i++) d.step({ ...telemetry(), routeChecks: 13 }, atGate, dt);
        expect(d.done).toBe(true);
        expect(d.stage).toBe('Parked');
      }
    }
  });
  it('keeps departure and arrival taxi independently selectable and starts runway-to-gate on runway', () => {
    const inbound = {gate:'Arrival',heading:90,nodes:[station(plan.arrival,1400),station(plan.arrival,1455)],via:['Alpha']};
    const outbound = {gate:'Departure',heading:90,nodes:[station(plan.departure,-100),station(plan.departure,-55),station(plan.departure,55)],via:['Bravo']};
    const e = new RouteExecution(new RoutePilot(path,plan),[],{inbound});
    expect(e.start.lon).toBeCloseTo(station(plan.departure,55).lon,8);
    expect(e.gate).toBe('Arrival');
    expect(e.ops?.ground).toBe(true);
    e.update({...telemetry(),routeFeatures:0},dt);
    expect(e.progress?.stage).toBe('Preparing');
    const g = new RouteExecution(new RoutePilot(path,plan),[],{outbound});
    expect(g.start.lon).toBeCloseTo(outbound.nodes[0].lon,8);
    expect(g.gate).toBeUndefined();
    const both = new RouteExecution(new RoutePilot(path,plan),[],{inbound,outbound});
    expect(both.start.lon).toBeCloseTo(outbound.nodes[0].lon,8);
    expect(both.gate).toBe('Arrival');
    const neither = new RouteExecution(new RoutePilot(path,plan),[]);
    expect(neither.ops).toBeUndefined();
  });
  it('hands off a runway-only departure to arrival taxi without ending on the runway', () => {
    const a=plan.arrival;
    const inbound={gate:'Arrival',heading:90,nodes:[station(a,1400),station(a,1455),station(a,1510)],via:['Alpha']};
    const f=new RoutePilot(path,plan),e=new RouteExecution(f,[],{inbound});
    const p={...path[0],...station(a,1396),speedMps:3,heading:90,ground:true};
    Object.assign(f,{update:()=>p,progress:{stage:'Rollout',actual:p}});
    const t={...telemetry(),routeFeatures:4,longitudeDegrees:p.lon,latitudeDegrees:p.lat,groundSpeedKnots:3*kt};
    e.update(t,dt);
    expect(e.finished).toBe(false);
    expect(e.progress?.stage).toBe('Rollout · taxi exit');
    e.update(t,dt);
    expect(e.progress?.stage).toBe('Taxi in');
    expect(e.progress?.gate).toBe('Arrival');
    expect(e.inputs.flap).toBe(0);
    expect(e.inputs.spoiler).toBe(0);
  });
  it('brakes to a stop instead of turning or claiming parking when no verified exit is reachable', () => {
    const a=plan.arrival;
    const inbound={gate:'Arrival',heading:90,nodes:[station(a,1400),station(a,1455)],via:['Alpha']};
    const f=new RoutePilot(path,plan),e=new RouteExecution(f,[],{inbound});
    const p={...path[0],...station(a,1415),speedMps:12,heading:90,ground:true};
    Object.assign(f,{update:()=>p,progress:{stage:'Rollout',actual:p}});
    e.update({...telemetry(),routeFeatures:4},dt);
    expect(e.inputs.throttle).toBe(0);
    expect(e.inputs.brakes).toBe(1);
    expect(e.finished).toBe(false);
    p.speedMps=0;
    expect(()=>e.update({...telemetry(),routeFeatures:4},dt)).toThrow(/arrival taxi incomplete/);
  });
  it('uses later directed exits when the first exit cannot be reached at taxi speed', () => {
    const a = plan.arrival;
    const inbound = (x: number) => ({
      gate: 'A' + x,
      heading: 90,
      nodes: [station(a, x), station(a, x + 55)],
      via: ['Alpha'],
    });
    const surface = { inbound: inbound(1400), outbound: {...inbound(0),nodes:[station(plan.departure,-100),station(plan.departure,-55),station(plan.departure,55)]}, alternatives: [inbound(2190)] };
    const f = new RoutePilot(path, plan);
    // Enter the rollout transition with an already completed outbound taxi.
    const e = new RouteExecution(f, [], surface);
    Object.assign(e, { driver: undefined });
    const p = { ...path[0], ...station(a, 1290), speedMps: 45 };
    Object.assign(f, { update: () => p, progress: { stage: 'Rollout', actual: p } });
    e.update({ ...telemetry(), routeFeatures: 4 }, dt);
    expect(e.gate).toBe('A2190');
    expect(e.progress?.exitChange).toContain('Alpha');
    expect(e.progress?.brakingMargin).toBeGreaterThan(400);
  });
  function climbing() {
    const f = new RoutePilot(path, plan);
    const t = telemetry();
    for (let i = 0; i < 35; i++) f.update(t, dt);
    Object.assign(t, {
      onGround: 0,
      altitudeFeet: 550,
      aglFeet: 550,
      indicatedAirspeedKnots: 155,
      groundSpeedKnots: 155,
    });
    return { f, t };
  }
  it.each([1,2])('flies a reduced-thrust longitudinal plant after loss of engine %i',side=>{
    expect(fly(0,side)).toBeGreaterThan(0);
  });
  it('FTC-01/03 integrates independent airspeed isolation into the route and stops on loss of consensus',()=>{
    const {f,t}=climbing();
    Object.assign(t,{pilotIasKt:155,copilotIasKt:155,standbyIasKt:155});
    for(let i=0;i<25;i++)f.update(t,dt);
    expect(f.progress?.airData?.armed).toBe(true);
    t.pilotIasKt=80;f.update(t,dt);
    expect(f.progress?.airData?.selectedKt).toBe(155);
    expect(f.progress?.faultControl).toMatchObject({mode:'sensor-degraded',releaseAP:true,bankScale:.7});
    t.copilotIasKt=80;
    expect(()=>f.update(t,dt)).toThrow(/consensus lost/);
    expect(f.faultController.latest.mode).toBe('stop-required');
  });
  it('FTC-03 applies degraded law to actual route pilot commands and freezes adaptive gain trial',()=>{
    const {f,t}=climbing();
    const a={status:'reduced',regime:'test',ratio:.4,surfaceRatio:.4,angularRatio:.4,baselineSamples:360,samples:180,confidence:'observed',reason:'fixture'};
    const unknown={...a,status:'unknown',ratio:null,confidence:'unverified'};
    const identifier=(f as unknown as {authorityIdentifier:{observe:(...args:unknown[])=>unknown}}).authorityIdentifier;
    identifier.observe=()=>({axes:{pitch:a,roll:unknown,yaw:unknown},acceptedSamples:500,rejectedSamples:0,gaps:0});
    f.update(t,dt);expect(f.progress?.faultControl).toMatchObject({mode:'limited-control',bankScale:.5,freezeIntegrators:true,releaseAP:true});
    expect(f.progress?.faultControl?.pitchGain).toBeGreaterThan(1);
  });
  it('distinguishes asymmetric thrust, engine restoration, total loss and missing data',()=>{
    for(const side of [1,2]){
      const {f,t}=climbing();
      t.engineRunningLeft=side===1?0:1;t.engineRunningRight=side===2?0:1;
      for(let i=0;i<6;i++)f.update(t,dt);
      expect(f.inputs.yaw*(side===1?1:-1)).toBeGreaterThan(0);
      t.engineRunningLeft=t.engineRunningRight=1;
      f.update(t,dt);expect(f.progress?.propulsion).not.toBe('Normal');
      for(let i=0;i<25;i++)f.update(t,dt);
      expect(f.progress?.propulsion).toBe('Normal');
      t.engineRunningLeft=t.engineRunningRight=0;
      f.update(t,dt);expect(f.progress?.propulsion).toBe('Unpowered glide');
      expect(f.inputs.throttle).toBe(0);expect(f.goAround()).toBe(false);
      expect(()=>f.update({...t,engineRunningRight:null},dt)).toThrow(/telemetry/);
    }
  });
  it('brakes on an early roll failure and continues rotation at commitment',()=>{
    for(const speed of [55,155]){
      const f=new RoutePilot(path,plan),t=telemetry();
      for(let i=0;i<35;i++)f.update(t,dt);
      Object.assign(t,{groundSpeedKnots:speed,indicatedAirspeedKnots:speed,engineRunningRight:0});
      f.update(t,dt);
      if(speed===55){
        expect(f.progress?.stage).toBe('Rejected takeoff');
        expect(f.inputs).toMatchObject({throttle:0,brakes:1});
        t.groundSpeedKnots=0;
        expect(()=>{for(let i=0;i<25;i++)f.update(t,dt)}).toThrow(/aircraft stopped/);
      }else expect(f.progress?.stage).toBe('Rotation');
    }
  });
  it('rejects a sustained projected terrain conflict outside final', () => {
    const { f, t } = climbing();
    f.update({ ...t, routeClearance: 4 }, dt);
    f.update({ ...t, routeClearance: null }, dt);
    expect(() => {
      for (let i = 0; i < 5; i++) f.update({ ...t, routeClearance: -8 }, dt);
    }).toThrow(/terrain/);
  });
  it.each(['wind','vertical'])('FC-03 commands measured disturbance recovery on final (%s)',kind=>{
    const {f,t}=climbing();
    for(let i=0;i<6800;i++){t.longitudeDegrees=(55+i*8)/111195;f.update(t,dt);}
    expect(f.progress!.stage).toBe('Final approach');
    Object.assign(t,{windSpeedKnots:20,windFromTrueDegrees:90,indicatedAirspeedKnots:156,verticalSpeedFpm:-600});
    for(let i=0;i<20;i++)f.update(t,dt);
    for(let i=0;i<50&&!f.progress?.attempts;i++){
      if(kind==='wind')Object.assign(t,{windSpeedKnots:Math.max(0,20-i*.65),indicatedAirspeedKnots:Math.max(130,156-i*.8),verticalSpeedFpm:-1150});
      else t.verticalSpeedFpm=-2200;
      f.update(t,dt);
    }
    expect(f.progress?.stage).toBe('Go-around');
    expect(f.progress?.recovery).toContain(kind==='wind'?'Observed rapid wind / airspeed loss':'Observed abnormal approach descent');
  });
  it('commands recovery for an early terrain intersection on final', () => {
    const { f, t } = climbing();
    for (let i = 0; i < 6800; i++) {
      t.longitudeDegrees = (55 + i * 8) / 111195;
      f.update(t, dt);
    }
    expect(f.progress!.stage).toBe('Final approach');
    for (let i = 0; i < 4; i++) f.update({ ...t, routeClearance: 0 }, dt);
    expect(f.progress!.recovery).toMatch(/terrain/);
    expect(f.progress!.stage).toBe('Go-around');
    expect(f.progress!.remainingM).toBeGreaterThan(50000);
    expect(f.goAround()).toBe(false);
  });
  it('orders automatic recovery when landing configuration is absent', () => {
    const { f, t } = climbing();
    t.flapDeployRatio = 0;
    for (let i = 0; i < 7500 && !f.progress?.attempts; i++) {
      const x = 55 + i * 8;
      t.longitudeDegrees = x / 111195;
      t.altitudeFeet = t.aglFeet = (15 + (60000 - x) * 0.0524) / 0.3048;
      f.update(t, dt);
    }
    expect(f.progress?.recovery).toContain('Flaps');
    expect(f.progress?.stage).toBe('Go-around');
  });
});

it('MIS-01 executes a newly generated archive-free mission against an independent closed-loop test plant',()=>{expect(fly(0,0,true,true)).toBeGreaterThan(0);});

it('LD-01–03 enters the measured-response flare before the former 350 m gate and preserves fallback without sensor evidence',()=>{
  for(const measuredFeedback of [true,false]){
    const pilot=new RoutePilot(path,plan,false,true);
    const dist=450, height=25;
    Object.assign(pilot,{rolling:true,airborne:true,final:true,pitchDemand:{value:1.58,rate:0},verticalDemand:{value:-4.18,rate:0}});
    const s=pilot.path.total-dist-350;
    Object.assign(pilot.path,{distance:s,index:Math.max(0,pilot.path.distances.findIndex(d=>d>s)-1)});
    Object.assign(pilot.inputs,{pitch:.287595,throttle:.247759,gear:1,flap:.875});
    const t={...telemetry(),longitudeDegrees:(60000-dist)/111195,groundSpeedKnots:163,indicatedAirspeedKnots:163.2384,trueAirspeedKnots:163.2384,
      altitudeFeet:height/.3048,aglFeet:height/.3048,verticalSpeedFpm:-952.8422,pitchDegrees:1.581933,pitchRateDegreesPerSecond:-.08412066,onGround:0,
      gearDeploy0Ratio:1,gearDeploy1Ratio:1,gearDeploy2Ratio:1,flapDeployRatio:.875,grossWeightKg:76900,
      angleOfAttackDegrees:measuredFeedback?4.660758:null,normalLoadG:measuredFeedback?.9968038:null,simJoystickPitchRatio:measuredFeedback?.287595:null};
    pilot.update(t,.05);
    expect(pilot.progress!.stage).toBe(measuredFeedback?'Flare':'Final approach');
    expect(pilot.inputs.pitch).toBeGreaterThan(0);
    expect(pilot.inputs.throttle).toBeGreaterThan(0);
    if(measuredFeedback)expect(pilot.progress!.targetVerticalFpm).toBeCloseTo(-952.8422,0);
  }
});

import {coordinatedRollout,newRolloutState} from './guidance-shaping';
describe('LD-06–11 coordinated simulator rollout',()=>{
 const input={ground:true,main:true,nose:true,speed:70,remaining:2800,dt:.1,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,brakesVerified:false,spoilerVerified:true,normal:true};
 it('separates forward power, wheel contact, reverse deployment and braking fallback',()=>{
   const s=newRolloutState();
   for(let i=0;i<20;i++)expect(coordinatedRollout(s,{...input,main:false}).reverse).toBe(0);
   for(let i=0;i<10;i++)expect(coordinatedRollout(s,{...input,forward:.5}).reverse).toBe(0);
   for(let i=0;i<15;i++)coordinatedRollout(s,input);
   expect(s.reverse).toBeGreaterThan(0);
   const old=s.brake;const out=coordinatedRollout(s,{...input,reverseState:5});
   expect(out.reverse).toBe(0);expect(out.brake).toBeGreaterThanOrEqual(old);
   const bounce=coordinatedRollout(s,{...input,ground:false,main:false});
   expect(bounce).toMatchObject({brake:0,reverse:0,spoiler:0,stopped:false});
 });
 it('applies ordinary slew-limited braking and prioritizes stopping reserve when short',()=>{
   const s=newRolloutState();
   for(let i=0;i<10;i++){const old=s.brake;const o=coordinatedRollout(s,{...input,speed:65-i*.25,reverseReady:false});expect(o.brake-old).toBeLessThanOrEqual(.071);}
   const o=coordinatedRollout(s,{...input,speed:65,remaining:300,reverseReady:false});
   expect(o.brake).toBe(1);expect(o.stopMarginM).toBeLessThan(0);
 });
 it('runs a bounded simulator ground plant to a verified stop with and without reverse',()=>{
   for(const available of [true,false]){
     const s=newRolloutState();let v=72,left=3000,brake=0,reverse=0,spoiler=0,stopped=false;
     for(let i=0;i<1400;i++){
       const deployed=reverse>0?1:0;
       const o=coordinatedRollout(s,{...input,speed:v,remaining:left,reverseReady:available,forward:reverse,reverseDemand:reverse,reverseState:deployed?2:0,reverseStowed:!deployed,reverseLeft:deployed,reverseRight:deployed,brakesVerified:brake>=.95,spoilerVerified:spoiler>=.95});
       brake=o.brake;reverse=o.reverse;spoiler=o.spoiler;
       v=Math.max(0,v-.1*(.1+4.5*brake+1.1*spoiler+1.5*reverse));left-=v*.1;
       expect(left).toBeGreaterThan(0);
       if(o.stopped){stopped=true;expect(v).toBeLessThan(.35);expect(reverse).toBe(0);expect(brake).toBe(1);break;}
     }
     expect(stopped).toBe(true);
   }
 });
 it('does not mark stationary completion without independent brake and stow evidence',()=>{
   const s=newRolloutState();
   for(let i=0;i<30;i++)expect(coordinatedRollout(s,{...input,speed:0,reverseStowed:false,brakesVerified:true}).stopped).toBe(false);
   for(let i=0;i<25;i++)coordinatedRollout(s,{...input,speed:0,reverseStowed:true,brakesVerified:true});
   expect(s.stopSeconds).toBeGreaterThanOrEqual(2);
 });
 it('detects sustained commanded braking without a measured deceleration response',()=>{
   const s=newRolloutState();
   expect(()=>{for(let i=0;i<130;i++)coordinatedRollout(s,{...input,speed:60,remaining:400,reverseReady:false});}).toThrow(/braking response insufficient/);
 });
});

it('LD-06–11 drives the actual RoutePilot and encoder from independent wheel and brake observations',()=>{
 const pilot=new RoutePilot(path,plan,false,true);
 Object.assign(pilot,{rolling:true,airborne:true,final:true,flare:true,touchdown:true,bothMainContactSeen:true,previousBilateralMain:true,noseContactLatched:true});
 const t={...telemetry(),longitudeDegrees:(60000+220)/111195,groundSpeedKnots:130,indicatedAirspeedKnots:130,onGround:1,
  flapDeployRatio:.875,throttleRatio:0,routeReverseReady:1,routeReverseState:0,routeReverseStowed:1,
  routeReverseLeft:0,routeReverseRight:0,routeControlMatched:32767,leftBrakeRatio:1,rightBrakeRatio:1,speedbrakeRatio:1};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:0,['wheelDeploy'+i]:0,['wheelX'+i]:0,['wheelGround'+i]:0});
 for(const [i,x] of [[0,0],[1,-3],[2,3]])Object.assign(t,{['wheelRadius'+i]:i===0?.347472:.56388,['wheelDeploy'+i]:1,['wheelX'+i]:0,['wheelAttachX'+i]:x,['wheelGround'+i]:1});
 for(let i=0;i<15;i++)pilot.update(t,.1);
 expect(pilot.progress?.stage).toBe('Rollout');expect(pilot.inputs.reverse).toBeGreaterThan(0);
 expect(encodeRoute('A_ValidPrivateToken123',100,100,{start:plan.departure,initialize:false,inputs:pilot.inputs}).toString()).toContain('|REV|');
 expect(pilot.inputs.throttle).toBe(0);
 // Missing native reverse readiness after a positive request cannot leave it latched.
 pilot.update({...t,routeReverseReady:null},.1);expect(pilot.inputs.reverse).toBe(0);expect(pilot.progress?.rolloutControl).toBeDefined();
 Object.assign(t,{groundSpeedKnots:0,indicatedAirspeedKnots:0,routeReverseStowed:0,routeReverseLeft:1,routeReverseRight:1});
 for(let i=0;i<25;i++)pilot.update(t,.1);
 expect(pilot.finished).toBe(false);
 Object.assign(t,{routeReverseStowed:1,routeReverseLeft:0,routeReverseRight:0});
 for(let i=0;i<25;i++)pilot.update(t,.1);
 expect(pilot.finished).toBe(true);expect(pilot.inputs.reverse).toBe(0);expect(pilot.inputs.brakes).toBe(1);
});

it('LD-R09 labels the initial stop margin unobserved without suppressing emergency braking or verified stationary reserve',()=>{
 const s=newRolloutState(),input={ground:true,main:true,nose:true,speed:79.34,remaining:3277.77,dt:.06,forward:0,reverseReady:true,reverseStowed:true,reverseState:0,reverseLeft:0,reverseRight:0,brakesVerified:true,spoilerVerified:false,normal:true};
 expect(coordinatedRollout(s,input).stopMarginM).toBeNull();
 expect(coordinatedRollout(s,{...input,remaining:100}).brake).toBe(1);
 expect(coordinatedRollout(s,{...input,speed:0,remaining:2000}).stopMarginM).toBe(1820);
});


// Session 1797221382071 observed a 12-second flare watchdog immediately before
// measured bilateral main-wheel contact. Report omitted exact runway station;
// the synthetic station below is deliberately inside the existing envelope.
describe('LD-R12–18 simulator recovery transition regression',()=>{
 function nearContact(along=500,length=plan.arrival.length){
  const pilot=new RoutePilot(path,{...plan,arrival:{...plan.arrival,length}},false,true);
  Object.assign(pilot,{rolling:true,airborne:true,final:true,flare:true,adaptiveLanding:true,flareHeight:85.116*.3048,flareElapsed:12.01,flareEntrySink:-929.652*.3048/60,pitchDemand:{value:6.039,rate:0},verticalDemand:{value:-.765,rate:0}});
  Object.assign(pilot.path,{distance:pilot.path.total,index:pilot.path.distances.length-2});
  Object.assign(pilot.inputs,{pitch:.703,throttle:.135,gear:1,flap:.875});
  const t:FlightTelemetry={...telemetry(),longitudeDegrees:(60000+along)/111195,groundSpeedKnots:154.6858,indicatedAirspeedKnots:153.654,trueAirspeedKnots:153.654,
    altitudeFeet:25,aglFeet:5.357709,verticalSpeedFpm:-397.8728,pitchDegrees:4.060939,pitchRateDegreesPerSecond:-.1429878,rollDegrees:.1229221,onGround:0,flapDeployRatio:.875,grossWeightKg:76954.34,
    normalLoadG:1.011678,angleOfAttackDegrees:6.243152,simJoystickPitchRatio:.701006,throttleRatio:.13462,routeReverseReady:1,routeReverseStowed:1,routeReverseState:0,routeReverseLeft:0,routeReverseRight:0,routeControlMatched:32767,leftBrakeRatio:0,rightBrakeRatio:0,speedbrakeRatio:0};
  for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.347472:i<3?.56388:0,['wheelX'+i]:i===1?-2.84988:i===2?2.84988:0,['wheelAttachX'+i]:i===1?-2.84988:i===2?2.84988:0,['wheelDeploy'+i]:1,['wheelGround'+i]:0});
  return {pilot,t};
 }
 it('uses measured closure before flare, transfers at the observed gate and releases on invalid motion',()=>{
  const {pilot,t}=nearContact(-120,4006);
  pilot.manualHandover=true;
  Object.assign(pilot,{flare:false,adaptiveLanding:false,flareElapsed:0,contactTrend:{sink:-4.2,speed:84,observed:2,accel:0,speedRate:0}});
  Object.assign(pilot.inputs,{pitch:.18,throttle:.25});
  Object.assign(t,{groundSpeedKnots:84*kt,indicatedAirspeedKnots:162,trueAirspeedKnots:163,
    localVy:-5.2,mslVelocityMps:-4.2,verticalSpeedFpm:-4.2/.00508,regionRunwayFrictionCode:0,
    pitchDegrees:1.2,pitchRateDegreesPerSecond:.1,normalLoadG:1,simJoystickPitchRatio:.18,throttleRatio:.25});
  let gate=0;
  for(let i=0;i<28;i++){
   const height=25-4.2*i*.06;
   Object.assign(t,{altitudeFeet:height/.3048,aglFeet:height/.3048,longitudeDegrees:(59880+i*84*.06)/111195});
   pilot.update(t,.06);
   const entry=pilot.progress?.approachPrecision?.entry;
   if(entry)gate=entry.height;
  }
  expect(gate).toBeGreaterThan(21.5);
  expect(pilot.progress?.stage).toBe('Flare');
  expect(pilot.progress?.flareController?.motion?.profile).toBe(true);
  expect(pilot.progress?.flareController?.motion?.profileWeight).toBeGreaterThan(.9);
  expect(pilot.progress?.flareController?.limitedPitchCommand).toBeCloseTo(pilot.inputs.pitch);
  pilot.update({...t,mslVelocityMps:3},.06);
  expect(pilot.progress?.flareController?.motion).toBeUndefined();
 });
 it('checks vertical motion on the route and switches back on stale velocity, short or wet runways',()=>{
  for(const [length,friction] of [[4006,0],[4006,1],[2450,0]]){
   const {pilot,t}=nearContact(395,length);pilot.manualHandover=true;
   Object.assign(pilot,{flareElapsed:4,contactTrend:{sink:-1.2,speed:81,observed:1,accel:0,speedRate:0}});
   Object.assign(t,{regionRunwayFrictionCode:friction,indicatedAirspeedKnots:160,trueAirspeedKnots:160,
    verticalSpeedFpm:-185,localVy:-2.28,mslVelocityMps:-1.2,normalLoadG:.95,pitchRateDegreesPerSecond:-.9,pitchDegrees:2.8});
   for(let i=0;i<7;i++){
    Object.assign(t,{altitudeFeet:31-i*.06/.3048,aglFeet:11-i*.06/.3048,longitudeDegrees:(60395+i*4)/111195});
    pilot.update(t,.05);
   }
   if(length===4006&&friction===0){
    expect(pilot.progress?.flareController?.motion?.active).toBe(true);
    expect(pilot.progress?.flareController?.verifiedVy).toBeCloseTo(-1.2,6);
    expect(pilot.progress?.flareController?.verticalSource).toBe('sdk');
    expect(pilot.progress?.flareController?.controllerState).toBe('active');
    const prior=pilot.inputs.pitch;
    pilot.update({...t,localVy:0},.05);
    expect(pilot.progress?.flareController?.motion).toBeUndefined();
    expect(Math.abs(pilot.inputs.pitch-prior)).toBeLessThanOrEqual(.85*.05+1e-9);
   }else expect(pilot.progress?.flareController?.motion).toBeUndefined();
  }
 });
 it('reports only the active airborne sink target and verified terminal support',()=>{
  const {pilot,t}=nearContact(450);pilot.manualHandover=true;
  Object.assign(pilot,{flareElapsed:6,contactTrend:{sink:-2,speed:80,observed:1,accel:0,speedRate:0}});
  Object.assign(t,{regionRunwayFrictionCode:0,verticalSpeedFpm:-390,aglFeet:7});
  pilot.update(t,.05);
  const response=pilot.progress?.flareController;
  expect(response?.revision).toBe('terminal-response-13');
  expect(response?.stationAdjustmentMps).toBe(0);
  expect(response?.unloadAssist).toBe(0);
  expect(response?.runwayRoomSec).toBeGreaterThan(6);
  expect(response?.landingDemand).toBeGreaterThan(0);
  expect(pilot.progress?.targetVerticalFpm).toBeLessThan(0);
  Object.assign(t,{onGround:1,aglFeet:1.4,wheelGround1:1,wheelGround2:1,verticalSpeedFpm:-220});
  pilot.update(t,.05);
  expect(pilot.progress?.stage).toBe('Rollout');
  expect(pilot.progress?.flareController).toBeUndefined();
  expect(pilot.progress?.targetVerticalFpm).toBe(0);
 });
 it('coordinates initial measured compression with braking while retaining the normal handoff limits',()=>{
  const {pilot,t}=nearContact(500);pilot.manualHandover=true;
  Object.assign(t,{regionRunwayFrictionCode:0,groundSpeedKnots:157,onGround:1,wheelGround1:1,wheelGround2:1,
   aglFeet:1.486705,verticalSpeedFpm:-377.6,pitchDegrees:2.396236,pitchRateDegreesPerSecond:.7917629,normalLoadG:1.592929});
  const prior=pilot.inputs.pitch;
  pilot.update(t,.06);
  expect(pilot.progress?.stage).toBe('Rollout');
  expect(pilot.inputs.pitch).toBeGreaterThan(prior);
  expect(pilot.inputs.pitch-prior).toBeLessThan(.055);
  expect(pilot.inputs.brakes).toBe(0);
  expect(pilot.inputs.reverse).toBe(0);
  Object.assign(t,{normalLoadG:1.02,pitchRateDegreesPerSecond:-.6});
  pilot.update(t,.06);
  expect(pilot.inputs.brakes).toBeGreaterThan(0);
 });
 it('keeps an unpaired distant projection unverified without bypassing a timely negative forecast or hard reserve',()=>{
  const {pilot,t}=nearContact(800);pilot.manualHandover=true;t.regionRunwayFrictionCode=0;
  Object.assign(pilot,{flareElapsed:3,contactTrend:{sink:-2,speed:80,accel:1.5,speedRate:0,observed:1}});
  Object.assign(t,{aglFeet:10/.3048,altitudeFeet:10/.3048,verticalSpeedFpm:-2*60/.3048,groundSpeedKnots:80*kt});
  pilot.update(t,.05);
  expect(pilot.progress?.stage).toBe('Flare');
  expect(pilot.progress?.landingDecision?.performance?.forecastAssessment).toMatchObject({mode:'unverified',uncertain:['trend'],disagreement:true});
  // A subsequent independently timely violation still initiates recovery.
  const bad=nearContact(149.96931065);bad.pilot.manualHandover=true;bad.t.regionRunwayFrictionCode=0;
  bad.pilot.plan={...bad.pilot.plan,arrival:{...bad.pilot.plan.arrival,length:2220.595596633765}};
  Object.assign(bad.pilot,{flareElapsed:3.85});
  Object.assign(bad.t,{aglFeet:11.64102828/.3048,altitudeFeet:11.64102828/.3048,verticalSpeedFpm:-2.39501934*60/.3048,groundSpeedKnots:84.43571532823594*kt,grossWeightKg:76201.5});
  bad.pilot.update(bad.t,.05);
  expect(bad.pilot.progress?.stage).toBe('Go-around');
  expect(bad.pilot.progress?.landingDecision?.reasons).toContain('Projected touchdown outside landing window');
  const exhausted=nearContact(1850);exhausted.pilot.manualHandover=true;
  exhausted.pilot.plan={...exhausted.pilot.plan,arrival:{...exhausted.pilot.plan.arrival,length:2220.595596633765}};
  exhausted.pilot.update(exhausted.t,.05);
  expect(exhausted.pilot.progress?.stage).toBe('Go-around');
  expect(exhausted.pilot.progress?.landingDecision?.reasons).toContain('Landing stopping reserve exhausted');
 });
 it('does not apply an elapsed circuit timeout after final re-entry',()=>{
  const {pilot,t}=nearContact();pilot.manualHandover=true;t.regionRunwayFrictionCode=0;
  Object.assign(pilot,{circuit:6,circuitTime:1151,flareElapsed:3,attemptCount:1,reverseEpoch:1});
  expect(()=>pilot.update(t,.05)).not.toThrow();
  expect(pilot.progress?.stage).toBe('Flare');
  expect(pilot.recoveryCircuit).toBe(6);
 });
 it('prevents renewed aft demand through V28 decompression and the transition to one main',()=>{
  // Recorded seconds from contact, pitch, rate, G and left/right forces (N).
  const frames=[
   [0.0,3.623792,-0.2251877,1.10583,0,45727.68],
   [0.062988,3.605514,-0.3640016,1.174863,42886.39,59951.59],
   [0.125427,3.574781,-0.5761776,1.175922,52414.89,57460.23],
   [0.188904,3.533562,-0.7085016,1.17038,52710.31,59154.75],
   [0.250183,3.488352,-0.748512,1.154106,49993.79,55546.99],
   [0.313354,3.440318,-0.7670918,1.122879,40042.53,47681.57],
   [0.374573,3.392592,-0.7858368,1.119685,40844.74,48889.96],
   [0.440186,3.340427,-0.8519858,1.103964,35568.8,49350.62],
   [0.501282,3.284389,-0.9558509,1.057844,21980.56,36182.18],
   [0.563843,3.221891,-1.013894,1.012702,9631.857,21352.74],
   [0.625061,3.160928,-0.9625762,0.9757714,0,9575.299],
   [0.688782,3.102737,-0.8894855,0.9741541,0,10184],
   [0.755005,3.045538,-0.8331522,0.9691442,0,7341.368],
   [0.822876,2.991245,-0.8063721,0.9635951,0,4428.226],
   [0.853149,2.965859,-0.7970098,0.9572738,0,494.1177]
  ];
  const {pilot,t}=nearContact(460.58,4006.38);
  pilot.manualHandover=true;
  pilot.inputs.pitch=.5946055674245617;
  Object.assign(t,{onGround:1,aglFeet:1.6,wheelGround2:1,groundSpeedKnots:160,indicatedAirspeedKnots:160,
   grossWeightKg:76956.94,regionRunwayFrictionCode:0,routeReverseDemand:0});
  let prev=-.061646;
  for(const [clock,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2] of frames){
   const last=pilot.inputs.pitch;
   Object.assign(t,{pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2,
     simJoystickPitchRatio:last,wheelGround1:wheelForce1>0?1:0});
   pilot.update(t,clock-prev);
   const command=pilot.inputs.pitch;
   expect(Math.abs(command-last)).toBeLessThanOrEqual(.9*(clock-prev)+1e-8);
   if(clock>0)expect(command).toBeLessThanOrEqual(last+1e-8);
   if(clock===.563843)expect(command).toBeLessThan(.56);
   expect(command).toBeGreaterThan(.4);
   expect(pilot.inputs.reverse).toBe(0);
   prev=clock;
  }
 });
 it('limits the initial aft pulse and its return while the measured V27 mains unload',()=>{
  // Relative time, pitch, pitch rate, normal load, left/right force, prior request.
  const frames=[
   [0.203369,3.77111,-0.2783755,1.120056,0,53179.32,0.6296105081146348],
   [0.264709,3.745038,-0.5423633,1.175102,44464.77,58013.2,0.6848165081147127],
   [0.326904,3.706974,-0.6706168,1.172277,48787.59,59101.98,0.7407920081146896],
   [0.389099,3.663356,-0.6971501,1.17067,51092.2,63111.6,0.756366135602864],
   [0.451172,3.620824,-0.6778294,1.15704,46909.06,63374.99,0.7364041181397305],
   [0.542419,3.561404,-0.6142583,1.101328,31060.13,45291.81,0.6542818181397728],
   [0.605469,3.522101,-0.6569649,1.065995,20876.83,32315.76,0.5975368181397948],
   [0.666443,3.481123,-0.6768642,1.053234,16083.67,30746.75,0.542660218139806],
   [0.697571,3.460239,-0.6798406,1.047597,14969.97,28269.52,0.5146450181397334],
   [0.753418,3.42428,-0.68905,1.029564,11070.9,21950.08,0.4685975162480245],
   [0.817322,3.377777,-0.7181957,1.007462,6904.803,13320.96,0.4833888357165077]
  ];
  const {pilot,t}=nearContact(479,4006);
  pilot.manualHandover=true;
  pilot.inputs.pitch=.5735;
  Object.assign(t,{onGround:1,aglFeet:1.6,wheelGround2:1,groundSpeedKnots:160,indicatedAirspeedKnots:160,
   grossWeightKg:76957,regionRunwayFrictionCode:0,routeReverseDemand:0});
  let prev=.141052,peak=0;
  for(const [clock,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2,prior] of frames){
   const last=pilot.inputs.pitch;
   Object.assign(t,{pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2,
     simJoystickPitchRatio:last,wheelGround1:wheelForce1>0?1:0});
   pilot.update(t,clock-prev);
   peak=Math.max(peak,pilot.inputs.pitch);
   expect(Math.abs(pilot.inputs.pitch-last)).toBeLessThanOrEqual(.9*(clock-prev)+1e-8);
   expect(pilot.inputs.pitch).toBeLessThanOrEqual(prior+.001);
   if(clock>.26)expect(pilot.inputs.pitch).toBeLessThanOrEqual(last+1e-8);
   expect(pilot.inputs.pitch).toBeGreaterThan(0);
   expect(pilot.inputs.reverse).toBe(0);
   prev=clock;
  }
  expect(peak).toBeLessThan(.64);
 });
 // First contact to final accepted airborne observation. Flight-relative
 // clock, AGL ft, pitch, pitch rate, G, main strut forces, VSI and spoiler.
 const reboundFrames=[
  [0.003479,1.673889,3.620495,-0.2697495,1.111579,0,49986.16,-229.6994,0],
  [0.06604,1.581512,3.597487,-0.471827,1.176623,44261.58,61405.69,-220.4834,0],
  [0.129395,1.487355,3.561053,-0.6366916,1.175282,54244.84,59173.83,-211.2837,0],
  [0.194214,1.42657,3.518519,-0.6597944,1.166923,54662.01,60088.12,-201.8078,0],
  [0.257935,1.42802,3.477045,-0.6211244,1.145278,48704.1,55456.34,-191.8947,0.029169],
  [0.321472,1.391944,3.439137,-0.5724847,1.12071,40164.92,49733.22,-181.7891,0.057843],
  [0.386047,1.364822,3.403593,-0.5392139,1.114116,39878.35,49091.14,-171.2336,0.086435],
  [0.41626,1.359113,3.386767,-0.5592041,1.110668,38141.97,50357.8,-166.0479,0.115493],
  [0.478394,1.407188,3.350191,-0.6365393,1.078178,29280.54,41113.59,-155.5701,0.129089],
  [0.541321,1.470464,3.307584,-0.6988083,1.030845,12797.77,27429.71,-144.4986,0.151102],
  [0.605286,1.550176,3.263365,-0.6788427,0.9847038,0,9099.136,-133.2248,0.179419],
  [0.669373,1.544412,3.221155,-0.6334987,0.9822174,0,9907.785,-121.9176,0],
  [0.737061,1.574047,3.18056,-0.5708045,0.9728131,0,5601.303,-110.3239,0],
  [0.800232,1.60516,3.146809,-0.5008655,0.966535,0,2882.647,-99.89251,0],
  [0.927734,1.689115,3.093436,-0.3430997,0.9598845,0,0,-80.52669,0],
  [0.990967,1.793113,3.074714,-0.2462906,0.9539245,0,0,-71.92275,0],
  [1.054077,1.876213,3.063897,-0.1086481,0.9539697,0,0,-64.02175,0],
  [1.117249,1.938927,3.061286,0.009512385,0.956091,0,0,-56.88872,0],
  [1.179993,1.97355,3.065165,0.1007244,0.9583731,0,0,-50.5887,0],
  [1.243286,2.003671,3.073957,0.1689735,0.9606845,0,0,-45.02737,0]
 ];
 function replayUnloading(){
  const {pilot,t}=nearContact(461,4006);
  pilot.manualHandover=true;
  pilot.inputs.pitch=.589095;
  Object.assign(t,{routeActive:1,routeChecks:11,routeReverseDemand:0,routeReverseAttempt:0,routeReverseHandle:0,
   wheelForce0:0,groundSpeedKnots:160,indicatedAirspeedKnots:160,grossWeightKg:76956,regionRunwayFrictionCode:0,throttleRatio:0});
  let previous=-.059875;
  for(const [time,aglFeet,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2,verticalSpeedFpm,speedbrakeRatio] of reboundFrames){
   if(time===.927734)pilot.interruptContactDwell();
   const before=pilot.inputs.pitch;
   Object.assign(t,{onGround:wheelForce2>0?1:0,wheelGround1:wheelForce1>0?1:0,wheelGround2:wheelForce2>0?1:0,
    wheelForce1,wheelForce2,aglFeet,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,verticalSpeedFpm,speedbrakeRatio,simJoystickPitchRatio:before});
   pilot.update(t,time-previous);
   if(time>.6)expect(pilot.inputs.pitch).toBeLessThanOrEqual(before+1e-8);
   if(!wheelForce2){
    expect(pilot.inputs.brakes).toBe(0);expect(pilot.inputs.reverse).toBeUndefined();expect(pilot.inputs.spoiler).toBe(0);
   }
   previous=time;
  }
  // Rejected measurement. No trajectory beyond this point was recorded.
  Object.assign(t,{aglFeet:2.053271,mslVelocityMps:-.069049,verticalSpeedFpm:-40.16719,
    pitchDegrees:3.086477,pitchRateDegreesPerSecond:.2190776,normalLoadG:.9625435});
  return {pilot,t};
 }
 it('keeps the low ZGSD rebound airborne without a pull-up pulse or ground authority, then reacquires mains',()=>{
  const {pilot,t}=replayUnloading();
  pilot.update(t,.062195);
  expect(pilot.progress?.stage).toBe('Landing bounce');
  expect(pilot.progress?.landingDecision?.reasons[0]).toContain('Low rebound');
  expect(pilot.recoveryAttempts).toBe(0);
  expect(pilot.inputs.pitch).toBeLessThan(.46);
  expect(pilot.inputs.brakes).toBe(0);expect(pilot.inputs.reverse).toBeUndefined();expect(pilot.inputs.spoiler).toBe(0);
  // Constructed return, starting with one wheel. Bilateral dwell must restart.
  Object.assign(t,{onGround:1,wheelGround2:1,wheelForce2:15000});
  pilot.update(t,.0625);
  expect(pilot.inputs.brakes).toBe(0);
  Object.assign(t,{wheelGround1:1,wheelForce1:20000});
  pilot.update(t,.0625);
  expect(pilot.progress?.stage).toBe('Rollout');
  expect(pilot['mainStableSeconds']).toBe(0);
  expect(pilot.inputs.reverse).toBe(0);
  Object.assign(t,{onGround:0,wheelGround1:0,wheelGround2:0,wheelForce1:0,wheelForce2:0});
  expect(()=>pilot.update(t,.0625)).toThrow(/Rebound history/);
 });
 it('rejects unsupported settling, expires persistent unloading and retains elevated recovery',()=>{
  for(const patch of [{mslVelocityMps:null},{mslVelocityMps:1},{mslVelocityMps:-2},{wheelForce2:7000},{wheelForce1:null},
    {routeChecks:9},{routeControlMatched:0},{routeReverseDemand:.2},{routeReverseStowed:0},{routeReverseAttempt:1},{leftBrakeRatio:.2},{speedbrakeRatio:.1},
    {gearDeploy1Ratio:0},{rollDegrees:5},{aglFeet:5},{pitchRateDegreesPerSecond:3}]){
   const {pilot,t}=replayUnloading();
   expect(()=>pilot.update({...t,...patch},.062195)).toThrow(/Sustained bounce/);
   expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');
  }
  const {pilot,t}=replayUnloading();
  for(let i=0;i<9;i++)pilot.update(t,.1);
  expect(()=>pilot.update(t,.1)).toThrow(/Rebound history/);
  const other=replayUnloading();
  Object.assign(other.t,{aglFeet:15,verticalSpeedFpm:200,mslVelocityMps:1});
  other.pilot.update(other.t,.062195);
  expect(other.pilot.progress?.stage).toBe('Go-around');
 });
 it('bounds stalled final re-entry separately and resets only on forward runway progress',()=>{
  const {pilot,t}=nearContact(-5000);pilot.manualHandover=true;
  Object.assign(pilot,{circuit:6,attemptCount:1,reverseEpoch:1,flare:false,adaptiveLanding:false,flareElapsed:0,reentryBest:-5000,reentryWait:44.99});
  Object.assign(t,{aglFeet:910,altitudeFeet:910,regionRunwayFrictionCode:0});
  pilot.update(t,0);
  pilot.update({...t,longitudeDegrees:55025/111195},.05);
  expect(pilot.recoveryCircuit).toBe(6);
  Object.assign(pilot,{reentryWait:44.99});
  expect(()=>pilot.update(t,.05)).toThrow(/no forward progress/);
 });
 it('bounds missing native stow and missing acknowledgement on separate recovery legs',()=>{
  for(const leg of [1,2]){
   const {pilot,t}=nearContact();pilot.manualHandover=true;
   pilot.goAround();pilot.update(t,.05);
   Object.assign(pilot,{circuit:leg,reverseEpoch:leg-1,rearmWait:3.99});
   Object.assign(t,{latitudeDegrees:-9000/111195,longitudeDegrees:66000/111195,aglFeet:1500,altitudeFeet:1500,routeActive:1,routeReverseReady:1,routeReverseDemand:0,routeReverseAttempt:0,routeReverseHandle:0,routeReverseStowed:0,regionRunwayFrictionCode:0});
   expect(()=>pilot.update(t,.05)).toThrow(leg===1?/stow verification timed out/:/epoch acknowledgement timed out/);
   expect(pilot.recoveryCircuit).toBe(leg);
  }
 });
 it('retains automatic landing guards when a console request arrives on the same frame',()=>{
  const {pilot,t}=nearContact(1600);pilot.manualHandover=true;
  pilot.goAround();pilot.update(t,.05);
  expect(pilot.progress?.recovery).toContain('Console request');
  expect(pilot.progress?.recovery).toContain('Final approach corridor');
  expect(pilot.progress?.recoveryAdaptation?.categories).toContain('alignment');
 });
 it('keeps descending through the ZGSD VSI trend dropout only with corroborated closure',()=>{
  // Simulator seconds, station, AGL ft, MSL m, VSI, groundspeed kt, SDK,
  // pitch, pitch rate, load. The recovery frame lacks SDK velocity. Test
  // the last measured MSL difference, missing SDK, and a real arrest.
  const frames=[
    [762.489502,400.9713,5.492175,7.7211946,-327.159,162.1139,-0.724086,4.193589,-0.6570974,1.070655],
    [762.550598,406.1343,5.251178,7.6778119,-315.3718,162.0529,-0.682871,4.152261,-0.6765483,1.066342],
    [762.61261,411.2759,5.001322,7.6370391,-303.7517,161.9916,-0.644417,4.110074,-0.6908036,1.062303],
    [762.673462,416.3552,4.819343,7.5989896,-292.4173,161.9306,-0.608899,4.067657,-0.7007995,1.058054],
    [762.738953,421.7463,4.66928,7.5608624,-280.5652,161.8654,-0.574093,4.02211,-0.7069401,1.053439],
    [762.800964,427.0019,4.50101,7.5257466,-269.2263,161.8013,-0.542944,3.977441,-0.7092704,1.049177],
    [762.865051,432.2961,4.268726,7.4922597,-258.0406,161.7366,-0.513966,3.932369,-0.7092555,1.045632],
    [762.926514,437.469,4.064306,7.4612319,-247.3687,161.6735,-0.487835,3.888375,-0.7075163,1.042099],
    [762.989075,442.6088,3.91529,7.4319245,-237.0338,161.6109,-0.464049,3.844807,-0.7040609,1.038431],
    [763.050842,447.8288,3.742223,7.4035667,-226.8289,161.5475,-0.44278,3.80107,-0.6837426,1.032418],
    [763.11322,452.9772,3.643213,7.3767753,-217.0718,161.4849,-0.425251,3.760234,-0.6337205,1.026513],
    [763.204224,460.5632,3.480599,7.339015,-203.2916,161.3931,-0.404381,3.707615,-0.5259951,1.022291],
    [763.237122,463.228,3.449621,7.3261784,-198.626,161.3611,-0.397586,3.69137,-0.4953474,1.022496],
    [763.327942,470.8666,3.300261,7.2905237,-185.7881,161.2697,-0.379562,3.649307,-0.4258759,1.019449],
    [763.361389,473.5535,3.256914,7.2783585,-181.4603,161.2378,null,3.635873,-0.409965,1.019929]
  ] as const;
  for(const mode of ['closing','missing','arrest','stale','wet','request']){
   const {pilot,t}=nearContact(401,4006);
   pilot.manualHandover=true;
   Object.assign(pilot,{flareElapsed:762.489502-.06-755.238342,flareReference:158,contactTrend:{observed:1,accel:.937104,speedRate:0}});
   let prior=frames[0][0]-.06,alt=0;
   for(const [clock,along,aglFeet,msl,verticalSpeedFpm,groundSpeedKnots,sdk,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG] of frames){
    const interval=clock-prior;
    const estimate=(msl-alt)/interval;
    const vertical=sdk??(mode==='missing'?null:mode==='arrest'?0:estimate);
    Object.assign(t,{aglFeet,altitudeFeet:(mode==='stale'?7.6:msl)/.3048,verticalSpeedFpm,groundSpeedKnots,
      mslVelocityMps:vertical,localVy:(vertical??0)-1.078,longitudeDegrees:(60000+along)/111195,
      pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,regionRunwayFrictionCode:mode==='wet'?1:0,
      indicatedAirspeedKnots:160.7,trueAirspeedKnots:161});
    if(sdk===null&&mode==='request')pilot.goAround();
    const before=pilot.inputs.pitch;
    pilot.update(t,interval);
    if(mode==='closing'&&clock>=762.989075){
      expect(pilot.inputs.pitch).toBeLessThanOrEqual(before);
    }
    prior=clock;alt=msl;
    if(pilot.recoveryAttempts)break;
   }
   if(mode==='closing'){
    expect(pilot.progress?.stage).toBe('Flare');
    expect(pilot.latestLandingDecision?.window).toBe('unverified');
    expect(pilot.latestLandingDecision?.performance?.closure?.station).toBeLessThan(900);
    expect(pilot.latestLandingDecision?.performance?.closure?.spent).toBeGreaterThan(.3);
   }else{
    expect(pilot.progress?.stage).toBe('Go-around');
    expect(pilot.progress?.recovery).toContain(mode==='request'?'Console request':'Measured descent arrest');
   }
  }
 });
 it('continues the first ZGSD flare through a delayed instrument trend across 81 longitudinal perturbations',()=>{
  // Start at the last frame with a valid trend. Seed the controller from
  // the preceding replay. From here the plant sees actuator requests only.
  // The clearance stop is a model boundary, not a wheel observation.
  for(const gain of [.97,1,1.03])for(const liftBias of [-.08,0,.08])
  for(const slopeRate of [0,.12,.24])for(const step of [.04,.0625,.1]){
   const {pilot,t}=nearContact(437.469,4006.38);
   let stationM=437.469,h=1.23880047,msl=7.461232,v=-.487835,ind=-1.256633,
       p=3.888375,rate=-.7075163,ias=160.8767,gs=161.6735/kt,thrust=29254.28/50000;
   pilot.manualHandover=true;
   Object.assign(pilot.inputs,{pitch:.52927783,throttle:.165602});
   Object.assign(pilot,{
    elapsed:7.688172,flareElapsed:7.688172,flareReference:158,flareHeight:27.66214,flareEntrySink:-4.92,flareThrust:.269156,
    contactTrend:{sink:ind,speed:gs,observed:9.688,accel:.926586,speedRate:-.49576},
    verticalCheck:{altitude:msl,velocity:-1.566422,
      history:[{dt:.065491,rise:-.038127,local:-.109457},{dt:.062011,rise:-.035116,local:-.101574},
        {dt:.064087,rise:-.033487,local:-.103024},{dt:.061463,rise:-.031028,local:-.097091}]},
    closure:{spent:0,unconfirmed:0,history:[
     {time:7.43512,agl:1.46894,msl:7.59899,sdk:-.6081},{time:7.500611,agl:1.4232,msl:7.56086,sdk:-.5734},
     {time:7.562622,agl:1.37191,msl:7.52575,sdk:-.5423},{time:7.626709,agl:1.3011,msl:7.49226,sdk:-.5134},
     {time:7.688172,agl:h,msl,sdk:-.48748}]},
    flareResponse:{entryPitch:1.015318,entryPower:.269156,entryCommand:.222038,pitch:5.0362,power:.165602,
     command:.529278,lastSink:ind,lastIas:ias,iasRate:-.61325,accel:.926586,sinkBias:.12,filteredError:.66453,
     initialized:true,entrySink:-4.92,entrySpeed:84.67565,entryThrustN:52500.9,targetRate:.152755,
     lastTarget:-.936746,terminalSupport:.91086,arrestMemory:.70023,landingDemand:.49274,
     motion:{samplePeriod:.0624,profile:false,equilibrium:.527624,active:true}}
   });
   let outage=0,projected=false;
   for(let i=0;i<60;i++){
    const {pitch:u,throttle:power}=pilot.inputs;
    const angle=p-Math.atan2(v,ias/kt)*180/Math.PI,ge=Math.exp(-h/8);
    const dq=1.17848+10.73311*u*gain-.41579*rate-.96905*angle-4.16416*ge+1.05847*thrust;
    const dv=-3.77053+.68863*angle-.10912*rate+1.00412*ge+.27541*thrust+.18018*(ias-160)+liftBias;
    const di=-.64613-.19690*angle+1.36744*thrust-.00651*v;
    thrust=Math.max(0,thrust+step*(-.00628+3.30490*power-.83256*thrust));
    rate+=dq*step;p+=rate*step;ind+=(v-ind)*step;v+=dv*step;ias+=di*step;
    gs+=step*di/kt;stationM+=gs*step;h+=(v-slopeRate)*step;msl+=v*step;
    if(h<=.48)break;
    Object.assign(t,{longitudeDegrees:(60000+stationM)/111195,altitudeFeet:msl/.3048,aglFeet:h/.3048,
     indicatedAirspeedKnots:ias,trueAirspeedKnots:ias,groundSpeedKnots:gs*kt,grossWeightKg:76956,
     regionRunwayFrictionCode:0,verticalSpeedFpm:ind/.00508,mslVelocityMps:v,localVy:v-1.08,pitchDegrees:p,
     pitchRateDegreesPerSecond:rate,normalLoadG:1+dv/9.81,angleOfAttackDegrees:angle,
     engThrust0:thrust*25000,engThrust1:thrust*25000,simJoystickPitchRatio:u,throttleRatio:power});
    pilot.update(t,step);
    expect(pilot.progress?.stage).toBe('Flare');
    projected||=pilot.latestLandingDecision?.performance?.closure?.rateStation!=null;
    outage=pilot.progress?.flareController?.controllerState==='active'?0:outage+step;
    expect(outage).toBeLessThanOrEqual(.5+1e-9);
   }
   expect(projected).toBe(true);
   expect(h).toBeLessThanOrEqual(.48);
   expect(stationM).toBeGreaterThan(350);expect(stationM).toBeLessThan(600);
   expect(p).toBeGreaterThan(2);
   for(const speed of [v,ind]){
    expect(speed/.00508).toBeGreaterThan(-250);
    expect(speed).toBeLessThan(0);
   }
  }
 });
 it('relieves aft demand as the measured ZGSD mains unload without pulling up on the single main',()=>{
  // Replay measured pitch, rate, normal load and individual strut forces.
  const frames=[
    [1488.319946,4.237235,-0.2022683,1.107002,0,50017.77],
    [1488.380859,4.221032,-0.3114763,1.106624,0,56327.2],
    [1488.444946,4.1987,-0.3857815,1.159422,39755.8,62479.9],
    [1488.536743,4.156741,-0.5164182,1.150095,40362.74,62786.56],
    [1488.568604,4.139663,-0.5366242,1.131228,34886.8,57819.49],
    [1488.633545,4.105934,-0.4948875,1.113587,33526.37,50815.49],
    [1488.696533,4.075998,-0.4910635,1.117187,39204.99,51352.7],
    [1488.78772,4.024422,-0.6457449,1.080315,29274.35,42305.26],
    [1488.819702,4.003011,-0.693382,1.066196,25511.85,39662.61],
    [1488.895996,3.958981,-0.7135837,1.041493,17783.68,34638.14],
    [1488.928589,3.925978,-0.713198,1.038602,16986.68,36815.07],
    [1488.989258,3.882502,-0.6883553,0.9943739,2472.89,23353],
    [1489.053101,3.842512,-0.5865681,0.9738024,0,13245.12]
  ];
  const {pilot,t}=nearContact(464,4006);
  pilot.manualHandover=true;
  Object.assign(pilot.inputs,{pitch:.452189});
  Object.assign(t,{onGround:1,aglFeet:1.7,wheelGround2:1,grossWeightKg:76323.58,groundSpeedKnots:160,indicatedAirspeedKnots:160,regionRunwayFrictionCode:0});
  let prior=1488.25769,peakSpoiler=0,previous=0;
  for(const [clock,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2] of frames){
   Object.assign(t,{pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,wheelForce1,wheelForce2,wheelGround1:wheelForce1>0?1:0});
   previous=pilot.inputs.pitch;
   pilot.update(t,clock-prior);
   expect(Math.abs(pilot.inputs.pitch-previous)).toBeLessThanOrEqual(.9*(clock-prior)+1e-8);
   peakSpoiler=Math.max(peakSpoiler,pilot.inputs.spoiler);
   prior=clock;
  }
  expect(peakSpoiler).toBeGreaterThan(.12);
  expect(peakSpoiler).toBeLessThanOrEqual(.2);
  expect(pilot.inputs.pitch).toBeLessThanOrEqual(previous);
  expect(pilot.inputs.pitch).toBeLessThan(.45);
  expect(pilot.inputs.pitch).toBeGreaterThan(0);
  expect(pilot.inputs.brakes).toBe(0);
  expect(pilot.inputs.spoiler).toBe(0);
  expect(pilot.inputs.reverse).toBe(0);
  pilot.interruptContactDwell();
  Object.assign(t,{wheelGround1:1,wheelForce1:32000});
  pilot.update(t,.187);
  expect(pilot.inputs.spoiler).toBe(0);
  expect(pilot.inputs.reverse).toBe(0);
 });
 // V25 ZGSD measured main-to-nose interval. Relative time, pitch, pitch
 // rate, load, pitch readback, left/right vertical force (N), nose bit.
 const derotationFrames=[
  [0.0,2.790125,-0.3688218,1.011,0.551158,0,24664.81,0],
  [0.0625,2.765343,-0.4144905,1.024009,0.607299,0,37631.99,0],
  [0.125366,2.736113,-0.5240117,1.065766,0.663549,33335.84,41610.86,0],
  [0.187195,2.700191,-0.6114419,1.073336,0.694845,40042.19,45999.56,0],
  [0.250122,2.658729,-0.7207701,1.075963,0.716512,45177.13,48134.74,0],
  [0.315002,2.608354,-0.8292336,1.043516,0.739325,34700.37,40302.73,0],
  [0.378174,2.552513,-0.8983957,1.034443,0.757262,38092.29,35352.91,0],
  [0.440552,2.494255,-0.964489,1.0332,0.780128,37607.74,41045.36,0],
  [0.503357,2.431714,-1.009418,1.01541,0.804423,35796.36,36527.53,0],
  [0.566284,2.368051,-1.011,1.007832,0.817771,35524.27,36960.32,0],
  [0.628784,2.30421,-1.038253,1.015072,0.813156,41402.88,41964.57,0],
  [0.691345,2.237752,-1.06602,1.002062,0.815684,37401.55,41976.27,0],
  [0.75415,2.17186,-1.064388,0.9924793,0.818758,33477.89,43970.74,0],
  [0.816528,2.104496,-1.06528,0.9911181,0.810501,37732.76,43553.32,0],
  [0.879699,2.037563,-1.063817,0.9831899,0.803392,34619,41393.86,0],
  [0.941955,1.970895,-1.074556,0.9905787,0.794873,37964.86,47869.08,0],
  [1.031921,1.872741,-1.123957,0.98993,0.7909,44469.97,47424.02,0],
  [1.063659,1.8365,-1.149683,0.9887688,0.791085,47062.73,46389.23,0],
  [1.128357,1.760462,-1.204917,0.987169,0.792347,47524.52,49903.08,0],
  [1.190979,1.682059,-1.277292,1.003455,0.795981,53287.2,61651.06,0],
  [1.284241,1.556081,-1.423313,1.010984,0.806686,59125.55,70646.09,0],
  [1.32019,1.511662,-1.463052,1.007358,0.837157,60683.93,70466.99,0],
  [1.383423,1.409861,-1.528041,0.9950433,0.842615,61787.2,66981.7,0],
  [1.444275,1.313644,-1.586243,1.003886,0.850349,70667.91,71126.86,0],
  [1.50769,1.212053,-1.642074,0.9936231,0.858237,67076.8,73550.91,0],
  [1.570129,1.107576,-1.688694,0.9900521,0.869467,73303.48,71496.7,0],
  [1.632812,1.000929,-1.728651,0.9945612,0.87735,76352.3,78089.42,0],
  [1.695862,0.8904428,-1.765779,1.007804,0.882662,84087.73,86924.82,0],
  [1.758484,0.7786905,-1.801535,1.013888,0.886842,90453.84,92332.79,0],
  [1.821106,0.6648374,-1.800518,0.9982508,0.943202,88509.85,90817.48,0],
  [1.886474,0.5494449,-1.760817,1.000983,0.95,94065.34,93971.81,0],
  [1.948669,0.4403997,-1.711488,0.9985986,0.95,92155.3,100279.8,0],
  [2.012024,0.3343432,-1.69083,1.039195,0.95,121369.2,103386.5,0],
  [2.074707,0.2267407,-1.722204,1.099283,0.95,136274.1,140691.2,0],
  [2.137268,0.1172128,-1.784121,1.104478,0.95,145276.9,143748.5,0],
  [2.198913,0.004434881,-1.851421,1.101543,0.95,143367.7,151855,0],
  [2.261841,-0.1140757,-1.926803,1.116547,0.95,158145.4,156987.7,0],
  [2.324035,-0.2373066,-2.015573,1.099336,0.95,162454,148949.3,0],
  [2.386841,-0.3659174,-2.094177,1.094092,0.95,155495.8,161067.3,0],
  [2.478088,-0.56447,-2.217952,1.081751,0.95,153166.1,168084.6,0],
  [2.510254,-0.633953,-2.158573,1.08722,0.95,150105,155750.4,1]
 ];
 it('coordinates pitch and pre-nose brake relief on the measured ZGSD wheel sequence',()=>{
  const {pilot,t}=nearContact(554,4006);
  pilot.manualHandover=true;
  pilot.inputs.pitch=.551158;
  let prev=-.062378,tapered=false,reserve=false;
  for(const [time,pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,simJoystickPitchRatio,wheelForce1,wheelForce2,wheelGround0] of derotationFrames){
   Object.assign(t,{onGround:1,wheelGround0,wheelGround1:wheelForce1>0?1:0,wheelGround2:1,
    pitchDegrees,pitchRateDegreesPerSecond,normalLoadG,simJoystickPitchRatio,wheelForce1,wheelForce2,
    regionRunwayFrictionCode:0,routeReverseDemand:0,groundSpeedKnots:160-2.7*time,grossWeightKg:76956});
   const before=pilot.inputs.pitch;
   pilot.update(t,time-prev);
   const support=pilot.progress?.rolloutControl?.derotation;
   if(time<.75||wheelGround0)expect(support).toBeUndefined();
   if(time>1.3&&time<1.7&&pilot.inputs.brakes<.03&&support?.brakeRelief)tapered=true;
   if(time>1.7&&pilot.inputs.pitch>.95&&support?.extra)reserve=true;
   expect(Math.abs(before-pilot.inputs.pitch)).toBeLessThanOrEqual(.9*(time-prev)+1e-8);
   expect(pilot.inputs.pitch).toBeLessThanOrEqual(1);
   expect(pilot.inputs.reverse).toBe(0);
   if(wheelGround0)expect(pilot.inputs.pitch).toBeLessThan(before);
   prev=time;
  }
  expect(tapered).toBe(true);expect(reserve).toBe(true);
 });
 it('checks the nose rate at the simulated crossing angle under actuator, damping and brake variations',()=>{
  // Interpolate measured forcing by pitch so that nose contact can move
  // in time. Integrate through every crossed knot within a sample hold.
  // The final airborne interval continues to accelerate nose-down with
  // no credit for strut reaction on the first nose-wheel sample.
  const rows=derotationFrames.slice(14),nose=rows[rows.length-1][1];
  for(const gain of [6,10,14])for(const lag of [0,1])for(const damping of [.4,.7,1.1])
  for(const brakeGain of [0,5,10])for(const step of [.04,.0625,.1]){
   const {pilot,t}=nearContact(620,4006);
   pilot.manualHandover=true;
   let [time,pitch,rate,,u]=rows[0],brake=.1;
   Object.assign(pilot,{touchdown:true,contactPitch:2.790125,contactCommand:.551158,
    contactElapsed:time-derotationFrames[2][0]-step,previousBilateralMain:true,bothMainContactSeen:true,
    mainStableSeconds:.6});
   Object.assign(pilot.inputs,{pitch:u,throttle:0,brakes:.1,spoiler:.12});
   Object.assign(pilot['coordinatedState'],{contact:.6,groundSeconds:time-step,brake:.1,spoiler:.12});
   for(let k=0;k<100&&pitch>nose;k++){
    const j=rows.findIndex(x=>x[1]<pitch),a=rows[j-1],b=rows[j];
    const f=(pitch-a[1])/(b[1]-a[1]);
    const interp=(i:number)=>a[i]+f*(b[i]-a[i]);
    Object.assign(t,{onGround:1,wheelGround1:1,wheelGround2:1,routeReverseDemand:0,
     pitchDegrees:pitch,pitchRateDegreesPerSecond:rate,normalLoadG:interp(3),simJoystickPitchRatio:u,
     wheelForce1:interp(5),wheelForce2:interp(6),regionRunwayFrictionCode:0,
     groundSpeedKnots:160-2.7*time,grossWeightKg:76956});
    pilot.update(t,step);
    const applied=lag?u:pilot.inputs.pitch;
    for(let left=step;left>1e-10&&pitch>nose;){
     const n=rows.findIndex(x=>x[1]<pitch),l=rows[n-1],r=rows[n];
     const w=(pitch-l[1])/(r[1]-l[1]);
     const baselineRate=l[2]+w*(r[2]-l[2]);
     const baselineInput=l[4]+w*(r[4]-l[4]);
     const response=gain*(applied-baselineInput)-damping*(rate-baselineRate)+brakeGain*(.1-brake);
     if(rate>=0)throw Error('Unexpected second rotation');
     const h=Math.min(left,.004,(pitch-r[1])/-rate);
     const delta=Math.min(-h*rate,pitch-r[1]);
     rate+=(n===rows.length-1?-1.4*h:-delta*(r[2]-l[2])/(r[1]-l[1]))+h*response;
     pitch=Math.max(r[1],pitch-delta);
     time+=h;left-=h;
     if(h<1e-10)pitch=r[1];
    }
    u=pilot.inputs.pitch;brake=pilot.inputs.brakes;
   }
   expect(pitch).toBeLessThanOrEqual(nose);
   expect(time).toBeGreaterThan(1);expect(time).toBeLessThan(3.5);
   expect(Math.abs(rate)).toBeLessThan(2);
  }
 });
 it('keeps a short unverified arrest separate from a sustained one without masking reserve loss',()=>{
  const {pilot,t}=nearContact(400);pilot.manualHandover=true;
  Object.assign(pilot,{flareElapsed:9,contactTrend:{sink:0,speed:80,observed:1,accel:0,speedRate:0}});
  Object.assign(t,{verticalSpeedFpm:0,regionRunwayFrictionCode:0});
  for(let i=0;i<5;i++){pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Flare');}
  pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Go-around');
  expect(pilot.progress?.recovery).toContain('Measured descent arrest');
 });
 it('rejects unverified control handback and reseeds direct feedback on a complete observation',()=>{
  for(const patch of [{routeChecks:17},{routeDirector:null},{simJoystickRollRatio:null},{throttleRatio:NaN},{rudderRatio:null},{}]){
   const {pilot,t}=nearContact();pilot.manualHandover=true;
   Object.assign(pilot,{managed:true,managedWasActive:true});
   Object.assign(t,{routeActive:1,routeChecks:9,routeDirector:0,simJoystickRollRatio:.01,rudderRatio:0},patch);
   if(Object.keys(patch).length)expect(()=>pilot.update(t,.05)).toThrow(/control readback/);
   else {pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Flare');expect(Number.isFinite(pilot.inputs.pitch)).toBe(true);}
  }
 });
 it('does not wait indefinitely for a verified climb after transient wheel support',()=>{
  const {pilot,t}=nearContact();pilot.manualHandover=true;pilot.goAround();pilot.update(t,.05);
  Object.assign(t,{onGround:1,aglFeet:1.6,wheelGround1:1,wheelGround2:1,verticalSpeedFpm:-100});
  pilot.update(t,.05);expect(pilot.progress?.landingDecision?.outcome).toBe('recovery-contact');
  Object.assign(t,{onGround:0,aglFeet:6,wheelGround1:0,wheelGround2:0,verticalSpeedFpm:0});
  expect(()=>{for(let i=0;i<85;i++)pilot.update(t,.05);}).toThrow(/liftoff verification timed out/);
  expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');
 });
 it('diagnoses an invalid recovery origin before navigation consumes it',()=>{
  const {pilot,t}=nearContact();
  Object.assign(pilot,{circuit:1,final:false,flare:false,attemptCount:1});
  expect(()=>pilot.update(t,.05)).toThrow(/recovery origin/);
 });
 it('does not advance two recovery legs in one accepted observation',()=>{
  const {pilot,t}=nearContact();pilot.manualHandover=true;
  expect(pilot.goAround()).toBe(true);
  pilot.update(t,.05);
  expect(pilot.recoveryCircuit).toBe(1);
  expect(pilot.reverseAttempt).toBe(0);
  Object.assign(t,{latitudeDegrees:-9000/111195,longitudeDegrees:66000/111195,aglFeet:1500,altitudeFeet:1500,routeReverseDemand:0,regionRunwayFrictionCode:0});
  pilot.update(t,.05);
  expect(pilot.recoveryCircuit).toBe(2);expect(pilot.progress?.stage).toBe('Crosswind');
 });
 it('does not rearm a native recovery epoch from missing, active or contradictory reverse telemetry',()=>{
  const {pilot,t}=nearContact();pilot.manualHandover=true;
  expect(pilot.goAround()).toBe(true);
  pilot.update(t,.05);
  expect(pilot.recoveryCircuit).toBe(1);
  expect(pilot.reverseAttempt).toBe(0);
  Object.assign(t,{latitudeDegrees:-9000/111195,longitudeDegrees:66000/111195,aglFeet:1500,altitudeFeet:1500,routeActive:1,routeReverseReady:1,routeReverseDemand:0,routeReverseAttempt:0,routeReverseHandle:0,routeReverseState:0,regionRunwayFrictionCode:0});
  for(const patch of [{routeReverseReady:null},{routeReverseReady:0},{routeReverseAttempt:1},{routeReverseState:5},{routeReverseHandle:null},{routeReverseLeft:.4},{routeReverseStowed:0},{routeReverseDemand:null},{wheelGround1:1}]){
   pilot.update({...t,...patch},.05);
   expect(pilot.recoveryCircuit).toBe(1);expect(pilot.reverseAttempt).toBe(0);
   expect(pilot.progress?.landingDecision?.reasons).toContain('Awaiting verified native reverse stow and epoch before recovery rearm');
  }
  pilot.update(t,0);
  expect(pilot.recoveryCircuit).toBe(1);expect(pilot.reverseAttempt).toBe(0);
  pilot.update(t,.05);
  expect(pilot.recoveryCircuit).toBe(2);expect(pilot.reverseAttempt).toBe(1);
 });
 it('does not turn a valid imminent touchdown into a go-around solely at 12 seconds',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);
  expect(pilot.progress?.stage).toBe('Flare');expect(pilot.progress?.landingDecision?.window).toBe('within-window');
  const internal=pilot as unknown as {flareResponse:{pitch:number};pitchDemand:{value:number};verticalDemand:{value:number}};
  expect(pilot.progress?.targetPitch).toBe(internal.flareResponse.pitch);
  expect(internal.pitchDemand.value).toBe(internal.flareResponse.pitch);
  expect(pilot.progress?.targetVerticalFpm).toBeCloseTo(internal.verticalDemand.value*60/.3048);
  const refState=pilot as unknown as {flareReference?:number};
  expect(refState.flareReference).toBeGreaterThan(0);const captured=refState.flareReference;
  expect(pilot.progress?.flareReferenceKt).toBe(captured);
  pilot.update({...t,grossWeightKg:77000},.05);expect(refState.flareReference).toBe(captured);expect(pilot.progress?.flareReferenceKt).toBe(captured);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});
  expect(()=>pilot.update(t,.05)).not.toThrow();expect(pilot.progress?.stage).toBe('Rollout');expect(pilot.finished).toBe(false);
 });
 it('keeps the measured late-flare boundary in landing, then accepts the observed unilateral-to-bilateral main contact',()=>{
  const {pilot,t}=nearContact(1045.6269);pilot.manualHandover=true;t.regionRunwayFrictionCode=0;
  Object.assign(pilot,{flareElapsed:13.58252,flareHeight:26.419,flareReference:158});
  Object.assign(t,{aglFeet:7.037687,verticalSpeedFpm:-294.4913,groundSpeedKnots:156.0959,indicatedAirspeedKnots:154.0068,pitchDegrees:4.806843,pitchRateDegreesPerSecond:-.4091744});
  pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Flare');
  Object.assign(t,{onGround:1,aglFeet:1.63,longitudeDegrees:(60000+1189.037)/111195,wheelGround1:1,wheelGround2:0});
  pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Rollout');expect(pilot.inputs.brakes).toBe(0);
  Object.assign(t,{wheelGround2:1});pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Rollout');expect(pilot.finished).toBe(false);
 });
 it('accepts only bounded asymmetric main contact in a commanded normal near-ground recovery',()=>{
  const {pilot,t}=nearContact();pilot.manualHandover=true;pilot.goAround();pilot.update(t,.05);
  Object.assign(t,{onGround:1,aglFeet:1.63,wheelGround1:1,wheelGround2:0});
  pilot.update(t,.05);expect(pilot.progress?.landingDecision?.outcome).toBe('recovery-contact');expect(pilot.inputs).toMatchObject({brakes:0,spoiler:0,gear:1});
  Object.assign(t,{wheelGround2:1});pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Go-around');expect(pilot.finished).toBe(false);
  Object.assign(t,{onGround:0,aglFeet:5,wheelGround1:0,wheelGround2:0,verticalSpeedFpm:100});pilot.update(t,.05);expect(pilot.progress?.landingDecision?.outcome).toBe('recovering');
  Object.assign(t,{onGround:1,aglFeet:1.6,wheelGround1:1,wheelGround2:1,verticalSpeedFpm:-100});pilot.update(t,.05);expect(pilot.progress?.landingDecision?.outcome).toBe('recovery-contact');
  Object.assign(t,{onGround:0,aglFeet:6,wheelGround1:0,wheelGround2:0,verticalSpeedFpm:200});
  pilot.update(t,0);
  for(let i=0;i<6;i++)pilot.update(t,.05);
  expect(pilot.progress?.landingDecision?.outcome).toBe('recovering');
  pilot.update(t,.05);expect(pilot.progress?.landingDecision?.outcome).toBe('recovery-airborne');
  const bad=nearContact();bad.pilot.manualHandover=true;bad.pilot.goAround();bad.pilot.update(bad.t,.05);
  Object.assign(bad.t,{onGround:1,aglFeet:1.63,wheelGround1:1,wheelGround2:0});
  for(let i=0;i<6;i++)bad.pilot.update(bad.t,.05);
  expect(()=>bad.pilot.update(bad.t,.05)).toThrow(/Unexpected ground contact/);expect(bad.pilot.latestLandingDecision?.reasons).toContain('Recovery main-wheel support not verified');
 });
 it('rejects contradictory main-wheel or late contact before declaring measured touchdown',()=>{
  for(const bad of ['none','nose','late','missing']){
   const {pilot,t}=nearContact();pilot.update(t,.05);
   Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});
   if(bad==='none')Object.assign(t,{wheelGround1:0,wheelGround2:0});
   if(bad==='nose')Object.assign(t,{wheelGround0:1});
   if(bad==='late')t.longitudeDegrees=(60000+1600)/111195;
   if(bad==='missing')Object.assign(t,{wheelGround2:null});
   expect(()=>pilot.update(t,.05)).toThrow('Measured simulator touchdown outside contact conditions');
   expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');expect(pilot.finished).toBe(false);
  }
 });
 it('LD-R36 rejects a changed independently verified wheel identity between native frames',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);
  Object.assign(t,{wheelX1:2.84988,wheelX2:-2.84988,wheelAttachX1:2.84988,wheelAttachX2:-2.84988});
  expect(()=>pilot.update(t,.05)).toThrow('Measured simulator wheel identity changed.');
  expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');expect(pilot.finished).toBe(false);
 });
 it('LD-R36 rejects missing wheel observations during a measured flare before touchdown',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);Object.assign(t,{wheelGround2:null});
  expect(()=>pilot.update(t,.05)).toThrow('Measured simulator touchdown outside contact conditions');
  expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');expect(pilot.finished).toBe(false);
 });
 it('maintains runway control through nose-only unloading and rejects main support loss',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});pilot.update(t,.05);pilot.update(t,.05);
  Object.assign(t,{wheelGround0:1});pilot.update(t,.05);
  Object.assign(t,{wheelGround0:0,groundSpeedKnots:145.9,pitchDegrees:-.39,pitchRateDegreesPerSecond:2});
  for(let i=0;i<18;i++){
   expect(()=>pilot.update(t,.05)).not.toThrow();expect(pilot.finished).toBe(false);expect(pilot.progress?.stage).toBe('Rollout');
   expect(pilot.inputs.throttle).toBe(0);
  }
  Object.assign(t,{wheelGround0:1});for(let i=0;i<10;i++)pilot.update(t,.05);
  expect(pilot.finished).toBe(false);
  for(const airborne of [false,true]){
   const {pilot:bad,t:q}=nearContact();bad.update(q,.05);
   Object.assign(q,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});bad.update(q,.05);bad.update(q,.05);
   Object.assign(q,{wheelGround0:1});bad.update(q,.05);
   Object.assign(q,{wheelGround0:0,wheelGround2:0});if(airborne)Object.assign(q,{onGround:0,wheelGround1:0});
   for(let i=0;i<6;i++){
    expect(()=>bad.update(q,.05)).not.toThrow();expect(bad.inputs.reverse??0).toBe(0);expect(bad.inputs.brakes).toBe(0);expect(bad.inputs.spoiler).toBe(0);expect(bad.finished).toBe(false);
   }
   expect(()=>bad.update(q,.05)).toThrow('Measured simulator settled wheel support lost.');expect(bad.finished).toBe(false);
  }
 });
 it('LD-R36/38 holds the derotation clock on a single main and rejects premature nose contact',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:0});
  pilot.update(t,.05);
  const state=pilot as unknown as {contactElapsed:number;bothMainContactSeen:boolean;noseContactLatched:boolean};
  expect(state.contactElapsed).toBe(0);expect(state.bothMainContactSeen).toBe(false);
  Object.assign(t,{wheelGround0:1,wheelGround2:1});
  expect(()=>pilot.update(t,.05)).toThrow(/nose contact outside contact conditions/);
  expect(pilot.finished).toBe(false);
 });
 it('LD-R36/40 permits asymmetric main contact, then bilateral support and continuous pitch request',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);const prior=pilot.inputs.pitch;
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:0});pilot.update(t,.05);
  expect(Math.abs(pilot.inputs.pitch-prior)).toBeLessThanOrEqual(.85*.05+1e-9);
  const state=pilot as unknown as {contactElapsed:number;bothMainContactSeen:boolean;noseContactLatched:boolean};
  Object.assign(t,{wheelGround2:1});pilot.update(t,.05);expect(state.contactElapsed).toBe(0);
  pilot.update(t,.05);expect(state.contactElapsed).toBeCloseTo(.05);
  Object.assign(t,{wheelGround0:1});pilot.update(t,.05);expect(state.noseContactLatched).toBe(true);
 });
 it('LD-R37 does not erase the measured bounce budget on a brief recontact',()=>{
  const {pilot,t}=nearContact();pilot.update(t,.05);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});pilot.update(t,.05);
  const state=pilot as unknown as {bounceTime:number;contactElapsed:number};
  pilot.update(t,.05);const contactTime=state.contactElapsed;expect(contactTime).toBeCloseTo(.05);
  Object.assign(t,{onGround:0,aglFeet:3,wheelGround1:0,wheelGround2:0,verticalSpeedFpm:0});
  pilot.update(t,.1);pilot.update(t,.1);expect(state.bounceTime).toBeCloseTo(.2);expect(state.contactElapsed).toBe(contactTime);
  expect(pilot.progress?.stage).toBe('Landing bounce');expect(pilot.inputs.brakes).toBe(0);expect(pilot.inputs.spoiler).toBe(0);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});pilot.update(t,.05);expect(state.bounceTime).toBeCloseTo(.2);expect(state.contactElapsed).toBe(contactTime);
  Object.assign(t,{onGround:0,aglFeet:3,wheelGround1:0,wheelGround2:0,verticalSpeedFpm:0});pilot.update(t,.1);
  expect(state.bounceTime).toBeCloseTo(.3);expect(pilot.finished).toBe(false);
 });
 it('retains stopping reserve and watchdog rejection for an excessive float',()=>{
  const {pilot,t}=nearContact(1450);
  Object.assign(t,{aglFeet:12,verticalSpeedFpm:-90});
  pilot.update(t,.05);expect(pilot.progress?.stage).toBe('Go-around');expect(pilot.progress?.landingDecision?.outcome).toBe('go-around');
  expect(pilot.progress?.recovery).toMatch(/Flare watchdog|Projected touchdown/);
 });
 it('handles immediate observed bilateral contact during a commanded go-around without declaring touchdown',()=>{
  const {pilot,t}=nearContact();expect(pilot.goAround()).toBe(true);pilot.update(t,.05);
  expect(pilot.progress?.stage).toBe('Go-around');expect(pilot.progress?.landingDecision?.reasons).toEqual(['Console request']);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});
  expect(()=>pilot.update(t,.05)).not.toThrow();
  expect(pilot.progress?.landingDecision?.outcome).toBe('recovery-contact');
  expect(pilot.progress?.stage).toBe('Go-around');expect(pilot.finished).toBe(false);
  expect(pilot.inputs).toMatchObject({brakes:0,spoiler:0,gear:1});expect(pilot.inputs.reverse??0).toBe(0);
  Object.assign(t,{onGround:0,aglFeet:5,wheelGround1:0,wheelGround2:0,verticalSpeedFpm:100});
  pilot.update(t,.05);expect(pilot.progress?.landingDecision?.outcome).toBe('recovery-airborne');
 });
 it('bounds persistent ground contact without a confirmed departure from the runway',()=>{
  const {pilot,t}=nearContact();pilot.goAround();pilot.update(t,.05);
  Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});
  expect(()=>{for(let i=0;i<60;i++)pilot.update(t,.05);}).toThrow(/Unexpected ground contact during go-around/);
  expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');expect(pilot.finished).toBe(false);
 });
 it('never disguises unverified or off-runway recovery contact as valid',()=>{
  for(const bad of ['one-wheel','outside','reverse','expired','nose']){
   const {pilot,t}=nearContact();pilot.goAround();pilot.update(t,.05);
   Object.assign(t,{onGround:1,aglFeet:2,wheelGround1:1,wheelGround2:1});
   if(bad==='one-wheel')Object.assign(t,{wheelGround2:0});
   if(bad==='outside')t.longitudeDegrees=(60000+3600)/111195;
   if(bad==='reverse')t.routeReverseLeft=.5;
   if(bad==='expired')Object.assign(pilot,{recoveryContactStart:-100});
   if(bad==='nose')Object.assign(t,{wheelGround0:1});
   expect(()=>pilot.update(t,.05)).toThrow(/Unexpected ground contact/);
   expect(pilot.latestLandingDecision?.outcome).toBe('rejected-contact');
  }
 });
});


import {reverseFrameIssue,feedbackIssue} from './feedback';
it('LD-R44/45 rejects independent source and ACK regressions during deterministic delayed and dropped-frame sequences',()=>{
 let seq=10,source=1000000,issued=1000,priorSeq=9,priorSource=950000;
 for(let i=0;i<6000;i++){
  seq+=1+i%3;source+=[25000,50000,100000,200000,400000][i%5];issued+=25;
  const t={...telemetry(),nativeSampleSequence:seq,nativeSampleTimeUs:source,nativePathIssuedMs:issued,routeActive:1,routeCapability:2,routeReverseAttempt:0,routeReverseDemand:.4};
  const sent=new Map([[issued,{}]]),ack={reverse:.4,attempt:0};
  expect(feedbackIssue(t,issued+100,100,sent,priorSeq)).toBe('');expect(reverseFrameIssue(t,priorSeq,priorSource,ack)).toBe('');
  expect(reverseFrameIssue({...t,nativeSampleTimeUs:priorSource},priorSeq,priorSource,ack)).toMatch(/clock discontinuity/);
  expect(reverseFrameIssue({...t,nativeSampleTimeUs:null},priorSeq,priorSource,ack)).toMatch(/identity unavailable/);
  expect(reverseFrameIssue(t,priorSeq,priorSource,{...ack,reverse:.1})).toMatch(/demand acknowledgement mismatch/);
  expect(feedbackIssue(t,issued+451,100,sent,priorSeq)).toMatch(/acknowledgement stale/);
  priorSeq=seq;priorSource=source;
 }
 const t={...telemetry(),nativeSampleSequence:seq+1,nativeSampleTimeUs:source+500000,routeReverseAttempt:0,routeReverseDemand:.4};
 expect(reverseFrameIssue(t,seq,source,{reverse:.4,attempt:0})).toMatch(/clock discontinuity/);
});


it('LD-R50 seeds arrival taxi with preceding commands and holds parking against drift',()=>{
 const leg={nodes:[station(runway,0),station(runway,80)],heading:90,gate:'Test',via:[]};
 const d=new SurfaceDriver(leg,false,{...initialInputs(),yaw:.4,pitch:.2,roll:-.2,brakes:.4});
 const actual={...path[0],...leg.nodes[0],ground:true,speedMps:3,heading:90};
 d.step(telemetry(),actual,.1);expect(Math.abs(d.input.yaw-.4)).toBeLessThanOrEqual(.07+1e-9);expect(d.input.pitch).toBeCloseTo(.15);expect(d.input.roll).toBeCloseTo(-.15);expect(d.input.throttle).toBe(0);
 const parked={...actual,...leg.nodes[1],speedMps:0};
 for(let i=0;i<28;i++)d.step({...telemetry(),routeChecks:13},parked,.1);
 expect(d.done).toBe(true);expect(d.input.throttle).toBe(0);expect(d.input.brakes).toBe(1);
 expect(()=>d.step(telemetry(),{...parked,speedMps:.4},.1)).toThrow(/moved after docking/);
});


it('LD-R48/50 holds native taxi power until actual wheel brakes and reverse are released',()=>{
 const leg={nodes:[station(runway,0),station(runway,100)],heading:90,gate:'Test',via:[]};
 const d=new SurfaceDriver(leg,false,{...initialInputs(),brakes:.2});
 const p={...path[0],...leg.nodes[0],ground:true,speedMps:0,heading:90};
 const t={...telemetry(),routeActive:1,routeReverseReady:1,routeReverseStowed:1,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,leftBrakeRatio:1,rightBrakeRatio:1,speedbrakeRatio:0};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:i<3?1:0,['wheelGround'+i]:i<3?1:0});
 for(let i=0;i<30;i++){d.step(t,p,.1);expect(d.input.throttle).toBe(0);}
 t.leftBrakeRatio=t.rightBrakeRatio=0;
 for(let i=0;i<30;i++)d.step(t,p,.1);
 expect(d.input.throttle).toBeGreaterThan(0);expect(d.input.brakes).toBe(0);
 t.speedbrakeRatio=1;d.step(t,p,.1);expect(d.input.throttle).toBe(0);
 t.speedbrakeRatio=0;t.routeChecks=13;d.step(t,p,.1);expect(d.input.throttle).toBe(0);
 t.routeChecks=9;t.routeReverseStowed=0;d.step(t,p,.1);expect(d.input.throttle).toBe(0);
 expect(()=>d.step({...t,wheelGround2:0},p,.1)).toThrow(/wheel support/);
});


it('LD-R46/50 continuously retracts the exit spoiler and does not request propulsion before its command is stowed',()=>{
 const s={decel:0,brake:0,throttle:0,spoiler:1};
 for(let i=0;i<12;i++){
  const old=s.spoiler,o=exitControl(s,3,150,900,.1,true);
  expect(old-o.spoiler).toBeLessThanOrEqual(.12+1e-9);
  if(o.spoiler>.05)expect(o.throttle).toBe(0);
 }
 expect(s.spoiler).toBe(0);expect(s.throttle).toBeGreaterThan(0);
});

import {pauseAndReleaseObserved,reverseStowObserved,handoverRetryAllowed,stopped as terminalStopped} from './evidence';
it('separates high-speed pause/release from a verified completed runway stop',()=>{
 const r={session:7,completed:false,flightQuality:{landingControlRevision:'flare-response-11'}} as import('@xplane/shared').FlightEvidence;
 const t={...telemetry(),routeActive:0,routeChecks:17,autopilotServosOn:0,autothrottleOn:0,onGround:1,groundSpeedKnots:145.1,routeReverseReady:1,routeReverseStowed:0,routeReverseHandle:0,routeReverseLeft:.809,routeReverseRight:.809};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.347472:i<3?.56388:0,['wheelX'+i]:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i<3?1:0});
 const sim={telemetryFresh:true,simPaused:true,livePlugin:{session:7,state:'stopped'},telemetry:t} as unknown as import('@xplane/shared').SimulatorStatus;
 expect(pauseAndReleaseObserved(r,sim)).toBe(true);expect(reverseStowObserved(sim)).toBe(false);expect(terminalStopped(r,sim)).toBe(false);
 r.completed=true;Object.assign(t,{routeReverseStowed:1,routeReverseLeft:0,routeReverseRight:0});
 expect(reverseStowObserved(sim)).toBe(true);expect(terminalStopped(r,sim)).toBe(false);
 t.groundSpeedKnots=0;expect(terminalStopped(r,sim)).toBe(true);
 Object.assign(t,{wheelGround0:0});expect(terminalStopped(r,sim)).toBe(false);
});

import {planRunwayExits,runwayExitClearance} from './surface';
it('plans a directed runway exit without any gate and requires whole-aircraft buffer',()=>{
 const r={name:'TEST 09',lat:0,lon:0,course:90,width:45,length:3335,elevation:0};
 const apt=['100 45 1 0 0 0 0 0 09 0 0 0 0 0 0 0 0 27 0 .03 0 0 0 0 0 0',
 '1201 0 .01 both A','1201 0 .02 both B','1201 .0005 .0102 both C','1201 .0015 .0104 both D',
 '1202 A B twoway runway 09','1202 A C oneway taxiway_d E1','1202 C D oneway taxiway_d E1'].join('\n');
 const p=planRunwayExits(apt,r);
 expect(p.exits).toHaveLength(1);expect(p.exits[0].nodes).toHaveLength(3);
 expect(runwayExitClearance(p.runways,p.exits[0].nodes[0])).toBeLessThan(0);
 expect(runwayExitClearance(p.runways,p.exits[0].nodes.at(-1)!)).toBeGreaterThan(0);
 expect(()=>planRunwayExits(apt.replace('A C oneway','C A oneway'),r)).toThrow(/No locally/);
});

it('only recognizes an unpaused same-session handover with independently measured clearance',()=>{
 const r={session:8,completed:true,surfaceMode:'runway-to-exit',runwayExit:{runways:[{name:'TEST 09',lat:0,lon:0,width:45,course:90,length:3335,elevation:0}],position:{lat:.002,lon:.01},handoverRequested:true}} as import('@xplane/shared').FlightEvidence;
 const t={...telemetry(),routeActive:0,routeChecks:21,routeFault:0,autopilotServosOn:0,autothrottleOn:0,onGround:1,groundSpeedKnots:0,latitudeDegrees:.002,longitudeDegrees:.01,routeReverseReady:1,routeReverseStowed:1,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.347472:i<3?.56388:0,['wheelX'+i]:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i<3?1:0});
 const sim={telemetryFresh:true,simPaused:false,livePlugin:{session:8,state:'stopped'},telemetry:t} as unknown as import('@xplane/shared').SimulatorStatus;
 expect(terminalStopped(r,sim)).toBe(true);expect(terminalStopped(r,{...sim,simPaused:true})).toBe(false);expect(terminalStopped(r,{...sim,telemetryFresh:false})).toBe(false);
 Object.assign(t,{latitudeDegrees:0});expect(terminalStopped(r,sim)).toBe(false);Object.assign(t,{latitudeDegrees:.002,routeChecks:17});expect(terminalStopped(r,sim)).toBe(false);
});

import {chooseRunwayExit,exitApproachTarget,newExitTravel,travelToExit} from './exit-guidance';
it('uses measured reachability to reconsider a nearer exit without oscillating near commitment',()=>{
 const r=plan.arrival,leg=(x:number)=>({gate:'E'+x,heading:0,nodes:[station(r,x),{lat:.002,lon:station(r,x).lon}],via:['E'+x]});
 const near=leg(2100),far=leg(3000),legs=[near,far],at=station(r,1000);
 const first=chooseRunwayExit(r,legs,at,72,null)!;
 expect(first.leg).toBe(far);expect(first.decel).toBeNull();
 const improved=chooseRunwayExit(r,legs,station(r,1250),55,3.4,far)!;
 expect(improved.leg).toBe(near);
 expect(chooseRunwayExit(r,legs,station(r,2040),4,null,near)?.leg).toBe(near);
 expect(chooseRunwayExit(r,legs,station(r,3050),4,null,far)).toBeUndefined();
 expect(exitApproachTarget(500,3)).toBe(11);
 expect(exitApproachTarget(10,3)).toBe(3);
});
it('runs a closed-loop distance-dependent ground approach and tapers to the turn speed',()=>{
 let gap=600,speed=4,peak=0,elapsed=0,brake=0,spoiler=1;
 const s=newExitTravel({...initialInputs(),brakes:0,spoiler:1});
 for(let i=0;i<2400&&gap>7;i++){
  const o=travelToExit(s,{speed,gap,turnSpeed:3.2,dt:.1,powerAllowed:brake<=.05&&spoiler<=.05,remaining:gap+600,emergency:false});
  expect(o.stop).toBe(false);expect(o.brake*o.throttle).toBe(0);
  if(spoiler>.05||brake>.05)expect(o.throttle).toBe(0);
  brake=o.brake;spoiler=o.spoiler;
  speed=Math.max(0,speed+.1*(5*o.throttle-4*brake-.08-.02*speed));
  gap-=speed*.1;peak=Math.max(peak,speed);elapsed+=.1;
 }
 expect(gap).toBeLessThanOrEqual(7);expect(peak).toBeGreaterThan(8);expect(speed).toBeLessThan(3.55);expect(elapsed).toBeLessThan(100);
 const stop=travelToExit(s,{speed,gap,turnSpeed:3.2,dt:.1,powerAllowed:true,remaining:10,emergency:true});
 expect(stop).toMatchObject({stop:true,brake:1,throttle:0});
});
it('keeps early landing commands intact before stable nose support, then reaches a clear taxiway and holds',()=>{
 const a=plan.arrival,entry=station(a,2100),bend={lat:.0008,lon:entry.lon+.0008},end={lat:.0021,lon:bend.lon};
 const leg={gate:'Exit E',heading:0,nodes:[entry,bend,end],via:['E']};
 const pilot=new RoutePilot(path,plan),e=new RouteExecution(pilot,[],{inbound:leg,alternatives:[leg]},false,null,undefined,true,{runways:[a],exits:[leg]});
 let speed=72,heading=90,lat=0,lon=station(a,1200).lon,stable=false,stage='Rollout',brake=0,power=0,spoiler=0,yawRate=0;
 const t={...telemetry(),routeFeatures:4,routeActive:1,routeReverseReady:1,routeReverseStowed:1,routeReverseState:0,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,routeControlMatched:32767,routeControlExpected:32767,leftBrakeRatio:0,rightBrakeRatio:0,speedbrakeRatio:0,throttleRatio:0};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i===0?0:i<3?1:0});
 const actual=()=>({...path[0],lat,lon,ground:true,speedMps:speed,heading,track:heading,pitch:0,roll:0});
 Object.assign(pilot,{update:()=>{
  const p=actual();Object.assign(pilot.inputs,{brakes:.10,spoiler:stable?0:.18,throttle:0,reverse:0});
  Object.assign(pilot,{progress:{stage:'Rollout',actual:p,distanceM:pilot.path.total,remainingM:0,lateralM:0,verticalM:0,targetKt:0,targetBank:0,targetPitch:0,elapsed:0,inputs:{...pilot.inputs},rolloutControl:{decelMps2:2.2,targetDecelMps2:2,stopMarginM:1000,reverse:0,brake:.1,spoiler:.18,stopped:false,noseStable:stable,urgent:false}}});
  return p;
 }});
 Object.assign(t,{latitudeDegrees:lat,longitudeDegrees:lon,groundSpeedKnots:speed*kt,indicatedAirspeedKnots:speed*kt,pitchRateDegreesPerSecond:-4});
 e.update(t,.1);expect(e.inputs.brakes).toBe(.1);expect(e.inputs.spoiler).toBe(.18);expect(e.finished).toBe(false);
 stable=true;speed=4;lon=station(a,1500).lon;Object.assign(t,{wheelGround0:1,pitchRateDegreesPerSecond:0});
 const phases=new Set<string>();
 for(let i=0;i<2600&&!e.finished;i++){
  Object.assign(t,{latitudeDegrees:lat,longitudeDegrees:lon,groundSpeedKnots:speed*kt,indicatedAirspeedKnots:speed*kt,headingDegrees:heading,groundTrackTrue:heading,yawRateDegreesPerSecond:yawRate,leftBrakeRatio:brake,rightBrakeRatio:brake,speedbrakeRatio:spoiler,throttleRatio:power,routeChecks:e.ops?.park?13:9});
  e.update(t,.1);stage=e.progress!.stage;phases.add(e.progress!.exitGuidance?.phase??stage);
  const u=e.inputs;expect(u.brakes*u.throttle).toBe(0);expect(u.reverse??0).toBe(0);
  power=u.throttle;brake=u.brakes;spoiler=u.spoiler;
  speed=Math.max(0,speed+.1*(5*power-4*brake-.08-.02*speed));
  yawRate+=.1/(.3+.1)*((speed>.2?u.yaw*20:0)-yawRate);heading=(heading+yawRate*.1+360)%360;
  lat+=speed*.1*Math.cos(heading*Math.PI/180)/111195;
  lon+=speed*.1*Math.sin(heading*Math.PI/180)/111195;
 }
 expect(e.finished).toBe(true);expect(stage).toBe('Runway vacated');for(const phase of ['approach','turn-in','surface','hold','vacated'])expect(phases.has(phase)).toBe(true);
 expect(runwayExitClearance([a],{lat,lon})).toBeGreaterThan(0);expect(speed).toBeLessThan(.35);
});

it('permits a bounded handover retry only while the same aircraft remains in the verified exit hold',()=>{
 const r={session:9,completed:false,surfaceMode:'runway-to-exit',runwayExit:{runways:[runway],position:{lat:.002,lon:.01},handoverRequested:true}} as import('@xplane/shared').FlightEvidence;
 const t={...telemetry(),routeActive:1,routeChecks:13,routeFault:0,groundSpeedKnots:0,latitudeDegrees:.002,longitudeDegrees:.01,routeReverseReady:1,routeReverseStowed:1,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,leftBrakeRatio:1,rightBrakeRatio:1,throttleRatio:0,speedbrakeRatio:0};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i<3?1:0});
 const sim={telemetryFresh:true,simPaused:false,livePlugin:{session:9,state:'tracking'},telemetry:t} as unknown as import('@xplane/shared').SimulatorStatus;
 expect(handoverRetryAllowed(r,sim)).toBe(true);expect(terminalStopped(r,sim)).toBe(false);
 for(const patch of [{groundSpeedKnots:1},{routeReverseDemand:.1},{leftBrakeRatio:0},{throttleRatio:.1},{routeChecks:9},{latitudeDegrees:0},{wheelGround0:0}])expect(handoverRetryAllowed(r,{...sim,telemetry:{...t,...patch}})).toBe(false);
 expect(handoverRetryAllowed(r,{...sim,simPaused:true})).toBe(false);expect(handoverRetryAllowed(r,{...sim,telemetryFresh:false})).toBe(false);
 Object.assign(sim.livePlugin!,{session:10});expect(handoverRetryAllowed(r,sim)).toBe(false);
});

import {manualHandoverReady} from './manual-handover';
it('requires measured low-speed runway handover, not automatic exit or a full stop',()=>{
 const a=plan.arrival,point=station(a,1900),pilot=new RoutePilot(path,plan),e=new RouteExecution(pilot,[],undefined,false,null,undefined,false,undefined,true);
 let speed=6.8,stable=true;
 const t={...telemetry(),latitudeDegrees:point.lat,longitudeDegrees:point.lon,groundSpeedKnots:speed*kt,routeActive:1,routeChecks:9,routeFault:0,routeReverseReady:1,routeReverseStowed:1,routeReverseState:0,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,leftBrakeRatio:0,rightBrakeRatio:0,speedbrakeRatio:0,throttleRatio:0};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i<3?1:0});
 Object.assign(pilot,{update:()=>{
  const p={...path[0],...point,ground:true,speedMps:speed,heading:90,track:90,pitch:0,roll:0};
  Object.assign(pilot.inputs,{brakes:.1,spoiler:0,throttle:0,reverse:0});
  Object.assign(pilot,{progress:{stage:'Rollout',actual:p,distanceM:pilot.path.total,remainingM:0,lateralM:0,verticalM:0,targetKt:0,targetBank:0,targetPitch:0,elapsed:0,inputs:{...pilot.inputs},rolloutControl:{decelMps2:1,targetDecelMps2:2,stopMarginM:1000,reverse:0,brake:.1,spoiler:0,stopped:false,noseStable:stable,urgent:false}}});
  return p;
 }});
 expect(e.surface).toBeUndefined();expect(pilot.manualHandover).toBe(true);
 for(const patch of [{groundSpeedKnots:20},{wheelGround0:0},{routeReverseStowed:0},{speedbrakeRatio:.5},{leftBrakeRatio:.5},{pitchRateDegreesPerSecond:3},{longitudeDegrees:station(a,a.length-10).lon},{routeChecks:13}])expect(manualHandoverReady(a,{...t,...patch})).toBe(false);
 stable=false;for(let i=0;i<8;i++)e.update(t,.1);expect(e.finished).toBe(false);
 stable=true;for(let i=0;i<4;i++)e.update(t,.1);expect(e.finished).toBe(false);
 t.leftBrakeRatio=.5;e.update(t,.1);expect(e.progress?.handoverDwellSeconds).toBe(0);t.leftBrakeRatio=0;
 for(let i=0;i<6;i++)e.update(t,.1);
 expect(e.finished).toBe(true);expect(e.progress?.stage).toBe('Rollout · pilot handover');expect(e.inputs.throttle).toBe(0);expect(e.inputs.reverse).toBe(0);expect(e.inputs.brakes).toBeLessThanOrEqual(.12);
 const r={session:9,completed:false,surfaceMode:'runway-to-pilot',manualHandover:{runway:a,position:point,handoverRequested:true}} as import('@xplane/shared').FlightEvidence;
 const sim={telemetryFresh:true,simPaused:false,livePlugin:{session:9,state:'tracking'},telemetry:t} as unknown as import('@xplane/shared').SimulatorStatus;
 expect(handoverRetryAllowed(r,sim)).toBe(true);expect(terminalStopped(r,sim)).toBe(false);
 Object.assign(sim.livePlugin!,{state:'stopped'});Object.assign(t,{routeActive:0,routeChecks:17});
 expect(terminalStopped(r,sim)).toBe(true);expect(terminalStopped(r,{...sim,simPaused:true})).toBe(false);expect(terminalStopped(r,{...sim,telemetry:{...t,groundSpeedKnots:20}})).toBe(false);
});

import {terminalMotionObserved} from './evidence';
it('distinguishes paused automatic interruption from actual stationary or moving aircraft',()=>{
 const r={session:9,completed:false,stopConfirmed:true} as import('@xplane/shared').FlightEvidence;
 const sim={telemetryFresh:true,simPaused:true,livePlugin:{session:9,state:'stopped'},telemetry:{onGround:1,groundSpeedKnots:157.2631}} as unknown as import('@xplane/shared').SimulatorStatus;
 expect(terminalMotionObserved(r,sim)).toEqual({state:'moving-on-ground',groundSpeedKt:157.2631,paused:true});
 expect(terminalMotionObserved(r,{...sim,telemetry:{...sim.telemetry,groundSpeedKnots:0}}).state).toBe('stationary-on-ground');
 expect(terminalMotionObserved(r,{...sim,telemetry:{...sim.telemetry,onGround:0,groundSpeedKnots:0}}).state).toBe('airborne');
 expect(terminalMotionObserved(r,{...sim,telemetryFresh:false})).toEqual({state:'unverified',groundSpeedKt:null,paused:null});
 expect(terminalMotionObserved(r,{...sim,telemetry:{...sim.telemetry,groundSpeedKnots:-1}}).state).toBe('unverified');
});

import {assessApproach,newApproachGuard} from './approach-guard';
import {discardReorderedFrame} from './feedback';
it('distinguishes temporary approach deviations from persistent, severe and late conditions',()=>{
 const t={hard:[],moderate:['Speed'],height:110,distance:1300,flaring:false,dt:.1};
 const s=newApproachGuard();
 for(let i=0;i<5;i++)expect(assessApproach(s,t).mode).toBe('correcting');
 for(let i=0;i<10;i++)assessApproach(s,{...t,moderate:[]});
 expect(s.seconds).toBe(0);
 for(let i=0;i<12;i++)expect(assessApproach(s,t).mode).toBe('correcting');
 expect(assessApproach(s,t).mode).toBe('go-around');
 for(const patch of [{hard:['Terrain']},{height:40},{distance:600},{flaring:true}])expect(assessApproach(newApproachGuard(),{...t,...patch}).mode).toBe('go-around');
 const alternate=newApproachGuard();
 for(let i=0;i<8;i++)assessApproach(alternate,t);
 assessApproach(alternate,{...t,moderate:[]});
 for(let i=0;i<6;i++)assessApproach(alternate,{...t,moderate:['Vertical path']});
 expect(assessApproach(alternate,t).mode).toBe('go-around');
 const duplicate=newApproachGuard();for(let i=0;i<100;i++)expect(assessApproach(duplicate,{...t,dt:0}).mode).toBe('correcting');
 expect(duplicate.seconds).toBe(0);
});
it('discards only bounded older simulator datagrams without forgiving identity or ownership failures',()=>{
 const t={...telemetry(),routeActive:1,routeCapability:2,routeFault:0,routeHold:0,routeChecks:9,routeDirector:0,autopilotServosOn:0,autothrottleOn:0,nativeSampleSequence:19,nativeSampleTimeUs:950000,nativePathIssuedMs:980};
 const x={now:1100,age:30,lastFeedback:1050,lastSequence:20,lastSource:1000000,lastApplied:1000,sent:new Map([[980,{}],[1000,{}]]),activeReverse:false};
 expect(discardReorderedFrame(t,x)).toBe(true);
 for(const patch of [{nativeSampleSequence:20},{nativeSampleTimeUs:1000001},{nativeSampleTimeUs:800000},{nativePathIssuedMs:981},{nativePathIssuedMs:1001},{routeFault:1},{routeChecks:17},{routeDirector:1},{routeHold:1}])expect(discardReorderedFrame({...t,...patch},x)).toBe(false);
 for(const patch of [{now:1230},{age:151},{activeReverse:true},{lastSource:null}])expect(discardReorderedFrame(t,{...x,...patch})).toBe(false);
});

import {deferContactDisagreement} from './feedback';
it('isolates contradictory contact bits only with verified near-ground geometry and inactive deceleration',()=>{
 const t={...telemetry(),onGround:0,aglFeet:2,pitchDegrees:4,rollDegrees:0,routeActive:1,routeCapability:2,routeFault:0,routeHold:0,routeChecks:9,routeDirector:0,autopilotServosOn:0,autothrottleOn:0,routeReverseStowed:1,routeReverseDemand:0,routeReverseLeft:0,routeReverseRight:0,routeReverseHandle:0,leftBrakeRatio:0,rightBrakeRatio:0,speedbrakeRatio:0};
 for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i===1?1:0});
 const x={stage:'Flare',now:1100,lastFeedback:1050,age:20,activeReverse:false,brakeRequest:0,spoilerRequest:0};
 expect(deferContactDisagreement(t,x)).toBe(true);
 for(const patch of [{onGround:1},{wheelGround1:0},{wheelGround2:null},{wheelGround0:1},{aglFeet:50},{routeChecks:17},{routeReverseStowed:0},{leftBrakeRatio:.5},{routeFault:1}])expect(deferContactDisagreement({...t,...patch},x)).toBe(false);
 for(const patch of [{stage:'Cruise'},{now:1230},{activeReverse:true},{brakeRequest:.5},{spoilerRequest:1}])expect(deferContactDisagreement(t,{...x,...patch})).toBe(false);
});

it('prices the remaining recovery fixes from the actual position on both sides of the arrival',()=>{
 for(const side of [-1,1]){
  const fixes=recoveryPath(plan.arrival,side);
  const near=recoveryDistance(plan.arrival,fixes,1);
  const far=recoveryDistance(station(plan.arrival,-18000),fixes,1);
  expect(far-near).toBeCloseTo(18000,2);
  expect(recoveryDistance(fixes[4],fixes,5)).toBe(11850);
  expect(recoveryDistance(fixes[1],fixes,3)).toBeLessThan(near);
  const fuel=recoveryFuel(10000,2,near).requiredKg!;
  expect(recoveryFuel(fuel,2,far).status).toBe('low');
  expect(()=>recoveryDistance(plan.arrival,fixes,6)).toThrow();
 }
});

it('permits repeated normal simulator recovery attempts with a bounded measured fuel budget',()=>{
 const pilot=new RoutePilot(path,plan);pilot.manualHandover=true;
 const q=pilot as unknown as {retry:(reason:string,p:LivePoint)=>void;circuit:number;circuitTime:number;final:boolean;airborne:boolean;touchdown:boolean;attemptCount:number;retryFuelKg:number|null;retryFlowKgS:number|null;reverseEpoch:number};
 Object.assign(q,{airborne:true,final:true,retryFuelKg:8000,retryFlowKgS:2});
 const p={...path[100],ground:false};
 for(let i=1;i<=4;i++){q.final=true;q.circuit=i===1?0:6;q.circuitTime=800;expect(pilot.goAround()).toBe(true);q.retry('test',p);expect(pilot.recoveryAttempts).toBe(i);expect(q.circuit).toBe(1);expect(q.circuitTime).toBe(0);}
 q.circuit=6;q.final=true;expect(()=>q.retry('test',p)).toThrow(/attempt budget exhausted/);
 const low=new RoutePilot(path,plan);low.manualHandover=true;
 const a=low as unknown as typeof q;Object.assign(a,{airborne:true,final:true,circuit:6,attemptCount:1,retryFuelKg:1000,retryFlowKgS:2});
 expect(()=>a.retry('test',p)).toThrow(/fuel insufficient/);
 for(const [fuel,flow] of [[NaN,2],[Infinity,2],[8000,NaN],[8000,-1],[8000,Infinity]]){
  Object.assign(a,{retryFuelKg:fuel,retryFlowKgS:flow});expect(()=>a.retry('test',p)).toThrow(/fuel insufficient/);
 }
});

import {HgtTerrain} from './terrain-corridor';
const flatTerrain=()=>new HgtTerrain(async()=>Buffer.alloc(1201*1201*2));
import {normalRecoveryChoice,NormalRecoveryMonitor} from './recovery';
it('filters normal recovery candidates using measured fuel and wind and prior runway visits',()=>{
 const a={...plan.arrival,name:'BBBB 09'},b={...a,name:'BBBB 27',course:270,lon:a.lon+.02},c={...a,name:'CCCC 09',lon:a.lon+.3};
 const p={actual:{...path[100],mslM:1000,ground:false,speedMps:95,track:90},elapsed:100,aircraftHealth:{performance:{massSource:'measured',massKg:65000,fuelKg:9000,fuelFlowKgS:2}}} as unknown as import('@xplane/shared').RouteProgress;
 const t={...telemetry(),windSpeedKnots:0,windFromTrueDegrees:90,grossWeightKg:65000,indicatedAirspeedKnots:180,trueAirspeedKnots:185};
 for(const patch of [{trueAirspeedKnots:null},{trueAirspeedKnots:0},{indicatedAirspeedKnots:0},{trueAirspeedKnots:NaN}]){
  expect(normalRecoveryChoice({...t,...patch},p,plan.departure,a,[b,c],new Set(),c.name)).toEqual([]);
 }
 const ranked=normalRecoveryChoice(t,p,plan.departure,a,[a,b,c],new Set([a.name]),c.name);
 expect(ranked.length).toBeGreaterThan(0);expect(ranked.every(x=>x.runway.name!==a.name)).toBe(true);
 expect(normalRecoveryChoice(t,{...p,actual:{...p.actual,lat:NaN}},plan.departure,a,[b],new Set(),undefined)).toEqual([]);
 expect(normalRecoveryChoice(t,p,plan.departure,a,[{...b,course:NaN}],new Set(),undefined)).toEqual([]);
 expect(normalRecoveryChoice(t,p,plan.departure,a,[b,{...b,lon:b.lon+.01}],new Set(),undefined)).toEqual([]);
 expect(normalRecoveryChoice(t,p,plan.departure,a,[b,b],new Set(),undefined).length).toBeLessThanOrEqual(1);
 expect(normalRecoveryChoice(t,p,plan.departure,a,[a,b,c],new Set([a.name,b.name,c.name]),undefined)).toEqual([]);
 expect(normalRecoveryChoice({...t,windSpeedKnots:null},p,plan.departure,a,[b],new Set(),undefined)).toEqual([]);
 expect(normalRecoveryChoice(t,{...p,aircraftHealth:{...p.aircraftHealth!,performance:{...p.aircraftHealth!.performance,fuelKg:50}}},plan.departure,a,[b],new Set(),undefined)).toEqual([]);
});

import {normalLightMask} from './execution';
it('schedules the five exterior lighting channels across preparation, takeoff, climb, approach, rollout and handover',()=>{
 expect(normalLightMask('Preparing',true,0,0)).toBe(19);
 expect(normalLightMask('Takeoff roll',true,0,70)).toBe(15);
 expect(normalLightMask('Climb',false,12000,250)).toBe(7);
 expect(normalLightMask('Final approach',false,1000,150)).toBe(15);
 expect(normalLightMask('Go-around',false,50,150)).toBe(15);
 expect(normalLightMask('Rollout',true,0,100)).toBe(15);
 expect(normalLightMask('Rollout · pilot handover',true,0,12)).toBe(23);
});

it('does not let alternating valid and moderate approach observations erase risk or duplicate time create exposure',()=>{
 const state=newApproachGuard(),t={hard:[],moderate:['Speed'],height:110,distance:1300,flaring:false,dt:.1};
 let result=assessApproach(state,{...t,moderate:[]});
 for(let i=0;i<60;i++){
  result=assessApproach(state,i%2===0?t:{...t,moderate:[]});
  if(result.mode==='go-around')break;
 }
 expect(result.mode).toBe('go-around');
 const s=newApproachGuard();assessApproach(s,{...t,moderate:[]});
 for(let i=0;i<20;i++)assessApproach(s,{...t,dt:0});
 expect(s.seconds).toBe(0);expect(s.previous).toBe(false);
 expect(assessApproach(s,{...t,hard:['Gear'],dt:0}).mode).toBe('go-around');
});

it('reassesses missing recovery candidate data only in bounded active crosswind and publishes one decision per attempt',async()=>{
 const a={...plan.arrival,name:'BBBB 09'},b={...a,name:'BBBB 27',course:270,lon:a.lon+.02};
 const redirect=(_runway:typeof a,_points:LivePoint[])=>{redirects++;};let redirects=0;
 const flight={recoveryAttempts:2,recoveryCircuit:2,reverseAttempt:2,managed:false,plan:{...plan,arrival:a},redirectAfterRecovery:redirect} as unknown as RoutePilot;
 const p={actual:{...path[100],mslM:1000,ground:false,speedMps:95,track:90},propulsion:'Normal',remainingM:67000,elapsed:100,aircraftHealth:{flags:[],performance:{massSource:'measured',massKg:65000,fuelKg:9000,fuelFlowKgS:2}}} as unknown as import('@xplane/shared').RouteProgress;
 const t={...telemetry(),onGround:0,windSpeedKnots:0,windFromTrueDegrees:90,grossWeightKg:65000,indicatedAirspeedKnots:180,trueAirspeedKnots:185,autopilotServosOn:0,autothrottleOn:0,routeDirector:0,routeActive:1,routeCapability:1,routeHold:0,routeFault:0,routeControlFault:0,routeChecks:9,routeClearance:50,aglFeet:2000,routeReverseReady:1,routeReverseState:0,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,routeReverseAttempt:2,routeReverseStowed:1};
 const monitor=new NormalRecoveryMonitor([b],undefined,flatTerrain);
 for(const patch of [{routeReverseReady:null},{routeReverseAttempt:1},{routeReverseLeft:null},{routeReverseLeft:.9},{routeHold:1},{routeChecks:1},{routeFault:1},{routeDirector:4}]){
  expect(monitor.update({...t,...patch},p,flight)).toBeUndefined();
 }
 expect(monitor.decisions).toHaveLength(0);
 expect(monitor.update({...t,windSpeedKnots:null},p,flight)).toBeUndefined();
 expect(monitor.decisions).toHaveLength(1);expect(monitor.decisions[0].action).toBe('Retry');
 expect(monitor.update(t,{...p,elapsed:101},flight)).toBeUndefined();
 expect(monitor.update(t,{...p,elapsed:105},flight)).toBeUndefined();
 expect(monitor.decisions[0].reason).toMatch(/Screening/);
 await monitor.waitForScreening();
 expect(monitor.update(t,{...p,elapsed:105.1},flight)?.name).toBe(b.name);
 expect(monitor.decisions[0].terrain?.segments).toBeGreaterThan(5);
 expect(monitor.decisions).toHaveLength(1);expect(monitor.decisions[0].action).toBe('Runway change');
 expect(monitor.update(t,{...p,elapsed:110},flight)).toBeUndefined();expect(redirects).toBe(1);
});

it('considers an untried runway after the first modeled runway incompatibility but never from an unobserved wind',async()=>{
 const a={...plan.arrival,name:'BBBB 09'},b={...a,name:'BBBB 27',course:270,lon:a.lon+.02};
 const flight={recoveryAttempts:1,recoveryCircuit:2,reverseAttempt:1,managed:false,plan:{...plan,arrival:a},redirectAfterRecovery:()=>{}} as unknown as RoutePilot;
 const p={actual:{...path[100],mslM:1000,ground:false,speedMps:95,track:90},propulsion:'Normal',remainingM:67000,elapsed:100,recovery:'Landing runway budget infeasible at modeled threshold',aircraftHealth:{flags:[],performance:{massSource:'measured',massKg:65000,fuelKg:9000,fuelFlowKgS:2}}} as unknown as import('@xplane/shared').RouteProgress;
 const t={...telemetry(),onGround:0,windSpeedKnots:0,windFromTrueDegrees:90,grossWeightKg:65000,indicatedAirspeedKnots:180,trueAirspeedKnots:185,autopilotServosOn:0,autothrottleOn:0,routeDirector:0,routeActive:1,routeCapability:1,routeHold:0,routeFault:0,routeControlFault:0,routeChecks:9,routeClearance:50,aglFeet:2000,routeReverseReady:1,routeReverseState:0,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,routeReverseAttempt:1,routeReverseStowed:1};
 const missing=new NormalRecoveryMonitor([b]);
 expect(missing.update(t,p,flight)).toBeUndefined();
 expect(missing.decisions[0].reason).toMatch(/HGT terrain unavailable/);
 const conflict=new NormalRecoveryMonitor([b],undefined,()=>new HgtTerrain(async()=>Buffer.alloc(1201*1201*2,8)));
 conflict.update(t,p,flight);await conflict.waitForScreening();
 expect(conflict.update(t,{...p,elapsed:100.1},flight)).toBeUndefined();
 expect(conflict.decisions[0].reason).toMatch(/corridor conflict/);
 for(const patch of [{routeHold:1},{windSpeedKnots:40},{routeDirector:1},{routeReverseState:3}]){
  const lost=new NormalRecoveryMonitor([b],undefined,flatTerrain);
  lost.update(t,p,flight);await lost.waitForScreening();
  expect(lost.update({...t,...patch},{...p,elapsed:100.1},flight)).toBeUndefined();
  expect(lost.decisions[0].action).toBe('Retry');
 }
 const monitor=new NormalRecoveryMonitor([b],undefined,flatTerrain);
 expect(monitor.update({...t,windSpeedKnots:null},p,flight)).toBeUndefined();
 expect(monitor.update(t,{...p,elapsed:105},flight)).toBeUndefined();
 expect(monitor.decisions[0].reason).toMatch(/Screening/);
 await monitor.waitForScreening();
 expect(monitor.update(t,{...p,elapsed:105.1},flight)?.name).toBe(b.name);
 expect(monitor.decisions[0].terrain?.segments).toBeGreaterThan(5);
});

import {recoveryFuel} from './landing-planning';
import {RecoveryFms} from './recovery-fms';
it('reserves fuel for the complete remaining path and rejects zero flow',()=>{
 expect(recoveryFuel(4800,2,80000).status).toBe('low');
 expect(recoveryFuel(6000,2,80000).status).toBe('sufficient');
 expect(recoveryFuel(6000,2,150000).status).toBe('low');
 for(const flow of [null,0,-1,NaN,Infinity])expect(recoveryFuel(8000,flow,65000).status).toBe('unknown');
});
it('requires distinct transfer evidence for an equal-count replacement and keeps AP out',()=>{
 const fixes=[0,1,2].map(i=>({lat:i,lon:i+10,altitude:1000,distance:1000*i}));
 const ops:import('@xplane/shared').RouteOperations={count:3,index:0,engage:false,knots:200,selected:1000,tow:0,moment:0,park:false,ground:false};
 const t={...telemetry(),onGround:0,routeActive:1,routeDirector:0,autopilotServosOn:0,autothrottleOn:0,routeChecks:11,routeReverseAttempt:2,routeFmsEpoch:0,routeFmsStaging:0,routeFmsReceived:0,routeLoaded:3,routeLeg:2,
  routeHold:0,routeFault:0,routeControlFault:0,routeClearance:60,aglFeet:2300,routeCapability:1,routeReverseReady:1,routeReverseState:0,
  routeReverseDemand:0,routeReverseStowed:1,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0};
 const x=new RecoveryFms(2,0,100,3,3);
 expect(x.step(t,100,ops,fixes)).toBe(false);
 const command={start:runway,inputs:{...initialInputs(),reverseAttempt:2},initialize:false,ops};
 expect(encodeRoute('secret',1,2,command).toString()).toMatch(/RAT\|2\|RFM\|2$/);
 expect(()=>encodeRoute('secret',1,2,{...command,ops:{...ops,engage:true}})).toThrow();
 for(const patch of [{routeFmsEpoch:2},{routeFmsReceived:2,routeFmsStaging:2},{routeFmsStaging:1},{routeDirector:2},{routeChecks:9},{routeReverseAttempt:1},{onGround:1}])
  expect(()=>x.step({...t,...patch},101,ops,fixes)).toThrow();
 for(const patch of [{routeChecks:11.5},{routeHold:1},{routeControlFault:7},{routeFault:1},{routeReverseRight:.6},{routeReverseStowed:0},
   {routeReverseState:1},{routeReverseReady:0},{routeClearance:NaN},{routeClearance:10},{aglFeet:1100},{autothrottleOn:1},{autopilotServosOn:1}]){
  expect(()=>x.step({...t,...patch},101,ops,fixes)).toThrow(/authority lost/);
 }
 for(const n of [1,1,2]){
  expect(x.step({...t,routeFmsReceived:n,routeFmsStaging:2},101+n,ops,fixes)).toBe(false);
  expect(ops.fix).toBe(fixes[n]);
 }
 expect(()=>x.step({...t,routeFmsEpoch:2},102,ops,fixes)).toThrow(/timed out/);
 expect(()=>x.step({...t,routeFmsEpoch:2,routeHold:1},104,ops,fixes)).toThrow(/authority lost/);
 expect(()=>x.step(t,104,ops,fixes)).toThrow();
 expect(()=>x.step({...t,routeFmsEpoch:2,routeLeg:1},104,ops,fixes)).toThrow();
 expect(()=>x.step(t,121,ops,fixes)).toThrow(/timed out/);
 expect(x.step({...t,routeFmsEpoch:2},105,ops,fixes)).toBe(true);
 expect(ops.replan).toBeUndefined();
});

it('rebuilds the recovery FMS after verified AP release without letting the old leg sequencer take back the transfer',async()=>{
 const a={...plan.arrival,name:'BBBB 09'},b={...a,name:'BBBB 27',course:270,lon:a.lon+.02};
 const flight=new RoutePilot(path,{...plan,arrival:a},true,true);
 const fixes=buildFms(flight.path);
 const exec=new RouteExecution(flight,fixes,undefined,true,null,undefined,false,undefined,true);
 const t={...telemetry(),routeFeatures:7,routeLoaded:fixes.length,routeChecks:11,routeDirector:0,routeActive:1,routeCapability:1,
  routeHold:0,routeFault:0,routeControlFault:0,routeClearance:70,routeReverseReady:1,routeReverseState:0,routeReverseDemand:0,
  routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,routeReverseAttempt:2,routeReverseStowed:1,
  routeFmsEpoch:0,routeFmsStaging:0,routeFmsReceived:0,routeLeg:2,throttleRatio:.4,simJoystickPitchRatio:.2,simJoystickRollRatio:0,rudderRatio:0,
  windSpeedKnots:0,windFromTrueDegrees:90,grossWeightKg:65000,indicatedAirspeedKnots:185,trueAirspeedKnots:185};
 Object.assign(t,{onGround:0,groundSpeedKnots:185,latitudeDegrees:-1000/111195,longitudeDegrees:66000/111195,aglFeet:2400,altitudeFeet:2400});
 Object.assign(flight,{airborne:true,rolling:true,circuit:2,attemptCount:2,side:1,reverseEpoch:2,managedWasActive:true});
 exec.update(t,.1);expect(flight.recoveryDirect).toBe(false);
 for(let i=0;i<7;i++)exec.update(t,.1);
 expect(flight.recoveryDirect).toBe(true);
 const monitor=new NormalRecoveryMonitor([b],undefined,flatTerrain,true);
 const p={...exec.progress!,propulsion:'Normal' as const,aircraftHealth:{...exec.progress!.aircraftHealth!,flags:[],performance:{...exec.progress!.aircraftHealth!.performance,massSource:'measured' as const,massKg:65000,fuelKg:9000,fuelFlowKgS:2}}};
 expect(monitor.update(t,{...p,apRequested:true},flight)).toBeUndefined();expect(monitor.decisions).toHaveLength(0);
 expect(monitor.update(t,p,flight)).toBeUndefined();await monitor.waitForScreening();
 expect(monitor.update(t,{...p,elapsed:p.elapsed+.05},flight)?.name).toBe(b.name);
 exec.recoveryRouteChanged(t);
 expect(exec.ops).toMatchObject({replan:2,index:0,engage:false});
 const count=exec.ops!.count;
 for(let i=1;i<count;i++){
  exec.update({...t,routeFmsStaging:2,routeFmsReceived:i},.05);
  expect(exec.ops).toMatchObject({replan:2,index:i,engage:false});
  expect(exec.progress?.fmsOriginalOnly).toBe(true);
 }
 exec.update({...t,routeFmsEpoch:2,routeLoaded:count},.05);
 expect(exec.ops?.replan).toBeUndefined();expect(exec.fmsPending).toBe(false);
 expect(exec.fmsTransfers[0].confirmed).toBeGreaterThan(exec.fmsTransfers[0].started);
 expect(exec.progress?.fmsOriginalOnly).toBe(false);
 expect(()=>exec.update({...t,routeDirector:2,routeChecks:19},.05)).toThrow(/Unexpected autopilot/);
});

it('rebases a clean airborne controller on the current observation and resumes with only measured time',()=>{
 const pilot=new RoutePilot(path,plan,true,true);
 Object.assign(pilot,{airborne:true,rolling:true,manualHandover:true});
 pilot.path.distance=30000;
 const t={...telemetry(),routeSimTimeSec:1285.714478,routeActive:1,routeDirector:0,routeHold:0,routeControlFault:0,
   longitudeDegrees:30000/111195,onGround:0,groundSpeedKnots:250,indicatedAirspeedKnots:230,trueAirspeedKnots:250,
   pilotIasKt:230,copilotIasKt:230,standbyIasKt:230,aglFeet:6550,altitudeFeet:6550,grossWeightKg:65000,normalLoadG:1,
   throttleRatio:.5,rudderRatio:0,simJoystickPitchRatio:0,simJoystickRollRatio:0,windSpeedKnots:0,windFromTrueDegrees:90,
   flapDeployRatio:0,gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0};
 pilot.update(t,.05);
 const before=pilot.progress!.elapsed;
 t.routeSimTimeSec=1286.217041;
 t.longitudeDegrees+=65/111195;
 pilot.rebaseShortFeedbackGap(t);
 pilot.update(t,0);
 expect(pilot.progress!.elapsed).toBe(before);
 expect(pilot.progress!.actual.lon).toBeCloseTo(t.longitudeDegrees,8);
 t.routeSimTimeSec+=.050232;
 pilot.update(t,.050232);
 expect(pilot.progress!.elapsed).toBeCloseTo(before+.050232,6);
 expect(pilot.faultController.latest.mode).toBe('normal');
 expect([pilot.inputs.pitch,pilot.inputs.throttle,pilot.inputs.roll].every(Number.isFinite)).toBe(true);
 expect(()=>pilot.rebaseShortFeedbackGap({...t,grossWeightKg:null})).toThrow(/consistent measured/);
});
