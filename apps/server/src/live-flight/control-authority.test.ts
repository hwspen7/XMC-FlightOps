import {describe,it,expect} from 'vitest';
import {AuthorityIdentifier} from './control-authority';
import {emptyTelemetry} from '../xplane/telemetry';
import {parseNativeTelemetry} from '../native/native-protocol';
const t={...emptyTelemetry(),routeActive:1,routeChecks:9,routeDirector:0,autopilotServosOn:0,autothrottleOn:0,onGround:0,aglFeet:5000,indicatedAirspeedKnots:220,grossWeightKg:65000,elevatorTrimRatio:0,flapDeployRatio:0,gearDeploy0Ratio:0,gearDeploy1Ratio:0,gearDeploy2Ratio:0,incidentApplied:0};
function plant(id:AuthorityIdentifier,ratio=1,quiet=false){
 let clock=0,angle=[0,0,0],rate=[0,0,0],previous=[0,0,0];
 return (seconds:number,scale=ratio,incident=0,extra:Record<string,unknown>={})=>{
  let r;
  for(let i=0;i<seconds*10;i++){
   const u=[0,1,2].map(k=>quiet?0:.25*Math.sin(clock*(1.1+k*.31))+.12*Math.sin(clock*(2.7+k*.21)));
   r=id.observe({...t,routeSimTimeSec:clock,incidentApplied:incident,simJoystickPitchRatio:u[0],simJoystickRollRatio:u[1],rudderRatio:u[2],pitchRateDegreesPerSecond:rate[0],rollRateDegreesPerSecond:rate[1],yawRateDegreesPerSecond:rate[2],pitchDegrees:angle[0],rollDegrees:angle[1],sideslipDegrees:angle[2],elevatorLeftDeg:u[0]*20*scale,elevatorRightDeg:u[0]*-20*scale,aileronLeftDeg:u[1]*18*scale,aileronRightDeg:u[1]*-18*scale,rudderDeflectionDeg:u[2]*22*scale,...extra},true);
   for(let k=0;k<3;k++){const a=16*scale*(u[k]+previous[k])/2-1.3*rate[k]-.7*angle[k];rate[k]+=.1*a;angle[k]+=.1*rate[k];}previous=u;clock+=.1;
  }
  return r!;
 };
}
describe('FTC-02 observed residual simulator control authority',()=>{
 it('does not infer authority from a quiet aircraft or a selector readback',()=>{const a=new AuthorityIdentifier();expect(plant(a,1,true)(90).axes.pitch.status).toBe('unknown');});
 it('learns a normal surface and angular response, then identifies sustained partial loss and preserves it on missing telemetry',()=>{
  const a=new AuthorityIdentifier(),fly=plant(a);expect(fly(80).axes.pitch.status).toBe('nominal');const r=fly(90,.35,1);expect(r.axes.pitch.status).toBe('reduced');expect(r.axes.pitch.ratio).toBeLessThan(.65);
  expect(a.observe({...t,onGround:null},true).axes.pitch).toMatchObject({status:'reduced',confidence:'unverified'});
 });
 it('never establishes a nominal baseline during an active failure',()=>{const a=new AuthorityIdentifier();expect(plant(a)(90,.5,1).axes.pitch.status).toBe('unknown');});
 it('rejects missing measured surfaces and AP-owned data; wire fields preserve sign',()=>{const a=new AuthorityIdentifier();expect(a.observe({...t,routeDirector:2},true).axes.roll.status).toBe('unknown');const x=parseNativeTelemetry(Buffer.from('XMT1|Token123|armed=0|elevatorLeftDeg=-12|rudderDeflectionDeg=3'),'Token123');expect(x?.values).toMatchObject({elevatorLeftDeg:-12,rudderDeflectionDeg:3});});
});

it('identifies an excited complete loss, retains it across regime changes, and never declares nominal from missing data',()=>{
 const id=new AuthorityIdentifier(),fly=plant(id);expect(fly(80).axes.pitch.status).toBe('nominal');
 const q=fly(100,0,1);expect(q.axes.pitch.status).toBe('lost');
 expect(id.observe({...t,indicatedAirspeedKnots:260},true).axes.pitch.status).toBe('lost');
});

it('reports real local sample coverage but never promotes a low-excitation cruise to observed authority',()=>{
 const id=new AuthorityIdentifier(),q=plant(id,1,true)(90);
 expect(q.axes.pitch).toMatchObject({status:'unknown',confidence:'unverified',reason:'Insufficient independent input excitation'});
 expect(q.axes.pitch.samples).toBeGreaterThanOrEqual(180);
 expect(q.axes.pitch.ratio).toBeNull();
});

it('keeps valid roll and yaw observations when pitch surface is missing or trim is active',()=>{
 for(const extra of [{elevatorLeftDeg:null},{routeTrimState:2}]){
  const q=plant(new AuthorityIdentifier())(100,1,0,extra);
  expect(q.axes.pitch.status).toBe('unknown');
  expect(q.axes.roll.status).toBe('nominal');
  expect(q.axes.yaw.status).toBe('nominal');
 }
});

it('does not discard independent roll/yaw fits because pitch trim moves between samples',()=>{
 const a=new AuthorityIdentifier();
 let q;
 for(let i=0;i<1500;i++){
  const clock=i*.1,u=.25*Math.sin(clock*1.2)+.1*Math.sin(clock*2.7);
  // Isolate the clock/trim acquisition path; the other measurements
  // are deliberately insufficient for a qualified response fit.
  q=a.observe({...t,routeSimTimeSec:clock,elevatorTrimRatio:i%2?.05:0,simJoystickRollRatio:u,rudderRatio:u,rollRateDegreesPerSecond:0,yawRateDegreesPerSecond:0,rollDegrees:0,sideslipDegrees:0,aileronLeftDeg:u*18,aileronRightDeg:-u*18,rudderDeflectionDeg:u*22},true);
 }
 expect(q!.acceptedSamples).toBeGreaterThan(1400);
 expect(q!.axes.roll.samples).toBeGreaterThanOrEqual(180);
 expect(q!.axes.roll.status).toBe('unknown');
});
it('accumulates high-rate snapshots to a usable interval instead of reporting clock gaps',()=>{
 const a=new AuthorityIdentifier();let q;
 for(let i=0;i<1000;i++)q=a.observe({...t,routeSimTimeSec:i*.01,simJoystickRollRatio:0,rollRateDegreesPerSecond:0,rollDegrees:0,aileronLeftDeg:0,aileronRightDeg:0},true);
 expect(q!.gaps).toBe(0);expect(q!.acceptedSamples).toBeGreaterThan(300);expect(q!.axes.roll.status).toBe('unknown');
});
