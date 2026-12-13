"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.predictPerformance = predictPerformance;
exports.calibratePerformance = calibratePerformance;
const performance_model_1 = require("./performance-model");
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const valid = (x, a, b) => finite(x) && x >= a && x <= b;
const unique = (x) => new Set(x.map(v => v.session)).size;
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
function fit(train, holdout, features, maxRmse, maxBias, minimum = 30) {
    const m = { status: 'insufficient', features, trainingSessions: unique(train), validationSessions: unique(holdout), trainingSamples: train.length, validationSamples: holdout.length };
    if (m.trainingSessions < 3 || m.validationSessions < 2 || train.length < Math.max(minimum, features.length * 4) || holdout.length < Math.max(2, Math.ceil(minimum / 3))) {
        m.reason = 'Independent session or sample coverage insufficient';
        return m;
    }
    const n = features.length, center = features.map((_, i) => mean(train.map(r => r.x[i]))), scale = features.map((_, i) => Math.sqrt(mean(train.map(r => (r.x[i] - center[i]) ** 2))));
    const min = features.map((_, i) => train.reduce((a, r) => Math.min(a, r.x[i]), Infinity)), max = features.map((_, i) => train.reduce((a, r) => Math.max(a, r.x[i]), -Infinity));
    if (scale.some(x => x < 1e-8 || !finite(x))) {
        m.status = 'ill-conditioned';
        m.reason = 'Independent excitation missing';
        return m;
    }
    // Each session has the same total weight; a long recording cannot dominate the fit.
    const counts = new Map();
    train.forEach(r => counts.set(r.session, (counts.get(r.session) ?? 0) + 1));
    const a = Array.from({ length: n + 1 }, () => Array(n + 2).fill(0));
    for (const r of train) {
        const x = [1, ...r.x.map((v, i) => (v - center[i]) / scale[i])], w = 1 / counts.get(r.session);
        for (let i = 0; i <= n; i++) {
            for (let j = 0; j <= n; j++)
                a[i][j] += w * x[i] * x[j];
            a[i][n + 1] += w * x[i] * r.y;
        }
    }
    for (let i = 0; i <= n; i++) {
        let best = i;
        for (let j = i + 1; j <= n; j++)
            if (Math.abs(a[j][i]) > Math.abs(a[best][i]))
                best = j;
        [a[i], a[best]] = [a[best], a[i]];
        const pivot = a[i][i];
        if (!finite(pivot) || Math.abs(pivot) < 1e-6) {
            m.status = 'ill-conditioned';
            m.reason = 'Dependent predictors';
            return m;
        }
        for (let j = i; j <= n + 1; j++)
            a[i][j] /= pivot;
        for (let j = 0; j <= n; j++)
            if (j !== i) {
                const k = a[j][i];
                for (let l = i; l <= n + 1; l++)
                    a[j][l] -= k * a[i][l];
            }
    }
    const coefficients = a.map(row => row[n + 1]);
    if (coefficients.some(x => !finite(x))) {
        m.status = 'ill-conditioned';
        return m;
    }
    const inside = (x) => x.every((v, i) => v >= min[i] - 1e-9 && v <= max[i] + 1e-9);
    const rows = holdout.filter(r => inside(r.x));
    m.validationCoverage = rows.length / holdout.length;
    if (m.validationCoverage < .8 || unique(rows) < 2) {
        m.status = 'rejected';
        m.reason = 'Held-out conditions outside training envelope';
        return m;
    }
    const errors = rows.map(r => coefficients[0] + r.x.reduce((s, v, i) => s + coefficients[i + 1] * (v - center[i]) / scale[i], 0) - r.y);
    m.rmse = Math.sqrt(mean(errors.map(x => x * x)));
    m.meanError = mean(errors);
    m.maxError = errors.reduce((v, x) => Math.max(v, Math.abs(x)), 0);
    if (!finite(m.rmse) || m.rmse > maxRmse || Math.abs(m.meanError) > maxBias) {
        m.status = 'rejected';
        m.reason = 'Independent prediction error exceeds simulator project tolerance';
        return m;
    }
    return { ...m, status: 'validated', coefficients, center, scale, min, max };
}
function predictPerformance(m, x) {
    if (m.status !== 'validated' || !m.coefficients || !m.center || !m.scale || !m.min || !m.max || x.length !== m.features.length || x.some((v, i) => !finite(v) || v < m.min[i] || v > m.max[i]))
        return null;
    const y = m.coefficients[0] + x.reduce((s, v, i) => s + m.coefficients[i + 1] * (v - m.center[i]) / m.scale[i], 0);
    return finite(y) ? y : null;
}
function normalReport(r) { return r.playerModel === 'Laminar Research 737-800' && r.completed === true && r.stopConfirmed === true && !r.incident && Array.isArray(r.gaps) && !r.gaps.length; }
function observations(reports, mapper) {
    const out = [];
    for (const r of reports) {
        const t = r.flightQuality?.performanceTrace;
        if (!t || t.version !== 1 || t.truncated || t.gaps !== 0 || !Array.isArray(t.samples) || t.samples.length > 21600)
            continue;
        let clock = -1;
        const local = [];
        let broken = false;
        for (const s of t.samples) {
            if (!s || !valid(s.clock, 0, 1e9) || s.clock <= clock) {
                broken = true;
                break;
            }
            clock = s.clock;
            const v = mapper(s);
            if (v && v.x.every(finite) && finite(v.y))
                local.push({ ...v, session: r.session });
        }
        if (!broken)
            out.push(...local);
    }
    return out;
}
const stable = (s) => s.ground === false && s.bothEnginesRunning === true && valid(s.pitchRateDegS, -1, 1) && valid(s.rollRateDegS, -1, 1) && valid(s.verticalSpeedFpm, -300, 300);
const cg = (s) => stable(s) && valid(s.cgMac, -20, 80) && valid(s.massKg, 42000, 82000) && valid(s.iasKt, 100, 350) && valid(s.trim, -1, 1) && valid(s.flap, 0, 1) ? { x: [s.cgMac, s.massKg, s.iasKt, s.flap], y: s.trim } : undefined;
const thrust = (s) => s.bothEnginesRunning === true && valid(s.throttle, .1, 1) && valid(s.density, .05, 2) && valid(s.iasKt, 0, 350) && valid(s.thrustN, 0, 500000) ? { x: [s.throttle, s.density, s.iasKt], y: s.thrustN } : undefined;
function runwayRows(rs, mode, code) {
    const out = [];
    for (const r of rs) {
        const e = r.flightQuality?.runwayPerformance, m = e?.[mode];
        if (!e || e.continuityBreaks || e.rejected || !m || m.regionFrictionCode !== code)
            continue;
        if (!valid(m.massKg, 42000, 82000) || !valid(m.density, .05, 2) || !valid(m.headwindKt, -100, 100) || !valid(m.distanceM, 1, m.runwayLengthM) || !valid(m.startSpeedMps, 0, 150) || !valid(m.endSpeedMps, 0, 150) || !(m.endClock > m.startClock))
            continue;
        // Takeoff roll starts near rest; landing model uses measured touchdown speed as an input.
        if (mode === 'takeoff' && m.startSpeedMps > 5 || mode === 'landing' && m.endSpeedMps > 5)
            continue;
        out.push({ session: r.session, x: mode === 'takeoff' ? [m.massKg, m.density, m.headwindKt] : [m.massKg, m.density, m.headwindKt, m.startSpeedMps], y: m.distanceM });
    }
    return out;
}
function calibratePerformance(training, validation) {
    const sessions = new Set();
    for (const r of [...training, ...validation]) {
        if (!r || !valid(r.session, 1, 1e15) || sessions.has(r.session))
            throw Error('Calibration requires distinct training and validation session identities');
        sessions.add(r.session);
        if (!normalReport(r))
            throw Error('Calibration requires completed normal native B738 reports with confirmed stop and no route evidence gaps');
    }
    const model = (fn, features, rmse, bias) => fit(observations(training, fn), observations(validation, fn), features, rmse, bias);
    const fuel = Object.fromEntries(['taxi', 'climb', 'cruise', 'descent', 'approach'].map(phase => [phase, model(s => (0, performance_model_1.fuelPhase)(s.stage) === phase && s.bothEnginesRunning === true && valid(s.fuelFlowKgS, 0, 10) && valid(s.massKg, 42000, 82000) && valid(s.density, .05, 2) && valid(s.throttle, 0, 1) ? { x: [s.massKg, s.density, s.throttle], y: s.fuelFlowKgS } : undefined, ['massKg', 'density', 'throttle'], .3, .15)]));
    const runway = {};
    for (const mode of ['takeoff', 'landing'])
        for (let code = 0; code <= 15; code++) {
            const tr = runwayRows(training, mode, code), va = runwayRows(validation, mode, code);
            if (!tr.length && !va.length)
                continue;
            runway[mode + '/' + code] = fit(tr, va, mode === 'takeoff' ? ['massKg', 'density', 'headwindKt'] : ['massKg', 'density', 'headwindKt', 'touchdownSpeedMps'], 200, 100, 16);
        }
    return { scope: 'X-Plane 12 observational models; independent-session validation, no automatic flight-control activation', trainingSessions: training.map(r => r.session), validationSessions: validation.map(r => r.session), cgTrim: model(cg, ['cgMac', 'massKg', 'iasKt', 'flap'], .05, .025), thrust: model(thrust, ['throttle', 'density', 'iasKt'], 12000, 6000), fuel, runway };
}
//# sourceMappingURL=performance-calibration.js.map