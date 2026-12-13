import {describe,it,expect} from 'vitest';
import {AirDataVoter} from './air-data';
import {emptyTelemetry} from '../xplane/telemetry';
import {parseNativeTelemetry} from '../native/native-protocol';
const t={...emptyTelemetry(),onGround:0,indicatedAirspeedKnots:150,pilotIasKt:150,copilotIasKt:151,standbyIasKt:149};
describe('FTC-01 simulator airspeed instrument isolation',()=>{
 it('arms only after continuous in-flight three-instrument agreement',()=>{
  const v=new AirDataVoter();
  for(let i=0;i<25;i++)expect(v.observe({...t,onGround:1},.1).armed).toBe(false);
  for(let i=0;i<10;i++)expect(v.observe(t,.1).armed).toBe(false);
  v.observe(t,1);
  for(let i=0;i<19;i++)expect(v.observe(t,.1).armed).toBe(false);
  expect(v.observe(t,.1).armed).toBe(true);
 });
 it.each(['pilotIasKt','copilotIasKt','standbyIasKt'] as const)('isolates one biased instrument %s',key=>{
  const v=new AirDataVoter();for(let i=0;i<25;i++)v.observe(t,.1);
  const a=v.observe({...t,[key]:70},.1);
  expect(a.state).toBe('isolated');expect(a.armed).toBe(true);expect(a.isolated).toHaveLength(1);
  expect(a.selectedKt).toBeGreaterThan(148);expect(a.selectedKt).toBeLessThan(152);
 });
 it('never treats physics truth as a second instrument or resolves ambiguous pairs',()=>{
  const v=new AirDataVoter();for(let i=0;i<25;i++)v.observe(t,.1);
  expect(v.observe({...t,copilotIasKt:null,standbyIasKt:null},.1).selectedKt).toBeNull();
  expect(v.observe({...t,pilotIasKt:143,copilotIasKt:150,standbyIasKt:157},.1).state).toBe('ambiguous');
  expect(v.observe({...t,standbyIasKt:null},.1)).toMatchObject({state:'isolated',armed:true,unavailable:['standby']});
 });
 it('does not arm on common-mode wrong indications',()=>{
  const v=new AirDataVoter();for(let i=0;i<30;i++)expect(v.observe({...t,pilotIasKt:10,copilotIasKt:10,standbyIasKt:10},.1).armed).toBe(false);
 });
 it('accepts three real instrument telemetry fields and CG through the wire parser',()=>{
  const x=parseNativeTelemetry(Buffer.from('XMT1|Token123|armed=0|pilotIasKt=150|copilotIasKt=149|standbyIasKt=151|cgPercentMac=25'),'Token123');
  expect(x?.values).toMatchObject({pilotIasKt:150,copilotIasKt:149,standbyIasKt:151,cgPercentMac:25});
 });
});
