"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WeatherAudit = void 0;
exports.weatherMatrix = weatherMatrix;
const valid = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const finalStages = new Set(['Final approach', 'Flare']);
const reason = (p) => p.recovery?.includes('Observed rapid wind / airspeed loss') || p.recovery?.includes('Observed abnormal approach descent');
const limit = (x, y, fn) => x === null ? y : fn(x, y);
class WeatherAudit {
    report = { samples: 0, seconds: 0, invalidSamples: 0, continuityBreaks: 0, minHeadwindKt: null, maxHeadwindKt: null, minCrosswindKt: null, maxCrosswindKt: null, maxWindVectorRateKtS: 0, maxIasErrorKt: 0, maxSinkFpm: 0, verdict: { status: 'unverified', failures: [], missing: [], scope: 'Simulator weather response' } };
    previous;
    lastClock;
    recoveryClock;
    observe(t, p, course) {
        const r = this.report, c = t.routeSimTimeSec;
        const inFinal = p.actual.ground === false && finalStages.has(p.stage);
        if (!valid(c, 0, 1e9)) {
            if (inFinal) {
                r.invalidSamples++;
                this.previous = undefined;
            }
            if (r.disturbance && !r.disturbance.rejoined) {
                r.disturbance.gaps++;
                this.recoveryClock = undefined;
            }
            return;
        }
        if (this.lastClock === c)
            return;
        if (this.lastClock !== undefined && c < this.lastClock) {
            if (inFinal)
                r.continuityBreaks++;
            if (r.disturbance && !r.disturbance.rejoined)
                r.disturbance.gaps++;
            this.previous = undefined;
            this.recoveryClock = undefined;
            return;
        }
        this.lastClock = c;
        if (!r.disturbance && p.stage === 'Go-around' && reason(p) && valid(t.aglFeet, 0, 60000)) {
            r.disturbance = { triggerClock: c, minAglFt: t.aglFeet, positiveClimbSeconds: 0, rejoined: false, continuousSeconds: 0, gaps: 0 };
        }
        const d = r.disturbance;
        if (d && !d.rejoined) {
            const agl = t.aglFeet, sink = t.verticalSpeedFpm;
            if (p.actual.ground !== false || !valid(agl, 0, 60000) || !valid(sink, -15000, 15000)) {
                d.gaps++;
                this.recoveryClock = undefined;
            }
            else {
                d.minAglFt = Math.min(d.minAglFt, agl);
                if (this.recoveryClock !== undefined) {
                    const dt = c - this.recoveryClock;
                    if (dt > 0 && dt <= .3) {
                        d.continuousSeconds += dt;
                        if (sink > 0)
                            d.positiveClimbSeconds += dt;
                    }
                    else
                        d.gaps++;
                }
                if (p.stage === 'Final approach' && d.continuousSeconds > 0)
                    d.rejoined = true;
                this.recoveryClock = c;
            }
        }
        if (!inFinal) {
            this.previous = undefined;
            return;
        }
        const w = t.windSpeedKnots, f = t.windFromTrueDegrees, ias = t.indicatedAirspeedKnots, sink = t.verticalSpeedFpm;
        if (!valid(w, 0, 150) || !valid(f, 0, 360) || !valid(course, 0, 360) || !valid(ias, 0, 500) || !valid(sink, -15000, 15000) || !valid(p.targetKt, 0, 500)) {
            r.invalidSamples++;
            this.previous = undefined;
            return;
        }
        const angle = (f - course) * Math.PI / 180, head = w * Math.cos(angle), cross = w * Math.sin(angle);
        if (this.previous) {
            const dt = c - this.previous.clock;
            if (dt > 0 && dt <= .3) {
                r.seconds += dt;
                r.maxWindVectorRateKtS = Math.max(r.maxWindVectorRateKtS, Math.hypot(head - this.previous.head, cross - this.previous.cross) / dt);
            }
            else
                r.continuityBreaks++;
        }
        this.previous = { clock: c, head, cross };
        r.samples++;
        r.minHeadwindKt = limit(r.minHeadwindKt, head, Math.min);
        r.maxHeadwindKt = limit(r.maxHeadwindKt, head, Math.max);
        r.minCrosswindKt = limit(r.minCrosswindKt, cross, Math.min);
        r.maxCrosswindKt = limit(r.maxCrosswindKt, cross, Math.max);
        r.maxIasErrorKt = Math.max(r.maxIasErrorKt, Math.abs(ias - p.targetKt));
        r.maxSinkFpm = Math.max(r.maxSinkFpm, Math.max(0, -sink));
    }
    finish(completed) {
        const r = this.report, failures = [], missing = [];
        if (!completed)
            missing.push('Route incomplete');
        if (r.samples < 100 || r.seconds < 8 || r.invalidSamples || r.continuityBreaks)
            missing.push('Continuous final wind and response evidence insufficient');
        if (r.maxIasErrorKt > 45)
            failures.push('Final speed tracking exceeds project band');
        const d = r.disturbance;
        if (d) {
            if (d.minAglFt <= 0)
                failures.push('Ground contact during disturbance recovery');
            if (d.gaps || !d.rejoined || d.positiveClimbSeconds < 3)
                missing.push('Continuous positive-climb and rejoin evidence unavailable');
        }
        r.verdict = { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', failures, missing, scope: 'Simulator weather response and bounded recovery evidence, not certified wind limits' };
        return r;
    }
}
exports.WeatherAudit = WeatherAudit;
function weatherMatrix(reports) {
    const required = ['calm', 'left-crosswind', 'right-crosswind', 'headwind', 'tailwind', 'disturbance-recovery'];
    const covered = new Set(), seen = new Set(), failures = [], missing = [];
    const revision = reports[0]?.sourceCommit;
    if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision) || reports.some(r => r?.sourceCommit !== revision))
        missing.push('One recorded runtime revision required');
    for (const r of reports) {
        if (!valid(r?.session, 1, 1e15) || seen.has(r.session)) {
            missing.push('Duplicate or invalid session');
            continue;
        }
        seen.add(r.session);
        const w = r.flightQuality?.weatherQuality;
        if (w?.verdict?.status === 'fail' || r.flightQuality?.landingQualification?.status === 'fail') {
            failures.push('Failed weather/landing session ' + r.session);
            continue;
        }
        if (r.playerModel !== 'Laminar Research 737-800' || !r.completed || !r.stopConfirmed || r.flightQuality?.landingQualification?.status !== 'pass' || !w || w.verdict?.status !== 'pass' || w.invalidSamples !== 0 || w.continuityBreaks !== 0 || !valid(w.samples, 100, 1e7) || !valid(w.seconds, 8, 1e7)) {
            missing.push('Unqualified weather/landing session ' + r.session);
            continue;
        }
        const a = w.minHeadwindKt, b = w.maxHeadwindKt, c = w.minCrosswindKt, d = w.maxCrosswindKt;
        if (![a, b, c, d].every(x => valid(x, -150, 150)) || a > b || c > d) {
            missing.push('Invalid wind extrema');
            continue;
        }
        if (Math.max(...[a, b, c, d].map(x => Math.abs(x))) <= 5)
            covered.add('calm');
        if (c >= 8)
            covered.add('right-crosswind');
        if (d <= -8)
            covered.add('left-crosswind');
        if (a >= 8)
            covered.add('headwind');
        if (b <= -3)
            covered.add('tailwind');
        const e = w.disturbance;
        if (e && e.rejoined && e.gaps === 0 && e.positiveClimbSeconds >= 3 && e.minAglFt > 0)
            covered.add('disturbance-recovery');
    }
    const absent = required.filter(x => !covered.has(x));
    missing.push(...absent);
    if (seen.size < required.length)
        missing.push('Distinct session count insufficient');
    return { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', covered: [...covered], missing, failures };
}
//# sourceMappingURL=weather-audit.js.map