import { describe, expect, it } from 'vitest';
import { emptyTelemetry } from '../xplane/telemetry';
import { encodeRoute } from '../native/native-protocol';
import { FlightRoute, RoutePilot, initialInputs, measured, onRunway, planRoute, station } from './route';
import type { LivePoint, FlightTelemetry } from '@xplane/shared';

const runway = { lat: 0, lon: 0, course: 90, length: 3500, width: 50, elevation: 0, name: 'A' };
const plan = {
  departure: runway,
  arrival: { ...runway, lon: 60000 / 111195, name: 'B' },
  distanceM: 60000,
  first: 1,
  last: 0,
};
const path: LivePoint[] = [];
function fix(x: number, ground = false) {
  path.push({
    lat: 0,
    lon: x / 111195,
    at: 1000000 + 10 * x,
    mslM: ground ? 0 : Math.min((x - 1400) * 0.08, 2000, 15 + (60000 - x) * 0.0524),
    track: 90,
    speedMps: Math.min(80 + (x - 1500) * 0.004, 130, 75 + (60000 - x) * 0.003),
    climbMps: 0,
    ground,
  });
}
fix(1200, true);
for (let x = 1600; x < 60000; x += 500) fix(x);
plan.last = path.length - 1;
fix(60350, true);
const dt = 0.1,
  kt = 1.94384449;
function telemetry(): FlightTelemetry {
  return {
    ...emptyTelemetry(),
    latitudeDegrees: 0,
    longitudeDegrees: 55 / 111195,
    groundSpeedKnots: 0,
    indicatedAirspeedKnots: 0,
    altitudeFeet: 0,
    aglFeet: 0,
    verticalSpeedFpm: 0,
    rollDegrees: 0,
    pitchDegrees: 0,
    headingDegrees: 90,
    pitchRateDegreesPerSecond: 0,
    rollRateDegreesPerSecond: 0,
    yawRateDegreesPerSecond: 0,
    groundTrackTrue: 90,
    onGround: 1,
    flapDeployRatio: 0.375,
    gearDeploy0Ratio: 1,
    gearDeploy1Ratio: 1,
    gearDeploy2Ratio: 1,
    engineRunningLeft: 1,
    engineRunningRight: 1,
    autopilotServosOn: 0,
    autothrottleOn: 0,
  };
}

// Simple longitudinal test plant with actuator lag. State evolves only from
// pilot commands, with no access to targets or route progress.
function fly(wind: number) {
  const pilot = new RoutePilot(path, plan);
  let x = 55,
    v = 0,
    alt = 0,
    vs = 0,
    q = 0,
    theta = 0,
    air = false,
    touch = 0;
  const stages = new Set<string>(),
    t = telemetry();
  for (let i = 0; i < 11000; i++) {
    const ias = Math.max(0, (v + wind) * kt);
    Object.assign(t, {
      longitudeDegrees: x / 111195,
      groundSpeedKnots: v * kt,
      indicatedAirspeedKnots: ias,
      trueAirspeedKnots: ias,
      windSpeedKnots: Math.abs(wind) * kt,
      windFromTrueDegrees: wind >= 0 ? 90 : 270,
      altitudeFeet: alt / 0.3048,
      aglFeet: alt / 0.3048,
      verticalSpeedFpm: (vs * 60) / 0.3048,
      pitchDegrees: theta,
      pitchRateDegreesPerSecond: q,
      onGround: Number(!air),
      flapDeployRatio: pilot.inputs.flap,
      gearDeploy0Ratio: pilot.inputs.gear,
      gearDeploy1Ratio: pilot.inputs.gear,
      gearDeploy2Ratio: pilot.inputs.gear,
    });
    pilot.update(t, dt);
    const u = pilot.inputs;
    stages.add(pilot.progress!.stage);
    if (!Object.values(u).every(Number.isFinite)) throw Error('Invalid command');
    if (pilot.finished) {
      expect(x).toBeGreaterThan(touch);
      expect(x).toBeLessThan(63500);
      expect(touch).toBeGreaterThan(60000);
      expect(u.brakes).toBeGreaterThan(0);
      expect(u.throttle).toBe(0);
      expect([...stages]).toEqual(
        expect.arrayContaining([
          'Preparing',
          'Takeoff roll',
          'Rotation',
          'Initial climb',
          'Climb',
          'Descent',
          'Approach',
          'Final approach',
          'Flare',
          'Rollout',
        ]),
      );
      return i * dt;
    }
    q += dt * (12 * u.pitch - 2 * q - 0.05 * theta);
    theta += dt * q;
    if (!air && theta > 4 && ias > 130 && !touch) air = true;
    if (air) {
      vs += dt * ((v + wind) * Math.sin(((theta - 3) * Math.PI) / 180) - vs) * 0.8;
      alt += dt * vs;
      if (alt <= 0) {
        touch = x;
        alt = 0;
        vs = 0;
        air = false;
      }
    }
    v = Math.max(
      0,
      v +
        dt *
          (4 * u.throttle -
            (air ? 1.6 : 0.3) -
            0.00002 * v * v -
            (9.81 * vs) / Math.max(45, v + wind) -
            u.brakes * 5 -
            u.spoiler * 1.6),
    );
    x += dt * v;
  }
  throw Error('Did not stop');
}

