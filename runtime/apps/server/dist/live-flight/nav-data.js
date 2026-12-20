"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseNavData = parseNavData;
exports.loadNavData = loadNavData;
exports.moraFor = moraFor;
exports.planAirway = planAirway;
const climb_profile_1 = require("./climb-profile");
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const route_1 = require("./route");
const surface_1 = require("./surface");
const trajectory_1 = require("./trajectory");
const key = (id, region, type) => type + ':' + region + ':' + id;
const valid = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
function rows(s, versions) {
    const l = s.replace(/^\uFEFF/, '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const m = /^(\d+) Version\s*-\s*data cycle (\d{4})\b/i.exec(l[1] ?? '');
    if (!['I', 'A'].includes(l[0]) || !m || !versions.includes(Number(m[1])) || l.at(-1) !== '99')
        throw Error('Invalid or unsupported X-Plane navdata header or terminator');
    return { cycle: m[2], data: l.slice(2, -1).map(x => x.split(/\s+/)) };
}
// Parse enroute nodes and directed airway edges; no editing of simulator data.
// Formats: XPFIX1101/1200, XPNAV1150/1200, XPAWY1100, XPMORA1150.
function parseNavData(fix, nav, awy, mora, source = 'default', terminalAirports) {
    const f = rows(fix, [1101, 1200]), n = rows(nav, [1150, 1200]), a = rows(awy, [1100, 1101]), m = rows(mora, [1150]);
    if (new Set([f.cycle, n.cycle, a.cycle, m.cycle]).size !== 1)
        throw Error('Mixed AIRAC cycles are not supported');
    const nodes = new Map(), edges = new Map(), grid = new Map(), terminalNodes = new Map();
    let unresolved = 0;
    const add = (id, region, type, lat, lon, area = 'ENRT') => {
        if (!/^[A-Z0-9]{1,5}$/.test(id) || !/^[A-Z0-9]{2}$/.test(region) || !valid(lat, -90, 90) || !valid(lon, -180, 180))
            throw Error('Invalid enroute navigation node');
        const k = area === 'ENRT' ? key(id, region, type) : area + ':' + key(id, region, type), map = area === 'ENRT' ? nodes : terminalNodes, old = map.get(k);
        if (old && (0, route_1.delta)(old, { lat, lon }).distance > 20)
            throw Error('Conflicting navigation node ' + k);
        map.set(k, { id: id + ' ' + region, key: k, lat, lon });
    };
    for (const x of f.data)
        if (x[3] === 'ENRT' || /^[A-Z0-9]{4}$/.test(x[3]) && (!terminalAirports || terminalAirports.has(x[3])))
            add(x[2], x[4], '11', Number(x[0]), Number(x[1]), x[3]);
    for (const x of n.data)
        if (['2', '3'].includes(x[0]) && (x[8] === 'ENRT' || /^[A-Z0-9]{4}$/.test(x[8]) && (!terminalAirports || terminalAirports.has(x[8]))))
            add(x[7], x[9], x[0], Number(x[1]), Number(x[2]), x[8]);
    for (const x of n.data)
        if (x[0] === '13' && x[8] === 'ENRT' && !nodes.has(key(x[7], x[9], '3')))
            add(x[7], x[9], '3', Number(x[1]), Number(x[2]));
    for (const x of a.data) {
        if (x.length !== 11 || !['N', 'F', 'B'].includes(x[6]) || !['1', '2'].includes(x[7]))
            throw Error('Invalid airway record');
        const min = Number(x[8]) * 100, max = Number(x[9]) * 100;
        if (!Number.isInteger(min) || !Number.isInteger(max) || !valid(min, 0, 60000) || !valid(max, min, 60000) || !x[10])
            throw Error('Invalid airway altitude constraints');
        const one = key(x[0], x[1], x[2]), two = key(x[3], x[4], x[5]);
        if (!nodes.has(one) || !nodes.has(two)) {
            unresolved++;
            continue;
        }
        const addEdge = (from, to) => { const list = edges.get(from) ?? []; list.push({ to, name: x[10], min, max }); edges.set(from, list); };
        if (x[6] !== 'B')
            addEdge(one, two);
        if (x[6] !== 'F')
            addEdge(two, one);
    }
    for (const x of m.data) {
        const lat = Number(x[0]), lon = Number(x[1]);
        if (x.length !== 32 || !Number.isInteger(lat) || !Number.isInteger(lon) || !valid(lat, -90, 89) || !valid(lon, -180, 150))
            throw Error('Invalid MORA grid record');
        for (let i = 0; i < 30; i++) {
            const raw = x[i + 2];
            if (!/^\d{3}$/.test(raw) || Number(raw) > 600 || raw === '000')
                continue;
            const k = lat + ',' + (lon + i), v = Number(raw) * 100;
            if (grid.has(k) && grid.get(k) !== v)
                throw Error('Conflicting MORA grid cell');
            grid.set(k, v);
        }
    }
    if (!nodes.size || !edges.size || !grid.size)
        throw Error('Incomplete enroute navigation data');
    return { cycle: f.cycle, source, nodes, edges, mora: grid, unresolved, terminalNodes };
}
async function loadNavData(root, airports = []) {
    if (!root)
        throw Error('Configure the X-Plane installation folder before requesting local airway routing');
    const names = ['earth_fix.dat', 'earth_nav.dat', 'earth_awy.dat', 'earth_mora.dat'];
    const custom = (0, node_path_1.join)(root, 'Custom Data'), base = (0, node_path_1.join)(root, 'Resources', 'default data');
    const present = async (p) => !!(await (0, promises_1.stat)(p).catch(() => null))?.isFile();
    if (await present((0, node_path_1.join)(custom, 'earth_424.dat')))
        throw Error('Global ARINC 424 override is not supported by this text navdata reader');
    const files = await Promise.all(names.map(n => present((0, node_path_1.join)(custom, n))));
    if (files.some(Boolean) && !files.every(Boolean))
        throw Error('Custom enroute navigation files must be a complete same-cycle set');
    const source = files.every(Boolean) ? 'custom' : 'default', dir = source === 'custom' ? custom : base;
    const data = await Promise.all(names.map(async (n) => { const p = (0, node_path_1.join)(dir, n), s = await (0, promises_1.stat)(p); if (!s.isFile() || s.size > 64 * 1024 * 1024)
        throw Error('Invalid navdata file: ' + n); return (0, promises_1.readFile)(p, 'utf8'); }));
    const result = parseNavData(data[0], data[1], data[2], data[3], source, new Set(airports));
    if (airports.length) {
        // Do not mix the FAA per-airport override with the global CIFP layer.
        if (await present((0, node_path_1.join)(custom, 'FAACIFP18')))
            throw Error('FAA CIFP override is not supported by the local procedure reader');
        result.procedures = new Map();
        for (const airport of new Set(airports)) {
            if (!/^[A-Z0-9]{4}$/.test(airport))
                throw Error('Invalid procedure airport');
            const path = (0, node_path_1.join)(dir, 'CIFP', airport + '.dat'), info = await (0, promises_1.stat)(path).catch(() => null);
            if (!info?.isFile() || info.size > 8 * 1024 * 1024)
                throw Error('Local same-layer procedures unavailable: ' + airport);
            result.procedures.set(airport, await (0, promises_1.readFile)(path, 'utf8'));
        }
    }
    return result;
}
function moraFor(d, a, b) {
    const t = (0, surface_1.routeSceneryTiles)([a, b]);
    if (t.invalidPoints || !t.tiles.length)
        return null;
    let result = 0;
    for (const v of t.tiles) {
        const m = d.mora.get(v.lat + ',' + v.lon);
        if (m === undefined)
            return null;
        result = Math.max(result, m);
    }
    return result;
}
function planAirway(d, departure, arrival, alt, exact) {
    if (!Number.isInteger(alt) || !valid(alt, 8000, 34000))
        throw Error('Invalid enroute cruise altitude');
    const direct = (0, route_1.delta)(departure, arrival).distance, start = (0, route_1.station)(departure, 10000), end = (0, route_1.station)(arrival, -22000), height = alt * .3048;
    const connected = new Set(exact ? [] : [...d.edges.keys(), ...[...d.edges.values()].flatMap(es => es.map(e => e.to))]);
    const candidates = exact ? [] : [...d.nodes.values()].filter(n => connected.has(n.key) && (0, route_1.delta)(departure, n).distance + (0, route_1.delta)(n, arrival).distance <= direct * 2.4);
    const starts = exact ? [exact.start] : candidates.filter(n => { const a = (0, route_1.offset)(departure, n, departure.course); return a.along > 10000 && Math.abs((0, trajectory_1.shortest)((0, route_1.delta)(start, n).course - departure.course)) <= 75 && (0, climb_profile_1.climbLimit)(departure.elevation, 10000 + (0, route_1.delta)(start, n).distance - 1500) >= height; });
    const ends = exact ? new Map([[exact.end.key, 0]]) : new Map(candidates.filter(n => (0, route_1.delta)(n, end).distance <= 180000 && (0, route_1.delta)(n, arrival).distance >= (height - arrival.elevation) / .0524 + 350).map(n => [n.key, (0, route_1.delta)(n, end).distance + 22000]));
    if (!starts.length || !ends.size)
        throw Error('No reachable enroute entry or exit at the selected altitude');
    const dist = new Map(), prev = new Map(), queue = new Map();
    for (const n of starts) {
        const v = exact ? 0 : (0, route_1.delta)(start, n).distance + 10000;
        dist.set(n.key, v);
        queue.set(n.key, v);
    }
    let best, cost = Infinity, visited = 0;
    while (queue.size) {
        let id = '', v = Infinity;
        for (const [k, n] of queue)
            if (n < v) {
                id = k;
                v = n;
            }
        queue.delete(id);
        if (v >= cost || v > direct * 2.5)
            break;
        if (++visited > 12000)
            throw Error('Enroute search budget exhausted');
        const finish = ends.get(id);
        if (finish !== undefined && prev.has(id) && v + finish < cost) {
            best = id;
            cost = v + finish;
        }
        for (const e of d.edges.get(id) ?? []) {
            if (alt < e.min || alt > e.max)
                continue;
            const a = d.nodes.get(id), b = d.nodes.get(e.to);
            if ((0, route_1.delta)(departure, b).distance + (0, route_1.delta)(b, arrival).distance > direct * 2.4)
                continue;
            const m = moraFor(d, a, b);
            if (m === null || alt < m)
                continue;
            const next = v + (0, route_1.delta)(a, b).distance;
            if (next >= (dist.get(e.to) ?? Infinity))
                continue;
            dist.set(e.to, next);
            queue.set(e.to, next);
            prev.set(e.to, { from: id, edge: e, mora: m });
        }
    }
    if (!best)
        throw Error('No directed airway route with complete MORA and altitude coverage');
    const fixes = [], airways = [];
    let min = 0, max = 60000, moraMax = 0, k = best;
    while (true) {
        const n = d.nodes.get(k);
        fixes.unshift({ id: n.id, ...(exact ? { key: n.key } : {}), lat: n.lat, lon: n.lon });
        const p = prev.get(k);
        if (!p)
            break;
        airways.unshift(p.edge.name);
        min = Math.max(min, p.edge.min);
        max = Math.min(max, p.edge.max);
        moraMax = Math.max(moraMax, p.mora);
        k = p.from;
        if (fixes.length > 60)
            throw Error('Enroute waypoint limit exceeded');
    }
    return { cycle: d.cycle, source: d.source, cruiseAltitudeFt: alt, fixes, airways, minAltitudeFt: min, maxAltitudeFt: max, moraMaxFt: moraMax, terminalClearance: 'unverified' };
}
//# sourceMappingURL=nav-data.js.map