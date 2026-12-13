"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readRecorder = readRecorder;
const node_crypto_1 = require("node:crypto");
const route_1 = require("./route");
const review_1 = require("./review");
// Numeric CSV export or the documented X-Plane DATA layout. Ignore executable
// sound, speech and aircraft-loading directives. Never execute imported commands.
const required = ['time_s', 'lat', 'lon', 'altitude_ft', 'heading_deg', 'pitch_deg', 'roll_deg'];
const limits = {
    time_s: [0, 86400],
    lat: [-85, 85],
    lon: [-180, 180],
    altitude_ft: [-1640, 50853],
    heading_deg: [0, 360],
    pitch_deg: [-20, 25],
    roll_deg: [-60, 60],
    ground: [0, 1],
    gs_kt: [0, 758],
    track_deg: [0, 360],
    vs_fpm: [-12000, 12000],
    ias_kt: [0, 760],
    radio_ft: [-100, 55000],
    aileron: [-1, 1],
    elevator: [-1, 1],
    rudder: [-1, 1],
    flaps: [0, 1],
    n1_left: [0, 120],
    n1_right: [0, 120],
    n2_left: [0, 120],
    n2_right: [0, 120],
    load_g: [-10, 15],
    fuel_kg: [0, 40000],
    aoa_deg: [-90, 90],
};
const legacy = [
    'time_s',
    '',
    'lon',
    'lat',
    'altitude_ft',
    'radio_ft',
    'aileron',
    'elevator',
    'rudder',
    'pitch_deg',
    'roll_deg',
    'heading_deg',
    'ias_kt',
    'vs_fpm',
    '',
    '',
    '',
    'aoa_deg',
    '',
    '',
    'flaps',
];
function readRecorder(body, day, format) {
    if (typeof day !== 'string' ||
        !/^20\d\d-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day)
        throw Error('Select the UTC date of the recording.');
    if (format !== 'csv' && format !== 'fdr')
        throw Error('Unknown recording format.');
    if (!body || body.includes('\0') || body.includes('\uFFFD'))
        throw Error('A decoded UTF-8 flight recording is required.');
    const lines = body.replace(/^\uFEFF/, '').split(/\r\n?|\n/, 100101);
    if (lines.length > 100100)
        throw Error('Choose at most 100,000 flight samples.');
    if (lines.some((line) => line.length > 16384))
        throw Error('Recorder row too long.');
    const rows = lines.filter((line) => line.trim());
    if (!rows.length)
        throw Error('Recording is empty.');
    let epoch = Date.parse(day), registration = '';
    const header = format === 'fdr'
        ? legacy
        : rows
            .shift()
            .split(',')
            .map((x) => x.trim().toLowerCase());
    if (required.some((k) => !header.includes(k)) ||
        (format === 'csv' &&
            (new Set(header).size !== header.length || header.some((k) => !Object.hasOwn(limits, k)))))
        throw Error('Use the recorder CSV template with unique supported columns.');
    const points = [];
    let gap = 0;
    for (const [i, line] of rows.entries()) {
        const cols = line.split(',').map((s) => s.trim());
        const invalid = () => new Error('Invalid recorder row ' +
            (i + (format === 'csv' ? 2 : 1)) +
            '. Check ranges, time order and gaps up to 5 seconds.');
        if (format === 'fdr') {
            const key = cols.shift()?.toUpperCase();
            if (key === 'TIME') {
                if (points.length || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(cols[0]))
                    throw invalid();
                epoch = Date.parse(day + 'T' + cols[0] + 'Z');
            }
            if (key === 'TAIL' && /^[A-Z0-9-]{1,16}$/i.test(cols[0] ?? ''))
                registration = cols[0];
            if (key === 'ACFT' && !/(?:^|[\\/])b738\.acf$/i.test(cols[0] ?? ''))
                throw Error('Select a stock B738 flight recording.');
            if (key !== 'DATA')
                continue;
            if (cols.length < 14)
                throw invalid();
        }
        else if (cols.length !== header.length)
            throw invalid();
        const v = {};
        for (const [j, k] of header.entries()) {
            if (!k || (format === 'fdr' && j >= cols.length))
                continue;
            const n = Number(cols[j]), [lo, hi] = limits[k];
            if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cols[j]) ||
                !Number.isFinite(n) ||
                n < lo ||
                n > hi ||
                (k === 'ground' && !Number.isInteger(n)))
                throw invalid();
            v[k] = n;
        }
        const at = epoch + Math.round(v.time_s * 1000), prev = points.at(-1);
        if (prev) {
            const dt = (at - prev.at) / 1000;
            if (dt <= 0 || dt > 5 || (0, route_1.delta)(prev, v).distance > dt * 390 + 3)
                throw invalid();
            gap = Math.max(gap, dt);
        }
        if (points.length >= 100000)
            throw invalid();
        points.push({
            at,
            lat: v.lat,
            lon: v.lon,
            mslM: v.altitude_ft * 0.3048,
            heading: v.heading_deg % 360,
            roll: v.roll_deg,
            pitch: v.pitch_deg,
            track: (v.track_deg ?? v.heading_deg) % 360,
            speedMps: (v.gs_kt ?? 0) * 0.5144444444,
            climbMps: (v.vs_fpm ?? 0) * 0.00508,
            ground: v.ground === 1,
            recorded: v,
        });
    }
    if (points.length < 2)
        throw Error('Recording must contain at least two DATA samples.');
    for (let i = 0; i < points.length; i++) {
        const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
        const diff = (0, route_1.delta)(a, b), dt = (b.at - a.at) / 1000;
        if (!header.includes('gs_kt'))
            p.speedMps = diff.distance / dt;
        if (!header.includes('track_deg') && diff.distance > 0.05)
            p.track = diff.course;
        if (!header.includes('vs_fpm'))
            p.climbMps = (b.mslM - a.mslM) / dt;
        if (p.speedMps > 390 || Math.abs(p.climbMps) > 61)
            throw Error('Recorder velocities outside the playback envelope.');
    }
    const ground = header.includes('ground'), callsign = 'FDR B738';
    const info = {
        id: (0, node_crypto_1.randomUUID)(),
        callsign,
        registration,
        hex: '',
        start: points[0].at,
        end: points.at(-1).at,
        count: points.length,
        ground: points.some((p) => p.ground),
        barometric: false,
        recorder: { samples: points.length, maxGapSec: gap, columns: Object.keys(points[0].recorded) },
        preview: points.filter((_, i) => i % Math.ceil(points.length / 1500) === 0 || i === points.length - 1),
        route: (0, review_1.route)(points, 'B738', callsign),
        landing: ground ? (0, review_1.landing)(points) : undefined,
        ...(ground ? (0, route_1.planRoute)(points) : { planError: 'No recorded ground flags. Use pose replay.' }),
    };
    return { points, info };
}
//# sourceMappingURL=recorder.js.map