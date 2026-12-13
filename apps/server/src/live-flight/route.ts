import type {
  FlightTelemetry,
  LivePoint,
  RoutePlan,
  RouteRunway,
  RouteProgress,
  PilotInputs,
} from '@xplane/shared';
import { airborne, runwayAt } from './review';
import { shortest, wrap, separationM } from './trajectory';

const rad = Math.PI / 180,
  kt = 1.94384449,
  ft = 0.3048;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
type Position = { lat: number; lon: number };
function delta(a: Position, b: Position) {
  const east = shortest(b.lon - a.lon) * 111195 * Math.cos(a.lat * rad);
  const north = (b.lat - a.lat) * 111195;
  return { east, north, course: wrap(Math.atan2(east, north) / rad), distance: Math.hypot(east, north) };
}
export function offset(a: Position, b: Position, course: number) {
  const { east, north } = delta(a, b);
  const x = Math.sin(course * rad),
    y = Math.cos(course * rad);
  return { along: east * x + north * y, lateral: east * y - north * x };
}
export function station(r: RouteRunway, m: number) {
  return {
    lat: r.lat + (m * Math.cos(r.course * rad)) / 111195,
    lon: shortest(r.lon + (m * Math.sin(r.course * rad)) / 111195 / Math.cos(r.lat * rad)),
  };
}
export function planRoute(points: LivePoint[]): { plan?: RoutePlan; planError?: string } {
  const { begin: first, end: last, before, after, duration } = airborne(points);
  if (before == null || after == null || duration < 60000 || before > 30 || after > 30)
    return { planError: 'Choose a flight with both ground transitions, each within 30 seconds.' };
  const departure = runwayAt(
    points[first - 1],
    points[first - 1].speedMps > 27 ? points[first - 1].track : points[first].track,
  );
  const arrival = runwayAt(points[last + 1], points[last].track);
  if (!departure || !arrival)
    return { planError: 'Runway geometry is missing or ambiguous. Choose another segment.' };
  if (departure.length < 1800 || arrival.length < 1650)
    return { planError: 'Short runway outside the simulation model.' };
  let distanceM = 0;
  for (let i = first; i <= last + 1; i++) distanceM += separationM(points[i - 1], points[i]);
  if (distanceM < 18000) return { planError: 'Insufficient route length for climb and approach.' };
  return { plan: { departure, arrival, first, last, distanceM } };
}

export const initialInputs = (): PilotInputs => ({
  roll: 0,
  pitch: 0,
  yaw: 0,
  throttle: 0,
  brakes: 1,
  gear: 1,
  flap: 3 / 8,
  spoiler: 0,
  lights: 15,
});
export function onRunway(r: RouteRunway, t: FlightTelemetry) {
  if (t.latitudeDegrees == null || t.longitudeDegrees == null || t.headingDegrees == null || t.onGround !== 1)
    return false;
  const d = offset(r, { lat: t.latitudeDegrees, lon: t.longitudeDegrees }, r.course);
  return (
    d.along >= -120 &&
    d.along <= 350 &&
    Math.abs(d.lateral) < r.width * 0.32 &&
    Math.abs(shortest(r.course - t.headingDegrees)) < 8 &&
    (t.groundSpeedKnots ?? Infinity) < 4
  );
}

