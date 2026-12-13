import { analyzeSignals, expression, labDefaults } from './engineeringLab';
import { airportEvents, navigation, parseFms } from './navigationStudy';
import { compareRoutes } from './routeComparison';
import { describe, it, expect } from 'vitest';
import type { FlightTelemetry as T } from '@xplane/shared';
import { study, settings, panels } from './flightStudy';
import { identify, history } from './identification';
import { baseline, compareHistory, studyCsv, report } from './studyReport';
import { reviewFlight, gateObservation } from './engineering';
import { totalFuel, gearMinimum } from './airframe';
import { type FlightPackage, type FlightSample } from './flightPackage';

function flight(read: (i: number) => Partial<T> = () => ({}), count = 120, aircraft = 'C172'): FlightPackage {
  return {
    source: 'native',
    aircraft,
    complete: true,
    reason: 'test',
    integrity: 'verified',
    samples: Array.from(
      { length: count },
      (_, i) =>
        ({
          type: 'sample',
          at: i * 100,
          mode: 'simulator',
          control: {} as FlightSample['control'],
          telemetry: {
            aircraftIcao: aircraft,
            engineCount: 1,
            engFlow0: 0.01,
            gearRetractable: 0,
            onGround: 0,
            latitudeDegrees: 0,
            longitudeDegrees: 0.00003 * i,
            altitudeFeet: 1100 - i * 10,
            aglFeet: 1100 - i * 10,
            verticalSpeedFpm: -600,
            trueAirspeedKnots: 100,
            indicatedAirspeedKnots: 85,
            groundSpeedKnots: 90,
            rollDegrees: 3,
            nativeSampleSequence: i,
            nativeSampleTimeUs: i * 100000,
            autopilotServosOn: 0,
            nativeAlertFlags: 0,
            ...read(i),
          },
        }) as FlightSample,
    ),
  };
}
const options = { ...settings, target: 85 };
const track = (a: ReturnType<typeof study>, k: number, name: string) =>
  a.groups[k].traces.find((x) => x.name === name)!;
const val = (a: ReturnType<typeof study>, k: number, name: string) =>
  a.groups[k].measures.find((x) => x.name.includes(name))?.value;
