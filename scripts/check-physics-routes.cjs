// Offline geometry check. This does not simulate or certify a landing.
const { DatabaseSync } = require('node:sqlite');
const { join } = require('node:path');
const { Catalog } = require('../apps/server/dist/live-flight/catalog');
const { FlightRoute } = require('../apps/server/dist/live-flight/route');
const folder = process.env.XMC_HISTORY_DIR || join(__dirname, '../flight-history');
const db = new DatabaseSync(join(folder, 'catalog.sqlite'), { readOnly: true });
const cat = new Catalog(folder);
const rows = db.prepare("SELECT key FROM legs WHERE aircraft='B738' AND complete=1").all();
const pairs = new Set(),
  reasons = {};
let eligible = 0,
  samples = 0;
for (const { key } of rows) {
  const [{ info, points }] = cat.open(key);
  if (!info.plan) {
    if (!info.planError) throw Error('Missing eligibility decision for ' + key);
    reasons[info.planError] = (reasons[info.planError] || 0) + 1;
    continue;
  }
  const route = new FlightRoute(points, info.plan);
  pairs.add(info.plan.departure.name + ' / ' + info.plan.arrival.name);
  if (!(route.total > 0 && Number.isFinite(route.total))) throw Error('Invalid distance ' + key);
  let at = -Infinity;
  for (let i = 0; i <= 100; i++) {
    const p = route.sample((route.total * i) / 100);
    if (!(p.at >= at && Number.isFinite(p.lat + p.lon + p.mslM + p.track + p.speedMps + p.climbMps)))
      throw Error('Invalid profile ' + key);
    at = p.at;
    samples++;
  }
  eligible++;
}
console.log(JSON.stringify({ segments: rows.length, eligible, runwayPairs: pairs.size, samples, reasons }));
db.close();
cat.close();
if (!eligible) process.exitCode = 1;