// Monotone arc-length projection. Restrict the search to a reachable corridor
// so a loop or crossing cannot jump the aircraft to a later leg of the route.
export class FlightRoute {
  readonly points: LivePoint[];
  readonly distances = [0];
  readonly total: number;
  private index = 0;
  distance = 0;
  constructor(
    path: LivePoint[],
    readonly plan: RoutePlan,
  ) {
    const { first, last, departure, arrival } = plan;
    const a = path[first - 1],
      b = path[last + 1];
    // Late ground flags can put an early airborne report behind a
    // displaced threshold. Delayed/out-of-order positions can also create
    // a short backtrack even when both reported tracks agree. Retain genuine
    // turns, including holds, and discard contradictory progress only.
    const fixes: LivePoint[] = [];
    for (const p of path.slice(first, last + 1)) {
      const prev = fixes.at(-1);
      if (!prev && offset(departure, p, departure.course).along < 40) continue;
      if (
        prev &&
        Math.abs(shortest(prev.track - p.track)) < 20 &&
        p.at - prev.at < 30000 &&
        offset(prev, p, prev.track).along < 0 &&
        offset(prev, p, p.track).along < 0
      )
        continue;
      fixes.push(p);
    }
    this.points = [
      {
        ...a,
        ...station(departure, 0),
        at: Math.max(path[0].at, a.at - 45000),
        mslM: departure.elevation,
        speedMps: 0,
        track: departure.course,
      },
      ...fixes,
      {
        ...b,
        ...station(arrival, clamp(offset(arrival, b, arrival.course).along, 300, arrival.length)),
        mslM: arrival.elevation,
        track: arrival.course,
      },
    ];
    for (let i = 1; i < this.points.length; i++)
      this.distances.push(
        this.distances[i - 1] + Math.max(0.01, separationM(this.points[i - 1], this.points[i])),
      );
    this.total = this.distances.at(-1)!;
  }
  advance(p: Position, speed: number, dt: number) {
    const max = Math.min(this.total, this.distance + Math.max(25, speed * dt * 3 + 10));
    let nearest = Infinity,
      next = this.distance;
    for (let i = this.index; i < this.points.length - 1 && this.distances[i] <= max; i++) {
      const a = this.points[i],
        b = this.points[i + 1],
        base = this.distances[i];
      const d = offset(a, p, delta(a, b).course);
      const s = clamp(base + d.along, this.distance, Math.min(max, this.distances[i + 1]));
      const error = Math.hypot(d.along + base - s, d.lateral);
      if (error < nearest) {
        nearest = error;
        next = s;
      }
    }
    this.distance = next;
    while (this.index < this.points.length - 2 && this.distances[this.index + 1] <= next) this.index++;
    return nearest;
  }
  sample(m: number): LivePoint {
    m = clamp(m, 0, this.total);
    let i = this.index;
    while (i > 0 && this.distances[i] > m) i--;
    while (i < this.points.length - 2 && this.distances[i + 1] < m) i++;
    const a = this.points[i],
      b = this.points[i + 1];
    const f = (m - this.distances[i]) / (this.distances[i + 1] - this.distances[i]);
    const mix = (x: number, y: number) => x + f * (y - x);
    return {
      at: Math.round(mix(a.at, b.at)),
      lat: mix(a.lat, b.lat),
      lon: shortest(a.lon + shortest(b.lon - a.lon) * f),
      track: delta(a, b).course,
      speedMps: mix(a.speedMps, b.speedMps),
      climbMps: mix(a.climbMps, b.climbMps),
      mslM: mix(a.mslM, b.mslM),
      ground: f < 0.5 ? a.ground : b.ground,
    };
  }
}

export function measured(t: FlightTelemetry, at: number): LivePoint {
  const required = [
    t.latitudeDegrees,
    t.longitudeDegrees,
    t.altitudeFeet,
    t.aglFeet,
    t.groundSpeedKnots,
    t.indicatedAirspeedKnots,
    t.verticalSpeedFpm,
    t.pitchDegrees,
    t.rollDegrees,
    t.headingDegrees,
    t.pitchRateDegreesPerSecond,
    t.rollRateDegreesPerSecond,
    t.yawRateDegreesPerSecond,
    t.groundTrackTrue,
    t.onGround,
    t.flapDeployRatio,
    t.gearDeploy0Ratio,
    t.gearDeploy1Ratio,
    t.gearDeploy2Ratio,
  ];
  if (
    !required.every(Number.isFinite) ||
    ![0, 1].includes(t.onGround!) ||
    Math.abs(t.latitudeDegrees!) > 85 ||
    Math.abs(t.longitudeDegrees!) > 180 ||
    t.groundSpeedKnots! < 0 ||
    t.groundSpeedKnots! > 800 ||
    t.indicatedAirspeedKnots! < 0 ||
    t.indicatedAirspeedKnots! > 500
  )
    throw Error('Required flight telemetry is missing or invalid.');
  if (t.autopilotServosOn !== 0 || t.autothrottleOn !== 0)
    throw Error('Disengage the simulator autopilot and autothrottle.');
  if (t.simRate != null && t.simRate > 1.15) throw Error('Use normal simulator speed.');
  return {
    lat: t.latitudeDegrees!,
    lon: t.longitudeDegrees!,
    mslM: t.altitudeFeet! * ft,
    speedMps: t.groundSpeedKnots! / kt,
    climbMps: (t.verticalSpeedFpm! * ft) / 60,
    heading: t.headingDegrees!,
    roll: t.rollDegrees!,
    pitch: t.pitchDegrees!,
    track: t.groundSpeedKnots! < 8 ? t.headingDegrees! : t.groundTrackTrue!,
    ground: t.onGround === 1,
    at,
  };
}

