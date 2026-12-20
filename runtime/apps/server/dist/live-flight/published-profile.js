"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.namedFixes = namedFixes;
exports.waypointStations = waypointStations;
exports.publishedGeometry = publishedGeometry;
exports.applyPublishedProfile = applyPublishedProfile;
exports.publishedSpeedStations = publishedSpeedStations;
exports.publishedSpeedLimit = publishedSpeedLimit;
exports.climbCommand = climbCommand;
const climb_profile_1 = require("./climb-profile");
const route_1 = require("./route");
const trajectory_1 = require("./trajectory");
const kt = 1.94384449;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
// Use the existing simulator profile's nominal climb and descent gradients.
// They are planning feasibility bounds, not certified aircraft performance.
const descent = .0524;
function constraints(n) {
    const p = n.procedures;
    return [...p.departure, ...n.fixes.map(f => ({ ...f, key: f.key, minFt: n.cruiseAltitudeFt, maxFt: n.cruiseAltitudeFt })), ...p.arrival, ...p.approachFixes];
}
function namedFixes(n) { return constraints(n).filter(f => !f.climbGate); }
function waypointStations(n, points, distances) {
    const merged = new Map();
    for (const fix of constraints(n)) {
        const i = points.findIndex(p => (0, route_1.delta)(p, fix).distance < 1);
        if (i < 0)
            throw Error('Published waypoint station unavailable: ' + fix.id);
        if (i === 0 || fix.climbGate || /^RW\d{2}[LCR]?$/.test(fix.id))
            continue;
        const prev = merged.get(i);
        if (prev && prev.key !== fix.key)
            throw Error('Distinct published fix identities share the same station');
        if (prev) {
            const minFt = Math.max(prev.minFt ?? -2000, fix.minFt ?? -2000), maxFt = Math.min(prev.maxFt ?? 51000, fix.maxFt ?? 51000);
            if (minFt > maxFt)
                throw Error('Incompatible waypoint bounds');
            merged.set(i, { ...fix, minFt, maxFt, maxKt: Math.min(prev.maxKt ?? 340, fix.maxKt ?? 340) });
        }
        else
            merged.set(i, fix);
    }
    return [...merged.entries()].sort((a, b) => a[0] - b[0]).map(([i, fix]) => ({ fix, distanceM: distances[i] }));
}
function publishedGeometry(dep, arr, n) {
    const ordered = [dep, ...constraints(n), (0, route_1.station)(arr, 300)];
    const capture = n.procedures.finalCaptureM;
    if (capture && n.procedures.approachFixes.some(f => f.interceptFt !== undefined)) {
        let index = ordered.length - 1;
        while (index >= 0 && (0, route_1.offset)(arr, ordered[index], arr.course).along > -capture)
            index--;
        if (index < 0 || index >= ordered.length - 1)
            throw Error('Missing glideslope intercept station');
        const a = ordered[index], b = ordered[index + 1], start = (0, route_1.offset)(arr, a, arr.course).along, end = (0, route_1.offset)(arr, b, arr.course).along;
        const t = (-capture - start) / (end - start);
        if (-capture - start >= 100 && end + capture >= 100)
            ordered.splice(index + 1, 0, { lat: a.lat + (b.lat - a.lat) * t, lon: (0, trajectory_1.shortest)(a.lon + (0, trajectory_1.shortest)(b.lon - a.lon) * t) });
    }
    const vertices = [];
    for (const point of ordered) {
        if (vertices.length && (0, route_1.delta)(vertices.at(-1), point).distance < 1)
            continue;
        vertices.push(point);
    }
    if (vertices.length < 5 || vertices.length > 96)
        throw Error('Published route exceeds FMS geometry capacity');
    const points = [vertices[0]];
    for (let i = 1; i < vertices.length; i++) {
        const a = vertices[i - 1], b = vertices[i], leg = (0, route_1.delta)(a, b);
        if (leg.distance < 100 && i !== vertices.length - 1)
            throw Error('Published fix spacing below controller resolution');
        if (i > 1 && i < vertices.length - 1) {
            const previous = (0, route_1.delta)(vertices[i - 2], a);
            const turn = Math.abs((0, trajectory_1.shortest)(leg.course - previous.course));
            // Look-ahead feedback can track ordinary through turns only. Avoid
            // turn reversals or short legs that cannot accommodate its lead.
            if (turn > 95 || turn > 30 && Math.min(previous.distance, leg.distance) < 3000)
                throw Error('Published turn exceeds route controller envelope');
        }
        const count = Math.ceil(leg.distance / 2000);
        for (let j = 1; j <= count; j++) {
            const t = j / count;
            points.push(j === count ? b : { lat: a.lat + (b.lat - a.lat) * t, lon: (0, trajectory_1.shortest)(a.lon + (0, trajectory_1.shortest)(b.lon - a.lon) * t) });
        }
    }
    if (points.length > 1000)
        throw Error('Published route geometry exceeds mission evidence capacity');
    return points;
}
function applyPublishedProfile(points, dist, dep, arr, n) {
    const fixes = constraints(n), total = dist.at(-1), ceiling = n.cruiseAltitudeFt * .3048;
    if (points.length !== dist.length)
        throw Error('Invalid published profile geometry');
    const low = points.map(() => -610), high = points.map(() => ceiling);
    for (const f of fixes) {
        if (f.id === 'RW' + dep.name.split(' ')[1] && (0, route_1.delta)(f, dep).distance < 1)
            continue;
        const i = points.findIndex(p => (0, route_1.delta)(p, f).distance < 1);
        if (i < 0)
            throw Error('Published waypoint was lost: ' + f.id);
        if (f.id === 'RW' + arr.name.split(' ')[1] && (0, route_1.delta)(f, arr).distance < 1)
            continue;
        low[i] = Math.max(low[i], (f.minFt ?? -2000) * .3048);
        high[i] = Math.min(high[i], (f.maxFt ?? 51000) * .3048);
    }
    // Match the existing terminal controller's runway-relative 3° reference.
    for (let i = 0; i < points.length; i++) {
        const a = (0, route_1.offset)(arr, points[i], arr.course);
        high[i] = Math.min(high[i], (0, climb_profile_1.climbLimit)(dep.elevation, dist[i] - 1400));
        if (total - dist[i] < (n.procedures.finalCaptureM ?? 17000) + 350 && a.along <= 1 && Math.abs(a.lateral) <= Math.max(25, -a.along * .01)) {
            const h = arr.elevation + 15.24 + Math.max(0, -a.along) * Math.tan(Math.PI / 60);
            low[i] = Math.max(low[i], h - 2);
            high[i] = Math.min(high[i], h + 2);
        }
    }
    low[0] = high[0] = dep.elevation;
    low[points.length - 1] = high[points.length - 1] = arr.elevation;
    for (let i = 1; i < points.length; i++)
        high[i] = Math.min(high[i], (0, climb_profile_1.climbLimit)(high[i - 1], dist[i] - dist[i - 1]));
    // Threshold-to-touchdown segment is a flare, not an enroute descent.
    for (let i = points.length - 2; i >= 0; i--)
        high[i] = Math.min(high[i], high[i + 1] + (dist[i + 1] - dist[i]) * descent + (i === points.length - 2 ? 2 : 0));
    for (let i = 0; i < points.length; i++) {
        if (low[i] > high[i] + .02)
            throw Error('Published altitude constraints are infeasible at ' + Math.round(dist[i]) + ' m');
        // Distinct speed limit field. The controller keeps its existing hard
        // envelope; an impossible low published target is rejected in planning.
        points[i] = { ...points[i], mslM: high[i], speedMps: i === 0 || i === points.length - 1 ? 0 : 230 / kt, climbMps: 0, systems: undefined };
    }
}
// Slow ahead of the next speed-restricted waypoint, keeping the existing
// controller's normal approach reference, stall margin and envelope.
function publishedSpeedStations(n, points, distances) {
    return constraints(n).filter(f => f.maxKt !== undefined).map(f => {
        const i = points.findIndex(p => (0, route_1.delta)(p, f).distance < 1);
        if (i < 0)
            throw Error('Published speed waypoint unavailable');
        return { distance: distances[i], maxKt: f.maxKt };
    });
}
function publishedSpeedLimit(stations, distance) {
    let cap = 340;
    for (const f of stations) {
        const rem = f.distance - distance;
        if (rem >= -500)
            cap = Math.min(cap, f.maxKt + Math.max(0, rem - 500) * .004);
    }
    return clamp(cap, 140, 340);
}
// Runway-aligned simulator departure. The nominal point used for drawing
// the profile cannot advance the pilot past a measured altitude condition.
function climbCommand(gate, runway, along, mslM, heading, magnetic) {
    if (!Number.isFinite(mslM))
        throw Error('Missing SID altitude');
    if (along > gate.nominalDistanceM + 1500)
        throw Error('SID climb altitude not reached within modeled corridor');
    if (mslM >= gate.altitudeFt * .3048)
        return null;
    if (magnetic == null || !Number.isFinite(magnetic) || !Number.isFinite(heading))
        throw Error('Missing SID magnetic heading');
    const course = (0, trajectory_1.shortest)(gate.magneticDeg + heading - magnetic);
    if (Math.abs((0, trajectory_1.shortest)(course - runway.course)) > 6)
        throw Error('SID magnetic course outside runway alignment');
    return { course, headingHold: gate.kind === 'VA' };
}
//# sourceMappingURL=published-profile.js.map