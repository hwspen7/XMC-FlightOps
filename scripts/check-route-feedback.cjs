// Optional offline feedback regression against archived flight geometry.
// This is a deliberately simple point-mass test plant with lagged pitch and
// roll. It ignores terrain, trim, systems logic and real aircraft performance.
// The plant reads controls only. No simulator connection or flight path writes.
const { spawnSync } = require('node:child_process');
const { FlightAudit } = require('../apps/server/dist/live-flight/evidence');
const { encodeRoute } = require('../apps/server/dist/native/native-protocol');
const { join } = require('node:path');
const folder = process.env.XMC_HISTORY_DIR || join(__dirname, '../flight-history');
const { RoutePilot, station, offset } = require('../apps/server/dist/live-flight/route');
const { Catalog } = require('../apps/server/dist/live-flight/catalog');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(join(folder, 'catalog.sqlite'), { readOnly: true }),
  cat = new Catalog(folder);
const count = Number(process.argv[2] ?? 20);
if (!Number.isSafeInteger(count) || count < 1) throw Error('Pass a positive sample count.');
const offsetRows = Number(process.argv[3] ?? 0);
if (!Number.isSafeInteger(offsetRows) || offsetRows < 0) throw Error('Pass a nonnegative offset.');
const rows = db
  .prepare("select key from legs where aircraft='B738' and complete=1 order by key limit ? offset ?")
  .all(count, offsetRows);
const { RouteExecution, buildFms } = require('../apps/server/dist/live-flight/execution');
const { groundPlan } = require('../apps/server/dist/live-flight/surface');
// Local airport fixtures are relative to the actual thresholds. They model
// one-way links and a jet gate and make no claims about installed scenery.
function apron(r, out, point) {
  const local = (x, y) => station({ ...r, ...station(r, x), course: r.course + 90 }, y);
  const x = out ? 100 : Math.min(1850, r.length - 120);
  const nodes = out
    ? [
        [0, -200],
        [x, -200],
        [x, 0],
        [x + 300, 0],
      ]
    : [
        [x, 0],
        [x, -200],
        [x + 160, -200],
        [x + 300, 0],
      ];
  const gate = out ? local(0, -250) : local(x + 210, -200);
  const heading = (r.course + (out ? 270 : 0)) % 360;
  const rows = nodes.map(([x, y], i) => {
    const p = local(x, y);
    return '1201 ' + p.lat + ' ' + p.lon + ' both ' + i;
  });
  rows.push(
    '1202 0 1 oneway taxiway_c A',
    '1202 1 2 oneway taxiway_d B',
    '1202 ' + (out ? '2' : '0') + ' 3 twoway runway X',
    '1300 ' + gate.lat + ' ' + gate.lon + ' ' + heading + ' gate jets G1',
    '1301 C airline',
  );
  return groundPlan(rows.join('\n'), r, out, point);
}
const rad = Math.PI / 180,
  dt = 0.1,
  kt = 1.94384449;
