import { describe, expect, it } from 'vitest';
import type { FlightTelemetry, ServerStatus } from '@xplane/shared';
import {
  compareReviews,
  defaults,
  energyHeight,
  reviewCsv,
  reviewFlight,
  windComponents,
} from './engineering';
import { flightEvents, parseFlightPackage, type FlightPackage, type FlightSample } from './flightPackage';
import { picture } from './flightAnalytics';

const sample = (at: number, values: Partial<FlightTelemetry> = {}) =>
  ({
    type: 'sample',
    at,
    mode: 'simulator',
    telemetry: {
      longitudeDegrees: at / 1e6,
      latitudeDegrees: 0,
      indicatedAirspeedKnots: 140,
      verticalSpeedFpm: -700,
      rollDegrees: 0,
      aglFeet: 1200,
      altitudeFeet: 2000,
      trueAirspeedKnots: 160,
      onGround: 0,
      gearDeploy0Ratio: 1,
      gearDeploy1Ratio: 1,
      gearDeploy2Ratio: 1,
      ...values,
    },
    control: {},
  }) as FlightSample;
function pack(samples: FlightSample[]): FlightPackage {
  return {
    samples,
    source: 'native',
    aircraft: 'B738',
    complete: true,
    reason: 'test',
    integrity: 'verified',
  };
}
const metric = (r: ReturnType<typeof reviewFlight>, name: string) =>
  r.metrics.find((x) => x.name === name)?.value;
