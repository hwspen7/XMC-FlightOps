"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.missionRoute = missionRoute;
const node_crypto_1 = require("node:crypto");
const review_1 = require("./review");
const route_1 = require("./route");
const recovery_1 = require("./recovery");
const valid = (v) => typeof v === 'string' && /^[A-Z0-9]{4}$/.test(v);
const runway = (v) => typeof v === 'string' && /^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/.test(v);
// Simulation-only route geometry, not a navigational clearance or airport performance release.
function missionRoute(request, resolve = review_1.namedRunway, now = Date.now()) {
    const q = request;
    if (!q || !valid(q.origin) || !valid(q.destination) || !runway(q.departureRunway) || !runway(q.arrivalRunway) || q.origin === q.destination)
        throw Error('Enter distinct ICAO airports and explicit runway identifiers.');
    const dep = resolve(q.origin, q.departureRunway), arr = resolve(q.destination, q.arrivalRunway);
    for (const r of [dep, arr])
        if (![r.lat, r.lon, r.course, r.elevation, r.length, r.width].every(Number.isFinite) || Math.abs(r.lat) > 70 || Math.abs(r.lon) > 180 || r.course < 0 || r.course >= 360 || r.length < 1800 || r.width < 29)
            throw Error('Runway geometry outside the experimental mission model.');
    let missionAlternate;
    if (q.alternate != null && q.alternate !== '' || q.alternateRunway != null && q.alternateRunway !== '') {
        if (!valid(q.alternate) || !runway(q.alternateRunway) || q.alternate === q.destination)
            throw Error('Enter a distinct alternate ICAO and explicit alternate runway.');
        const alternate = resolve(q.alternate, q.alternateRunway);
        if (![alternate.lat, alternate.lon, alternate.course, alternate.elevation, alternate.length, alternate.width].every(Number.isFinite) || Math.abs(alternate.lat) > 70 || Math.abs(alternate.lon) > 180 || alternate.course < 0 || alternate.course >= 360 || alternate.length < 1800 || alternate.width < 29)
            throw Error('Alternate runway geometry unavailable.');
        const distanceM = (0, route_1.delta)(arr, alternate).distance;
        if (!Number.isFinite(distanceM) || distanceM < 10000 || distanceM > 900000)
            throw Error('Alternate distance outside the simulator planning range.');
        missionAlternate = { runway: alternate.name, distanceM };
    }
    const direct = (0, route_1.delta)(dep, arr).distance;
    if (!Number.isFinite(direct) || direct < 70000 || direct > 900000)
        throw Error('Experimental mission distance must be 70–900 km.');
    const start = { ...(0, route_1.station)(dep, 10000), at: now, mslM: dep.elevation + 700, speedMps: 120, climbMps: 0, track: dep.course, ground: false };
    const connected = (0, recovery_1.diversionTrack)(start, arr, false);
    if (!connected || !Number.isFinite(connected.length) || connected.length <= 0 || connected.length > direct * 2.5 || connected.fixes.length > 800 || connected.fixes.some(p => !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 85 || Math.abs(p.lon) > 180))
        throw Error('No bounded synthetic runway-aligned connection.');
    const coords = [(0, route_1.station)(dep, 0), (0, route_1.station)(dep, 1500), (0, route_1.station)(dep, 4000), (0, route_1.station)(dep, 7000), ...connected.fixes.map(p => ({ lat: p.lat, lon: p.lon }))];
    const points = [];
    let distanceM = 0, at = now;
    for (let i = 0; i < coords.length; i++) {
        const pos = coords[i], d = i ? (0, route_1.delta)(coords[i - 1], pos).distance : 0;
        if (i && d < 1)
            continue;
        distanceM += d;
        at += i ? Math.max(1000, Math.round(d / 120 * 1000)) : 0;
        points.push({ ...pos, at, mslM: 0, speedMps: 0, climbMps: 0, track: i === coords.length - 1 ? arr.course : (0, route_1.delta)(pos, coords[i + 1]).course, ground: false });
    }
    if (points.length < 5 || !Number.isFinite(distanceM) || distanceM > direct * 3)
        throw Error('Synthetic geometry is incomplete.');
    points[0].ground = true;
    points[points.length - 1].ground = true;
    const plan = { departure: dep, arrival: arr, distanceM, first: 1, last: points.length - 2 };
    const profile = new route_1.FlightRoute(points, plan, false, true);
    const modeled = profile.points;
    plan.distanceM = profile.total;
    plan.last = modeled.length - 2;
    return { points: modeled, info: { id: (0, node_crypto_1.randomUUID)(), plannedMission: true, missionAlternate, callsign: 'SIM ' + q.origin + '-' + q.destination, registration: '', hex: '', start: modeled[0].at, end: modeled[modeled.length - 1].at, count: modeled.length, ground: true, barometric: false, preview: modeled, plan, route: { origin: q.origin, destination: q.destination, departure: true, arrival: true, maxGap: 0, aircraft: 'B738', airline: 'Planned simulation mission', number: '' } } };
}
//# sourceMappingURL=mission.js.map