import type { FlightTelemetry as T } from '@xplane/shared';
import { engine, engines, totalFuel } from './airframe';
import { defaults, energyHeight, gateObservation, reviewFlight, type RunwayRef } from './engineering';
import {
  displacement,
  distance,
  finite,
  intervalSeconds,
  phase,
  sourceTimedWindow,
  stepTracking,
  runwayPosition,
  type FlightPackage,
} from './flightPackage';
import { identify } from './identification';

export const panels = [
  'Flight Overview',
  'Flight Performance',
  'Flight Dynamics',
  'Flight Control',
  'Energy Management',
  'Takeoff Analysis',
  'Approach Analysis',
  'Landing Analysis',
  'Propulsion Analysis',
  'Atmospheric Analysis',
  'Flight Comparison',
  'Event Analysis',
  'Engineering Reports',
] as const;
export const settings = {
  ...defaults,
  glide: 3,
  threshold: 50,
  dots: 1,
  left: null as number | null,
  right: null as number | null,
};
export type Options = typeof settings;
type Value = number | null | undefined;
type Point = { i: number; v: number; breakBefore: boolean };
export type Track = {
  name: string;
  unit: string;
  count: number;
  low: Point | null;
  high: Point | null;
  mean: number | null;
  rms: number | null;
  points: Point[];
};
type Row = { name: string; value: number | null; unit: string; index: number | null; note: string };
type Group = { measures: Row[]; traces: Track[] };
const kt = 1852 / 3600,
  ft = 0.3048,
  g = 9.80665;
const safe = (x: Value) => (finite(x) ? x : null);
const abs = (x: Value) => (finite(x) ? Math.abs(x) : null);
const diff = (a: Value, b: Value) => (finite(a) && finite(b) ? a - b : null);
const ratio = (a: Value, b: Value, k = 1) => (finite(a) && finite(b) && b > 0 ? (a * k) / b : null);
function density(t: T) {
  if (finite(t.airDensity) && t.airDensity > 0) return t.airDensity;
  return finite(t.ambientPa) && t.ambientPa > 0 && finite(t.outsideAirTempC) && t.outsideAirTempC > -273.15
    ? t.ambientPa / (287.05 * (273.15 + t.outsideAirTempC))
    : null;
}
function windChange(t: T, u: T) {
  if (
    !finite(t.windSpeedKnots) ||
    !finite(u.windSpeedKnots) ||
    !finite(t.windFromTrueDegrees) ||
    !finite(u.windFromTrueDegrees)
  )
    return null;
  const a = t.windSpeedKnots,
    b = u.windSpeedKnots;
  return Math.sqrt(
    Math.max(
      0,
      a * a + b * b - 2 * a * b * Math.cos(((t.windFromTrueDegrees - u.windFromTrueDegrees) * Math.PI) / 180),
    ),
  );
}
function reference(t: T, r: RunwayRef | null, o: Options) {
  if (!r) return null;
  const x = runwayPosition(r, t);
  if (!x || Math.abs(x.right) > 2500 || x.along > r.displaced || r.displaced - x.along > 40000) return null;
  return o.threshold + ((r.displaced - x.along) * Math.tan((o.glide * Math.PI) / 180)) / ft;
}
function wheels(t: T, o: Options) {
  const slots = Array.from({ length: 10 }, (_, i) => i).filter(
    (i) => (t[`wheelRadius${i}`] ?? 0) > 0 && finite(t[`wheelX${i}`]),
  );
  const sorted = slots.sort((a, b) => t[`wheelX${a}`]! - t[`wheelX${b}`]!);
  const a = sorted[0],
    b = sorted.at(-1);
  return [
    o.left ?? (a != null && t[`wheelX${a}`]! < -0.1 ? a : null),
    o.right ?? (b != null && t[`wheelX${b}`]! > 0.1 ? b : null),
  ];
}

