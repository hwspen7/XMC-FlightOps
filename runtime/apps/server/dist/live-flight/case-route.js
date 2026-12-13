"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.caseRoute = caseRoute;
const node_crypto_1 = require("node:crypto");
const shared_1 = require("@xplane/shared");
const review_1 = require("./review");
const route_1 = require("./route");
const scenarios = {
    'AO-2024-057': { departure: '34R', arrival: '34L', utc: '01:34:35' },
    'AO-2023-007': { departure: '23L', arrival: '25', utc: '01:30:00' },
};
// Only the Sydney return's runway pair is documented. These curves and
// profiles are synthetic guidance references, never recorded ADS-B or FDR.
function caseRoute(id) {
    const c = shared_1.incidentCases.find((v) => v.id === id);
    if (!c)
        throw Error('Unknown investigation.');
    const spec = scenarios[c.id], departure = (0, review_1.namedRunway)(c.origin, spec.departure), arrival = (0, review_1.namedRunway)(c.destination, spec.arrival);
    const same = c.origin === c.destination;
    const start = Date.parse(c.date + 'T' + spec.utc + 'Z');
    const fixes = [(0, route_1.station)(departure, 0), (0, route_1.station)(departure, 1450)];
    if (same) {
        // Two gentle arcs connected by a downwind leg offshore. Enter final
        // along the actual arrival centerline, not parallel to the departure.
        for (let i = 0; i <= 48; i++) {
            const theta = (Math.PI * i) / 48;
            const pos = (0, route_1.station)(departure, 23000 + 15000 * Math.sin(theta));
            fixes.push((0, route_1.station)({ ...departure, ...pos, course: departure.course + 90 }, 15000 * (1 - Math.cos(theta))));
        }
        for (let i = 0; i <= 48; i++) {
            const theta = (Math.PI * i) / 48;
            const pos = (0, route_1.station)(arrival, -34000 - 16000 * Math.sin(theta));
            fixes.push((0, route_1.station)({ ...arrival, ...pos, course: arrival.course + 90 }, 16000 * (1 + Math.cos(theta))));
        }
    }
    else {
        const a = (0, route_1.station)(departure, 22000), b = (0, route_1.station)(arrival, -40000);
        for (let i = 0; i <= 100; i++)
            fixes.push({ lat: a.lat + ((b.lat - a.lat) * i) / 100, lon: a.lon + ((b.lon - a.lon) * i) / 100 });
    }
    fixes.push((0, route_1.station)(arrival, -1000), (0, route_1.station)(arrival, 350));
    const path = [fixes[0]];
    for (let i = 1; i < fixes.length; i++) {
        const a = fixes[i - 1], b = fixes[i], n = Math.ceil((0, route_1.delta)(a, b).distance / 3000);
        for (let j = 1; j <= n; j++)
            path.push({ lat: a.lat + ((b.lat - a.lat) * j) / n, lon: a.lon + ((b.lon - a.lon) * j) / n });
    }
    const distances = [0];
    for (let i = 1; i < path.length; i++)
        distances.push(distances[i - 1] + (0, route_1.delta)(path[i - 1], path[i]).distance);
    const distanceM = distances.at(-1);
    let at = start;
    const points = path.map((pos, i) => {
        const s = distances[i], left = distanceM - s;
        const speedMps = Math.min(same ? 120 : 225, 80 + s * 0.0017, 75 + left * 0.0016);
        if (i)
            at += Math.round(i === 1 ? 48000 : (1000 * (s - distances[i - 1])) / speedMps);
        const mslM = Math.min(same ? 2500 : 10973, departure.elevation + Math.max(0, s - 1250) * 0.068, arrival.elevation + Math.max(0, left - 60) * 0.0524);
        return {
            ...pos,
            at,
            mslM,
            speedMps: i ? speedMps : 0,
            climbMps: 0,
            track: i + 1 === path.length ? arrival.course : (0, route_1.delta)(pos, path[i + 1]).course,
            ground: i === 0 || i === path.length - 1,
        };
    });
    for (let i = 1; i < points.length - 1; i++)
        points[i].climbMps =
            ((points[i + 1].mslM - points[i - 1].mslM) * 1000) / (points[i + 1].at - points[i - 1].at);
    return {
        points,
        info: {
            id: (0, node_crypto_1.randomUUID)(),
            scenarioId: c.id,
            callsign: 'SIM ' + c.id,
            registration: c.registration,
            hex: '',
            start,
            end: at,
            count: points.length,
            ground: true,
            barometric: false,
            preview: points,
            plan: { departure, arrival, distanceM, first: 1, last: points.length - 2 },
            route: {
                origin: c.origin,
                destination: c.destination,
                departure: true,
                arrival: true,
                maxGap: 0,
                aircraft: 'B738',
                airline: 'Synthetic scenario',
                number: '',
            },
        },
    };
}
//# sourceMappingURL=case-route.js.map