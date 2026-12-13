// Optional offline feedback regression against archived flight geometry.
// This is a deliberately simple point-mass test plant with lagged pitch and
// roll. It ignores terrain, trim, systems logic and real aircraft performance.
// The plant reads controls only. No simulator connection or flight path writes.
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
const rad = Math.PI / 180,
  dt = 0.1,
  kt = 1.94384449;
function simulate({ points, info }) {
  const plan = info.plan;
  if (!plan) return;
  const pilot = new RoutePilot(points, plan);
  const start = station(plan.departure, 55);
  const range = (r) =>
    Math.hypot((lat - r.lat) * 111195, (((lon - r.lon + 540) % 360) - 180) * 111195 * Math.cos(lat * rad));
  let { lat, lon } = start;
  let psi = plan.departure.course,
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
  let largest = 0;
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
      groundSpeedKnots: v * kt,
      indicatedAirspeedKnots: ias,
      trueAirspeedKnots: v * kt,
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
      groundTrackTrue: psi,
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
      pilot.update(t, dt);
    } catch (e) {
      if (pilot.progress) log(i, pilot.progress);
      throw e;
    }
    const u = pilot.inputs,
      p = pilot.progress;
    largest = Math.max(largest, Math.abs(p.lateralM));
    if (process.env.DETAIL && (p.stage !== previous || i % 2000 === 0)) log(i, p);
    previous = p.stage;
    if (pilot.finished) {
      if (
        !touch ||
        touch.along < 0 ||
        touch.along > plan.arrival.length ||
        Math.abs(touch.lateral) > plan.arrival.width / 2 ||
        !Number.isFinite(largest) ||
        v >= 1
      )
        throw Error('Invalid final state');
      return { elapsed: i * dt, touch, largest };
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
    yaw = air ? (9.81 * Math.tan(bank * rad)) / Math.max(v, 10) / rad : 10 * u.yaw;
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
