import { RecoveryMonitor } from './recovery';
import { expect, it } from 'vitest';
import { RoutePilot, station, offset } from './route';
import { caseRoute } from './case-route';
import { IncidentRun } from './incidents';
import { emptyTelemetry } from '../xplane/telemetry';
// Offline regression plant only. Integrate commands, including a turn response,
// without reading the planned track, phase, altitude or position as feedback.
// This does not model transport aircraft performance or asymmetric yaw.
it.each([
  ['AO-2024-057', false],
  ['AO-2023-007', false],
  ['AO-2024-057', true],
  ['AO-2023-007', true],
] as const)(
  'completes the simulated case route %s with a power loss (automatic rerouting %s)',
  (caseId, auto) => {
    const leg = caseRoute(caseId),
      plan = leg.info.plan!,
      pilot = new RoutePilot(leg.points, plan),
      dep = plan.departure,
      monitor = new RecoveryMonitor();
    let arr = plan.arrival;
    const t = {
      ...emptyTelemetry(),
      incidentAvailable: 63,
      incidentApplied: 0,
      incidentDirty: 0,
      routeChecks: 9,
      engineRunningLeft: 1,
      engineRunningRight: 1,
      autopilotServosOn: 0,
      autothrottleOn: 0,
    };
    const inc = new IncidentRun(
      auto
        ? {
            mode: 'scheduled',
            automaticDiversion: true,
            events: [{ channel: 0, trigger: { kind: 'airborne', value: 180 } }],
          }
        : { mode: 'historical', caseId },
      t,
      caseId,
    );
    let pos = station(dep, 55),
      hdg = dep.course,
      v = 0,
      alt = dep.elevation,
      vs = 0,
      q = 0,
      theta = 0,
      bank = 0,
      rollRate = 0,
      yaw = 0,
      air = false,
      touch = false;
    const dt = 0.1,
      kt = 1.94384449,
      rad = Math.PI / 180;
    let time = 0;
    const stages = new Set<string>();
    for (let i = 0; i < 220000; i++) {
      time = i * dt;
      const u = pilot.inputs,
        failed = inc.command.mask;
      Object.assign(t, {
        latitudeDegrees: pos.lat,
        longitudeDegrees: pos.lon,
        headingDegrees: hdg,
        groundTrackTrue: hdg,
        groundSpeedKnots: v * kt,
        indicatedAirspeedKnots: v * kt,
        trueAirspeedKnots: v * kt,
        altitudeFeet: alt / 0.3048,
        aglFeet: (alt - (time < 100 ? dep.elevation : arr.elevation)) / 0.3048,
        verticalSpeedFpm: (vs * 60) / 0.3048,
        rollDegrees: bank,
        pitchDegrees: theta,
        pitchRateDegreesPerSecond: q,
        rollRateDegreesPerSecond: rollRate,
        yawRateDegreesPerSecond: yaw,
        onGround: +!air,
        flapDeployRatio: u.flap,
        gearDeploy0Ratio: u.gear,
        gearDeploy1Ratio: u.gear,
        gearDeploy2Ratio: u.gear,
        engineRunningLeft: +!(failed & 1),
        engineRunningRight: +!(failed & 2),
        incidentApplied: failed,
      });
      pilot.update(t, dt);
      inc.step(t, pilot.progress!, time);
      if (auto) {
        monitor.update(t, pilot.progress!, inc.report, pilot);
        arr = pilot.plan.arrival;
      }
      stages.add(pilot.progress!.stage);
      if (pilot.finished) break;
      q += dt * (12 * u.pitch - 2 * q - 0.05 * theta);
      theta += dt * q;
      rollRate += dt * (35 * u.roll - 2.5 * rollRate);
      bank += dt * rollRate;
      yaw = air ? (9.81 * Math.tan(bank * rad)) / Math.max(v, 40) / rad : 5 * u.yaw;
      hdg = (hdg + yaw * dt + 360) % 360;
      if (!air && theta > 4 && v * kt > 130 && !touch) air = true;
      if (air) {
        vs += dt * (v * Math.sin((theta - 3) * rad) - vs) * 0.8;
        alt += dt * vs;
        if (alt <= arr.elevation && time > 60) {
          touch = true;
          const contact = offset(arr, pos, arr.course);
          expect(contact.along).toBeGreaterThan(0);
          expect(contact.along).toBeLessThan(arr.length);
          expect(Math.abs(contact.lateral)).toBeLessThan(arr.width / 2);
          alt = arr.elevation;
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
              (9.81 * vs) / Math.max(45, v) -
              u.brakes * 5 -
              u.spoiler * 1.6),
      );
      pos = station({ ...pos, course: hdg }, v * dt);
    }
    expect(pilot.finished && touch).toBe(true);
    expect(inc.report.events[0].response?.signal).toBe(0);
    if (auto) {
      expect(inc.report.decisions?.map((d) => d.action)).toEqual([
        caseId === 'AO-2024-057' ? 'Divert' : 'Return',
      ]);
      expect(inc.report.decisions?.[0].selected).toBe(arr.name);
    }
    expect(inc.command.mask).toBe(!auto && caseId === 'AO-2024-057' ? 2 : 1);
    expect([...stages]).toEqual(
      expect.arrayContaining(['Rotation', 'Initial climb', 'Final approach', 'Flare', 'Rollout']),
    );
    expect(pilot.inputs.throttle).toBe(0);
  },
  30000,
);
