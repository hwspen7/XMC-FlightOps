import {describe,expect,it} from 'vitest';
import {emptyTelemetry} from '../xplane/telemetry';
import {parseNativeTelemetry} from '../native/native-protocol';
import {ControlReadbackAudit,requestNames} from './control-readback';

describe('SYS-02 native command readback',()=>{
  const t={...emptyTelemetry(),routeActive:1,routeSimTimeSec:1,routeControlExpected:7,routeControlMatched:1,routeControlMismatch:2};
  it('separates matched, mismatched, unavailable and not requested channels',()=>{
    const a=new ControlReadbackAudit();a.observe(t);
    expect(a.report.channels.roll).toEqual({requested:1,matched:1,mismatched:0,unavailable:0});
    expect(a.report.channels.pitch.mismatched).toBe(1);
    expect(a.report.channels.yaw.unavailable).toBe(1);
    expect(a.report.channels.throttle.requested).toBe(0);
    expect(Object.keys(a.report.channels)).toEqual([...requestNames]);
  });
  it('rejects duplicate clock, regressed clock and invalid masks without crediting matches',()=>{
    const a=new ControlReadbackAudit();a.observe(t);a.observe(t);
    a.observe({...t,routeSimTimeSec:.5});
    a.observe({...t,routeSimTimeSec:2,routeControlMatched:3});
    a.observe({...t,routeSimTimeSec:3,routeControlExpected:0,routeControlMatched:0,routeControlMismatch:0});
    a.observe({...t,routeSimTimeSec:4,routeControlMatched:null});
    expect(a.report).toMatchObject({samples:1,invalidSamples:2,missingSamples:2,firstClock:1,lastClock:1});
  });
  it('does not count AP-owned axes or hold samples as matches',()=>{
    const a=new ControlReadbackAudit();
    a.observe({...t,routeControlExpected:32767&~127,routeControlMatched:32767&~127,routeControlMismatch:0});
    a.observe({...t,routeSimTimeSec:2,routeHold:1});
    expect(a.report.channels.roll.requested).toBe(0);
    expect(a.report.channels.flapHandle.matched).toBe(1);
    expect(a.report.missingSamples).toBe(1);
  });
  it('validates wire mask range, completeness and mutual exclusion',()=>{
    const packet=(suffix:string)=>parseNativeTelemetry(Buffer.from('XMT1|Token123|armed=0|'+suffix),'Token123');
    expect(packet('routeControlExpected=7|routeControlMatched=1|routeControlMismatch=2')?.values.routeControlMismatch).toBe(2);
    expect(packet('routeControlExpected=7|routeControlMatched=1')).toBeNull();
    expect(packet('routeControlExpected=7|routeControlMatched=2|routeControlMismatch=2')).toBeNull();
    expect(packet('routeControlExpected=7|routeControlMatched=8|routeControlMismatch=0')).toBeNull();
    expect(packet('routeControlExpected=32768|routeControlMatched=0|routeControlMismatch=0')).toBeNull();
  });
});
