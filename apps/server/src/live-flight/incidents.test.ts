import { describe, it, expect } from 'vitest';
import {
  incidentCases,
  parseCase,
  resolvePlan,
  type RouteProgress,
  type IncidentPlan,
  type Trigger,
} from '@xplane/shared';
import { IncidentRun } from './incidents';
import { initialInputs } from './route';
import { emptyTelemetry } from '../xplane/telemetry';
import { encodeRoute, parseNativeTelemetry } from '../native/native-protocol';
import { caseRoute } from './case-route';

const make = () => ({
  ...emptyTelemetry(),
  incidentAvailable: 63,
  incidentApplied: 0,
  incidentDirty: 0,
  indicatedAirspeedKnots: 150,
  engineRunningLeft: 1,
  windSpeedKnots: 18,
  altitudeFeet: 1000,
  rollDegrees: 2,
});
const progress = (stage = 'Takeoff roll'): RouteProgress => ({
  stage,
  elapsed: 1,
  distanceM: 2000,
  remainingM: 8000,
  inputs: initialInputs(),
  actual: {
    at: 0,
    lat: 0,
    lon: 179.999,
    mslM: 300,
    climbMps: 0,
    track: 0,
    speedMps: 110,
    ground: stage !== 'Climb',
  },
  lateralM: 20,
  verticalM: 0,
  targetBank: 0,
  targetPitch: 0,
  targetKt: 150,
});
const planned = (trigger: Trigger): IncidentPlan => ({ mode: 'scheduled', events: [{ channel: 0, trigger }] });
describe('Incident execution', () => {
  it('guards native capability, authorization masks and legacy packets', () => {
    const plan = planned({ kind: 'roll', value: 5 });
    for (const change of [
      { incidentAvailable: 62 },
      { incidentAvailable: null },
      { incidentDirty: 1 },
      { incidentApplied: 2 },
    ])
      expect(() => new IncidentRun(plan, { ...make(), ...change }, '')).toThrow();
    const cmd = {
      inputs: initialInputs(),
      start: caseRoute(incidentCases[0].id).info.plan!.departure,
      initialize: false,
    };
    const plain = encodeRoute('token', 1, 2, cmd).toString();
    expect(plain).not.toContain('|INC|');
    expect(encodeRoute('token', 1, 2, { ...cmd, incident: { allowed: 9, mask: 1 } }).toString()).toBe(
      plain + '|INC|9|1',
    );
    for (const field of [
      'incidentApplied=64',
      'incidentAvailable=-1',
      'incidentDirty=0.1',
      'incidentApplied=2|incidentApplied=2',
    ])
      expect(parseNativeTelemetry(Buffer.from('XMT1|token|armed=0|' + field), 'token')).toBeNull();
  });
  it('waits for liftoff and keeps independent evidence for command, selector and signal', () => {
    const t = make(),
      run = new IncidentRun({ mode: 'historical', caseId: 'AO-2023-007' }, t, 'NZAA → YSSY');
    run.step(t, progress('Preparing'), 2);
    run.step(t, progress(), 12);
    run.step(t, progress('Climb'), 42);
    run.step(t, progress('Climb'), 5081);
    expect(run.command.mask).toBe(0);
    run.step(t, progress('Climb'), 5082);
    expect(run.command.mask).toBe(1);
    const e = run.report.events[0];
    expect(e.confirmed).toBeUndefined();
    t.incidentApplied = 1;
    run.step(t, progress('Climb'), 5082.1);
    expect(e.confirmed?.signal).toBe(1);
    expect(e.response).toBeUndefined();
    t.engineRunningLeft = 0;
    run.step(t, progress('Climb'), 5083);
    expect(e.response?.signal).toBe(0);
    expect(e.requested?.seconds).toBe(5070);
    expect(() => run.step({ ...t, incidentApplied: 0 }, progress(), 5084)).toThrow(/lost/);
  });
  it('combines geographic, wind, IAS, progress and directional altitude crossings once', () => {
    const t = make(),
      events = [
        { kind: 'area', lat: 0, lon: -179.999, radiusKm: 1 },
        { kind: 'wind', value: 18 },
        { kind: 'ias', value: 140 },
        { kind: 'progress', value: 20 },
        { kind: 'above', value: 1500 },
        { kind: 'below', value: 1300 },
      ].map((trigger, channel) => ({ channel, trigger }));
    const run = new IncidentRun({ mode: 'scheduled', events }, t, 'route');
    run.step(t, progress('Preparing'), 5);
    expect(run.command.mask).toBe(0);
    run.step(t, progress(), 6);
    expect(run.command.mask).toBe(15);
    t.incidentApplied = 15;
    t.altitudeFeet = 1800;
    run.step(t, progress('Climb'), 7);
    expect(run.command.mask).toBe(31);
    t.incidentApplied = 31;
    t.altitudeFeet = 1100;
    run.step(t, progress('Climb'), 8);
    expect(run.command.mask).toBe(63);
    expect(() => run.step(t, progress('Climb'), 11)).toThrow(/confirmed/);
  });
  it('rejects invalid triggers, duplicate channels and fake case identifiers', () => {
    for (const trigger of [
      { kind: 'wind', value: NaN },
      { kind: 'stage', stage: 'none' },
      { kind: '__proto__' },
      { kind: 'area', lon: 360 },
      { kind: 'progress', value: 101 },
    ]) {
      expect(() => resolvePlan(planned(trigger as Trigger))).toThrow();
    }
    const event = { channel: 2, trigger: { kind: 'roll' as const, value: 1 } };
    expect(() => resolvePlan({ mode: 'scheduled', events: [event, event] })).toThrow();
    expect(() => resolvePlan({ mode: 'historical', caseId: 'fake' })).toThrow();
    expect(() => caseRoute('other')).toThrow();
  });
  it('checks the imported chronology and marks pending evidence', () => {
    const record = { ...incidentCases[0], id: 'Sample' };
    expect(() => parseCase({ ...record, source: 'javascript:bad' })).toThrow();
    expect(() => parseCase({ ...record, points: [...record.points].reverse() })).toThrow();
    expect(() => parseCase(incidentCases[0])).toThrow();
    const t = make(),
      run = new IncidentRun({ mode: 'imported', record }, t, 'Test');
    run.step(t, progress(), 10);
    run.step(t, progress('Climb'), 54);
    expect(run.command.mask).toBe(0);
    const gaps: string[] = [];
    run.finish(gaps);
    expect(gaps[0]).toContain('not reached');
    run.step(t, progress('Climb'), 55);
    expect(run.command.mask).toBe(2);
    expect(() => run.step(t, progress(), 53)).toThrow(/reset/);
  });
});