describe('aircraft layouts', () => {
  it.each([1, 2, 3, 4, 8, 16])('integrates every engine for a %i engine aircraft', (n) => {
    const f = flight(
      () => ({
        engineCount: n,
        ...Object.fromEntries(Array.from({ length: n }, (_, j) => ['engFlow' + j, 0.04])),
      }),
      11,
      'TEST',
    );
    expect(totalFuel(f.samples[0].telemetry)).toBeCloseTo(0.04 * n);
    expect(val(study(f), 0, 'Integrated fuel flow')).toBeCloseTo(0.04 * n);
  });
  it('does not invent fuel on an unpowered aircraft or fill a missing engine', () => {
    expect(totalFuel(flight(() => ({ engineCount: 0 })).samples[0].telemetry)).toBeNull();
    expect(totalFuel(flight(() => ({ engineCount: 4 })).samples[0].telemetry)).toBeNull();
    expect(
      study(flight(() => ({ engineCount: 0 }), 10, 'GLID')).groups[8].traces.some((t) =>
        t.name.startsWith('Engine'),
      ),
    ).toBeFalsy();
  });
  it('distinguishes fixed and retractable gear and uses installed wheels beyond three', () => {
    const a = flight().samples[0];
    expect(gateObservation(a, 0, 1000, options).state).toBe('Within settings');
    Object.assign(a.telemetry, {
      gearRetractable: 1,
      wheelRadius0: 0.18,
      wheelRadius5: 0.4,
      wheelDeploy0: 1,
      wheelDeploy5: 0.7,
    });
    expect(gearMinimum(a.telemetry)).toBe(0.7);
    expect(gateObservation(a, 0, 1000, options).issues).toContain('gear');
  });
  it('reports per-engine spread and sustained thrust response', () => {
    const a = study(
      flight(
        (i) => ({
          engineCount: 4,
          engThrottle0: i < 10 ? 0.25 : 0.6,
          engThrust0: i < 10 ? 1000 : Math.min(2000, 1000 + 100 * (i - 10)),
          engEgt0: 500,
          engEgt1: 502,
          engEgt2: 510,
          engEgt3: 520,
        }),
        80,
        'A346',
      ),
    );
    expect(track(a, 8, 'EGT spread').mean).toBe(20);
    expect(val(a, 8, 'Thrust to 90%')).toBeCloseTo(0.9);
  });
});
describe('airframe and trajectory', () => {
  it('retains extrema, excludes invalid drag and uses measured density', () => {
    const a = study(
      flight(
        (i) => ({
          liftN: 1000,
          dragN: i ? 100 : 0,
          airDensity: 1.1,
          localVx: 20,
          localVy: i === 333 ? 80 : 3,
          localVz: -100,
        }),
        1100,
      ),
    );
    expect(track(a, 1, 'Lift / drag').count).toBe(1099);
    expect(track(a, 1, 'Lift / drag').mean).toBe(10);
    expect(track(a, 2, 'Local velocity y').points.some((p) => p.v === 80)).toBe(true);
    expect(track(a, 9, 'Dynamic pressure').mean).toBeCloseTo(0.55 * (1852 / 36) ** 2);
  });
  it('recovers underdamped rate poles on a known manual response', () => {
    const f = flight((i) => ({
      pitchRateDegreesPerSecond: 5 * Math.exp(-0.02 * i) * Math.sin(0.5 * i),
      effectivePitchRatio: 0,
    }));
    const model = identify(f.samples, 'Pitch');
    expect(model?.hz).toBeCloseTo(Math.hypot(0.2, 5) / (2 * Math.PI), 5);
    expect(model?.damping).toBeCloseTo(0.2 / Math.hypot(0.2, 5), 5);
    f.samples[60].telemetry.nativeSampleSequence = 300;
    expect(identify(f.samples, 'Pitch')).toBeNull();
  });
  it('rejects autopilot, missing excitation and short records', () => {
    for (const f of [
      flight(() => ({ effectiveRollRatio: 0, rollRateDegreesPerSecond: 1 })),
      flight((i) => ({ autopilotServosOn: 1, rollRateDegreesPerSecond: i, effectiveRollRatio: 0 })),
      flight(() => ({}), 10),
    ])
      expect(identify(f.samples, 'Roll')).toBeNull();
  });
  it('calculates continuous approach time with flagged navigation samples excluded', () => {
    const a = study(
      flight((i) => ({
        navLateralValid: i > 40 ? 1 : 0,
        navDeviationDots: 2,
        navVerticalValid: 0,
        glideslopeDeviationDots: 7,
      })),
      options,
    );
    expect(track(a, 6, 'NAV1 vertical').count).toBe(0);
    expect(val(a, 6, 'Within settings')).toBeCloseTo(3);
    expect(val(a, 6, 'Outside settings')).toBeCloseTo(6.5);
    expect(a.review.gates.map((x) => x.gate)).toEqual([1000, 500]);
  });
  it('uses measured gear contact timing and omits skid and gap transitions', () => {
    const f = flight((i) => ({
      wheelRadius1: 0.3,
      wheelRadius4: 0.3,
      wheelX1: -1,
      wheelX4: 1,
      onGround: +(i >= 70),
      wheelGround1: +(i >= 70),
      wheelGround4: +(i >= 72),
    }));
    expect(val(study(f), 7, 'Right minus left')).toBe(200);
    f.samples[0].telemetry.gearSkids = 1;
    expect(val(study(f), 7, 'Right minus left')).toBeNull();
    f.samples[70].telemetry.nativeSampleSequence = 800;
    expect(study(f).review.contacts.length).toBe(0);
  });
  it('separates ground acceleration, rotation and observed climb', () => {
    const f = flight((i) => ({
      groundSpeedKnots: i + 6,
      onGround: +(i < 60),
      aglFeet: Math.max(0, i - 60),
      pitchRateDegreesPerSecond: i >= 50 ? 1.5 : 0,
    }));
    const a = study(f);
    expect(val(a, 5, 'Before rotation')).toBeGreaterThan(0);
    expect(val(a, 5, 'Rotation to liftoff')).toBeGreaterThan(0);
    expect(val(a, 5, 'Liftoff to 50 ft')).toBeGreaterThan(0);
  });
  it('computes power, wind shear and load variability without crossing sample breaks', () => {
    const f = flight((i) => ({ windSpeedKnots: i, windFromTrueDegrees: 0, normalLoadG: i % 2 ? 1.1 : 0.9 }));
    const a = study(f);
    expect(track(a, 9, 'Wind vector change with height').mean).toBeCloseTo(10);
    expect(track(a, 9, 'Load variability').mean).toBeCloseTo(0.1);
    expect(track(a, 4, 'Specific power').mean).toBeCloseTo(-100 * 0.3048 * 9.80665);
    for (const [j, p] of f.samples.entries()) if (j % 20 === 0) p.telemetry.nativeSampleSequence = 900;
    expect(track(study(f), 9, 'Wind vector change with height').count).toBe(0);
  });
  it('restricts external and mixed archives to geometry and diagnostics', () => {
    const f = flight();
    f.samples[50].mode = 'external';
    const a = study(f);
    expect(a.groups.slice(1, 10).every((x) => !x.traces.length && !x.measures.length)).toBe(true);
    expect(a.review.gates).toEqual([]);
  });
});
describe('statistics and reporting', () => {
  it('calculates the mean interval, slope and standardized residual across flights', () => {
    expect(history([1], 3)).toBeNull();
    const h = history([1, 2, 3], 5)!;
    expect(h.low).toBeCloseTo(2 - 4.303 / Math.sqrt(3));
    expect([h.n, h.mean, h.slope, h.z]).toEqual([3, 2, 1, 3]);
  });
  it('rejects duplicates, mismatched aircraft and unverified baselines', () => {
    const r = reviewFlight(flight()),
      b = baseline(r);
    for (const o of [{}, { start: -500, aircraft: 'A346' }, { start: -10, integrity: 'legacy' as const }])
      expect(() => compareHistory(r, [{ ...b, ...o }])).toThrow();
  });
  it('exports all groups with reviewed settings, rows and comparable history', () => {
    const a = study(flight(), options);
    const b = baseline(a.review),
      data = report(a, {
        list: [
          { ...b, start: -3600000 },
          { ...b, start: -7200000 },
        ],
      });
    expect(panels.length).toBe(13);
    expect(data.comparison.trends.length).toBeGreaterThan(2);
    expect(studyCsv(data)).toContain('Potential power');
    expect(studyCsv(data)).toContain('Baseline');
  });
});
it('does not give a failed percentage when no approach interval is assessable', () => {
  const a = study(flight());
  expect(val(a, 6, 'Within settings / assessed')).toBeNull();
  expect(val(a, 6, 'Incomplete checks')).toBeGreaterThan(0);
});

