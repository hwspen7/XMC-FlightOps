"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calibrateContactPredictions = calibrateContactPredictions;
const route_1 = require("./route");
const landing_attempts_1 = require("./landing-attempts");
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const integer = (v) => finite(v) && Number.isSafeInteger(v) && v >= 0;
const empty = () => ({ samples: 0, meanErrorM: null, meanAbsoluteErrorM: null, maxAbsoluteErrorM: null, meanTimeErrorSeconds: null });
function summarize(v) {
    if (!v.length)
        return empty();
    return { samples: v.length, meanErrorM: v.reduce((a, b) => a + b.station, 0) / v.length, meanAbsoluteErrorM: v.reduce((a, b) => a + Math.abs(b.station), 0) / v.length, maxAbsoluteErrorM: v.reduce((a, b) => Math.max(a, Math.abs(b.station)), 0), meanTimeErrorSeconds: v.reduce((a, b) => a + b.time, 0) / v.length };
}
function contiguous(a, b) {
    const x = a.reverseSource, y = b.reverseSource;
    return finite(a.clock) && finite(b.clock) && b.clock > a.clock && b.clock - a.clock <= .3 + 1e-8 && integer(a.sequence) && integer(b.sequence) && b.sequence > a.sequence && !!x && !!y && integer(x.sourceUs) && integer(y.sourceUs) && y.sourceUs > x.sourceUs && y.sourceUs - x.sourceUs <= 450000 && integer(x.issuedMs) && integer(y.issuedMs) && y.issuedMs >= x.issuedMs;
}
/** Descriptive offline simulator diagnostics only; caller supplies a freshly
 * recomputed raw rollout verdict, not a cached PASS. */
function calibrateContactPredictions(r, rawRolloutPassed) {
    const unavailable = (reason) => ({ status: 'unavailable', reason, attempt: null, actualStationM: null, actualClock: null, contactBracketSeconds: null, constant: empty(), trend: empty() });
    if (!rawRolloutPassed || r.completed !== true)
        return unavailable('Qualified terminal rollout required');
    const q = r.flightQuality, a = q?.landingRolloutEvidence, e = q?.landingTransitionEvidence, runway = r.manualHandover?.runway;
    if (!a || a.overflow !== false || !Array.isArray(a.samples) || !e || e.overflow !== false || e.rejected || !Array.isArray(e.samples) || !runway || ![runway.lat, runway.lon, runway.course, runway.length, runway.width].every(Number.isFinite) || runway.length <= 0 || runway.width <= 0)
        return unavailable('Raw landing transition and runway geometry required');
    const partition = (0, landing_attempts_1.partitionLandingAttempts)(a.samples, e, r.normalRecovery?.attempts);
    if (partition.failures.length || partition.missing.length)
        return unavailable('Landing attempt identity unverified');
    const samples = partition.segments.at(-1), attempt = partition.segments.length - 1;
    const i = samples.findIndex((s, j) => j > 0 && s.ground === 1 && samples[j - 1].ground === 0 && s.wheels && !s.wheels.nose && (s.wheels.left || s.wheels.right));
    if (i < 1)
        return unavailable('Main-wheel contact bracket unavailable');
    const before = samples[i - 1], after = samples[i];
    if (!contiguous(before, after) || !finite(after.latitude) || !finite(after.longitude) || !finite(after.clock) || !finite(before.clock) || after.attempt !== attempt || before.attempt !== attempt)
        return unavailable('Independent contact identity unavailable');
    const observed = (0, route_1.offset)(runway, { lat: after.latitude, lon: after.longitude }, runway.course);
    if (!finite(observed.along) || !finite(observed.lateral) || observed.along < 0 || observed.along > runway.length || Math.abs(observed.lateral) > runway.width / 2)
        return unavailable('Observed contact outside recorded runway');
    const td = e.samples.filter(s => s?.decision?.outcome === 'touchdown' && s.decision.attempt === attempt);
    if (td.length !== 1 || td[0].clock !== after.clock || td[0].sequence !== after.sequence || td[0].ground !== 1 || td[0].latitude !== after.latitude || td[0].longitude !== after.longitude)
        return unavailable('Touchdown transition does not match raw contact');
    const map = new Map(samples.slice(0, i).filter(s => integer(s.sequence)).map(s => [s.sequence, s]));
    const sameMotion = (a, b) => [a.speedKt, a.sinkFpm, a.pitchDeg, a.bankDeg, b.speedKt, b.sinkFpm, b.pitchDeg, b.bankDeg].every(finite) && a.speedKt === b.speedKt && a.sinkFpm === b.sinkFpm && a.pitchDeg === b.pitchDeg && a.bankDeg === b.bankDeg;
    if (!sameMotion(td[0], after))
        return unavailable('Touchdown motion differs from raw contact');
    const constant = [], trend = [], seen = new Set();
    for (const f of e.samples) {
        const d = f?.decision;
        if (!d || d.outcome !== 'continue' || d.attempt !== attempt || f.stage !== 'Flare' || f.ground !== 0 || !integer(f.sequence) || !finite(f.clock) || f.clock >= after.clock)
            continue;
        if (seen.has(f.sequence))
            return unavailable('Duplicate forecast capture identity');
        seen.add(f.sequence);
        const raw = map.get(f.sequence);
        if (!raw || raw.clock !== f.clock || raw.stage !== 'Flare' || raw.ground !== 0 || raw.latitude !== f.latitude || raw.longitude !== f.longitude || !finite(raw.latitude) || !finite(raw.longitude))
            continue;
        if (!sameMotion(f, raw))
            return unavailable('Forecast motion differs from raw landing observation');
        const elapsed = after.clock - f.clock;
        if (elapsed > 8)
            continue;
        const add = (station, time, out) => {
            if (finite(station) && finite(time) && time >= 0 && time <= 8)
                out.push({ station: station - observed.along, time: time - elapsed });
        };
        add(d.projectedContactM, d.contactSeconds, constant);
        if (d.performance?.trendObserved === true)
            add(d.performance.trendContactM, d.performance.trendSeconds, trend);
    }
    if (!constant.length && !trend.length)
        return unavailable('No matched finite pre-contact forecasts');
    return { status: 'measured', reason: 'Descriptive residuals from one qualified simulator landing; not calibrated confidence bounds', attempt, actualStationM: observed.along, actualClock: after.clock, contactBracketSeconds: after.clock - before.clock, constant: summarize(constant), trend: summarize(trend) };
}
//# sourceMappingURL=contact-prediction-calibration.js.map