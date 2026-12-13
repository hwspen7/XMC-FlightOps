import { totalFuel as fuel, gearMinimum, engines } from './airframe';
import type { FlightTelemetry as T } from '@xplane/shared';
import { advisories } from './flightAnalytics';
import {
  contactSequence,
  displacement,
  finite,
  flightEvents,
  intervalSeconds,
  isDriven,
  phase,
  rotationCandidate,
  runwayPosition,
  runwayRoll,
  type FlightPackage,
  type FlightSample,
  type Runway,
} from './flightPackage';

export interface ReviewLimits {
  sink: number;
  bank: number;
  target: number | null;
  tolerance: number;
  gear: boolean;
}
export const defaults: ReviewLimits = { sink: 1000, bank: 15, target: null, tolerance: 10, gear: true };
export interface RunwayRef extends Runway {
  name: string;
  displaced: number;
}
export type Metric = {
  group: string;
  name: string;
  unit: string;
  value: number | null;
  count: number;
  index: number | null;
};
const kt = 1852 / 3600,
  ft = 0.3048,
  g = 9.80665;
const wrap = (angle: number) => (((angle % 360) + 540) % 360) - 180;
const num = (v: unknown) => (finite(v) ? v : null);
const positive = (v: unknown) => (finite(v) && v >= 0 ? v : null);
export function energyHeight(t: T) {
  const v = positive(t.trueAirspeedKnots);
  return v != null && finite(t.altitudeFeet) ? t.altitudeFeet + (v * kt) ** 2 / (2 * g * ft) : null;
}
export function windComponents(t: T, axis: number | null) {
  const speed = positive(t.windSpeedKnots),
    direction = t.windFromTrueDegrees;
  if (speed == null || !finite(direction) || direction < 0 || direction > 360 || !finite(axis)) return null;
  const rad = ((direction - axis) * Math.PI) / 180;
  return { head: speed * Math.cos(rad), cross: speed * Math.sin(rad) };
}
function runwayAxis(r: Runway) {
  const vector = displacement(
    { latitudeDegrees: r.thresholdLat, longitudeDegrees: r.thresholdLon } as T,
    { latitudeDegrees: r.endLat, longitudeDegrees: r.endLon } as T,
  );
  return vector ? (Math.atan2(...vector) * 180) / Math.PI : null;
}
export function gateObservation(s: FlightSample, index: number, gate: number, limits: ReviewLimits) {
  const t = s.telemetry;
  const issues: string[] = [],
    missing: string[] = [];
  function check(name: string, value: unknown, outside: (v: number) => boolean) {
    if (!finite(value)) missing.push(name);
    else if (outside(value)) issues.push(name);
  }
  check('sink', t.verticalSpeedFpm, (v) => v < -limits.sink);
  check('bank', t.rollDegrees, (v) => Math.abs(v) > limits.bank);
  if (limits.target == null) missing.push('IAS target');
  else check('IAS', t.indicatedAirspeedKnots, (v) => Math.abs(v - limits.target!) > limits.tolerance);
  const minGear = gearMinimum(t);
  if (limits.gear && t.gearRetractable !== 0) check('gear', minGear, (v) => v < 0.97);
  return {
    index,
    at: s.at,
    gate,
    agl: num(t.aglFeet),
    ias: num(t.indicatedAirspeedKnots),
    vertical: num(t.verticalSpeedFpm),
    bank: num(t.rollDegrees),
    minGear,
    navDots: t.navLateralValid === 0 ? null : num(t.navDeviationDots),
    gsDots: t.navVerticalValid === 0 ? null : num(t.glideslopeDeviationDots),
    issues,
    missing,
    state: issues.length ? 'Review' : missing.length ? 'Partial' : 'Within settings',
  };
}
function contactReport(samples: FlightSample[], runway: RunwayRef | null) {
  const contacts = contactSequence(samples, flightEvents(samples));
  return contacts.map((e) => {
    const i = e.index,
      t = samples[i].telemetry,
      landing = e.kind === 'Touchdown';
    const pos = runway ? runwayPosition(runway, t) : null;
    const roll = runway && pos?.inside ? runwayRoll(samples, e, runway) : null;
    const axis = runway && pos?.inside ? runwayAxis(runway) : null;
    const wind = windComponents(t, axis);
    let flare: number | null = null,
      signature: number | null = null;
    if (landing) {
      for (let j = i - 1; j >= 0 && samples[i].at - samples[j].at <= 12000; j--) {
        const a = samples[j],
          b = samples[j + 1],
          h = a.telemetry.aglFeet;
        if (!intervalSeconds(a, b) || a.telemetry.onGround !== 0 || !finite(h) || h > 80) break;
        const q = a.telemetry.pitchRateDegreesPerSecond;
        if (finite(q) && q >= 0.6) {
          signature ??= b.at;
          if (signature - a.at >= 300) flare = j;
        } else signature = null;
      }
    }
    const rotation = !landing && e.label !== 'Possible bounce' ? rotationCandidate(samples, i) : null;
    const onset = landing ? flare : rotation;
    let braking: number | null = null,
      reverse: number | null = null,
      maxOffset: number | null = null;
    if (runway && roll)
      for (let j = roll.start; j <= roll.end; j++) {
        const u = samples[j].telemetry;
        const rp = runwayPosition(runway, u);
        if (rp) maxOffset = Math.max(maxOffset ?? 0, Math.abs(rp.right));
        if (!landing) continue;
        if (u.reverseActive === 1) reverse ??= (samples[j].at - samples[i].at) / 1000;
        const brakes = [u.wheelBrakeRatio, u.leftBrakeRatio, u.rightBrakeRatio].filter(finite);
        if (brakes.length) braking = Math.max(braking ?? 0, ...brakes);
      }
    return {
      index: i,
      at: samples[i].at,
      label: e.label,
      classification: e.classification,
      bracketMs: e.bracketMs,
      ias: num(t.indicatedAirspeedKnots),
      groundSpeed: num(t.groundSpeedKnots),
      pitch: num(t.pitchDegrees),
      bank: num(t.rollDegrees),
      preContactVS: landing ? num(samples[i - 1].telemetry.verticalSpeedFpm) : null,
      peakG: e.peakG,
      onsetIndex: onset,
      onsetAgl: onset == null ? null : num(samples[onset].telemetry.aglFeet),
      onsetSeconds: onset == null ? null : (samples[i].at - samples[onset].at) / 1000,
      thresholdM: runway && pos?.inside ? pos.along - runway.displaced : null,
      rightM: pos?.inside ? pos.right : null,
      remainingM: pos?.inside ? pos.remaining : null,
      headingError: finite(axis) && finite(t.headingDegrees) ? wrap(t.headingDegrees - axis) : null,
      headwindKt: wind?.head ?? null,
      crosswindKt: wind?.cross ?? null,
      rollM: roll?.pathM ?? null,
      rollSeconds: roll?.durationS ?? null,
      stopObserved: roll?.stopObserved ?? null,
      maxOffset,
      braking,
      reverseSeconds: reverse,
    };
  });
}
class Stats {
  count = 0;
  sum = 0;
  squares = 0;
  min = Infinity;
  max = -Infinity;
  lo = 0;
  hi = 0;
  add(x: unknown, i: number) {
    if (!finite(x)) return;
    this.count++;
    this.sum += x;
    this.squares += x * x;
    if (x < this.min) {
      this.min = x;
      this.lo = i;
    }
    if (x > this.max) {
      this.max = x;
      this.hi = i;
    }
  }
}
type Segment = {
  label: string;
  start: number;
  end: number;
  seconds: number;
  distanceNm: number;
  positionSeconds: number;
  fuelKg: number;
  fuelSeconds: number;
};
type Episode = { name: string; start: number; end: number; seconds: number; open: boolean };
const segment = (label: string, i: number): Segment => ({
  label,
  start: i,
  end: i,
  seconds: 0,
  distanceNm: 0,
  positionSeconds: 0,
  fuelKg: 0,
  fuelSeconds: 0,
});
const difference = (a: unknown, b: unknown) => (finite(a) && finite(b) ? a - b : null);
const absolute = (x: unknown) => (finite(x) ? Math.abs(x) : null);
function drivenError(s: FlightSample) {
  const r = s.reference,
    t = s.telemetry;
  if (
    !r ||
    !r.target ||
    !Number.isSafeInteger(r.issued) ||
    r.issued !== t.nativePathIssuedMs ||
    r.mode !== s.mode
  )
    return null;
  const p = r.target;
  const d = displacement({ latitudeDegrees: p.lat, longitudeDegrees: p.lon } as T, t);
  const dh =
    finite(t.altitudeFeet) && finite(p.mslM) && !p.ground && !p.terrain ? t.altitudeFeet * ft - p.mslM : null;
  const heading =
    s.mode === 'physics'
      ? difference(t.groundTrackTrue, p.track)
      : difference(t.headingDegrees, p.heading ?? p.track);
  return {
    horizontal: d ? Math.hypot(...d) : null,
    vertical: dh,
    heading: heading == null ? null : wrap(heading),
    bank: difference(t.rollDegrees, p.roll),
    pitch: difference(t.pitchDegrees, p.pitch),
  };
}