export function study(archive: FlightPackage, o: Options = settings, runway: RunwayRef | null = null) {
  const review = reviewFlight(archive, o, runway);
  const groups: Group[] = panels.map(() => ({ measures: [], traces: [] }));
  const s = archive.samples,
    first = s[0].telemetry;
  const add = (
    group: number,
    name: string,
    value: Value,
    unit = '',
    index: number | null = null,
    note = '',
  ) => groups[group].measures.push({ name, value: safe(value), unit, index, note });
  const breaks = new Uint32Array(s.length);
  const step = Math.ceil(s.length / 480);
  // One pass per signal. Retain temporal extrema per display bucket and full-resolution statistics.
  function trace(group: number, name: string, unit: string, read: (t: T, i: number) => Value) {
    let count = 0,
      sum = 0,
      sq = 0,
      low: Point | null = null,
      high: Point | null = null;
    const points: Point[] = [];
    let lo: Point | null = null,
      hi: Point | null = null,
      broken = true;
    function flush() {
      if (lo && hi) {
        const a = lo.i < hi.i ? lo : hi,
          b = a === lo ? hi : lo;
        points.push({ ...a, breakBefore: broken });
        if (b.i !== a.i) points.push(b);
        broken = false;
        lo = hi = null;
      }
    }
    for (let i = 0; i < s.length; i++) {
      if (i % step === 0) flush();
      const v = read(s[i].telemetry, i);
      if (!finite(v) || breaks[i] !== breaks[i - 1]) {
        // Multiple breaks within one display bucket must not generate an
        // unbounded SVG for a sparse recording.
        if (points.length > 2400) {
          lo = hi = null;
        } else flush();
        broken = true;
      }
      if (!finite(v)) continue;
      count++;
      sum += v;
      sq += v * v;
      if (!lo || v < lo.v) lo = { i, v, breakBefore: false };
      if (!hi || v > hi.v) hi = { i, v, breakBefore: false };
      if (!low || v < low.v) low = lo;
      if (!high || v > high.v) high = hi;
    }
    flush();
    const track = {
      name,
      unit,
      count,
      mean: count ? sum / count : null,
      rms: count ? Math.sqrt(sq / count) : null,
      low,
      high,
      points,
    };
    groups[group].traces.push(track);
    return track;
  }
  const dt = new Float64Array(s.length);
  for (let i = 1; i < s.length; i++) {
    dt[i] = intervalSeconds(s[i - 1], s[i]) ?? 0;
    const a = s[i - 1].telemetry,
      t = s[i].telemetry;
    if (
      dt[i] &&
      finite(a.latitudeDegrees) &&
      finite(a.longitudeDegrees) &&
      finite(t.latitudeDegrees) &&
      finite(t.longitudeDegrees) &&
      distance(s, i - 1, i) == null
    )
      dt[i] = 0;
    breaks[i] = breaks[i - 1] + (dt[i] ? 0 : 1);
  }
  const result = { groups, review, options: o, runway, engineCount: engines(first), slots: wheels(first, o) };
  add(0, 'Covered time', review.quality.seconds, 's');
  add(0, 'Continuity breaks', review.quality.gaps);
  add(0, 'Position coverage', (review.quality.validPositions * 100) / s.length, '%');
  trace(0, 'Altitude', 'ft MSL', (t) => t.altitudeFeet);
  if (review.driven) {
    for (const m of review.metrics) add(0, m.name, m.value, m.unit, m.index);
    trace(0, 'Command altitude', 'ft MSL', (_, i) => {
      const v = s[i].reference?.target;
      return v && !v.ground && !v.terrain ? v.mslM / ft : null;
    });

    trace(11, 'Horizontal readback error', 'm', (t, i) => {
      const target = s[i].reference?.target;
      if (!target || s[i].reference?.issued !== t.nativePathIssuedMs) return null;
      const d = displacement({ latitudeDegrees: target.lat, longitudeDegrees: target.lon } as T, t);
      return d ? Math.hypot(...d) : null;
    });
    add(11, 'Unmatched samples', review.samples - review.quality.paired);
    return result;
  }
  const n = engines(first);
  const rated = s.some((x) => finite(x.telemetry.simRate) && Math.abs(x.telemetry.simRate - 1) > 0.05);
  add(
    0,
    'Nonstandard simulation rate',
    rated ? 1 : 0,
    'flag',
    null,
    rated ? 'Interpret fuel and elapsed time with caution' : 'Normal rate assumed when missing',
  );
  trace(0, 'Simulation rate', '×', (t) => t.simRate);
  const normal = (t: T) => Math.abs((t.simRate ?? 1) - 1) < 0.05;
  const airborne = (t: T) => t.onGround === 0;
  const rate = (i: number, read: (t: T) => Value) =>
    dt[i] && normal(s[i].telemetry) && normal(s[i - 1].telemetry)
      ? ratio(diff(read(s[i].telemetry), read(s[i - 1].telemetry)), dt[i])
      : null;
  const range = (t: T) => ratio(t.groundSpeedKnots, totalFuel(t), 1 / 3600);
  const approach = (t: T) =>
    airborne(t) &&
    finite(t.aglFeet) &&
    t.aglFeet >= 0 &&
    t.aglFeet <= 1000 &&
    finite(t.verticalSpeedFpm) &&
    t.verticalSpeedFpm < 0;
  trace(0, 'Indicated airspeed', 'kt', (t) => t.indicatedAirspeedKnots);
  trace(0, 'Normal load', 'g', (t) => t.normalLoadG);
  trace(0, 'Ground speed', 'kt', (t) => t.groundSpeedKnots);
  trace(1, 'Climb gradient', '%', (t) =>
    airborne(t) && (t.groundSpeedKnots ?? 0) > 5
      ? ratio(t.verticalSpeedFpm, t.groundSpeedKnots, (ft * 100) / (60 * kt))
      : null,
  );
  trace(1, 'Lift / drag', 'ratio', (t) => (airborne(t) ? ratio(t.liftN, t.dragN) : null));
  trace(1, 'Cruise specific range', 'NM/kg', (t) => (phase(t) === 'Cruise' ? range(t) : null));
  trace(1, 'IAS above stall reference', 'kt', (t) =>
    airborne(t) && finite(t.flapDeployRatio)
      ? diff(t.indicatedAirspeedKnots, (t.flapDeployRatio > 0.3 ? t.speedVsoKnots : t.speedVsKnots) || null)
      : null,
  );
  trace(1, 'Margin to Vne', 'kt', (t) =>
    (t.speedVneKnots ?? 0) > 0 ? diff(t.speedVneKnots, t.indicatedAirspeedKnots) : null,
  );
  trace(1, 'Margin to Vfe with flaps', 'kt', (t) =>
    (t.flapDeployRatio ?? 0) > 0.01 && (t.speedVfeKnots ?? 0) > 0
      ? diff(t.speedVfeKnots, t.indicatedAirspeedKnots)
      : null,
  );
  trace(1, 'Indicated airspeed', 'kt', (t) => t.indicatedAirspeedKnots);
  trace(1, 'Normal load', 'g', (t) => t.normalLoadG);
  trace(1, 'Angle of attack', '°', (t) => (airborne(t) ? t.angleOfAttackDegrees : null));
  trace(1, 'Sideslip', '°', (t) => (airborne(t) ? t.sideslipDegrees : null));
  trace(1, 'True airspeed', 'kt', (t) => t.trueAirspeedKnots);
  trace(1, 'Energy height', 'ft', energyHeight);
  trace(1, 'Specific excess power', 'm/s', (t, i) => {
    const change = rate(i, energyHeight);
    return airborne(t) && s[i - 1]?.telemetry.onGround === 0 && finite(change) ? change * ft : null;
  });
  const net = (t: T) => {
    const count = engines(t);
    if (!count) return null;
    let sum = 0;
    for (let j = 0; j < count; j++) {
      const thrust = engine(t, 'engThrust', j);
      if (thrust == null) return null;
      sum += thrust;
    }
    return sum;
  };
  trace(1, 'Total thrust', 'kN', (t) => {
    const f = net(t);
    return f == null ? null : f / 1000;
  });
  trace(1, 'Thrust / weight', 'ratio', (t) => ratio(net(t), t.grossWeightKg, 1 / g));
  trace(1, 'Propulsive power proxy', 'kW', (t) => {
    const f = net(t);
    return f != null && airborne(t) && finite(t.trueAirspeedKnots) && t.trueAirspeedKnots >= 0
      ? (f * t.trueAirspeedKnots * kt) / 1000
      : null;
  });
  // Pair fuel with distance over exactly the same observed intervals.
  const bands = new Map<
    number,
    { seconds: number; nm: number; fuel: number; thrust: number; thrustTime: number; first: number }
  >();
  let observed = 0,
    covered = 0,
    burn = 0,
    nm = 0;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1].telemetry,
      b = s[i].telemetry,
      d = dt[i];
    if (!d || !airborne(a) || !airborne(b) || !normal(a) || !normal(b)) continue;
    observed += d;
    const fa = totalFuel(a),
      fb = totalFuel(b),
      va = a.groundSpeedKnots,
      vb = b.groundSpeedKnots;
    if (fa == null || fb == null || !finite(va) || !finite(vb) || va < 0 || vb < 0) continue;
    const kg = d * (fa + fb) * 0.5,
      dist = (d * (va + vb)) / 7200;
    nm += dist;
    burn += kg;
    covered += d;
    if (!finite(a.indicatedAirspeedKnots) || !finite(b.indicatedAirspeedKnots)) continue;
    const k = 10 * Math.floor((a.indicatedAirspeedKnots + b.indicatedAirspeedKnots) / 20);
    const band = bands.get(k) ?? { seconds: 0, nm: 0, fuel: 0, thrust: 0, thrustTime: 0, first: i };
    band.seconds += d;
    band.nm += dist;
    band.fuel += kg;
    const x = net(a),
      y = net(b);
    if (x != null && y != null) {
      band.thrust += (d * (x + y)) / 2000;
      band.thrustTime += d;
    }
    bands.set(k, band);
  }
  add(
    1,
    'Paired airborne coverage',
    ratio(covered, observed, 100),
    '%',
    null,
    'Valid fuel flow and ground speed at both endpoints, normal rate',
  );
  add(1, 'Paired airborne fuel', covered ? burn : null, 'kg');
  add(1, 'Paired ground distance', covered ? nm : null, 'NM');
  add(
    1,
    'Integrated specific range',
    ratio(nm, burn),
    'NM/kg',
    null,
    'Wind dependent, over paired airborne intervals',
  );
  for (const [k, b] of [...bands].sort(([a], [b]) => a - b)) {
    const label = k + '–' + (k + 10) + ' kt IAS';
    add(
      1,
      label + ' · observed range',
      ratio(b.nm, b.fuel),
      'NM/kg',
      b.first,
      b.seconds.toFixed(1) + ' s of paired observations',
    );
    add(
      1,
      label + ' · mean thrust',
      ratio(b.thrust, b.thrustTime),
      'kN',
      b.first,
      b.thrustTime.toFixed(1) + ' s with all engine channels',
    );
  }
  trace(1, 'Mach', 'M', (t) => t.machNumber);
  trace(1, 'Vertical speed', 'ft/min', (t) => t.verticalSpeedFpm);
  for (const axis of ['x', 'y', 'z'] as const) {
    trace(2, 'Local velocity ' + axis, 'm/s', (t) => t[`localV${axis}`]);
    trace(2, 'Local acceleration ' + axis, 'm/s²', (t) => t[`localA${axis}`]);
  }
  for (const axis of ['roll', 'pitch', 'yaw'] as const) {
    trace(2, axis + ' rate', '°/s', (t) => t[`${axis}RateDegreesPerSecond`]);
    trace(2, axis + ' moment', 'N·m', (t) => t[`${axis}MomentNm`]);
  }
  trace(2, 'Angle of attack', '°', (t) => t.angleOfAttackDegrees);
  trace(2, 'Sideslip', '°', (t) => t.sideslipDegrees);
  trace(2, 'Bank', '°', (t) => t.rollDegrees);
  trace(2, 'Pitch', '°', (t) => t.pitchDegrees);
  trace(2, 'Heading', '°T', (t) => t.headingDegrees);
  trace(2, 'Side force', 'N', (t) => t.sideN);
  for (const pitch of [true, false]) {
    let sx = 0,
      sy = 0,
      xx = 0,
      xy = 0,
      k = 0;
    for (const { telemetry: t } of s) {
      const x = pitch ? t.angleOfAttackDegrees : t.sideslipDegrees,
        y = pitch ? t.pitchMomentNm : t.yawMomentNm;
      const u = pitch ? t.effectivePitchRatio : t.rudderRatio,
        w = pitch ? t.pitchRateDegreesPerSecond : t.yawRateDegreesPerSecond;
      const q = finite(t.trueAirspeedKnots)
        ? ratio(y, 0.5 * (density(t) ?? 0) * (t.trueAirspeedKnots * kt) ** 2)
        : null;
      if (
        airborne(t) &&
        t.autopilotServosOn === 0 &&
        finite(x) &&
        finite(q) &&
        finite(u) &&
        Math.abs(u) < 0.05 &&
        finite(w) &&
        Math.abs(w) < 2
      ) {
        sx += x;
        sy += q;
        xx += x * x;
        xy += x * q;
        k++;
      }
    }
    add(
      2,
      pitch ? 'Pitch moment / dynamic pressure vs α' : 'Yaw moment / dynamic pressure vs β',
      k >= 30 && xx - (sx * sx) / k > 0.04 * k ? (xy - (sx * sy) / k) / (xx - (sx * sx) / k) : null,
      'm³/°',
      null,
      k + ' near-neutral samples · observational slope',
    );
  }
  for (const axis of ['Roll', 'Pitch', 'Yaw'] as const) {
    const id = identify(s, axis);
    const reason = id
      ? 'Fit over selected window'
      : 'Select a regularly sampled manual airborne interval with varying rates';
    add(
      2,
      axis + ' natural frequency',
      id?.hz,
      'Hz',
      null,
      id && !id.hz ? 'No resolved oscillatory pair' : reason,
    );
    add(2, axis + ' damping ratio', id?.damping);
    add(3, axis + ' model fit', id?.fit, 'R²', null, reason);
    add(3, axis + ' lag coefficient 1', id?.a);
    add(3, axis + ' lag coefficient 2', id?.b);
    add(3, axis + ' input coefficient', id?.gain, '°/s');
    if (axis === 'Yaw') {
      trace(3, 'Rudder', 'ratio', (t) => t.rudderRatio);
      continue;
    }
    const key = axis === 'Roll' ? 'simJoystickRollRatio' : 'simJoystickPitchRatio';
    const cmd = axis === 'Roll' ? 'nativeCommandRollRatio' : 'nativeCommandPitchRatio';
    trace(3, axis + ' input', 'ratio', (t) => t[key]);
    trace(3, axis + ' command', 'ratio', (t) => t[cmd]);
    trace(3, axis + ' tracking error', 'ratio', (t) => diff(t[key], t[cmd]));
    let response: ReturnType<typeof stepTracking> = null;
    for (let end = s.length; end >= 30 && !response; end -= 980) {
      const segment = s.slice(Math.max(0, end - 1024), end);
      const timed = segment[0].telemetry.nativeSampleTimeUs != null ? sourceTimedWindow(segment) : segment;
      if (segment.every((p, j) => !j || intervalSeconds(segment[j - 1], p)))
        response = stepTracking(timed, axis);
    }
    add(3, axis + ' overshoot', response?.overshootPercent, '%', null, 'Last sustained native command step');
    add(3, axis + ' time to 90%', response?.riseMs, 'ms');
    add(3, axis + ' settling time ±5%', response?.settlingMs, 'ms');
  }
  trace(4, 'Total energy height', 'ft', energyHeight);
  trace(4, 'Potential height', 'ft', (t) => t.altitudeFeet);
  trace(4, 'Kinetic height', 'ft', (t) => diff(energyHeight(t), t.altitudeFeet));
  trace(4, 'Specific power', 'W/kg', (_, i) => {
    const v = rate(i, energyHeight);
    return v == null ? null : v * ft * g;
  });
  trace(4, 'Potential power', 'W/kg', (_, i) => {
    const v = rate(i, (t) => t.altitudeFeet);
    return v == null ? null : v * ft * g;
  });
  trace(4, 'Kinetic power', 'W/kg', (_, i) => {
    const v = rate(i, (t) => diff(energyHeight(t), t.altitudeFeet));
    return v == null ? null : v * ft * g;
  });
  trace(4, 'Climb power / shaft power', '%', (_, i) => {
    const u = rate(i, (t) => t.altitudeFeet),
      t = s[i].telemetry;
    if (!airborne(t) || !n || !finite(t.grossWeightKg) || u == null || u <= 0) return null;
    let watts = 0;
    for (let j = 0; j < n; j++) {
      const x = engine(t, 'engPower', j);
      if (x == null) return null;
      watts += x;
    }
    return ratio(t.grossWeightKg * g * ft * u, watts, 100);
  });
  trace(4, 'Mechanical energy change per fuel mass', 'kJ/kg', (t, i) => {
    const h = rate(i, energyHeight);
    return h != null && finite(t.grossWeightKg) && airborne(t)
      ? ratio(h * ft * g * t.grossWeightKg, totalFuel(t), 0.001)
      : null;
  });
  trace(4, 'Descent profile', 'ft AGL', (t) =>
    airborne(t) && (t.verticalSpeedFpm ?? 0) < 0 ? t.aglFeet : null,
  );
  trace(4, 'Approach energy deviation', 'ft', (t) => {
    const h = reference(t, runway, o),
      tas = t.trueAirspeedKnots,
      ias = t.indicatedAirspeedKnots;
    return approach(t) && h != null && o.target && finite(t.aglFeet) && finite(tas) && finite(ias) && ias > 10
      ? t.aglFeet - h + ((tas * kt) ** 2 * (1 - (o.target / ias) ** 2)) / (2 * g * ft)
      : null;
  });
  trace(5, 'Ground acceleration', 'm/s²', (t, i) =>
    t.onGround === 1 && s[i - 1]?.telemetry.onGround === 1
      ? rate(i, (x) => (finite(x.groundSpeedKnots) ? x.groundSpeedKnots * kt : null))
      : null,
  );
  trace(5, 'Pitch rate', '°/s', (t) => t.pitchRateDegreesPerSecond);
  trace(5, 'Ground speed', 'kt', (t) => t.groundSpeedKnots);
  trace(5, 'Climb height', 'ft AGL', (t) => t.aglFeet);
  const [left, right] = result.slots;
  if (!review.contacts.some((c) => c.label === 'Touchdown'))
    add(7, 'Touchdown', null, '', null, 'No continuous air-to-ground transition');
  if (!review.contacts.some((c) => c.label === 'Liftoff'))
    add(5, 'Liftoff', null, '', null, 'No continuous ground-to-air transition');
  for (const [index, label] of [
    [left, 'Left'],
    [right, 'Right'],
  ] as const) {
    trace(7, label + ' gear load', 'N', (t) => (index == null ? null : t[`wheelForce${index}`]));
    trace(7, label + ' gear contact', 'flag', (t) => (index == null ? null : t[`wheelGround${index}`]));
  }
  trace(7, 'Normal load', 'g', (t) => t.normalLoadG);
  trace(7, 'Ground deceleration', 'm/s²', (t, i) =>
    t.onGround === 1 && s[i - 1]?.telemetry.onGround === 1
      ? rate(i, (x) => (finite(x.groundSpeedKnots) ? -x.groundSpeedKnots * kt : null))
      : null,
  );
  trace(7, 'Braking', 'ratio', (t) => t.wheelBrakeRatio);
  trace(7, 'Ground speed', 'kt', (t) => t.groundSpeedKnots);
  trace(7, 'Runway offset', 'm', (t) =>
    runway && t.onGround === 1 ? runwayPosition(runway, t)?.right : null,
  );
  const elapsed = new Float64Array(s.length);
  for (let i = 1; i < s.length; i++) elapsed[i] = elapsed[i - 1] + dt[i];
  for (const c of review.contacts) {
    const i = c.index,
      land = c.label === 'Touchdown',
      group = land ? 7 : 5;
    const event = (key: string, v: Value, u: string, j = i, note = '') =>
      add(group, c.label + ' · ' + key, v, u, j, note);
    event('IAS', c.ias, 'kt');
    event('Ground speed', c.groundSpeed, 'kt');
    event('Pitch', c.pitch, '°');
    event(land ? 'Flare lead' : 'Rotation lead', c.onsetSeconds, 's', c.onsetIndex ?? i);
    event('Headwind', c.headwindKt, 'kt');
    event('Crosswind', c.crosswindKt, 'kt');
    event('Observed runway roll', c.rollM, 'm');
    event('Threshold station', c.thresholdM, 'm');
    event('Lateral offset', c.rightM, 'm');
    event('Contact bracket', c.bracketMs, 'ms', i, c.classification);
    const matched = !!runway && runwayPosition(runway, s[i].telemetry)?.inside;
    if (!land && c.label === 'Liftoff') {
      let j = i;
      while (
        j > 0 &&
        dt[j] &&
        s[j - 1].telemetry.onGround === 1 &&
        (!matched || runwayPosition(runway!, s[j - 1].telemetry)?.inside) &&
        (s[j - 1].telemetry.groundSpeedKnots ?? 0) >= 5
      )
        j--;
      const rotation = c.onsetIndex;
      event(
        'Roll above 5 kt',
        distance(s, j, i),
        'm',
        j,
        j === 0 || !dt[j]
          ? 'Start truncated'
          : matched
            ? 'On the selected runway'
            : 'Ground path only. Verify taxi contribution.',
      );
      if (rotation != null && rotation >= j) {
        event(
          'Rotation IAS',
          s[rotation].telemetry.indicatedAirspeedKnots,
          'kt',
          rotation,
          'Pitch rate onset estimate',
        );
        event('Rotation ground speed', s[rotation].telemetry.groundSpeedKnots, 'kt', rotation);
        event('Rotation pitch', s[rotation].telemetry.pitchDegrees, '°', rotation);
        event('Before rotation', distance(s, j, rotation), 'm', j);
        event('Rotation to liftoff', distance(s, rotation, i), 'm', rotation);
        event('Rotation rate', s[rotation].telemetry.pitchRateDegreesPerSecond, '°/s', rotation);
      }
      const startHeight = s[i].telemetry.altitudeFeet;
      let seconds = 0;
      for (
        let k = i + 1;
        k < s.length && dt[k] && s[k].telemetry.onGround === 0 && normal(s[k].telemetry);
        k++
      ) {
        seconds += dt[k];
        if (seconds >= 15) {
          const h = s[k].telemetry.altitudeFeet,
            d = distance(s, i, k);
          if (finite(startHeight) && finite(h)) {
            event(
              'Initial climb rate',
              ((h - startHeight) * 60) / seconds,
              'ft/min',
              k,
              'First 15 s after liftoff',
            );
            event(
              'Initial climb gradient',
              ratio((h - startHeight) * ft, d, 100),
              '%',
              k,
              'MSL change over ground path',
            );
          }
          break;
        }
      }
      let k = i;
      while (
        k < s.length - 1 &&
        dt[k + 1] &&
        s[k + 1].telemetry.onGround === 0 &&
        finite(s[k].telemetry.aglFeet) &&
        s[k].telemetry.aglFeet! < 50
      )
        k++;
      if ((s[k].telemetry.aglFeet ?? 0) >= 50) event('Liftoff to 50 ft', distance(s, i, k), 'm', k);
      const start = s[j].telemetry.groundSpeedKnots;
      event(
        'Average acceleration',
        finite(start) && finite(c.groundSpeed)
          ? ratio((c.groundSpeed - start) * kt, elapsed[i] - elapsed[j])
          : null,
        'm/s²',
      );
    }
    if (!land) continue;
    event('Peak normal load', c.peakG, 'g');
    event('Prior vertical speed', c.preContactVS, 'ft/min');
    event('Brake maximum', c.braking, 'ratio');
    event('Reverse delay', c.reverseSeconds, 's');
    event('Runway remaining', c.remainingM, 'm');
    const len = runway ? runwayPosition(runway, s[i].telemetry)?.length : null;
    event(
      'Runway used at touchdown',
      finite(len) && finite(c.remainingM) && runway && len > runway.displaced && (c.thresholdM ?? -1) >= 0
        ? 100 * (1 - c.remainingM / (len - runway.displaced))
        : null,
      '%',
    );
    let end = i;
    while (
      end + 1 < s.length &&
      dt[end + 1] &&
      s[end + 1].telemetry.onGround === 1 &&
      (!matched || runwayPosition(runway!, s[end + 1].telemetry)?.inside) &&
      (s[end].telemetry.groundSpeedKnots ?? 0) > 5 &&
      s[end].at - s[i].at < 180000
    )
      end++;
    const final = s[end].telemetry.groundSpeedKnots;
    event(
      'Mean deceleration',
      finite(final) && finite(c.groundSpeed)
        ? ratio((c.groundSpeed - final) * kt, elapsed[end] - elapsed[i])
        : null,
      'm/s²',
      end,
      (final ?? Infinity) <= 5 ? 'To 5 kt' : 'Partial roll',
    );
    const finish = matched ? runwayPosition(runway!, s[end].telemetry) : null;
    if (matched) {
      event(
        'Roll endpoint speed',
        final,
        'kt',
        end,
        (final ?? Infinity) <= 5 ? 'Low speed observed' : 'Partial roll or runway exit',
      );
      event('Remaining at roll endpoint', finish?.remaining, 'm', end);
      event('Peak centerline offset', c.maxOffset, 'm', i);
    }
    event(
      'Runway used at 5 kt',
      finish?.inside &&
        runway &&
        finish.along >= runway.displaced &&
        finish.length > runway.displaced &&
        (final ?? Infinity) <= 5
        ? (100 * (finish.along - runway.displaced)) / (finish.length - runway.displaced)
        : null,
      '%',
      end,
    );
    function hit(slot: number | null) {
      if (slot == null || first.gearSkids === 1 || left === right) return null;
      for (let j = i; j <= end && s[j].at - s[i].at <= 3000; j++) {
        if (s[j].telemetry[`wheelGround${slot}`] === 1 && s[j - 1].telemetry[`wheelGround${slot}`] === 0)
          return j;
      }
      return null;
    }
    const l = hit(left),
      r = hit(right);
    event('Left contact delay', l == null ? null : s[l].at - s[i].at, 'ms', l ?? i);
    event('Right contact delay', r == null ? null : s[r].at - s[i].at, 'ms', r ?? i);
    event('Right minus left', l != null && r != null ? s[r].at - s[l].at : null, 'ms');
  }
  // Include short level-offs and excursions until touchdown or a sustained climb.
  const inbound = new Uint8Array(s.length);
  let active = false,
    climb = 0,
    good = 0,
    bad = 0,
    partial = 0,
    entered = 0,
    span = 0;
  for (let i = 0; i < s.length; i++) {
    const t = s[i].telemetry;
    if (!dt[i] || !airborne(t) || !finite(t.aglFeet) || t.aglFeet > 1000) {
      active = false;
      climb = 0;
      entered = 0;
    }
    if (approach(t)) active = true;
    climb = (t.verticalSpeedFpm ?? 0) > 300 ? climb + dt[i] : 0;
    if (climb > 2) active = false;
    if (!active || !finite(t.aglFeet) || t.aglFeet < o.threshold) {
      entered = 0;
      continue;
    }
    inbound[i] = 1;
    const row = gateObservation(s[i], i, t.aglFeet, o);
    const lateral = t.navLateralValid === 1 ? abs(t.navDeviationDots) : null;
    const vertical = t.navVerticalValid === 1 ? abs(t.glideslopeDeviationDots) : null;
    const outside = row.issues.length > 0 || (lateral ?? 0) > o.dots || (vertical ?? 0) > o.dots;
    const seconds = inbound[i - 1] ? dt[i] : 0;
    span += seconds;
    if (outside) {
      if (!entered)
        add(
          11,
          'Approach excursion',
          t.aglFeet,
          'ft AGL',
          i,
          [
            ...row.issues,
            ...((lateral ?? 0) > o.dots ? ['NAV1 lateral'] : []),
            ...((vertical ?? 0) > o.dots ? ['NAV1 vertical'] : []),
          ].join(', '),
        );
      bad += seconds;
    } else if (row.missing.length) partial += seconds;
    else good += seconds;
    entered = +outside;
  }
  add(6, 'Observed final segment', span, 's');
  add(6, 'Within settings', span ? good : null, 's');
  add(6, 'Outside settings', span ? bad : null, 's');
  add(6, 'Incomplete checks', span ? partial : null, 's');
  add(
    6,
    'Within settings / assessed',
    ratio(good, good + bad, 100),
    '%',
    null,
    'Incomplete intervals excluded',
  );
  for (const gate of review.gates)
    add(
      6,
      gate.gate + ' ft · ' + gate.state,
      gate.ias,
      'kt',
      gate.index,
      [...gate.issues, ...gate.missing].join(', '),
    );
  trace(6, 'Approach profile', 'ft AGL', (t, i) => (inbound[i] ? t.aglFeet : null));
  trace(6, 'Reference profile', 'ft', (t, i) => (inbound[i] ? reference(t, runway, o) : null));
  trace(6, 'Profile deviation', 'ft', (t, i) =>
    inbound[i] ? diff(t.aglFeet, reference(t, runway, o)) : null,
  );
  trace(6, 'Speed deviation', 'kt', (t, i) => (inbound[i] ? diff(t.indicatedAirspeedKnots, o.target) : null));
  trace(6, 'Vertical speed', 'ft/min', (t, i) => (inbound[i] ? t.verticalSpeedFpm : null));
  trace(6, 'NAV1 lateral', 'dots', (t, i) =>
    inbound[i] && t.navLateralValid === 1 ? t.navDeviationDots : null,
  );
  trace(6, 'NAV1 vertical', 'dots', (t, i) =>
    inbound[i] && t.navVerticalValid === 1 ? t.glideslopeDeviationDots : null,
  );
  trace(6, 'NAV1 type', 'code', (t, i) => (inbound[i] ? t.navAidType : null));
  trace(8, 'Specific range', 'NM/kg', range);
  trace(8, 'Fuel flow', 'kg/h', (t) => {
    const x = totalFuel(t);
    return x == null ? null : x * 3600;
  });
  const count = n ?? 2;
  for (let j = 0; j < count; j++) {
    const tag = 'Engine ' + (j + 1) + ' · ';
    for (const [key, title, u] of [
      ['engThrust', 'Thrust', 'N'],
      ['engPower', 'Power', 'W'],
      ['engRPM', 'Crank speed', 'rpm'],
      ['engN1', 'N1', '%'],
      ['engEgt', 'EGT', '°C'],
      ['engFlow', 'Fuel', 'kg/s'],
      ['engThrottle', 'Throttle', 'ratio'],
    ] as const)
      trace(8, tag + title, u, (t) => engine(t, key, j));
    trace(8, tag + 'Brake specific consumption', 'g/kWh', (t) =>
      ratio(engine(t, 'engFlow', j), engine(t, 'engPower', j), 3.6e9),
    );
    trace(8, tag + 'Thrust specific consumption', 'kg/kN·h', (t) =>
      ratio(engine(t, 'engFlow', j), engine(t, 'engThrust', j), 3.6e6),
    );
    trace(8, tag + 'Temperature rate', '°C/s', (_, i) => rate(i, (t) => engine(t, 'engEgt', j)));
    // Observe a sustained throttle step and require a settled thrust plateau.
    let found = false;
    for (let i = 5; i < s.length - 12; i++) {
      const read = (k: number) => engine(s[k].telemetry, 'engThrottle', j);
      const start = read(i - 1),
        end = read(i);
      if (
        start == null ||
        end == null ||
        Math.abs(end - start) < 0.1 ||
        breaks[i] !== breaks[i - 5] ||
        !normal(s[i].telemetry)
      )
        continue;
      const force = (k: number) => engine(s[k].telemetry, 'engThrust', j);
      const base = force(i - 1);
      if (base == null) continue;
      let k = i;
      while (
        k < s.length &&
        dt[k] &&
        normal(s[k].telemetry) &&
        Math.abs((read(k) ?? Infinity) - end) < 0.035 &&
        force(k) != null &&
        s[k].at - s[i].at <= 15000
      )
        k++;
      if (k - i < 12 || s[k - 1].at - s[i].at < 2000) continue;
      const steady = force(k - 1)!,
        delta = steady - base;
      if (Math.abs(delta) < 10 || delta * (end - start) <= 0) continue;
      let settled = true;
      for (let z = k - 5; z < k; z++)
        if (Math.abs(force(z)! - steady) > 0.05 * Math.abs(delta)) settled = false;
      for (let z = i - 5; z < i; z++)
        if (
          Math.abs((read(z) ?? Infinity) - start) > 0.035 ||
          Math.abs((force(z) ?? Infinity) - base) > 0.05 * Math.abs(delta)
        )
          settled = false;
      if (!settled) continue;
      let rise = i;
      while (rise < k && (force(rise)! - base) / delta < 0.9) rise++;
      if (rise < k) {
        add(8, tag + 'Thrust to 90%', (s[rise].at - s[i].at) / 1000, 's', i);
        found = true;
        break;
      }
    }
    if (!found)
      add(8, tag + 'Thrust to 90%', null, 's', null, 'Needs a clear throttle step and steady thrust');
  }
  if (count > 1)
    for (const [key, u] of [
      ['engEgt', '°C'],
      ['engN1', 'pp'],
      ['engThrust', 'N'],
    ] as const)
      trace(8, { engEgt: 'EGT', engN1: 'N1', engThrust: 'Thrust' }[key] + ' spread', u, (t) => {
        let lo = Infinity,
          hi = -Infinity;
        for (let j = 0; j < count; j++) {
          const v = engine(t, key, j);
          if (v == null) return null;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        return hi - lo;
      });
  trace(9, 'Nearest wind layer', 'm MSL', (t) => t.windLayerM);
  trace(9, 'Layer shear gain', 'kt', (t) => t.layerShearKt);
  trace(9, 'Layer turbulence', 'scale 0–10', (t) => t.layerTurbulence);
  trace(9, 'Density', 'kg/m³', density);
  trace(9, 'Dynamic pressure', 'Pa', (t) => {
    const rho = density(t);
    return rho && finite(t.trueAirspeedKnots) ? 0.5 * rho * (t.trueAirspeedKnots * kt) ** 2 : null;
  });
  trace(9, 'Outside temperature', '°C', (t) => t.outsideAirTempC);
  trace(9, 'Wind speed', 'kt', (t) => t.windSpeedKnots);
  trace(9, 'Vertical wind', 'm/s', (t) => t.windVerticalMs);
  let j = 0,
    wind = 0,
    nWind = 0,
    sum = 0,
    squares = 0,
    nG = 0;
  const gust = new Float64Array(s.length).fill(NaN),
    turb = gust.slice(),
    shear = gust.slice();
  const update = (t: T, d: number) => {
    if (finite(t.windSpeedKnots)) {
      wind += d * t.windSpeedKnots;
      nWind += d;
    }
    if (finite(t.normalLoadG)) {
      nG += d;
      sum += d * t.normalLoadG;
      squares += d * t.normalLoadG ** 2;
    }
  };
  for (let i = 0; i < s.length; i++) {
    const t = s[i].telemetry;
    if (!dt[i]) {
      j = i;
      wind = nWind = sum = squares = nG = 0;
    }
    update(t, 1);
    while (s[i].at - s[j].at > 10000) update(s[j++].telemetry, -1);
    if (s[i].at - s[j].at < 3000) continue;
    if (nWind >= 5 && finite(t.windSpeedKnots)) gust[i] = t.windSpeedKnots - wind / nWind;
    if (nG >= 5 && airborne(t)) turb[i] = Math.sqrt(Math.max(0, squares / nG - (sum / nG) ** 2));
    const height = abs(diff(t.altitudeFeet, s[j].telemetry.altitudeFeet)),
      change = windChange(t, s[j].telemetry);
    if (height != null && height >= 50 && change != null && airborne(t)) shear[i] = (100 * change) / height;
  }
  trace(9, 'Wind vector change with height', 'kt/100 ft', (_, i) => shear[i]);
  trace(9, 'Wind above rolling mean', 'kt', (_, i) => gust[i]);
  trace(9, 'Load variability', 'g σ', (_, i) => turb[i]);
  trace(11, 'Advisory flags', 'count', (t) =>
    finite(t.nativeAlertFlags) ? t.nativeAlertFlags.toString(2).split('1').length - 1 : null,
  );
  trace(11, 'Monitor score', 'index', (t) => t.nativeRiskScore);
  trace(11, 'Sample interval', 'ms', (_, i) => (dt[i] ? dt[i] * 1000 : null));
  for (const e of review.episodes)
    add(11, e.name, e.seconds, 's', e.start, e.open ? 'Clearance unknown' : 'Cleared');
  for (let i = 1; i < s.length; i++)
    if (!dt[i]) add(11, 'Continuity break', (s[i].at - s[i - 1].at) / 1000, 's', i);
  for (const m of review.metrics) add(0, m.name, m.value, m.unit, m.index, m.count + ' observations');
  return result;
}
export type Study = ReturnType<typeof study>;
