import {describe,it,expect} from 'vitest';
import {SubsystemAudit} from './subsystem-audit';
import {emptyTelemetry} from '../xplane/telemetry';
import {parseNativeTelemetry} from '../native/native-protocol';
const t={...emptyTelemetry(),routeActive:1,routeSimTimeSec:1,routeSystemsExpected:7,routeSystemsMatched:1,routeSystemsMismatch:2,routeSystemsInhibited:0};
describe('SYS-01 subsystem switch evidence',()=>{
 it('distinguishes successful switch, mismatch and unavailable',()=>{const a=new SubsystemAudit();a.observe(t);expect(a.report.channels.battery.matched).toBe(1);expect(a.report.channels.generatorLeft.mismatched).toBe(1);expect(a.report.channels.generatorRight.unavailable).toBe(1);expect(a.report.channels.wingAntiIce.requested).toBe(0);});
 it('does not credit inhibited, repeated, or contradictory observations',()=>{const a=new SubsystemAudit();a.observe(t);a.observe(t);a.observe({...t,routeSimTimeSec:2,routeSystemsExpected:0,routeSystemsMatched:0,routeSystemsMismatch:0,routeSystemsInhibited:1});a.observe({...t,routeSimTimeSec:3,routeSystemsMatched:2});expect(a.report).toMatchObject({samples:1,inhibitedSamples:1,invalidSamples:1});});
 it('validates complete wire masks and incident inhibition',()=>{const packet=(suffix:string)=>parseNativeTelemetry(Buffer.from('XMT1|Token123|armed=0|'+suffix),'Token123');expect(packet('routeSystemsExpected=7|routeSystemsMatched=1|routeSystemsMismatch=2|routeSystemsInhibited=0')?.values.routeSystemsMatched).toBe(1);expect(packet('routeSystemsExpected=7|routeSystemsMatched=1|routeSystemsMismatch=2|routeSystemsInhibited=1')).toBeNull();expect(packet('routeSystemsExpected=7')).toBeNull();});
});

it('keeps all extended bleed, pack and cowl channels in the readback evidence',()=>{const a=new SubsystemAudit();a.observe({...t,routeSystemsExpected:1048575,routeSystemsMatched:1048575,routeSystemsMismatch:0});expect(a.report.channels.packCenter.matched).toBe(1);expect(a.report.channels.cowlAntiIceRight.matched).toBe(1);expect(Object.keys(a.report.channels)).toHaveLength(20);});
