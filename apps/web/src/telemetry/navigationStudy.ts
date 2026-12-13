import type { FlightTelemetry as T } from '@xplane/shared';
import {
  contactSequence,
  displacement,
  flightEvents,
  finite,
  intervalSeconds,
  isDriven,
  matchRunway,
  runwayPosition,
  runwayRoll,
  type AirportRunway,
  type FlightPackage,
} from './flightPackage';

export type Fix = {
  name: string;
  via: string;
  latitudeDegrees: number;
  longitudeDegrees: number;
  altitudeFt: number | null;
};
export interface Plan {
  cycle: string;
  origin: string;
  destination: string;
  procedures: string[];
  fixes: Fix[];
}
const invalid = () =>
  Error('Invalid X-Plane flight plan. Check the 1100 header, cycle, waypoint count and coordinates.');
export function parseFms(text: string): Plan {
  if (text.length > 1024 * 1024) throw invalid();
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  if (!/^[IA]$/.test(lines[0]) || lines[1] !== '1100 Version' || !/^CYCLE \d{4}$/.test(lines[2]))
    throw invalid();
  const index = lines.findIndex((l) => /^NUMENR \d+$/.test(l)),
    count = Number(lines[index]?.split(' ')[1]);
  if (index < 3 || count < 2 || count > 512 || lines.length !== index + count + 1) throw invalid();
  const header = lines.slice(3, index);
  if (
    header.some(
      (l) =>
        !/^(ADEP|ADES|DEP|DES|DEPRWY|DESRWY|SID|SIDTRANS|STAR|STARTRANS|APP|APPTRANS) [^ ]{1,40}$/.test(l),
    )
  )
    throw invalid();
  const fixes = lines.slice(index + 1).map((line) => {
    const f = line.split(' '),
      alt = Number(f[3]),
      lat = Number(f[4]),
      lon = Number(f[5]);
    if (
      f.length !== 6 ||
      !['1', '2', '3', '11', '28'].includes(f[0]) ||
      f[1].length > 40 ||
      f[2].length > 40 ||
      !f.slice(3).every((x) => /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(x)) ||
      !finite(alt) ||
      alt < -2000 ||
      alt > 100000 ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      throw invalid();
    return {
      name: f[1],
      via: f[2],
      latitudeDegrees: lat,
      longitudeDegrees: lon,
      altitudeFt: alt === 0 ? null : alt,
    };
  });
  return {
    cycle: lines[2].slice(6),
    origin: header.find((x) => /^(ADEP|DEP) /.test(x))?.split(' ')[1] ?? fixes[0].name,
    destination: header.find((x) => /^(ADES|DES) /.test(x))?.split(' ')[1] ?? fixes.at(-1)!.name,
    procedures: header.filter((x) => !/^(ADEP|DEP|ADES|DES) /.test(x)),
    fixes,
  };
}

const R = 6371008.8;
const coords = (p: Pick<T, 'latitudeDegrees' | 'longitudeDegrees'>) => p as T;
function vector(a: T, b: T) {
  const d = displacement(a, b);
  return d ? { m: Math.hypot(...d), bearing: Math.atan2(d[0], d[1]) } : null;
}
// Great-circle distance to a bounded leg. Clamp to each end so a fix
// behind the aircraft cannot appear to lie on an extended centreline.
function leg(a: Fix, b: Fix) {
  const line = vector(coords(a), coords(b))!;
  if (line.m < 1 || line.m > 19900000) throw Error('Degenerate flight plan leg at ' + b.name);
  return {
    length: line.m,
    project(p: T) {
      const d = vector(coords(a), p)!;
      const angle = d.bearing - line.bearing;
      const along = R * Math.atan2(Math.sin(d.m / R) * Math.cos(angle), Math.cos(d.m / R));
      const cross = R * Math.asin(Math.min(1, Math.max(-1, Math.sin(d.m / R) * Math.sin(angle))));
      const separation = along < 0 ? d.m : along > line.m ? vector(coords(b), p)!.m : Math.abs(cross);
      return { along, cross, separation };
    },
  };
}
export function navigation(archive: FlightPackage, plan?: Plan) {
  const s = archive.samples;
  if (s.some(isDriven)) throw Error('Select a simulator or physics recording for navigation analysis.');
  const legs = plan?.fixes.slice(1).map((b, i) => leg(plan.fixes[i], b)) ?? [];
  const nearest = plan?.fixes.map(() => ({ index: -1, m: Infinity })) ?? [];
  const rows: {
    index: number;
    seconds: number;
    lat: number;
    lon: number;
    ground: boolean | null;
    gap: boolean;
    leg: number | null;
    error: number | null;
    cross: number | null;
  }[] = [];
  const taxi: {
    start: number;
    end: number;
    seconds: number;
    distance: number;
    peakKt: number;
    kind: string;
  }[] = [];
  let current: (typeof taxi)[number] | undefined;
  let total = 0,
    cover = 0,
    breaks = 0,
    last = -1,
    sum = 0,
    n = 0,
    peak = 0,
    worst: number | null = null;
  const skip = Math.max(1, Math.ceil(s.length / 6000));
  const contacts = flightEvents(s),
    lift = contacts.find((x) => x.kind === 'Liftoff')?.index,
    land = contacts.filter((x) => x.kind === 'Touchdown').at(-1)?.index;
  let broken = true,
    resetLeg = true;
  for (let i = 0; i < s.length; i++) {
    const b = s[i],
      t = b.telemetry,
      prev = s[i - 1],
      u = prev?.telemetry;
    const dt = i ? intervalSeconds(prev, b) : null;
    const step = i ? displacement(u, t) : null,
      d = step ? Math.hypot(...step) : null;
    if (dt && d != null && d <= 100 + 450 * dt) {
      total += d;
      cover += dt;
      // Report measured low-speed ground movement only. Stops and unknown
      // contact states are excluded. Slow runway movement may be included.
      if (
        t.onGround === 1 &&
        u.onGround === 1 &&
        [u.groundSpeedKnots, t.groundSpeedKnots].every((x) => finite(x) && x >= 1 && x <= 30)
      ) {
        const kind = lift != null && i <= lift ? 'Outbound' : land != null && i > land ? 'Inbound' : 'Ground';
        if (!current || current.kind !== kind) {
          current = { start: i - 1, end: i, seconds: 0, distance: 0, peakKt: 0, kind };
          taxi.push(current);
        }
        current.end = i;
        current.seconds += dt;
        current.distance += d;
        current.peakKt = Math.max(current.peakKt, t.groundSpeedKnots!, u.groundSpeedKnots!);
      } else current = undefined;
    } else {
      if (i) breaks++;
      broken = true;
      current = undefined;
    }
    if (broken || t.onGround !== 0) resetLeg = true;
    if (i % skip && i !== s.length - 1) continue;
    if (
      !finite(t.latitudeDegrees) ||
      !finite(t.longitudeDegrees) ||
      Math.abs(t.latitudeDegrees) > 90 ||
      Math.abs(t.longitudeDegrees) > 180
    )
      continue;
    let best: ReturnType<ReturnType<typeof leg>['project']> | undefined,
      which = -1;
    if (t.onGround === 0 && legs.length) {
      if (resetLeg) {
        last = -1;
        resetLeg = false;
      }
      // Do not jump across overlapping legs of an observed hold.
      for (let j = Math.max(0, last); j < legs.length && (last < 0 || j <= last + 2); j++) {
        const x = legs[j].project(t);
        if (!best || x.separation + 1 < best.separation) {
          best = x;
          which = j;
        }
      }
      if (best) {
        last = which;
        n++;
        sum += best.separation ** 2;
        if (worst == null || best.separation > peak) {
          peak = best.separation;
          worst = i;
        }
        for (const j of [which, which + 1]) {
          const m = vector(coords(plan!.fixes[j]), t)!.m;
          if (m < nearest[j].m) nearest[j] = { index: i, m };
        }
      }
    }
    rows.push({
      index: i,
      seconds: (b.at - s[0].at) / 1000,
      lat: t.latitudeDegrees!,
      lon: t.longitudeDegrees!,
      ground: t.onGround === 1 ? true : t.onGround === 0 ? false : null,
      gap: broken,
      leg: which < 0 ? null : which + 1,
      error: best?.separation ?? null,
      cross: best && best.along >= 0 && best.along <= legs[which].length ? best.cross : null,
    });
    broken = false;
  }
  const points =
    plan?.fixes.map((fix, i) => {
      const { m, index } = nearest[i],
        alt = s[index]?.telemetry.altitudeFeet;
      return {
        ...fix,
        index: index < 0 ? null : index,
        nearestM: finite(m) ? m : null,
        altitudeDeltaFt: fix.altitudeFt != null && finite(alt) && m <= 1852 ? alt - fix.altitudeFt : null,
      };
    }) ?? [];
  return {
    total,
    cover,
    breaks,
    skip,
    rows,
    points,
    taxi,
    plannedM: legs.length ? legs.reduce((v, l) => v + l.length, 0) : null,
    rmsM: n ? Math.sqrt(sum / n) : null,
    peakM: n ? peak : null,
    worst,
    pairs: n,
  };
}

export function airportEvents(archive: FlightPackage, runways: AirportRunway[]) {
  const s = archive.samples;
  if (s.some(isDriven)) return [];
  return contactSequence(s, flightEvents(s)).map((e) => {
    const t = s[e.index].telemetry;
    const runway = matchRunway(runways, t);
    const p = runway && runwayPosition(runway, t);
    const roll = runway && runwayRoll(s, e, runway);
    return {
      index: e.index,
      label: e.label,
      classification: e.classification,
      bracketMs: e.bracketMs,
      runway,
      station: p?.inside && runway ? p.along - runway.displacedM : null,
      offset: p?.inside ? p.right : null,
      remaining: p?.inside ? p.remaining : null,
      rollM: roll?.pathM ?? null,
      ias: t.indicatedAirspeedKnots ?? null,
      gs: t.groundSpeedKnots ?? null,
    };
  });
}