function simulate({ points, info }) {
  const plan = info.plan;
  if (!plan) return;
  const flight = new RoutePilot(points, plan);
  const surface =
    process.env.TEST_SURFACE === '1'
      ? {
          outbound: apron(plan.departure, true, points[0]),
          inbound: apron(plan.arrival, false, points.at(-1)),
        }
      : undefined;
  const pilot = new RouteExecution(flight, buildFms(flight.path), surface);
  const audit = new FlightAudit(pilot, info.callsign, 100000);
  const start = pilot.start;
  const frames = [];
  const stages = new Set();
  const range = (r) =>
    Math.hypot((lat - r.lat) * 111195, (((lon - r.lon + 540) % 360) - 180) * 111195 * Math.cos(lat * rad));
  let { lat, lon } = start;
  let psi = start.course,
    v = 0,
    alt = plan.departure.elevation,
    vs = 0,
    q = 0,
    theta = 0,
    air = false,
    previous = '',
    touch,
    bank = 0,
    r = 0,
    yaw = 0;
  let largest = 0,
    requested = false;
  const log = (i, p) =>
    console.log(
      info.callsign,
      i / 10,
      p.stage,
      ...[
        p.remainingM,
        p.lateralM,
        p.verticalM,
        alt,
        v * kt,
        vs,
        theta,
        p.targetPitch,
        bank,
        p.targetBank,
        psi,
        p.actual.track,
      ].map((x) => Number(x.toFixed(1))),
    );
  for (let i = 0; i < 600000; i++) {
    const ias = v * kt * Math.exp(-alt / 20000);
    const t = {
      latitudeDegrees: lat,
      longitudeDegrees: lon,
      groundSpeedKnots: Math.abs(v) * kt,
      routeFeatures: 7,
      routeLoaded: Math.min(i, pilot.fms.length),
      routeDirector: 0,
      routeChecks: 9 | (i >= pilot.fms.length ? 2 : 0) | (pilot.ops.park ? 4 : 0),
      grossWeightKg: 65000,
      indicatedAirspeedKnots: Math.max(0, ias),
      trueAirspeedKnots: Math.abs(v) * kt,
      altitudeFeet: alt / 0.3048,
      aglFeet:
        (alt -
          (range(plan.departure) < range(plan.arrival) ? plan.departure.elevation : plan.arrival.elevation)) /
        0.3048,
      verticalSpeedFpm: (vs * 60) / 0.3048,
      rollDegrees: bank,
      pitchDegrees: theta,
      headingDegrees: psi,
      pitchRateDegreesPerSecond: q,
      rollRateDegreesPerSecond: r,
      yawRateDegreesPerSecond: yaw,
      groundTrackTrue: v < 0 ? (psi + 180) % 360 : psi,
      onGround: Number(!air),
      flapDeployRatio: pilot.inputs.flap,
      gearDeploy0Ratio: pilot.inputs.gear,
      gearDeploy1Ratio: pilot.inputs.gear,
      gearDeploy2Ratio: pilot.inputs.gear,
      engineRunningLeft: 1,
      engineRunningRight: 1,
      autopilotServosOn: 0,
      autothrottleOn: 0,
    };
    try {
      if (
        process.env.GO_AROUND === '1' &&
        !requested &&
        pilot.progress?.stage === 'Final approach' &&
        range(plan.arrival) < 2500
      ) {
        requested = flight.goAround();
      }
      pilot.update(t, dt);
      audit.record(t, pilot.progress, 100000 + i * 100, 100000 + i * 100);
    } catch (e) {
      if (pilot.progress) log(i, pilot.progress);
      throw e;
    }
    const u = pilot.inputs,
      p = pilot.progress;
    if (process.env.NATIVE_ROUTE_TEST) {
      const packet = encodeRoute('OfflineRouteCheck123', 100000, 100000 + i * 100, {
        start,
        initialize: false,
        inputs: u,
        ops: pilot.ops,
      });
      frames.push([t.onGround, Math.abs(v), psi, packet.toString()].join(' '));
    }
    stages.add(p.stage);
    largest = Math.max(largest, Math.abs(p.lateralM));
    if (process.env.DETAIL && (p.stage !== previous || i % 2000 === 0)) log(i, p);
    previous = p.stage;
    if (pilot.finished) {
      const report = audit.end(100000 + i * 100, 'Offline test');
      if (
        !report.completed ||
        !report.touchdown ||
        !report.verified ||
        report.stopConfirmed ||
        report.parking !== !!surface ||
        report.nativeSeconds !== 0 ||
        report.touchdown.intervalMs !== 100 ||
        !report.gaps.includes('No airborne scenery probes') ||
        (process.env.GO_AROUND === '1' && report.approachCount < 2)
      )
        throw Error('Incomplete or incorrectly credited flight evidence');
      if (
        !touch ||
        touch.along < 0 ||
        touch.along > plan.arrival.length ||
        Math.abs(touch.lateral) > plan.arrival.width / 2 ||
        !Number.isFinite(largest) ||
        v >= 1
      )
        throw Error('Invalid final state');
      if (
        process.env.GO_AROUND === '1' &&
        (!requested ||
          !flight.progress?.attempts ||
          ['Go-around', 'Crosswind', 'Downwind', 'Base', 'Final intercept', 'Flare', 'Rollout'].some(
            (s) => !stages.has(s) && !(s === 'Rollout' && stages.has('Rollout · taxi exit')),
          ))
      )
        throw Error('Expected a completed circuit');
      if (
        surface &&
        (!pilot.ops.park ||
          ['Pushback', 'Taxi out', 'Line up', 'Taxi in', 'Docking', 'Parked'].some(
            (stage) => !stages.has(stage),
          ))
      )
        throw Error('Missing gate evidence');
      if (process.env.NATIVE_ROUTE_TEST) {
        const run = spawnSync(process.env.NATIVE_ROUTE_TEST, ['--route-stream'], {
          input: frames.join('\n') + '\n',
          encoding: 'utf8',
          timeout: 120000,
        });
        if (run.status !== 0 || Number(run.stdout) !== frames.length)
          throw Error(
            'Native command replay failed. ' + (run.error?.message || run.stderr || run.signal || run.status),
          );
      }
      return {
        nativeFrames: frames.length || undefined,
        elapsed: i * dt,
        touch,
        largest,
        retries: flight.progress?.attempts,
        parked: pilot.ops.park,
      };
    }
    q += dt * (12 * u.pitch - 2 * q - 0.05 * theta);
    theta += dt * q;
    r += dt * (28 * u.roll - 1.6 * r);
    bank += r * dt;
    if (!air && theta > 4 && ias > 130 && !touch) air = true;
    if (air) {
      vs += dt * (v * Math.sin((theta - 3) * rad) - vs) * 0.8;
      alt += dt * vs;
      if (range(plan.arrival) < 20000 && alt <= plan.arrival.elevation) {
        touch = { ...offset(plan.arrival, { lat, lon }, plan.arrival.course), vs, ias };
        alt = plan.arrival.elevation;
        vs = 0;
        air = false;
      }
    }
    if (p.stage === 'Pushback') {
      const drag = 0.16 + u.brakes * 4.5;
      const moving = v - (dt * pilot.ops.tow) / 65000;
      v = Math.sign(moving) * Math.max(0, Math.abs(moving) - dt * drag);
      yaw += dt * (pilot.ops.moment / 45000 - 1.5 * yaw);
    } else {
      v = Math.max(
        0,
        v +
          dt *
            (4 * u.throttle -
              (air ? 1.6 : 0.3) -
              0.00002 * v * v -
              (9.81 * vs) / Math.max(45, v) -
              u.brakes * 5 -
              u.spoiler * 1.6),
      );
      yaw = air ? (9.81 * Math.tan(bank * rad)) / Math.max(v, 10) / rad : Math.min(v * 2.8, 18) * u.yaw;
    }
    psi = (psi + dt * yaw + 360) % 360;
    lat += (dt * v * Math.cos(psi * rad)) / 111195;
    lon = ((lon + (dt * v * Math.sin(psi * rad)) / 111195 / Math.cos(lat * rad) + 540) % 360) - 180;
  }
  throw Error('timeout');
}
let excluded = 0,
  stopped = 0,
  failures = 0;
for (const { key } of rows) {
  const [leg] = cat.open(key);
  if (!leg.info.plan) {
    excluded++;
    continue;
  }
  try {
    const result = simulate(leg);
    console.log(leg.info.callsign, JSON.stringify(result));
    stopped++;
  } catch (e) {
    console.error(leg.info.callsign, key, e.message);
    failures++;
  }
}
db.close();
cat.close();
console.log(JSON.stringify({ segments: rows.length, excluded, stopped, failures }));
if (!stopped || failures) process.exitCode = 1;
