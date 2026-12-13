"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.boundedJson = boundedJson;
exports.decode = decode;
exports.loadHistory = loadHistory;
exports.parseTrace = parseTrace;
const recorder_1 = require("./recorder");
const route_1 = require("./route");
const review_1 = require("./review");
const systems_1 = require("./systems");
const node_crypto_1 = require("node:crypto");
const node_zlib_1 = require("node:zlib");
const egm96_universal_1 = require("egm96-universal");
const trajectory_1 = require("./trajectory");
const valid = (v, min, max) => typeof v === 'number' && v >= min && v <= max;
const identifier = (s) => typeof s === 'string' && /^[a-f0-9]{6}$/i.test(s);
const limit = 8 * 1024 * 1024;
async function boundedJson(response) {
    if (!response.ok || !response.body)
        throw new Error('Archive returned HTTP ' + response.status + '. Check coverage for this date.');
    const reader = response.body.getReader(), chunks = [];
    let size = 0;
    for (;;) {
        const { value, done } = await reader.read();
        if (done)
            break;
        if ((size += value.length) > limit) {
            await reader.cancel();
            throw new Error('Archive response too large.');
        }
        chunks.push(value);
    }
    return decode(Buffer.concat(chunks));
}
function decode(bytes) {
    try {
        if (bytes[0] === 31 && bytes[1] === 139)
            bytes = (0, node_zlib_1.gunzipSync)(bytes, { maxOutputLength: limit });
        return JSON.parse(bytes.toString('utf8'));
    }
    catch {
        throw new Error('Invalid or oversized archive. Choose one readsb trace JSON or gzip file.');
    }
}
async function loadHistory(request, save) {
    if (typeof request.file === 'string') {
        if (request.file.length > (limit * 4) / 3 + 4)
            throw new Error('Choose a trace smaller than 8 MiB.');
        if (request.recorder !== undefined) {
            const content = Buffer.from(request.file, 'base64');
            if (content.length > limit)
                throw Error('Recording exceeds 8 MiB.');
            return [(0, recorder_1.readRecorder)(content.toString('utf8'), request.day, request.recorder)];
        }
        const raw = decode(Buffer.from(request.file, 'base64'));
        const legs = parseTrace(raw);
        save?.(raw, legs);
        return legs;
    }
    const { hex, day } = request;
    const today = new Date().toISOString().slice(0, 10);
    if (!identifier(hex) ||
        typeof day !== 'string' ||
        !/^20\d\d-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day ||
        day > today)
        throw new Error('Enter a six-digit ICAO hex address and a valid UTC date.');
    const address = String(hex).toLowerCase();
    const path = day === today ? 'data' : 'globe_history/' + day.replaceAll('-', '/');
    const url = 'https://adsb.lol/' + path + '/traces/' + address.slice(-2) + '/trace_full_' + address + '.json';
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(45000) }).catch(() => {
        throw new Error('ADS-B archive unavailable. Try again or open a local trace.');
    });
    const raw = await boundedJson(response);
    const legs = parseTrace(raw, day);
    if (legs[0].info.hex !== address)
        throw new Error('Archive returned a different aircraft.');
    save?.(raw, legs, day);
    return legs;
}
// readsb timestamps are offsets in seconds. Details are sparse and the
// callsign may change within the same UTC file.
function parseTrace(input, day, mode = 'player') {
    const data = input;
    if (!data ||
        typeof data.t !== 'string' ||
        !/^([A-Z0-9]{2,4})$/.test(data.t) ||
        (mode === 'player' && data.t !== 'B738') ||
        !identifier(data.icao))
        throw new Error('A Boeing 737-800 (B738) trace with an ICAO address is required.');
    if (!valid(data.timestamp, 946684800, Date.now() / 1000 + 60) ||
        !Array.isArray(data.trace) ||
        data.trace.length > 60000)
        throw new Error('Invalid trace header or point count.');
    const hex = data.icao.toLowerCase(), registration = typeof data.r === 'string' ? data.r.slice(0, 12) : '';
    const legs = [];
    let callsign = '', barometric = false;
    let points = [];
    function finish() {
        const fixes = points, approx = barometric;
        points = [];
        barometric = false;
        const last = fixes.length - 1;
        if (last < 1 || fixes[last].at - fixes[0].at < 5000)
            return;
        if (legs.length >= 150)
            throw new Error('Too many discontinuities in trace.');
        // Estimate the offset between geometric MSL and pressure altitude from
        // fixes carrying both. A different datum can otherwise cause a jump.
        const pairs = fixes.filter((p) => !p.ground && p.pressure != null && p.geometric);
        let j = 0;
        for (const p of fixes) {
            if (p.ground || p.pressure == null || p.geometric || !pairs.length)
                continue;
            while (j + 1 < pairs.length && pairs[j + 1].at < p.at)
                j++;
            const a = pairs[j], b = pairs[j + 1] ?? a;
            if (Math.min(Math.abs(p.at - a.at), Math.abs(p.at - b.at)) > 180000)
                continue;
            const f = a === b ? 0 : Math.max(0, Math.min(1, (p.at - a.at) / (b.at - a.at)));
            const delta = (1 - f) * (a.mslM - a.pressure) + f * (b.mslM - b.pressure);
            p.mslM = Math.min(15500, Math.max(-500, p.mslM + delta));
        }
        // Ground MSL is a placement hint only. The plugin probes local scenery.
        let altitude = fixes.find((p) => !p.noHeight)?.mslM ?? 0;
        for (const p of fixes) {
            if (p.noHeight)
                p.mslM = altitude;
            else
                altitude = p.mslM;
        }
        fixes.forEach((p, i) => {
            const a = fixes[Math.max(0, i - 1)], b = fixes[Math.min(last, i + 1)], dt = (b.at - a.at) / 1000;
            if (p.noSpeed)
                p.speedMps = Math.min(390, (0, trajectory_1.separationM)(a, b) / dt);
            if (p.noTrack)
                p.track =
                    (0, trajectory_1.separationM)(a, b) < 1
                        ? (fixes[i - 1]?.track ?? 0)
                        : (0, trajectory_1.wrap)((Math.atan2((0, trajectory_1.shortest)(b.lon - a.lon) * Math.cos((p.lat * Math.PI) / 180), b.lat - a.lat) *
                            180) /
                            Math.PI);
            if (p.noClimb)
                p.climbMps = Math.min(60, Math.max(-60, (b.mslM - a.mslM) / dt));
            if (p.ground)
                p.climbMps = 0;
        });
        const summary = (0, review_1.route)(fixes, data.t, callsign);
        const path = mode === 'index' ? [] : (0, trajectory_1.smoothHistory)(fixes);
        if (path.length && data.t === 'B738')
            (0, systems_1.configure)(path);
        const start = fixes[0].at, end = fixes[last].at, n = Math.min(120, last);
        const preview = !path.length
            ? []
            : Array.from({ length: n + 1 }, (_, i) => (0, trajectory_1.reconstruct)(path, Math.round(start + ((end - start) * i) / n)));
        legs.push({
            points: path,
            info: {
                ...(path.length && data.t === 'B738' ? (0, route_1.planRoute)(path) : {}),
                route: summary,
                landing: path.length ? (0, review_1.landing)(fixes) : undefined,
                id: (0, node_crypto_1.randomUUID)(),
                start,
                end,
                hex,
                registration,
                callsign: callsign || hex.toUpperCase(),
                count: fixes.length,
                ground: fixes.some((p) => p.ground),
                barometric: approx,
                preview,
            },
        });
    }
    const first = day ? Date.parse(day) : 0;
    let lastTime = 0;
    for (const row of data.trace) {
        if (!Array.isArray(row))
            continue;
        const [offset, lat, lon, alt, gs, track, flags, rate, meta, , geom, geomRate, , bank] = row;
        if (!valid(offset, -86400, 172800) ||
            !valid(lat, -85, 85) ||
            !valid(lon, -180, 180) ||
            !Number.isInteger(flags))
            continue;
        const at = Math.round((data.timestamp + offset) * 1000);
        if (at <= lastTime || at > Date.now() + 2000 || (day && (at < first || at >= first + 86400000)))
            continue;
        const id = typeof meta?.flight === 'string' ? meta.flight.trim().toUpperCase() : '';
        const known = /^[A-Z0-9]{2,8}$/.test(id);
        if (flags & 2 || at - lastTime > 120000 || (known && callsign && id !== callsign)) {
            finish();
            callsign = '';
        }
        if (known)
            callsign = id;
        lastTime = at;
        if (flags & 1)
            continue;
        const ground = alt === 'ground', height = geom ?? (flags & 8 ? alt : null);
        const geometric = valid(height, -1500, 50000);
        if (!ground && !geometric && !valid(alt, -1500, 50000))
            continue;
        const mslM = geometric ? (0, egm96_universal_1.ellipsoidToEgm96)(lat, lon, height * 0.3048) : ground ? 0 : alt * 0.3048;
        if (!valid(mslM, -500, 15500))
            continue;
        const v = geomRate ?? rate, roll = bank ?? meta?.roll;
        const p = {
            at,
            lat,
            lon,
            mslM,
            ground,
            wind: valid(meta?.wd, 0, 360) && valid(meta?.ws, 0, 250) ? { from: meta.wd, kt: meta.ws } : undefined,
            geometric,
            noHeight: ground && !geometric,
            pressure: !(flags & 8) && valid(alt, -1500, 50000) ? alt * 0.3048 : undefined,
            noSpeed: !valid(gs, 0, 750),
            speedMps: valid(gs, 0, 750) ? (gs * 1852) / 3600 : 0,
            noTrack: !valid(track, 0, 360),
            track: valid(track, 0, 360) ? track % 360 : 0,
            noClimb: !valid(v, -12000, 12000),
            climbMps: valid(v, -12000, 12000) ? (v * 0.3048) / 60 : 0,
            heading: valid(meta?.true_heading, 0, 360) ? meta.true_heading : undefined,
            roll: valid(roll, -60, 60) ? roll : undefined,
        };
        const prev = points.at(-1);
        if (prev) {
            const dt = (at - prev.at) / 1000;
            if (dt < 0.25)
                continue;
            if (dt > 120 ||
                (0, trajectory_1.separationM)(prev, p) > dt * 420 + 100 ||
                (!ground &&
                    !prev.ground &&
                    Math.abs(prev.mslM - mslM) > dt * 65 + 100 &&
                    (prev.pressure == null ||
                        p.pressure == null ||
                        Math.abs(prev.pressure - p.pressure) > dt * 65 + 100)))
                finish();
        }
        if (!ground && !geometric)
            barometric = true;
        points.push(p);
    }
    finish();
    if (!legs.length)
        throw new Error('No continuous segment of at least five seconds found for this date.');
    return legs;
}
//# sourceMappingURL=history.js.map