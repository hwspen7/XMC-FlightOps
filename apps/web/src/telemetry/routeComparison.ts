import {
  displacement,
  finite,
  intervalSeconds,
  isDriven,
  type FlightPackage,
  type FlightSample,
} from './flightPackage';
import type { FlightTelemetry } from '@xplane/shared';

function position(p: FlightSample) {
  if (!isDriven(p)) return p.telemetry;
  const ref = p.reference;
  if (!ref || ref.issued !== p.telemetry.nativePathIssuedMs)
    throw Error('Route comparison requires matched commands for every driven sample.');
  const t = ref.target;
  return {
    latitudeDegrees: t.lat,
    longitudeDegrees: t.lon,
    altitudeFeet: t.ground || t.terrain ? null : t.mslM / 0.3048,
  } as FlightTelemetry;
}

function stations(archive: FlightPackage) {
  const s = archive.samples;
  if (s.length < 2) throw Error('At least two route samples are required.');
  const elapsed = new Float64Array(s.length);
  const cumulative = new Float64Array(s.length);
  const driven = isDriven(s[0]);
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1],
      b = s[i];
    const dt = intervalSeconds(a, b);
    if (dt == null || a.reference?.session !== b.reference?.session)
      throw Error('Select a continuous route without clock or packet gaps.');
    const delta = displacement(position(a), position(b));
    if (!delta) throw Error('Route positions are incomplete.');
    const distance = Math.hypot(...delta);
    const sourceMs = driven ? b.reference!.target.at - a.reference!.target.at : dt * 1000;
    if (sourceMs < 0 || sourceMs > 5000 || distance > 100 + 0.45 * sourceMs)
      throw Error('Select a continuous route without seeks or position jumps.');
    elapsed[i] = elapsed[i - 1] + sourceMs / 1000;
    cumulative[i] = cumulative[i - 1] + distance;
  }
  const length = cumulative[s.length - 1];
  if (!(length >= 1000)) throw Error('Select at least one kilometre of continuous movement for each route.');
  let i = 1;
  const points = Array.from({ length: 101 }, (_, percent) => {
    const station = (length * percent) / 100;
    while (i < s.length - 1 && cumulative[i] < station) i++;
    if (percent === 100) i = s.length - 1;
    const a = position(s[i - 1]),
      b = position(s[i]),
      span = cumulative[i] - cumulative[i - 1];
    const f = percent === 100 ? 1 : span ? (station - cumulative[i - 1]) / span : 0;
    const dl = ((b.longitudeDegrees! - a.longitudeDegrees! + 540) % 360) - 180;
    const speed = (p: FlightSample) =>
      driven ? (p.reference!.target.speedMps * 3600) / 1852 : p.telemetry.groundSpeedKnots;
    const va = speed(s[i - 1]),
      vb = speed(s[i]);
    return {
      seconds: elapsed[i - 1] + f * (elapsed[i] - elapsed[i - 1]),
      kt: finite(va) && finite(vb) && va >= 0 && vb >= 0 ? va + f * (vb - va) : null,
      index: f < 0.5 ? i - 1 : i,
      location: {
        latitudeDegrees: a.latitudeDegrees! + f * (b.latitudeDegrees! - a.latitudeDegrees!),
        longitudeDegrees: ((a.longitudeDegrees! + f * dl + 540) % 360) - 180,
        altitudeFeet:
          finite(a.altitudeFeet) && finite(b.altitudeFeet)
            ? a.altitudeFeet + f * (b.altitudeFeet - a.altitudeFeet)
            : null,
      } as FlightTelemetry,
    };
  });
  return { length, points, source: driven ? 'Commanded path' : 'Simulator position' };
}

export function compareRoutes(primary: FlightPackage, baseline: FlightPackage) {
  if (primary.aircraft !== baseline.aircraft || primary.aircraft === 'UNKNOWN')
    throw Error('Route comparison requires matching aircraft types.');
  const a = stations(primary),
    b = stations(baseline);
  const rows = a.points.map(({ index, location, seconds, kt }, percent) => {
    const other = b.points[percent];
    const horizontalM = Math.hypot(...displacement(location, other.location)!);
    const altA = location.altitudeFeet,
      altB = other.location.altitudeFeet;
    return {
      percent,
      index,
      baselineIndex: other.index,
      horizontalM,
      elapsedDeltaS: seconds - other.seconds,
      groundSpeedDeltaKt: kt != null && other.kt != null ? kt - other.kt : null,
      altA,
      altB,
      verticalFt: finite(altA) && finite(altB) ? altA - altB : null,
    };
  });
  const tolerance = Math.min(5000, 0.15 * Math.min(a.length, b.length));
  if (rows[0].horizontalM > tolerance || rows[100].horizontalM > tolerance)
    throw Error('Start and end locations differ too much. Select the same route and direction.');
  const vertical = rows.map((r) => r.verticalFt).filter(finite);
  const rms = (values: number[]) =>
    values.length ? Math.sqrt(values.reduce((n, x) => n + x * x, 0) / values.length) : null;
  return {
    sourceA: a.source,
    sourceB: b.source,
    lengthA: a.length,
    lengthB: b.length,
    rows,
    horizontalRmsM: rms(rows.map((r) => r.horizontalM)),
    verticalRmsFt: rms(vertical),
    verticalPairs: vertical.length,
    groundSpeedRmsKt: rms(rows.map((r) => r.groundSpeedDeltaKt).filter(finite)),
    elapsedRmsS: rms(rows.map((r) => r.elapsedDeltaS)),
    arrivalDeltaS: rows[100].elapsedDeltaS,
    peak: rows.reduce((x, y) => (x.horizontalM >= y.horizontalM ? x : y)),
  };
}
export type RouteComparison = ReturnType<typeof compareRoutes>;