export function reviewFlight(
  archive: FlightPackage,
  limits: ReviewLimits = defaults,
  runway: RunwayRef | null = null,
) {
  const s = archive.samples;
  if (!s.length) throw Error('Empty flight');
  const driven = s.some(isDriven),
    unmarked = s.some((p) => !p.mode);
  const modes = [...new Set(s.map((p) => p.mode ?? 'unmarked'))];
  const start = s[0].at,
    end = s[s.length - 1].at;
  const gates: ReturnType<typeof gateObservation>[] = [];
  const phases: Segment[] = [],
    episodes: Episode[] = [],
    metrics: Metric[] = [];
  const open = new Map<number, Episode>();
  const data: Record<string, Stats> = {};
  const stat = (key: string) => data[key] ?? (data[key] = new Stats());
  let seconds = 0,
    dist = 0,
    posTime = 0,
    fuelKg = 0,
    fuelTime = 0,
    gaps = 0,
    longestGap = 0,
    missingPackets = 0;
  let paired = 0,
    implausible = 0,
    sourceIntervals = 0,
    validPositions = 0,
    flagSamples = 0;
  let lastGate = 0,
    powerTime = 0,
    energyChange = 0;
  const profile: {
    index: number;
    at: number;
    alt: number | null;
    energy: number | null;
    error: number | null;
    breakBefore: boolean;
  }[] = [];
  let broken = true;
  for (let i = 0; i < s.length; i++) {
    const p = s[i],
      t = p.telemetry,
      a = s[i - 1],
      u = a?.telemetry;
    let dt = a ? intervalSeconds(a, p) : null;
    const alt = num(t.altitudeFeet);
    if (
      finite(t.latitudeDegrees) &&
      Math.abs(t.latitudeDegrees) <= 90 &&
      finite(t.longitudeDegrees) &&
      Math.abs(t.longitudeDegrees) <= 180
    )
      validPositions++;
    const ref = p.reference?.target,
      prev = a?.reference?.target;
    if (
      driven &&
      a &&
      (!ref ||
        !prev ||
        p.reference?.session !== a.reference?.session ||
        ref.at < prev.at ||
        ref.at - prev.at > 5000)
    )
      dt = null;
    let distance: number | null = null;
    if (dt != null) {
      const delta = displacement(u, t);
      if (delta) {
        distance = Math.hypot(...delta);
        if (distance > 100 + dt * (driven ? 1800 : 450)) {
          implausible++;
          dt = null;
        }
      }
    }
    if (a && dt == null) {
      gaps++;
      broken = true;
      longestGap = Math.max(longestGap, (p.at - a.at) / 1000);
      if (finite(t.nativeSampleSequence) && finite(u.nativeSampleSequence))
        missingPackets += Math.max(0, t.nativeSampleSequence - u.nativeSampleSequence - 1);
      open.clear();
      lastGate = 0;
    }
    const label = driven
      ? ref?.rate === 0
        ? 'Hold'
        : ref?.ground
          ? 'Surface track'
          : ref
            ? 'Airborne track'
            : 'Unmatched'
      : phase(t);
    let section = phases.at(-1);
    if (!section || section.label !== label || dt == null) {
      section = segment(label, i);
      phases.push(section);
    }
    section.end = i;
    const energy = driven ? null : energyHeight(t);
    const err = driven || p.mode === 'physics' ? drivenError(p) : null;
    if (i % Math.ceil(s.length / 800) === 0 || i === s.length - 1) {
      profile.push({ index: i, at: p.at, alt, energy, error: err?.horizontal ?? null, breakBefore: broken });
      broken = false;
    }
    if (err) {
      paired++;
      for (const [name, value] of Object.entries(err))
        stat(p.mode === 'physics' ? 'route_' + name : name).add(absolute(value), i);
    }
    stat('altitude').add(alt, i);
    if (dt != null) {
      if (finite(t.nativeSampleTimeUs)) sourceIntervals++;
      seconds += dt;
      section.seconds += dt;
      if (distance != null) {
        dist += distance;
        posTime += dt;
        section.distanceNm += distance / 1852;
        section.positionSeconds += dt;
      }
      if (!driven) {
        const f = fuel(t),
          old = fuel(u);
        if (f != null && old != null) {
          const kg = (dt * (f + old)) / 2;
          fuelKg += kg;
          fuelTime += dt;
          section.fuelKg += kg;
          section.fuelSeconds += dt;
        }
        const before = energyHeight(u);
        if (before != null && energy != null) {
          const de = (energy - before) * ft * g;
          stat('energyRate').add(de / dt, i);
          energyChange += de;
          powerTime += dt;
        }
        const speed = difference(t.groundSpeedKnots, u.groundSpeedKnots);
        if (speed != null && t.onGround === 1 && u.onGround === 1) stat('accel').add((speed * kt) / dt, i);
        const h = t.aglFeet,
          h0 = u.aglFeet;
        if (t.onGround === 0 && u.onGround === 0 && finite(h) && finite(h0)) {
          if (h > lastGate + 100) lastGate = 0;
          for (const gate of [1000, 500])
            if (
              h0 > gate &&
              h <= gate &&
              lastGate !== gate &&
              finite(t.verticalSpeedFpm) &&
              t.verticalSpeedFpm < 0
            ) {
              gates.push(gateObservation(p, i, gate, limits));
              lastGate = gate;
            }
        } else lastGate = 0;
        for (const field of [
          'rollRateDegreesPerSecond',
          'pitchRateDegreesPerSecond',
          'yawRateDegreesPerSecond',
        ] as const) {
          const v = difference(t[field], u[field]);
          if (v != null) stat(field).add(Math.abs(v / dt), i);
        }
      }
    }
    if (driven) continue;
    const flags = t.nativeAlertFlags;
    if (finite(flags) && Number.isInteger(flags) && flags >= 0 && flags <= 2047) {
      flagSamples++;
      for (let bit = 0; bit < advisories.length; bit++) {
        const e = open.get(bit);
        if (flags & (1 << bit)) {
          if (e) {
            e.end = i;
            e.seconds += dt ?? 0;
          } else {
            const event = { name: advisories[bit], start: i, end: i, seconds: 0, open: true };
            episodes.push(event);
            open.set(bit, event);
          }
        } else if (e) {
          e.open = false;
          open.delete(bit);
        }
      }
    } else open.clear();
    stat('energy').add(energy, i);
    stat('gs').add(positive(t.groundSpeedKnots), i);
    stat('bank').add(absolute(t.rollDegrees), i);
    stat('pitch').add(t.pitchDegrees, i);
    stat('vertical').add(t.verticalSpeedFpm, i);
    stat('aoa').add(t.angleOfAttackDegrees, i);
    stat('beta').add(absolute(t.sideslipDegrees), i);
    stat('load').add(t.normalLoadG, i);
    if ((engines(t) ?? 2) === 2) stat('n1').add(absolute(difference(t.n1LeftPercent, t.n1RightPercent)), i);
    if ((engines(t) ?? 2) === 2) stat('egt').add(absolute(difference(t.egtLeftC, t.egtRightC)), i);
    stat('e1').add(t.egtLeftC, i);
    if ((engines(t) ?? 2) > 1) stat('e2').add(t.egtRightC, i);
    stat('wind').add(positive(t.windSpeedKnots), i);
    stat('oat').add(t.outsideAirTempC, i);
    for (const axis of ['Roll', 'Pitch'] as const)
      stat(axis).add(
        difference(
          t[('simJoystick' + axis + 'Ratio') as keyof T],
          t[('nativeCommand' + axis + 'Ratio') as keyof T],
        ),
        i,
      );
  }
  function add(
    group: string,
    name: string,
    unit: string,
    value: number | null,
    count: number,
    index: number | null = null,
  ) {
    metrics.push({ group, name, unit, value: num(value), count, index });
  }
  function measure(
    group: string,
    key: string,
    name: string,
    unit: string,
    kind: 'max' | 'min' | 'rms' | 'mean' = 'max',
  ) {
    const m = stat(key);
    const value =
      kind === 'mean' ? m.sum / m.count : kind === 'rms' ? Math.sqrt(m.squares / m.count) : m[kind];
    add(
      group,
      name,
      unit,
      m.count ? value : null,
      m.count,
      !m.count ? null : kind === 'max' ? m.hi : kind === 'min' ? m.lo : null,
    );
  }
  const performance = driven ? 'Path reproduction' : 'Performance';
  add(performance, 'Continuous capture', 's', seconds || null, s.length - 1 - gaps);
  add(performance, 'Observed path', 'NM', posTime ? dist / 1852 : null, validPositions);
  measure(performance, 'altitude', 'Highest altitude', 'ft MSL');
  if (driven) {
    for (const [key, label, unit] of [
      ['horizontal', 'Horizontal', 'm'],
      ['vertical', 'Vertical', 'm'],
      ['heading', 'Heading', '°'],
      ['bank', 'Bank', '°'],
      ['pitch', 'Pitch', '°'],
    ]) {
      measure('Command to readback', key, label + ' RMS', unit, 'rms');
      measure('Command to readback', key, label + ' maximum error', unit);
    }
  } else {
    measure(performance, 'gs', 'Peak ground speed', 'kt');
    measure(performance, 'vertical', 'Peak climb rate', 'ft/min');
    measure(performance, 'vertical', 'Lowest vertical speed', 'ft/min', 'min');
    measure('Ground movement', 'accel', 'Peak acceleration', 'm/s²');
    measure('Ground movement', 'accel', 'Minimum acceleration', 'm/s²', 'min');
    measure('Dynamics', 'bank', 'Maximum absolute bank', '°');
    measure('Dynamics', 'pitch', 'Peak pitch', '°');
    measure('Dynamics', 'aoa', 'Peak angle of attack', '°');
    measure('Dynamics', 'beta', 'Maximum absolute sideslip', '°');
    measure('Dynamics', 'load', 'Peak normal load', 'g');
    measure('Dynamics', 'load', 'Minimum normal load', 'g', 'min');
    for (const axis of ['Roll', 'Pitch', 'Yaw'])
      measure(
        'Dynamics',
        axis.toLowerCase() + 'RateDegreesPerSecond',
        axis + ' acceleration RMS',
        '°/s²',
        'rms',
      );
    for (const axis of ['Roll', 'Pitch']) {
      measure('Control tracking', axis, axis + ' input error RMS', 'ratio', 'rms');
      measure('Control tracking', axis, axis + ' input bias', 'ratio', 'mean');
    }
    measure('Energy', 'energy', 'Maximum energy height', 'ft');
    add(
      'Energy',
      'Mean specific power',
      'W/kg',
      powerTime ? energyChange / powerTime : null,
      stat('energyRate').count,
    );
    measure('Energy', 'energyRate', 'Specific power RMS', 'W/kg', 'rms');
    add(
      'Propulsion',
      'Integrated fuel flow',
      'kg',
      fuelTime ? fuelKg : null,
      s.filter((p) => fuel(p.telemetry) != null).length,
    );
    measure('Propulsion', 'n1', 'Maximum N1 split', 'pp');
    measure('Propulsion', 'egt', 'Maximum EGT split', '°C');
    measure('Propulsion', 'e1', 'Engine 1 peak EGT', '°C');
    measure('Propulsion', 'e2', 'Engine 2 peak EGT', '°C');
    measure('Environment', 'wind', 'Peak effective wind', 'kt');
    measure('Environment', 'oat', 'Minimum outside temperature', '°C', 'min');
  }
  if (!driven && modes.includes('physics')) {
    for (const [key, unit] of [
      ['horizontal', 'm'],
      ['vertical', 'm'],
      ['heading', '°'],
    ]) {
      const label = key === 'heading' ? 'Ground track' : key === 'vertical' ? 'Vertical' : 'Horizontal';
      measure('Flight vs route', 'route_' + key, label + ' RMS', unit, 'rms');
      measure('Flight vs route', 'route_' + key, label + ' maximum error', unit);
    }
  }
  const contacts = driven ? [] : contactReport(s, runway);
  const reference = s.find((x) => x.reference)?.reference;
  return {
    aircraft: archive.aircraft,
    playerModel: archive.playerModel,
    source: archive.source,
    modes,
    driven,
    unmarked,
    identity: reference
      ? { callsign: reference.callsign, hex: reference.hex, session: reference.session }
      : null,
    integrity: archive.integrity,
    complete: archive.complete,
    reason: archive.reason,
    segment: !!archive.segment,
    start,
    end,
    samples: s.length,
    quality: {
      seconds,
      posTime,
      fuelTime,
      validPositions,
      gaps,
      longestGap,
      missingPackets,
      implausible,
      sourceIntervals,
      paired,
      flagSamples,
    },
    limits,
    runway,
    phases,
    gates,
    episodes,
    contacts,
    metrics,
    profile,
  };
}
export type Review = ReturnType<typeof reviewFlight>;

