// Run after building and indexing any worldwide day. Uses the stored traces offline.
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Catalog } = require('../apps/server/dist/live-flight/catalog');
const { reconstruct } = require('../apps/server/dist/live-flight/trajectory');
const folder = process.env.XMC_HISTORY_DIR || path.resolve(__dirname, '../flight-history');
const db = new DatabaseSync(path.join(folder, 'catalog.sqlite'), { readOnly: true });
const cat = new Catalog(folder);
const counts = { flights: 0, fixes: 0, samples: 0, runways: 0, gates: 0, contacts: 0, failures: 0 };
const routes = new Set();
const rows = db.prepare("SELECT key FROM legs WHERE aircraft='B738' AND complete=1").all();
if (!rows.length) throw Error('Index a day containing B738 takeoffs and landings first.');
for (const { key } of rows) {
  try {
    const [{ info, points }] = cat.open(key);
    const r = info.route;
    if (!r.departure || !r.arrival || !info.landing) throw Error('Coverage mismatch');
    if (r.origin && r.destination) routes.add(r.origin + '-' + r.destination);
    counts.flights++;
    if (info.landing.runway) counts.runways++;
    if (info.landing.gates.length) counts.gates++;
    if (info.landing.station != null) counts.contacts++;
    for (let i = info.start; i <= info.end; i += 1000) {
      const p = reconstruct(points, i),
        s = p.systems;
      const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
      if (
        !s ||
        !inRange(p.lat, -85, 85) ||
        !inRange(p.lon, -180, 180) ||
        !inRange(p.heading, 0, 360) ||
        !inRange(p.pitch, -20, 25) ||
        !inRange(p.roll, -60, 60) ||
        !inRange(p.track, 0, 360) ||
        !inRange(p.mslM, -500, 15500) ||
        !inRange(p.speedMps, 0, 390) ||
        !inRange(p.climbMps, -61, 61) ||
        ![s.flap, s.gear, s.spoiler, s.brake, s.throttle].every((v) => inRange(v, 0, 1)) ||
        !inRange(s.n1, 0, 110) ||
        !inRange(s.n2, 0, 110) ||
        !inRange(s.iasKt, 0, 760) ||
        !inRange(s.flowKgS, 0, 4) ||
        !inRange(s.thrustKN, 0, 150) ||
        !inRange(s.lights, 0, 31) ||
        !Number.isFinite(s.burnedKg + s.massKg)
      )
        throw Error('Invalid command at ' + i);
      counts.samples++;
    }
    counts.fixes += points.length;
  } catch (e) {
    counts.failures++;
    console.error(key, e.message);
  }
}
console.log(JSON.stringify({ ...counts, routes: routes.size }));
db.close();
cat.close();
if (counts.failures) process.exitCode = 1;