// Simulator-only feedback controller. The archived flight defines a spatial
// corridor. X-Plane supplies motion, engine response, energy and ground contact.
export class RoutePilot {
  readonly path: FlightRoute;
  readonly inputs = initialInputs();
  progress?: RouteProgress;
  private elapsed = 0;
  private readyTime = 0;
  private rolling = false;
  private airborne = false;
  private touchdown = false;
  private stopped = 0;
  private pitchBias = 0;
  private speedBias = 0;
  private lastSpeed?: number;
  private acceleration = 0;
  private fuel?: number;
  private noProgress = 0;
  private lastDistance = 0;
  private final = false;
  private flare = false;
  constructor(
    path: LivePoint[],
    readonly plan: RoutePlan,
  ) {
    this.path = new FlightRoute(path, plan);
  }
  get finished() {
    return this.stopped >= 2;
  }
  update(t: FlightTelemetry, dt: number): LivePoint {
    const { departure, arrival } = this.plan;
    const route = this.path;
    const p = measured(t, 0);
    dt = clamp(dt, 0, 0.2);
    this.elapsed += dt;
    const agl = t.aglFeet! * ft,
      ias = t.indicatedAirspeedKnots!,
      gs = p.speedMps;
    const dep = offset(departure, p, departure.course),
      arr = offset(arrival, p, arrival.course);
    if (Math.abs(p.roll!) > 48 || p.pitch! < -18 || p.pitch! > 28)
      throw Error('Attitude outside the route envelope.');
    if (t.fuelWeightKg != null) this.fuel ??= t.fuelWeightKg;
    const engines = t.engineRunningLeft === 1 && t.engineRunningRight === 1;
    const gearDown = [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].every((v) => v! > 0.95);
    if (!this.rolling) {
      if (!onRunway(departure, t)) throw Error('Aircraft is not aligned with the departure runway.');
      if (this.elapsed > 70) throw Error('Runway preparation timed out. Check engines, flaps and gear.');
      const ready = engines && gearDown && Math.abs(t.flapDeployRatio! - 3 / 8) < 0.075;
      this.readyTime = ready ? this.readyTime + dt : 0;
      this.rolling = this.readyTime >= 2;
    } else if (!engines) throw Error('Engine running confirmation lost.');
    if (!this.airborne && !p.ground && this.rolling && agl > 1) this.airborne = true;
    if (this.airborne && p.ground) {
      if (
        !this.final ||
        arr.along < -50 ||
        arr.along > arrival.length ||
        Math.abs(arr.lateral) > arrival.width / 2
      )
        throw Error('Unexpected ground contact outside arrival runway.');
      this.touchdown = true;
    }
    const departureRoll = !this.airborne;
    if (
      departureRoll &&
      (dep.along > departure.length - 120 || Math.abs(dep.lateral) > departure.width * 0.45)
    )
      throw Error('Departure runway margin exhausted.');
    const separation = route.advance(p, gs, dt);
    const s = route.distance,
      remaining = route.total - s;
    if (this.rolling && !this.touchdown) {
      if (s - this.lastDistance > 20) {
        this.lastDistance = s;
        this.noProgress = 0;
      } else this.noProgress += dt;
      if (this.noProgress > 45 || separation > 5500) throw Error('Route tracking lost.');
    }
    const target = route.sample(s);
    p.at = target.at;
    const mass = clamp(t.grossWeightKg ?? 65000, 42000, 82000);
    const rotation = clamp(144 * Math.sqrt(mass / 65000), 128, 161);
    const reference = clamp(143 * Math.sqrt(mass / 65000), 127, 158);
    const dist = -arr.along;
    if (this.airborne && !this.touchdown && ias < reference * 0.72)
      throw Error('Airspeed outside the flight envelope.');
    if (
      this.airborne &&
      !this.final &&
      remaining < 20000 &&
      dist > 0 &&
      dist < 17000 &&
      Math.abs(arr.lateral) < Math.max(600, dist * 0.305) &&
      Math.abs(shortest(arrival.course - p.track)) < 42
    )
      this.final = true;
    if (!this.final && this.airborne && remaining < 1000) throw Error('No aligned final approach.');
    if (
      this.final &&
      !this.touchdown &&
      (arr.along > arrival.length * 0.45 ||
        Math.abs(arr.lateral) > Math.max(arrival.width * 0.48, dist * 0.32))
    )
      throw Error('Final approach exceeded runway corridor.');
    if (this.touchdown && (arr.along > arrival.length || Math.abs(arr.lateral) > arrival.width * 0.5))
      throw Error('Rollout left runway limits.');
    if (this.final && agl < 15 && dist < 350) this.flare = true;
    const initial = this.airborne && !this.final && s < 6000 && agl < 460;
    const look = clamp(gs * (this.final ? 6 : 12), 300, 4000);
    const ahead = route.sample(s + look),
      behind = route.sample(s - look * 0.45);
    const pathCourse = delta(behind, ahead).course;
    let lateral = offset(target, p, pathCourse).lateral;
    let course = delta(p, ahead).course;
    let aimAltitude = target.mslM;
    let slope =
      (ahead.mslM - behind.mslM) / Math.max(100, Math.min(look, remaining) + Math.min(s, look * 0.45));
    if (departureRoll || (initial && agl < 90)) {
      course = departure.course;
      lateral = dep.lateral;
      aimAltitude = departure.elevation + Math.max(0, dep.along - 1300) * 0.09;
    }
    if (this.final) {
      lateral = arr.lateral;
      course = arrival.course - clamp(Math.atan2(lateral, Math.max(180, gs * 12)) / rad, -21, 21);
      slope = -Math.tan(3 * rad);
      aimAltitude = arrival.elevation + Math.max(2.5, 15.24 - dist * slope);
      if (
        !this.touchdown &&
        dist < 600 &&
        (!gearDown ||
          t.flapDeployRatio! < 0.6 ||
          Math.abs(lateral) > Math.max(18, dist * 0.09) ||
          Math.abs(p.roll!) > 14)
      )
        throw Error('Landing configuration or alignment outside limits.');
    }
    const vertical = aimAltitude - p.mslM;
    const approach = this.final || remaining < 33000;
    // Estimate the IAS demanded by the recorded ground speed using the current
    // wind and simulator TAS/IAS ratio. Never copy archived throttle or N1.
    const headwind = (t.windSpeedKnots ?? 0) * Math.cos(((t.windFromTrueDegrees ?? course) - course) * rad);
    const ratio =
      t.trueAirspeedKnots && t.trueAirspeedKnots > 70 ? clamp(ias / t.trueAirspeedKnots, 0.35, 1.15) : 1;
    const desired = (ahead.speedMps * kt + headwind) * ratio;
    let targetKt = clamp(desired, 205, p.mslM < 3050 ? 250 : 315);
    if ((t.machNumber ?? 0) > 0.01) targetKt = Math.min(targetKt, (ias * 0.79) / t.machNumber!);
    if (approach) targetKt = clamp(reference + 5 + (remaining - 6000) * 0.0035, reference + 5, 220);
    if (departureRoll || initial) targetKt = rotation + 18 + clamp((agl - 120) / 4, 0, 48);
    if (this.touchdown) targetKt = 0;
    const speedError = targetKt - ias;
    const a = (ias - (this.lastSpeed ?? ias)) / Math.max(0.02, dt);
    this.lastSpeed = ias;
    this.acceleration += (dt / (1.8 + dt)) * (clamp(a, -12, 12) - this.acceleration);
    const courseError = clamp(shortest(course - p.track), -85, 85);
    const bankLimit = this.final ? clamp(agl * 0.16, 3, 20) : initial ? 15 : 27;
    // Lead the turn by the measured bank while the wings level. This
    // damps overshoot when a curved approach joins a short final.
    const turnLead = this.final ? Math.atan2(2 * 9.81 * Math.tan(p.roll! * rad), Math.max(50, gs)) / rad : 0;
    const bank =
      departureRoll || this.touchdown
        ? 0
        : clamp(
            Math.atan2(2 * gs * gs * Math.sin((courseError - turnLead) * rad), 9.81 * look) / rad,
            -bankLimit,
            bankLimit,
          );
    const roll = clamp(0.033 * (bank - p.roll!) - 0.042 * t.rollRateDegreesPerSecond!, -0.78, 0.78);
    const vs = clamp(slope * gs + vertical / (this.final ? 9 : 26), -17, 18);
    const pitchBase = Math.atan2(vs, Math.max(gs, 55)) / rad + clamp(t.angleOfAttackDegrees ?? 3, 0, 7);
    let pitch = clamp(pitchBase + (vs - p.climbMps) * 0.38, -6, 15);
    if (initial) {
      const blend = clamp(Math.max((agl - 180) / 280, (s - 4200) / 1800), 0, 1);
      pitch = blend * pitch + (1 - blend) * clamp(12 + (ias - targetKt) * 0.16, 4, 16);
    }
    if (this.airborne && ias < targetKt - 12 && !this.final)
      pitch = Math.min(pitch, clamp(9 + (ias - targetKt) * 0.2, 0, 9));
    if (departureRoll) pitch = ias >= rotation ? 10 : 0;
    if (this.flare) {
      // Ease the sink rate using measured motion. A fixed nose-up attitude
      // can float past the touchdown zone with excess energy.
      const sink = -clamp(0.8 + 0.05 * agl, 0.8, 1.6);
      const gamma = Math.atan2(p.climbMps, Math.max(50, gs)) / rad;
      const aoa = clamp(t.angleOfAttackDegrees ?? p.pitch! - gamma, 1, 8);
      pitch = clamp(aoa + Math.atan2(sink, Math.max(50, gs)) / rad + 0.65 * (sink - p.climbMps), 0.5, 8);
    }
    if (this.touchdown) pitch = 0;
    const pitchError = pitch - p.pitch!;
    if (this.airborne && !this.touchdown && !this.flare)
      this.pitchBias = clamp(this.pitchBias + pitchError * dt * 0.007, -0.38, 0.38);
    if (this.airborne && !initial && !this.flare && !this.touchdown)
      this.speedBias = clamp(this.speedBias + clamp(speedError, -12, 12) * dt * 0.0012, -0.28, 0.28);
    const power = clamp(
      0.52 + vs * 0.025 + speedError * 0.022 - 0.065 * this.acceleration + this.speedBias,
      0.01,
      1,
    );
    const throttle =
      !this.rolling || this.touchdown || this.flare ? 0 : departureRoll || initial ? 0.96 : power;
    const rudder =
      departureRoll || this.touchdown
        ? clamp(
            0.045 * shortest((this.touchdown ? arrival : departure).course - p.heading!) -
              0.025 * lateral -
              0.036 * t.yawRateDegreesPerSecond!,
            -0.72,
            0.72,
          )
        : this.flare
          ? clamp(0.04 * shortest(arrival.course - p.heading!), -0.5, 0.5)
          : clamp(-0.04 * (t.sideslipDegrees ?? 0), -0.15, 0.15);
    const gear =
      departureRoll ||
      (initial && agl < 40) ||
      (approach && remaining < 15000 && ias < 245) ||
      this.touchdown;
    const flap =
      departureRoll || (initial && ias < 190)
        ? 3
        : approach
          ? ias > 235
            ? 0
            : ias > 210
              ? 1
              : ias > 185
                ? 3
                : ias > 165
                  ? 5
                  : 7
          : 0;
    const input = this.inputs;
    const slew = (old: number, next: number, rate: number) => clamp(next, old - rate * dt, old + rate * dt);
    input.roll = slew(input.roll, roll, 1.5);
    input.pitch = slew(
      input.pitch,
      departureRoll && ias < rotation
        ? 0
        : clamp(
            0.065 * pitchError - 0.08 * t.pitchRateDegreesPerSecond! + (this.touchdown ? 0 : this.pitchBias),
            -0.75,
            0.8,
          ),
      0.6,
    );
    input.yaw = slew(input.yaw, rudder, 1.6);
    input.throttle = slew(input.throttle, throttle, this.flare || this.touchdown ? 1 : 0.25);
    input.brakes = !this.rolling
      ? 1
      : this.touchdown && p.ground
        ? clamp(gs ** 2 / (2 * Math.max(100, arrival.length - arr.along - 180)) / 4.5, 0.45, 1)
        : 0;
    input.gear = Number(gear);
    input.flap = flap / 8;
    input.spoiler = this.touchdown && p.ground ? 1 : !this.final && vs < -5 && ias > targetKt + 12 ? 0.32 : 0;
    input.lights = agl < 3050 ? 15 : 7;
    if (this.touchdown) this.stopped = p.ground && gs < 1 ? this.stopped + dt : 0;
    const stage = !this.rolling
      ? 'Preparing'
      : departureRoll
        ? ias < rotation
          ? 'Takeoff roll'
          : 'Rotation'
        : this.touchdown
          ? 'Rollout'
          : this.flare
            ? 'Flare'
            : this.final
              ? 'Final approach'
              : initial
                ? 'Initial climb'
                : approach
                  ? 'Approach'
                  : vs > 1.5
                    ? 'Climb'
                    : vs < -1.5
                      ? 'Descent'
                      : 'Cruise';
    this.progress = {
      stage,
      distanceM: s,
      remainingM: remaining,
      lateralM: lateral,
      verticalM: vertical,
      targetKt,
      targetBank: bank,
      targetPitch: pitch,
      actual: p,
      inputs: { ...input },
      elapsed: this.elapsed,
      fuelUsed: this.fuel != null && t.fuelWeightKg != null ? this.fuel - t.fuelWeightKg : undefined,
    };
    return target;
  }
}