describe('Physics flight', () => {
  it('flies the test plant to a stop with timing dependent on the actual motion', () => {
    const calm = fly(0);
    expect(fly(7)).toBeGreaterThan(calm + 10);
    expect(fly(-4)).toBeLessThan(calm - 5);
  });
  it('requires complete flight coverage and aligned ground preparation', () => {
    expect(planRoute(path.slice(1)).plan).toBeUndefined();
    expect(planRoute(path.slice(0, -1)).plan).toBeUndefined();
    const t = telemetry();
    expect(onRunway(runway, t)).toBe(true);
    expect(onRunway(runway, { ...t, headingDegrees: 270 })).toBe(false);
    expect(onRunway(runway, { ...t, latitudeDegrees: 0.003 })).toBe(false);
    expect(() => measured({ ...t, groundTrackTrue: null }, 0)).toThrow(/telemetry/);
    expect(() => measured({ ...t, autothrottleOn: 1 }, 0)).toThrow(/autothrottle/);
    expect(() => measured({ ...t, autopilotServosOn: 1 }, 0)).toThrow(/autopilot/);
    expect(() => measured({ ...t, simRate: 4 }, 0)).toThrow(/speed/);
  });
  it('waits for flap deployment and stops on sensor or ground position loss', () => {
    const pilot = new RoutePilot(path, plan),
      t = telemetry();
    for (let i = 0; i < 40; i++) pilot.update({ ...t, flapDeployRatio: 0 }, dt);
    expect(pilot.inputs.throttle).toBe(0);
    for (let i = 0; i < 30; i++) pilot.update(t, dt);
    expect(pilot.inputs.throttle).toBeGreaterThan(0);
    expect(() => pilot.update({ ...t, engineRunningLeft: 0 }, dt)).toThrow(/Engine/);
    expect(() => pilot.update({ ...t, latitudeDegrees: 0.01 }, dt)).toThrow(/runway/);
  });
  it('corrects cross-track error on either side and rejects a distant airborne position', () => {
    for (const side of [-1, 1]) {
      const pilot = new RoutePilot(path, plan),
        t = telemetry();
      for (let i = 0; i < 30; i++) pilot.update(t, dt);
      const air = {
        ...t,
        latitudeDegrees: side * 0.0007,
        onGround: 0,
        altitudeFeet: 500,
        aglFeet: 500,
        groundSpeedKnots: 170,
        indicatedAirspeedKnots: 170,
      };
      pilot.update(air, dt);
      expect(pilot.inputs.roll * side).toBeGreaterThan(0);
      expect(() => pilot.update({ ...air, latitudeDegrees: 1 }, dt)).toThrow(/tracking lost/);
    }
  });
  it('cannot skip forward at a crossing and wraps the date line', () => {
    const route = new FlightRoute(path, plan);
    route.advance(plan.arrival, 100, 0.1);
    expect(route.distance).toBeLessThan(50);
    const d = route.distance;
    route.advance(runway, 100, 0.1);
    expect(route.distance).toBe(d);
    expect(station({ ...runway, lon: 179.999 }, 400).lon).toBeLessThan(-179);
  });
  it('removes contradictory backtracks without losing genuine reversals', () => {
    const back = { ...path[3], lon: path[1].lon, at: path[3].at + 100 };
    const points = [...path.slice(0, 4), back, ...path.slice(4)];
    const build = () => new FlightRoute(points, { ...plan, last: plan.last + 1 });
    expect(build().points).not.toContain(back);
    back.track = 270;
    expect(build().points).toContain(back);
    const displaced = { ...path[1], lon: -0.001 };
    expect(new FlightRoute([path[0], displaced, ...path.slice(2)], plan).points).not.toContain(displaced);
  });
  it('encodes controls separately from the archived pose and speed', () => {
    const command = { start: runway, initialize: false, inputs: initialInputs() };
    const p = encodeRoute('token', 1, 2, command).toString().split('|');
    expect(p[2]).toBe('FLY');
    expect(p).toHaveLength(18);
    command.inputs.pitch = 0.25;
    const next = encodeRoute('token', 1, 3, command, {
      at: 0,
      cloud: 0,
      qnh: 1000,
      seaC: 15,
      rain: 0,
      winds: Array(4).fill({ speed: 2, direction: 20 }),
    })
      .toString()
      .split('|');
    expect(next).toHaveLength(30);
    expect(next.slice(5, 9)).toEqual(p.slice(5, 9));
    expect(Number(next[10])).toBe(0.25);
  });
});