describe('engineering review', () => {
  it('uses TAS for energy and keeps missing values absent', () => {
    const t = sample(0, { trueAirspeedKnots: (100 * 3600) / 1852 }).telemetry;
    expect(energyHeight(t)).toBeCloseTo(2000 + 10000 / (2 * 9.80665 * 0.3048));
    expect(energyHeight({ ...t, trueAirspeedKnots: null })).toBeNull();
    const r = reviewFlight(pack([sample(0)]));
    expect(metric(r, 'Integrated fuel flow')).toBeNull();
    expect(metric(r, 'Observed path')).toBeNull();
    expect(metric(r, 'Peak normal load')).toBeNull();
  });
  it('weights specific power and integrates both engines using the source clock', () => {
    const samples = [0, 100, 500].map((x, i) =>
      sample(i * 200, {
        nativeSampleTimeUs: x * 1000,
        nativeSampleSequence: i,
        altitudeFeet: i === 0 ? 2000 : 2010,
        fuelFlowLeftKgS: i,
        fuelFlowRightKgS: 1,
      }),
    );
    const r = reviewFlight(pack(samples));
    expect(r.quality.seconds).toBeCloseTo(0.5);
    expect(metric(r, 'Integrated fuel flow')).toBeCloseTo(1.15);
    expect(metric(r, 'Mean specific power')).toBeCloseTo((10 * 0.3048 * 9.80665) / 0.5);
  });
  it('breaks at missing packets, time reversals and position jumps', () => {
    const samples = [1, 3, 4, 5].map((n, i) =>
      sample(i * 100, {
        nativeSampleSequence: n,
        nativeSampleTimeUs: [10000, 20000, 5000, 6000][i],
        longitudeDegrees: i === 3 ? 80 : 0,
        onGround: i === 1 ? 1 : 0,
        aglFeet: i === 1 ? 0 : 1200,
      }),
    );
    const r = reviewFlight(pack(samples));
    expect(r.quality).toMatchObject({ gaps: 3, missingPackets: 1, implausible: 1 });
    expect(flightEvents(samples)).toEqual([]);
    expect(r.gates).toEqual([]);
    expect(r.quality.seconds).toBe(0);
  });
  it('keeps a missing speed target partial and allows an explicit gate target', () => {
    const s = [1050, 995, 1003, 995, 550, 498].map((aglFeet, i) =>
      sample(i * 250, { aglFeet, rollDegrees: i === 5 ? 22 : 0 }),
    );
    const partial = reviewFlight(pack(s));
    expect(partial.gates.map((x) => x.state)).toEqual(['Partial', 'Review']);
    const r = reviewFlight(pack(s), { ...defaults, target: 140 });
    expect(r.gates[0].state).toBe('Within settings');
    expect(r.gates[1].issues).toEqual(['bank']);
    expect(reviewFlight(pack([s[0], sample(1300, { aglFeet: 400 })])).gates).toEqual([]);
  });
  it('resolves wind from the right and tailwinds about the true axis', () => {
    const t = sample(0, { windSpeedKnots: 17, windFromTrueDegrees: 90 }).telemetry;
    expect(windComponents(t, 0)?.cross).toBeCloseTo(17);
    expect(windComponents(t, 270)?.head).toBeCloseTo(-17);
    expect(windComponents(t, null)).toBeNull();
  });
  it('links a landing to runway, flare, load, reverse and stopping distance', () => {
    const s = Array.from({ length: 20 }, (_, i) =>
      sample(i * 100, {
        onGround: i >= 5 ? 1 : 0,
        aglFeet: i >= 5 ? 0 : 20,
        groundSpeedKnots: i === 19 ? 0 : 135,
        pitchRateDegreesPerSecond: i < 5 ? 1 : 0,
        headingDegrees: 91,
        normalLoadG: i === 7 ? 1.27 : 1,
        windFromTrueDegrees: 180,
        windSpeedKnots: 12,
        reverseActive: i >= 8 ? 1 : 0,
      }),
    );
    const r = reviewFlight(pack(s), defaults, {
      name: '09',
      thresholdLat: 0,
      thresholdLon: 0,
      endLat: 0,
      endLon: 0.025,
      widthM: 45,
      displaced: 10,
    });
    expect(r.contacts[0]).toMatchObject({
      classification: 'sustained',
      label: 'Touchdown',
      peakG: 1.27,
      headingError: 1,
      reverseSeconds: 0.3,
      onsetIndex: 0,
      stopObserved: true,
      preContactVS: -700,
    });
    expect(r.contacts[0].crosswindKt).toBeCloseTo(12);
    expect(r.contacts[0].thresholdM).toBeCloseTo(45.6, 1);
    expect(r.contacts[0].rollM).toBeCloseTo(155.67, 1);
  });
  it('tracks persistence and splits episodes at evidence loss', () => {
    const r = reviewFlight(
      pack([4, 4, 0, 4, null, 4].map((nativeAlertFlags, i) => sample(i * 200, { nativeAlertFlags }))),
    );
    expect(r.episodes.map((e) => e.open)).toEqual([false, true, true]);
    expect(r.episodes[0]).toMatchObject({ name: 'Bank excursion', start: 0, end: 1, seconds: 0.2 });
  });
  it('suppresses simulator inferences for externally driven tracks and wraps heading error', () => {
    const s = sample(0, {
      headingDegrees: 1,
      normalLoadG: 9,
      nativeAlertFlags: 2047,
      nativePathIssuedMs: 999,
    });
    s.mode = 'historical';
    s.reference = {
      issued: 999,
      session: 995,
      mode: 'historical',
      callsign: 'XMC',
      hex: 'a12345',
      target: {
        lat: 0,
        lon: 0,
        mslM: 2000 * 0.3048,
        at: 1000,
        speedMps: 0,
        climbMps: 0,
        track: 359,
      },
    };
    const r = reviewFlight(pack([s]));
    expect(metric(r, 'Heading RMS')).toBeCloseTo(2);
    expect(metric(r, 'Horizontal RMS')).toEqual(0);
    expect(metric(r, 'Peak normal load')).toBeUndefined();
    expect(r.episodes).toEqual([]);
    expect(r.quality.paired).toBe(1);
    const bad = { ...s, reference: { ...s.reference, issued: 998 } };
    const header = { type: 'manifest', schema: 'xmc.flight-package.v1' };
    expect(() => parseFlightPackage([header, bad].map((x) => JSON.stringify(x)).join('\n'))).toThrow(
      /reference/,
    );
  });
  it('compares matched flights with signed differences and safe CSV strings', () => {
    const a = reviewFlight({ ...pack([sample(0)]), reason: '=2+2' });
    const b = reviewFlight(pack([sample(0, { altitudeFeet: 2050 })]));
    expect(compareReviews(a, b).find((x) => x.name === 'Highest altitude')?.delta).toBe(-50);
    expect(compareReviews(a, b).find((x) => x.name === 'Peak normal load')?.delta).toBeNull();
    expect(reviewCsv(a, b)).toContain("'=2+2");
    expect(() => compareReviews(a, { ...b, aircraft: 'OTHER' })).toThrow();
    expect(() => compareReviews(a, { ...b, driven: true })).toThrow();
  });
  it('uses time-filtered plugin flags and distinguishes rollout from departure', () => {
    const status = {
      simulator: {
        telemetryFresh: true,
        reachable: true,
        telemetry: sample(0, {
          onGround: 1,
          nativeFlightPhase: 8,
          indicatedAirspeedKnots: 150,
          nativeAlertFlags: 0,
        }).telemetry,
      },
    } as ServerStatus;
    expect(picture(status, true).phase).toBe('ROLLOUT');
    status.simulator.telemetry.nativeFlightPhase = null;
    expect(picture(status, true).phase).toBe('GROUND');
    Object.assign(status.simulator.telemetry, { onGround: 0, rollDegrees: 61 });
    expect(picture(status, true).evidence).toHaveLength(0);
    status.simulator.telemetry.nativeAlertFlags = 4;
    expect(picture(status, true).evidence[0].name).toBe('Bank excursion');
    status.simulator.livePlugin = { state: 'tracking', session: 99, stockB738: true };
    expect(picture(status, true).condition).toBe('UNKNOWN');
    Object.assign(status, { liveFlight: { phase: 'tracking', replay: { physics: true } } });
    status.simulator.telemetry.routeActive = 1;
    expect(picture(status, true).evidence[0].name).toBe('Bank excursion');
  });
  it('retains measured performance and compares ground track for verified physics runs', () => {
    const s = sample(0, {
      nativePathIssuedMs: 51,
      routeActive: 1,
      headingDegrees: 16,
      groundTrackTrue: 1,
      normalLoadG: 1.2,
    });
    s.mode = 'physics';
    s.reference = {
      session: 50,
      issued: 51,
      callsign: 'TEST',
      hex: 'a12345',
      mode: 'physics',
      target: { at: 0, lat: 0, lon: 0, mslM: 600, track: 359, speedMps: 70, climbMps: 0 },
    };
    const r = reviewFlight(pack([s]));
    expect(r.driven).toBe(false);
    expect(metric(r, 'Ground track RMS')).toBeCloseTo(2);
    expect(metric(r, 'Peak normal load')).toBeCloseTo(1.2);
    s.telemetry.routeActive = 0;
    expect(reviewFlight(pack([s])).driven).toBe(true);
  });
});

import { compareRoutes } from './routeComparison';
describe('distance-aligned comparison', () => {
  const route = (n: number, offset: number) =>
    pack(
      Array.from({ length: n + 1 }, (_, i) =>
        sample(i * 500, { longitudeDegrees: (i * 0.02) / n, altitudeFeet: offset + (i * 1000) / n }),
      ),
    );
  it('matches the same route flown at two different speeds', () => {
    const comparison = compareRoutes(route(20, 20), route(40, 0));
    expect(comparison.horizontalRmsM).toBeCloseTo(0);
    expect(comparison.verticalRmsFt).toBeCloseTo(20);
    expect(comparison.rows[50]).toMatchObject({ index: 10, baselineIndex: 20 });
  });
  it('rejects a broken clock or unrelated start location', () => {
    const bad = route(20, 0);
    bad.samples[2].at += 2000;
    expect(() => compareRoutes(bad, route(20, 0))).toThrow(/continuous/);
    const shifted = route(20, 0);
    shifted.samples.forEach((p) => (p.telemetry.latitudeDegrees = 5));
    expect(() => compareRoutes(shifted, route(20, 0))).toThrow(/locations/);
  });
});