describe('Engineering Lab', () => {
  it('evaluates only bounded arithmetic', () => {
    expect(expression('abs(-x) + sqrt(y) * 2 / (3-1)')(-3, 4)).toBe(5);
    for (const v of ['', 'x.y', '2x', 'sqrt(', 'Math.sin(y)', 'x.constructor', '1'.repeat(121)])
      expect(() => expression(v)).toThrow();
  });
  it('fits paired values and recovers a sinusoid in physical units', () => {
    const a = flight(
      (i) => ({
        indicatedAirspeedKnots: 100 + i / 10,
        verticalSpeedFpm: 37 + 3 * Math.sin((i * Math.PI) / 4),
      }),
      256,
    );
    const r = analyzeSignals(a, labDefaults);
    expect(r.fft?.peak?.hz).toBeCloseTo(1.25, 7);
    expect(r.fft?.peak?.value).toBeCloseTo(3, 7);
    const b = analyzeSignals(a, { ...labDefaults, formula: '6-2.5*x' });
    expect(b.correlation).toBeCloseTo(-1);
    expect(b.r2).toBeCloseTo(1);
    expect(b.slope).toBeCloseTo(-2.5);
    expect(b.intercept).toBeCloseTo(6);
  });
  it('resets filters on a missing pair and excludes undefined operations', () => {
    const a = flight((i) => ({ verticalSpeedFpm: i === 10 ? 0 : i < 5 ? 2 : 1 }), 20);
    const r = analyzeSignals(a, { ...labDefaults, formula: '1/y', filter: 'high' });
    expect(r.count).toBe(19);
    expect(r.segments).toBe(2);
    expect(r.samples[5].value).toBeGreaterThan(0);
    expect(r.samples[10]).toMatchObject({ index: 11, gap: true, value: 0 });
    expect(r.fft).toBeNull();
    expect(r.correlation).toBeNull();
    expect(() => analyzeSignals(a, { ...labDefaults, filter: 'low', cutoff: 5 })).toThrow(/Cutoff/);
  });
  it('withholds spectra for irregular time and rejects path-driven analyses', () => {
    const a = flight((i) => ({ nativeSampleTimeUs: i * 100000 + (i % 2) * 20000 }));
    expect(analyzeSignals(a, labDefaults).fft).toBeNull();
    a.samples[10].telemetry.nativePathIssuedMs = 100;
    expect(() => analyzeSignals(a, labDefaults)).toThrow();
    expect(() => navigation(a)).toThrow();
  });
});
const fms = `I
1100 Version
CYCLE 2401
ADEP AAAA
ADES BBBB
STAR DEMO1
NUMENR 3
1 AAAA ADEP 0 0 179.99
11 MID DRCT 500 0 180
1 BBBB ADES 0 0 -179.99`;
const field = {
  airport: 'AAAA',
  ident: '09',
  thresholdLat: 0,
  thresholdLon: 0,
  endLat: 0,
  endLon: 0.03,
  widthM: 45,
  displacedM: 100,
};
const runway = { ...field, name: 'AAAA 09', displaced: 100 };
describe('Navigation and airport analysis', () => {
  it('uses short great-circle legs across the date line and signed right offsets', () => {
    const a = flight(
      (i) => ({
        latitudeDegrees: -0.001,
        longitudeDegrees: i <= 100 ? 179.99 + i * 0.0001 : -180 + (i - 100) * 0.0001,
        altitudeFeet: 550,
      }),
      201,
    );
    const plan = parseFms(fms);
    expect(plan.procedures).toEqual(['STAR DEMO1']);
    const r = navigation(a, plan);
    expect(r.plannedM).toBeCloseTo(2223.9, 1);
    expect(r.rows[25].cross).toBeCloseTo(111.195, 2);
    expect(r.rows[175].leg).toBe(2);
    expect(r.points[1].altitudeDeltaFt).toBe(50);
    expect(r.points[0].altitudeDeltaFt).toBeNull();
    expect(r.breaks).toBe(0);
  });
  it('rejects inconsistent plans and degenerate legs', () => {
    for (const invalid of [
      'garbage',
      fms.replace('NUMENR 3', 'NUMENR 4'),
      fms.replace('179.99', '181'),
      fms.replace('500', 'NaN'),
    ])
      expect(() => parseFms(invalid)).toThrow();
    expect(() => navigation(flight(), parseFms(fms.replace('179.99', '180')))).toThrow(/Degenerate/);
  });
  it('separates stops, teleports and missing wheel data from taxi', () => {
    const a = flight(
      (i) => ({
        onGround: i === 14 ? undefined : 1,
        groundSpeedKnots: i === 6 ? 0 : 12,
        longitudeDegrees: 0.000005 * i + (i >= 10 ? 1 : 0),
      }),
      20,
    );
    const r = navigation(a, parseFms(fms));
    expect(r.taxi.map((t) => [t.start, t.end])).toEqual([
      [0, 5],
      [7, 9],
      [10, 13],
      [15, 19],
    ]);
    expect(r.breaks).toBe(1);
    expect(r.pairs).toBe(0);
    expect(r.rmsM).toBeNull();
    expect(r.rows[10].gap).toBe(true);
  });
  it('matches each event independently by track and rejects ambiguous duplicates', () => {
    const a = flight(
      (i) => ({
        onGround: i < 20 || i >= 200 ? 1 : 0,
        longitudeDegrees: i * 0.00005,
        groundTrackTrue: 90,
        headingDegrees: 275,
      }),
      240,
    );
    const other = { ...field, airport: 'BBBB', thresholdLon: 0.009 };
    const ends = [{ ...field, endLon: 0.005 }, other];
    expect(airportEvents(a, ends).map((e) => e.runway?.airport)).toEqual(['AAAA', 'BBBB']);
    expect(airportEvents(a, [...ends, other])[1].runway).toBeNull();
  });
  it('includes the stationary endpoint in elapsed-time comparison', () => {
    const recording = (n: number) =>
      flight(
        (i) => ({ longitudeDegrees: Math.min(100, i) * 0.0001, groundSpeedKnots: i >= 100 ? 0 : 70 }),
        n,
      );
    const r = compareRoutes(recording(110), recording(105));
    expect(r.arrivalDeltaS).toBeCloseTo(0.5);
    expect(r.rows[100].index).toBe(109);
    expect(r.groundSpeedRmsKt).toBe(0);
  });
});
describe('Observed aircraft performance and runway events', () => {
  it('pairs distance and fuel over the same intervals and requires every engine', () => {
    const a = study(
      flight(
        (i) => ({
          engineCount: 2,
          engFlow0: 0.005,
          engFlow1: i === 5 ? undefined : 0.005,
          engThrust0: 1800,
          engThrust1: 1200,
        }),
        11,
      ),
    );
    expect(val(a, 1, 'Paired airborne coverage')).toBeCloseTo(80);
    expect(val(a, 1, 'Paired airborne fuel')).toBeCloseTo(0.008, 5);
    expect(val(a, 1, 'Integrated specific range')).toBeCloseTo(2.5);
    expect(val(a, 1, 'mean thrust')).toBeCloseTo(3);
  });
  it('excludes pre-entry ground motion and measures initial climb', () => {
    const a = study(
      flight(
        (i) => ({
          onGround: i < 20 ? 1 : 0,
          longitudeDegrees: (i - 7) * 0.00005,
          pitchRateDegreesPerSecond: i < 18 ? 0 : 2,
          indicatedAirspeedKnots: 55 + i,
          altitudeFeet: Math.max(0, i - 20),
        }),
        200,
      ),
      options,
      runway,
    );
    expect(val(a, 5, 'Roll above')).toBeCloseTo(72.28, 1);
    expect(val(a, 5, 'Rotation IAS')).toBe(73);
    expect(val(a, 5, 'Initial climb rate')).toBeCloseTo(600);
    expect(val(a, 5, 'Initial climb gradient')).toBeCloseTo(5.48, 2);
  });
  it('bounds deceleration by runway exit and uses available landing distance', () => {
    const a = study(
      flight((i) => ({
        onGround: i >= 20 ? 1 : 0,
        longitudeDegrees: 0.003 + i * 0.00005,
        latitudeDegrees: i > 40 ? 0.00025 : 0,
        groundSpeedKnots: i > 40 ? 1 : 120 - i,
      })),
      options,
      runway,
    );
    expect(val(a, 7, 'Roll endpoint speed')).toBe(80);
    expect(val(a, 7, 'Mean deceleration')).toBeCloseTo(5.14444);
    expect(val(a, 7, 'Runway used at touchdown')).toBeCloseTo(10.655, 1);
    expect(val(a, 7, 'Runway used at 5 kt')).toBeNull();
  });
});
