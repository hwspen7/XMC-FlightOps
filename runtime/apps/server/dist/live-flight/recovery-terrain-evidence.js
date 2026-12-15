"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditChangedRecoveryTerrain = auditChangedRecoveryTerrain;
exports.matchesRecoveryTerrainReview = matchesRecoveryTerrainReview;
exports.prepareRecoveryTerrainReviews = prepareRecoveryTerrainReviews;
// Offline X-Plane evidence screening only; no in-flight or aircraft authority.
const node_crypto_1 = require("node:crypto");
const route_1 = require("./route");
const trajectory_1 = require("./trajectory");
const terrain_corridor_1 = require("./terrain-corridor");
const scope = 'Independent post-flight local HGT screening of observed changed-route recovery; not preflight clearance or aircraft certification.';
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const integer = (x) => finite(x) && Number.isSafeInteger(x) && x >= 0;
const range = (x, a, b) => finite(x) && x >= a && x <= b;
const runway = (r) => !!r && typeof r.name === 'string' && !!r.name.trim() && range(r.lat, -70, 70) && range(r.lon, -180, 180) && range(r.course, 0, 360) && range(r.length, 1, 10000) && range(r.width, 1, 200) && range(r.elevation, -500, 9000);
const same = (a, b) => a.name === b.name && a.lat === b.lat && a.lon === b.lon && a.course === b.course && a.length === b.length && a.width === b.width && a.elevation === b.elevation;
function fingerprint(frames, decision) {
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify({ decision: { attempt: decision.attempt, at: decision.at, action: decision.action, from: decision.from, selected: decision.selected }, frames: frames.map(s => [s?.attempt, s?.stage, s?.clock, s?.sequence, s?.sourceUs, s?.issuedMs, s?.ground, s?.lat, s?.lon, s?.mslM, s?.aglFt, s?.trackTrue, s?.speedKt, s?.runway]) })).digest('hex');
}
function continuous(a, b) {
    return finite(a.clock) && finite(b.clock) && b.clock > a.clock && b.clock - a.clock <= .3 + 1e-8 && integer(a.sequence) && integer(b.sequence) && b.sequence > a.sequence && integer(a.sourceUs) && integer(b.sourceUs) && b.sourceUs > a.sourceUs && b.sourceUs - a.sourceUs <= 450000 && integer(a.issuedMs) && integer(b.issuedMs) && b.issuedMs >= a.issuedMs;
}
async function auditChangedRecoveryTerrain(frames, decision, terrain) {
    const failures = [], missing = [];
    let boxes = 0, minMargin = Infinity;
    const result = () => ({ status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', failures, missing, scope, attempt: decision.attempt, fingerprint: fingerprint(frames, decision), sampleCount: frames.length, boxes, minMarginM: finite(minMargin) ? minMargin : null, tiles: terrain.inventory() });
    const miss = (reason) => { missing.push(reason); return result(); };
    const fail = (reason) => { failures.push(reason); return result(); };
    if (!integer(decision.attempt) || decision.attempt < 1 || decision.attempt > 4 || !finite(decision.at) || decision.at < 0 || !['Runway change', 'Divert'].includes(decision.action) || typeof decision.from !== 'string' || typeof decision.selected !== 'string' || decision.from === decision.selected || frames.length < 2 || frames.length > 120000 || frames.some(s => !s))
        return miss('Changed-route decision or raw trace unavailable');
    const original = frames[0].runway, destination = frames.at(-1).runway;
    if (!runway(original) || !runway(destination) || original.name !== decision.from || destination.name !== decision.selected)
        return miss('Changed-route runway identity unavailable or inconsistent');
    if ((decision.action === 'Runway change') !== (original.name.split(' ')[0] === destination.name.split(' ')[0]))
        return fail('Changed-route action contradicts airport identity');
    if (frames[0].stage !== 'Go-around' || frames.at(-1).stage !== 'Final approach')
        return miss('Changed-route recovery endpoints unavailable');
    let change = -1;
    for (let i = 0; i < frames.length; i++) {
        const s = frames[i];
        if (s.attempt !== decision.attempt || !runway(s.runway) || !range(s.lat, -70, 70) || !range(s.lon, -180, 180))
            return miss('Changed-route raw runway or position unavailable');
        if (i && !continuous(frames[i - 1], s))
            return miss('Changed-route native observation discontinuity');
        if (same(s.runway, original)) {
            if (change >= 0)
                return fail('Changed-route runway identity reverted');
        }
        else if (same(s.runway, destination)) {
            if (change < 0)
                change = i;
        }
        else
            return fail('Changed-route runway identity contradicted');
    }
    if (change < 1)
        return miss('Observed runway switch unavailable');
    const previous = frames[change - 1], end = frames.at(-1);
    const crosswind = (0, route_1.offset)(original, { lat: previous.lat, lon: previous.lon }, original.course), final = (0, route_1.offset)(destination, { lat: end.lat, lon: end.lon }, destination.course);
    if (previous.stage !== 'Crosswind' || !finite(previous.aglFt) || previous.aglFt * .3048 <= 410 || crosswind.along <= 5500)
        return miss('Observed original-runway crosswind gate unavailable');
    if (!finite(end.trackTrue) || final.along >= 0 || -final.along > 17000 || Math.abs(final.lateral) > Math.max(600, -final.along * .305) || Math.abs((0, trajectory_1.shortest)(destination.course - end.trackTrue)) >= 42)
        return miss('Observed changed-runway final intercept geometry unavailable');
    const trace = frames.slice(change - 1);
    if (trace.some(s => s.ground !== 0 || !range(s.mslM, -500, 20000)))
        return miss('Continuous measured airborne MSL altitude unavailable after route change');
    let start = 0, distance = 0, total = 0;
    try {
        for (let j = 1; j < trace.length; j++) {
            const a = trace[j - 1], b = trace[j], step = (0, route_1.delta)({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }).distance;
            if (!finite(step) || step > 100)
                return fail('Changed-route raw trajectory position discontinuity');
            distance += step;
            total += step;
            if (distance < 250 && j - start < 400 && j !== trace.length - 1)
                continue;
            if (++boxes > 2000)
                return miss('Changed-route terrain screening budget exhausted');
            // Each raw point and the complete adjacent line segment are covered.
            // Fixed 1 km observed-track envelope and 150 m DEM margin; no taper.
            const block = trace.slice(start, j + 1), latitudes = block.map(s => s.lat), anchor = block[0].lon, longitudes = block.map(s => anchor + (0, trajectory_1.shortest)(s.lon - anchor));
            const dy = 1000 / 111195, dx = dy / Math.cos(Math.max(...latitudes.map(Math.abs)) * Math.PI / 180);
            const top = await terrain.max(Math.min(...latitudes) - dy, Math.min(...longitudes) - dx, Math.max(...latitudes) + dy, Math.max(...longitudes) + dx);
            if (!finite(top))
                return miss('Changed-route independent DEM height unavailable');
            const margin = Math.min(...block.map(s => s.mslM)) - top - 150;
            minMargin = Math.min(minMargin, margin);
            if (margin < 0)
                return fail('Changed-route observed independent DEM terrain margin violated');
            start = j;
            distance = 0;
        }
    }
    catch (e) {
        return miss('Changed-route independent DEM unavailable: ' + (e instanceof Error ? e.message : 'terrain screening failed'));
    }
    if (total <= 0 || start !== trace.length - 1 || boxes < 1 || !terrain.inventory().length)
        return miss('Complete changed-route terrain corridor unavailable');
    return result();
}
function matchesRecoveryTerrainReview(review, frames, decision) {
    return review.attempt === decision.attempt && review.sampleCount === frames.length && review.fingerprint === fingerprint(frames, decision) && Array.isArray(review.failures) && Array.isArray(review.missing) && ['pass', 'fail', 'unverified'].includes(review.status) &&
        (review.status !== 'pass' || review.failures.length === 0 && review.missing.length === 0 && integer(review.boxes) && review.boxes > 0 && range(review.minMarginM, 0, 30000) && Array.isArray(review.tiles) && review.tiles.length > 0);
}
async function prepareRecoveryTerrainReviews(r, root) {
    const reviews = new Map(), frames = r.flightQuality?.recoveryFlightEvidence?.samples, decisions = r.normalRecovery?.decisions;
    if (!Array.isArray(frames) || frames.length > 120000 || !Array.isArray(decisions) || decisions.length > 4)
        return reviews;
    for (const d of decisions) {
        if (!d || !['Runway change', 'Divert'].includes(d.action) || !integer(d.attempt) || d.attempt < 1 || d.attempt > 4 || decisions.filter(x => x?.attempt === d.attempt).length !== 1)
            continue;
        const trace = frames.filter(s => s?.attempt === d.attempt);
        if (trace.length)
            reviews.set(d.attempt, await auditChangedRecoveryTerrain(trace, d, (0, terrain_corridor_1.localTerrain)(root)));
    }
    return reviews;
}
//# sourceMappingURL=recovery-terrain-evidence.js.map