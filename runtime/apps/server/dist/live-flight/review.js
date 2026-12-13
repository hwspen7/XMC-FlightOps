"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.airborne = airborne;
exports.route = route;
exports.landing = landing;
exports.runwayAt = runwayAt;
exports.namedRunway = namedRunway;
exports.nearbyRunways = nearbyRunways;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_zlib_1 = require("node:zlib");
const trajectory_1 = require("./trajectory");
const reference = (name) => JSON.parse((0, node_zlib_1.gunzipSync)((0, node_fs_1.readFileSync)((0, node_path_1.resolve)(__dirname, '../../data', name + '.json.gz'))).toString());
const carriers = reference('airlines');
const grid = new Map();
const cell = (lat, lon) => Math.floor(lat) * 360 + Math.floor((0, trajectory_1.wrap)(lon));
for (const field of reference('airfields')) {
    const key = cell(field[3], field[4]);
    if (!grid.has(key))
        grid.set(key, []);
    grid.get(key).push(field);
}
const rad = Math.PI / 180;
function xy(lat, lon, x, y) {
    return [(0, trajectory_1.shortest)(y - lon) * 111195 * Math.cos(lat * rad), (x - lat) * 111195];
}
function near(p) {
    let field, best = p.ground ? 6000 : 9500;
    for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
            for (const a of grid.get(cell(p.lat + i, p.lon + j)) ?? []) {
                if (!p.ground && (a[5] == null || Math.abs(p.mslM - a[5] * 0.3048) > 500))
                    continue;
                const d = Math.hypot(...xy(a[3], a[4], p.lat, p.lon));
                if (d < best) {
                    best = d;
                    field = a;
                }
            }
        }
    return field;
}
const label = (a) => (a ? a.slice(0, 3).filter(Boolean).join(' ') : '');
// Both transitions must bracket the same sustained airborne interval.
function airborne(points) {
    let begin = -1, end = -1, duration = 0, gap = 0;
    for (let i = 0; i < points.length;) {
        if (i)
            gap = Math.max(gap, points[i].at - points[i - 1].at);
        if (points[i].ground) {
            i++;
            continue;
        }
        const first = i;
        while (i + 1 < points.length && !points[i + 1].ground) {
            gap = Math.max(gap, points[i + 1].at - points[i].at);
            i++;
        }
        const elapsed = points[i].at - points[first].at;
        if (elapsed > duration) {
            duration = elapsed;
            begin = first;
            end = i;
        }
        i++;
    }
    const before = begin > 0 && points[begin].speedMps > 15 ? (points[begin].at - points[begin - 1].at) / 1000 : undefined;
    const after = end >= 0 && end + 1 < points.length && points[end].speedMps > 15
        ? (points[end + 1].at - points[end].at) / 1000
        : undefined;
    return { begin, end, duration, before, after, maxGap: gap / 1000 };
}
function route(points, aircraft, callsign) {
    const { before, after, maxGap, duration } = airborne(points);
    const departure = duration >= 5000 && before != null && before <= 30;
    const arrival = duration >= 5000 && after != null && after <= 30;
    const match = /^([A-Z]{3})([0-9]{1,4}[A-Z]?)$/.exec(callsign);
    const code = /^[A-Z]{3}/.exec(callsign)?.[0] ?? '';
    const [iata = '', name = ''] = carriers[code] ?? [];
    const first = points[0], last = points.at(-1);
    return {
        departure,
        arrival,
        departureGap: before,
        arrivalGap: after,
        maxGap,
        aircraft,
        airline: [code, iata, name].filter(Boolean).join(' '),
        number: match && iata ? iata + match[2] : '',
        origin: first.ground || first.climbMps > 0 ? label(near(first)) : '',
        destination: last.ground || last.climbMps < 0 ? label(near(last)) : '',
    };
}
// Local tangent plane. Station starts at the displaced threshold, positive
// lateral displacement is to the right. Bearings are true.
function axis(r, p, track) {
    const [id, lat, lon, endLat, endLon, elevation, displaced, width] = r;
    const [x, y] = xy(lat, lon, endLat, endLon);
    const length = Math.hypot(x, y);
    const bearing = (0, trajectory_1.wrap)(Math.atan2(x, y) / rad);
    const angle = Math.abs((0, trajectory_1.shortest)(track - bearing));
    const project = (q) => {
        const [east, north] = xy(lat, lon, q.lat, q.lon);
        return {
            station: (x * east + y * north) / length - displaced * 0.3048,
            lateral: (y * east - x * north) / length,
        };
    };
    const { station, lateral } = project(p);
    if (length < 300 ||
        angle > 18 ||
        Math.abs(lateral) > Math.max(65, (width ?? 150) * 0.3048) ||
        station < -250 ||
        station > length - displaced * 0.3048 + 100)
        return;
    return {
        id,
        project,
        bearing,
        elevation,
        length,
        displaced,
        lat,
        lon,
        width,
        score: Math.abs(lateral) + angle * 5,
    };
}
function landing(points) {
    const { end: last, after, duration } = airborne(points);
    if (after == null || after > 30 || duration < 5000)
        return;
    const i = last + 1;
    const a = points[i - 1], b = points[i], bracket = (b.at - a.at) / 1000;
    const review = {
        at: (a.at + b.at) / 2,
        bracket,
        lat: (a.lat + b.lat) / 2,
        lon: (0, trajectory_1.shortest)(a.lon + (0, trajectory_1.shortest)(b.lon - a.lon) / 2),
        sink: a.noClimb ? undefined : (a.climbMps * 60) / 0.3048,
        gates: [],
    };
    let end = i;
    while (end + 1 < points.length &&
        points[end + 1].ground &&
        points[end + 1].at - points[end].at <= 10000 &&
        points[end + 1].at - b.at <= 90000 &&
        points[end].speedMps > 15)
        end++;
    const roll = points[end], dt = (roll.at - b.at) / 1000;
    if (dt >= 3 && !b.noSpeed && !roll.noSpeed) {
        review.deceleration = (b.speedMps - roll.speedMps) / dt;
        review.rollSeconds = dt;
    }
    const airport = near(b);
    if (!airport)
        return review;
    const axes = airport[6]
        .map((r) => axis(r, b, a.track))
        .filter((x) => x != null)
        .sort((x, y) => x.score - y.score);
    const best = axes[0];
    if (!best || (axes[1] && axes[1].score - best.score < 15))
        return review;
    Object.assign(review, { runway: airport[0] + ' ' + best.id, bearing: best.bearing });
    const spread = Math.abs(best.project(b).station - best.project(a).station);
    review.spread = spread;
    if (bracket <= 5 && spread < 400)
        Object.assign(review, best.project(review));
    let start = i - 1;
    while (start > 0 &&
        !points[start - 1].ground &&
        a.at - points[start - 1].at <= 180000 &&
        points[start].at - points[start - 1].at <= 15000)
        start--;
    const approach = points.slice(start, i);
    const wind = approach
        .slice()
        .reverse()
        .find((x) => x.wind && b.at - x.at < 30000)?.wind;
    if (wind)
        review.crosswind = wind.kt * Math.sin((wind.from - best.bearing) * rad);
    const elev = best.elevation ?? airport[5];
    if (elev == null)
        return review;
    const altitude = (p) => p.mslM / 0.3048 - elev;
    for (const height of [1000, 500, 200]) {
        const p = approach
            .filter((q) => Math.abs(altitude(q) - height) <= Math.min(75, height * 0.15) && q.climbMps < 0)
            .sort((x, y) => Math.abs(altitude(x) - height) - Math.abs(altitude(y) - height))[0];
        if (!p)
            continue;
        const { station, lateral } = best.project(p);
        if (station >= 0 || station < -12000)
            continue;
        const vertical = altitude(p) - (50 - (station * Math.tan(3 * rad)) / 0.3048);
        const angle = Math.atan2(lateral, -station) / rad;
        const trackError = (0, trajectory_1.shortest)(p.track - best.bearing), sink = (p.climbMps * 60) / 0.3048, speed = p.speedMps * 1.943844;
        const flags = [];
        if (Math.abs(vertical) > Math.max(50, 0.15 * height))
            flags.push('vertical path');
        if (Math.abs(angle) > 1.25)
            flags.push('lateral path');
        if (Math.abs(trackError) > 10)
            flags.push('track');
        if (sink < -1000)
            flags.push('sink');
        if (p.noClimb || p.noSpeed)
            flags.push('derived rate or speed');
        review.gates.push({ height, at: p.at, vertical, lateral, angle, sink, speed, trackError, flags });
        if (review.energyLoss == null && !p.noSpeed && !a.noSpeed)
            review.energyLoss = 9.80665 * (p.mslM - a.mslM) + (p.speedMps ** 2 - a.speedMps ** 2) / 2;
    }
    const dense = approach.filter((p) => a.at - p.at < 10000);
    if (bracket <= 1 &&
        dense.length >= 5 &&
        dense.every((p, j) => !p.noClimb && (!j || p.at - dense[j - 1].at <= 1000))) {
        const flare = dense.find((p, j) => j <= dense.length - 4 &&
            altitude(p) > 0 &&
            altitude(p) <= 60 &&
            p.climbMps < -2 &&
            dense[j + 1].climbMps > p.climbMps &&
            dense[j + 2].climbMps > dense[j + 1].climbMps &&
            a.climbMps - p.climbMps > 1);
        if (flare) {
            review.flareSeconds = (review.at - flare.at) / 1000;
            review.flareHeight = altitude(flare);
        }
    }
    return review;
}
// Use the ground report adjacent to the sustained flight, well before the
// taxi turn. Reject ambiguous parallels rather than choosing a runway by name.
function runwayAt(p, track) {
    const airport = near(p);
    if (!airport)
        return;
    const candidates = airport[6]
        .map((r) => axis(r, p, track))
        .filter((x) => x != null)
        .sort((a, b) => a.score - b.score);
    const r = candidates[0];
    if (!r || candidates[1]?.score - r.score < 15)
        return;
    const elevation = r.elevation ?? airport[5];
    if (elevation == null)
        return;
    const offset = (r.displaced * 0.3048) / 111195;
    return {
        name: airport[0] + ' ' + r.id,
        course: r.bearing,
        lat: r.lat + offset * Math.cos(r.bearing * rad),
        lon: (0, trajectory_1.shortest)(r.lon + (offset * Math.sin(r.bearing * rad)) / Math.cos(r.lat * rad)),
        elevation: elevation * 0.3048,
        length: r.length - r.displaced * 0.3048,
        width: (r.width ?? 145) * 0.3048,
    };
}
// Resolve a named runway from the same airport data used to match ADS-B legs.
function namedRunway(icao, id) {
    for (const fields of grid.values()) {
        const airport = fields.find(a => a[0] === icao);
        const end = airport?.[6].find(r => r[0] === id);
        if (!airport || !end)
            continue;
        const [, lat, lon, x, y] = end;
        const [east, north] = xy(lat, lon, x, y);
        const track = (0, trajectory_1.wrap)(Math.atan2(east, north) / rad);
        const mid = { lat: (lat + x) / 2, lon: (lon + y) / 2, ground: true, at: 0, track, mslM: 0, speedMps: 0, climbMps: 0 };
        const result = runwayAt(mid, track);
        if (result?.name === icao + ' ' + id)
            return result;
    }
    throw Error('Scenario runway unavailable in airport reference.');
}
// Spatial prefilter for simulated diversions. Reuse the archive's indexed runway
// thresholds, respecting displaced lengths. The dataset has no dispatch status.
function nearbyRunways(pos, km) {
    const found = [];
    const h = Math.ceil(km / 111) + 1, w = Math.min(179, Math.ceil(h / Math.max(.02, Math.cos(pos.lat * rad))) + 1);
    for (let i = -h; i <= h; i++)
        for (let j = -w; j <= w; j++) {
            for (const a of grid.get(cell(pos.lat + i, pos.lon + j)) ?? []) {
                if (Math.hypot(...xy(pos.lat, pos.lon, a[3], a[4])) > km * 1000)
                    continue;
                for (const [id, lat, lon, x, y, elev, disp, width] of a[6]) {
                    const elevation = elev ?? a[5];
                    if (elevation == null || width == null || !id || !a[0])
                        continue;
                    const [east, north] = xy(lat, lon, x, y), len = Math.hypot(east, north), off = disp * .3048;
                    if (len - off < 1800 || width * .3048 < 29)
                        continue;
                    found.push({ name: a[0] + ' ' + id, lat: lat + (x - lat) * off / len, lon: (0, trajectory_1.shortest)(lon + (0, trajectory_1.shortest)(y - lon) * off / len),
                        elevation: elevation * .3048, course: (0, trajectory_1.wrap)(Math.atan2(east, north) / rad), length: len - off, width: width * .3048 });
                }
            }
        }
    return found;
}
//# sourceMappingURL=review.js.map