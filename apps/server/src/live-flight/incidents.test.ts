import { AircraftMonitor } from './aircraft-health';
import { failureTemplates, readSchedule, observeFailure } from '@xplane/shared';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RecoveryMonitor, chooseRecovery } from './recovery';
import { failureDigest, failures, catalogDigits, canSchedule, maxEvents } from '@xplane/shared';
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
import { RoutePilot, initialInputs } from './route';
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

describe('Extended simulator catalog', () => {
  const catalog = failureDigest + 'f'.repeat(catalogDigits);
  const ready = () => ({ ...make(), incidentCatalog: catalog });
  const event = (channel: number) => ({ channel, trigger: { kind: 'roll' as const, value: 0 } });
  it('keeps selector names, ordering and digest identical in the plugin and server', () => {
    const header = readFileSync(
      resolve(__dirname, '../../../../native/xplane-plugin/include/xmc/failure_catalog.hpp'),
      'utf8',
    );
    const keys = failures.map((f) => f[0]);
    expect([...header.matchAll(/"(rel_\w+)"/g)].map((m) => m[1])).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
    expect(createHash('sha256').update(keys.join(',')).digest('hex').slice(0, 12)).toBe(failureDigest);
    expect(header).toContain('"' + failureDigest + '"');
  });
  it('requires compatible catalog telemetry for high bits', () => {
    const packet = (digest: string) =>
      parseNativeTelemetry(
        Buffer.from('XMT1|token|armed=0|incidentCatalog=' + digest + '|incidentApplied=64'),
        'token',
      );
    expect(packet(catalog)).not.toBeNull();
    expect(packet(catalog.slice(1))).toBeNull();
    expect(packet('000000000000' + catalog.slice(12))).toBeNull();
    expect(canSchedule({ incidentCatalog: failureDigest + '04' + '0'.repeat(catalogDigits - 2) }, 6)).toBe(
      true,
    );
    expect(canSchedule({ incidentCatalog: failureDigest + '04' + '0'.repeat(catalogDigits - 2) }, 7)).toBe(
      false,
    );
  });
  it('pins 30 sparse events to dense slots and rejects missing channels or excess events', () => {
    const events = Array.from({ length: maxEvents }, (_, i) => event(failures.length - 1 - i * 10));
    const plan = { mode: 'scheduled' as const, events };
    const t = ready(),
      run = new IncidentRun(plan, t, 'test');
    expect(run.command.slots).toEqual(events.map((e) => e.channel).reverse());
    expect(() => new IncidentRun(plan, make(), 'test')).toThrow();
    expect(() => resolvePlan({ ...plan, events: [...events, event(0)] })).toThrow();
    expect(() => resolvePlan({ ...plan, events: [event(failures.length)] })).toThrow();
    run.step(t, progress(), 1);
    expect(run.command.mask).toBe(2 ** maxEvents - 1);
    t.incidentApplied = run.command.mask;
    run.step(t, progress(), 2);
    expect(run.report.events.every((e) => e.confirmed)).toBe(true);
    const gaps: string[] = [];
    run.finish(gaps);
    expect(gaps).toHaveLength(maxEvents);
    expect(() => run.step({ ...t, incidentCatalog: null }, progress(), 3)).toThrow(/catalog/);
  });
  it('separates confirmed from measured chains, rejects cycles and waits if no signal exists', () => {
    const after = (channel: number, parent: number, when: 'confirmed' | 'response') => ({
      channel,
      trigger: { kind: 'after' as const, channel: parent, when, delay: 1 },
    });
    const events = [event(0), after(6, 0, 'confirmed'), after(7, 0, 'response'), after(8, 6, 'response')];
    const plan = { mode: 'scheduled' as const, events };
    expect(() => resolvePlan({ ...plan, events: events.slice().reverse() })).toThrow();
    expect(() => resolvePlan({ ...plan, events: [after(0, 0, 'confirmed')] })).toThrow();
    const t = ready(),
      run = new IncidentRun(plan, t, '');
    run.step(t, progress(), 0);
    t.incidentApplied = 1;
    run.step(t, progress(), 1);
    expect(run.command.mask).toBe(1);
    run.step(t, progress(), 2);
    expect(run.command.mask).toBe(3);
    t.incidentApplied = 3;
    t.engineRunningLeft = 0;
    run.step(t, progress(), 3);
    expect(run.command.mask).toBe(3);
    run.step(t, progress(), 4);
    expect(run.command.mask).toBe(7);
    t.incidentApplied = 7;
    run.step(t, progress(), 60);
    expect(run.command.mask).toBe(7);
  });
  it('excludes short strips, excess tailwind and unreachable glides from recovery', () => {
    const p = progress('Climb'),
      t = make();
    const strip = {
      ...caseRoute('AO-2023-007').info.plan!.departure,
      lat: 0.4,
      lon: 179.999,
      course: 0,
      elevation: 0,
    };
    const rank = (glide = false) =>
      chooseRecovery(t, p, 'DEP', 'ARR', glide, [strip, { ...strip, length: 1000 }]);
    t.windFromTrueDegrees = 0;
    expect(rank()).toHaveLength(1);
    expect(rank(true)).toHaveLength(0);
    t.windFromTrueDegrees = 180;
    expect(rank()).toHaveLength(0);
  });
});

it('validates every editable template, drops injected confirmation and never imports automatic rerouting', () => {
  for (const { events } of failureTemplates) {
    const schedule = readSchedule({
      catalog: failureDigest,
      events: events.map((e) => ({ ...e, confirmed: { seconds: 0 } })),
      automaticDiversion: true,
    });
    expect(schedule).toEqual({ mode: 'scheduled', events });
    for (const { trigger } of events)
      if (trigger.kind === 'after' && trigger.when === 'response')
        expect(observeFailure(failures[trigger.channel][0], {})).toBeDefined();
  }
  expect(() => readSchedule({ catalog: 'unknown', events: failureTemplates[0].events })).toThrow();
});

it('keeps a missing signal unavailable and only assesses sustained supply loss without changing advisory guidance', () => {
  const leg = caseRoute('AO-2023-007');
  const pilot = new RoutePilot(leg.points, leg.info.plan!);
  const t = { ...make(), electricalBusVolts: 28, aglFeet: 3000 };
  const scenario = new IncidentRun(planned({ kind: 'roll', value: 100 }), t, '');
  const p = progress('Climb');
  p.distanceM = 8000;
  p.actual = { ...p.actual, lat: -37, lon: 174.8, mslM: 900 };
  const monitor = new RecoveryMonitor(),
    plan = pilot.plan;
  const systems=new AircraftMonitor();
  const stationary={...t,onGround:1,groundSpeedKnots:0,engineRunningLeft:1,engineRunningRight:1};
  for(let i=0;i<25;i++)systems.observe(stationary,.1);
  scenario.step(t, progress(), 0);
  const air={...t,onGround:0,groundSpeedKnots:220,electricalBusVolts:5};
  for(let i=1;i<=85;i++){
    p.aircraftHealth=systems.observe(air,.1);
    scenario.step(air,p,i/10);
    monitor.update(air,p,scenario.report,pilot);
    if(i<65)expect(scenario.report.decisions).toBeUndefined();
  }
  expect(scenario.report.decisions?.[0].reason).toBe('Low bus voltage');
  expect(scenario.report.decisions?.[0].track).toBeUndefined();
  expect(pilot.plan).toBe(plan);
  expect(scenario.report.checklist?.find((c) => c.name === 'Hydraulics')?.status).toBe('unavailable');
});