export function compareReviews(a: Review, b: Review) {
  if (
    a.aircraft !== b.aircraft ||
    a.aircraft === 'UNKNOWN' ||
    a.driven !== b.driven ||
    a.modes.slice().sort().join() !== b.modes.slice().sort().join()
  )
    throw Error('Match the aircraft type and source modes before comparing recordings.');
  return a.metrics.map((metric) => {
    const other = b.metrics.find(
      (m) => m.name === metric.name && m.group === metric.group && m.unit === metric.unit,
    );
    return {
      group: metric.group,
      name: metric.name,
      unit: metric.unit,
      primary: metric.value,
      baseline: other?.value ?? null,
      delta: difference(metric.value, other?.value),
    };
  });
}

function csvValue(x: unknown) {
  if (x == null) return '';
  const raw = String(x);
  const safe = typeof x === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function reviewCsv(a: Review, b?: Review, route?: import('./routeComparison').RouteComparison | null) {
  const output: unknown[][] = [
    ['recording', 'section', 'event', 'field', 'value', 'unit', 'sample_index', 'capture_ms', 'count'],
  ];
  function rows(r: Review, tag: string) {
    const write = (section: string, event: string, values: object, index?: number, at?: number) => {
      for (const [key, val] of Object.entries(values))
        output.push([tag, section, event, key, Array.isArray(val) ? val.join(' | ') : val, '', index, at]);
    };
    const {
      metrics,
      profile,
      phases,
      episodes,
      gates,
      contacts,
      limits,
      identity,
      quality,
      runway,
      ...source
    } = r;
    write('Recording', '', source);
    write('Quality', '', quality);
    write('Settings', '', limits);
    if (identity) write('Reference', '', identity);
    if (runway) write('Runway', '', runway);
    for (const m of metrics) output.push([tag, m.group, '', m.name, m.value, m.unit, m.index, '', m.count]);
    for (const p of phases) write('Segment', p.label, p, p.start);
    for (const p of episodes) write('Advisory', p.name, p, p.start);
    for (const p of gates) write('Gate', String(p.gate), p, p.index, p.at);
    for (const p of contacts) write('Contact', p.label, p, p.index, p.at);
  }
  rows(a, 'A');
  if (b) {
    rows(b, 'B');
    if (route) {
      for (const point of route.rows)
        for (const [key, unit] of [
          ['horizontalM', 'm'],
          ['elapsedDeltaS', 's'],
          ['groundSpeedDeltaKt', 'kt'],
          ['verticalFt', 'ft'],
          ['altA', 'ft'],
          ['altB', 'ft'],
        ] as const)
          output.push(['A vs B', 'Aligned route', point.percent + '%', key, point[key], unit, point.index]);
    } else for (const m of compareReviews(a, b)) output.push(['A - B', m.group, '', m.name, m.delta, m.unit]);
  }
  return output.map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n';
}
