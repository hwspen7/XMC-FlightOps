"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scoreCoupled = scoreCoupled;
exports.qualifyCoupledCandidates = qualifyCoupledCandidates;
const guidance_shaping_1 = require("./guidance-shaping");
const identity = { pitchP: 1, pitchD: 1, rollP: 1, rollD: 1 };
const clip = (v, a, b) => Math.max(a, Math.min(b, v));
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const regimePattern = /^(clean|landing)\/(120-180|180-250|250-350)\/(42-60t|60-72t|72-82t)$/;
const axes = ['u_dot', 'v_dot', 'w_dot', 'p_dot', 'q_dot', 'r_dot'];
function eligible(f) {
    if (!f || f.status !== 'observed-fit' || f.trainSamples < 1500 || f.validationSamples < 400 || f.trainSeconds < 75 || f.validationSeconds < 20 || !finite(f.minPivot) || f.minPivot < .003)
        return false;
    if (!Array.isArray(f.validation) || f.validation.length !== 6 || f.validation.some((v, i) => v.axis !== axes[i] || !finite(v.r2) || v.r2 < .8 || !finite(v.rmse) || v.rmse < 0))
        return false;
    if (!Array.isArray(f.coefficients) || f.coefficients.length !== 6 || f.coefficients.some(r => !Array.isArray(r) || r.length !== 15 || r.some(v => !finite(v) || Math.abs(v) > 500)))
        return false;
    const [r, a, b] = [f.reference, f.predictorMin, f.predictorMax];
    if (!r || !a || !b || [r, a, b].some(x => x.length !== 15 || x.some(v => !finite(v))))
        return false;
    return Math.abs(r[0] - 1) < 1e-6 && r.every((v, i) => a[i] <= v + 1e-8 && b[i] >= v - 1e-8) && r[1] >= .9 && r[1] <= 5.6 && r[10] >= 0 && r[10] <= 1 && r.slice(7, 10).every(v => Math.abs(v) <= .85);
}
function gains(regime) {
    const m = regimePattern.exec(regime);
    if (!m)
        throw Error('Unknown coupled calibration regime');
    const [a, b] = m[2].split('-').map(Number), [c, d] = m[3].replace('t', '').split('-').map(Number);
    const s = (0, guidance_shaping_1.controlGains)((a + b) / 2, (c + d) * 500, m[1] === 'landing' ? .875 : 0);
    return { pitchP: .065 * s.p, pitchD: .08 * s.d, rollP: .033 * s.p, rollD: .042 * s.d };
}
// Local simulator surrogate around the measured reference; no equilibrium
// assumptions are silently substituted for missing reference/range evidence.
// The test compares candidate and baseline on identical independent models.
function scoreCoupled(f, regime, ratio) {
    const rejected = (reason, cases = 0) => ({ passed: false, cost: 1e12, peakRate: 1e6, tailError: 1e6, cases, reason });
    if (!eligible(f) || !regimePattern.test(regime) || Object.values(ratio).some(v => !finite(v) || v < .8 || v > 1.2))
        return rejected('Unqualified observational model or gain ratio');
    const b = f.reference, lo = f.predictorMin, hi = f.predictorMax, coef = f.coefficients, g = gains(regime);
    const base = [...b];
    base[13] = base[8] * base[9];
    base[14] = base[7] * base[10];
    const within = (x) => x.every((v, i) => v >= lo[i] - 1e-8 && v <= hi[i] + 1e-8);
    if (!within(base))
        return rejected('Reference outside observed predictor envelope');
    const derivative = (x) => coef.map(row => row.reduce((s, k, i) => s + k * (x[i] - base[i]), 0));
    let worst = 0, peak = 0, tail = 0, cases = 0;
    for (const [pitch, bank] of [[2, 0], [-2, 0], [0, 4], [0, -4], [2, 4], [-2, -4]])
        for (const sign of [-1, 1]) {
            const state = Array(6).fill(0), u = [0, 0, 0, 0];
            let theta = 0, phi = 0, cost = 0, caseTail = 0;
            const dt = .05;
            for (let i = 0; i < 400; i++) {
                const time = i * dt, targetP = time >= 1 && time < 10 ? pitch : 0, targetR = time >= 1 && time < 10 ? bank : 0;
                const demand = [g.pitchP * ratio.pitchP * (targetP - theta) - g.pitchD * ratio.pitchD * state[4], g.rollP * ratio.rollP * (targetR - phi) - g.rollD * ratio.rollD * state[3], -.025 * state[5] - .012 * state[1], -.018 * state[0]];
                for (let j = 0; j < 4; j++) {
                    const lim = [.6, .85, 1.6, .25][j], lower = j === 3 ? 0 : -.75, upper = j === 3 ? 1 : .75;
                    const req = clip(demand[j] + base[7 + j], lower, upper) - base[7 + j];
                    u[j] += clip(req - u[j], -lim * dt, lim * dt);
                }
                const x = [1, ...state.map((v, j) => base[1 + j] + v / (j === 0 ? 50 : 10)), ...u.map((v, j) => base[7 + j] + v), base[11] + theta / 10, base[12] + phi / 10, 0, 0];
                x[13] = x[8] * x[9];
                x[14] = x[7] * x[10];
                if (!within(x))
                    return rejected('Simulation leaves observed predictor envelope', cases);
                const d = derivative(x);
                if (time >= 4 && time < 5) {
                    d[3] += sign * .6;
                    d[4] += sign * .5;
                }
                for (let j = 0; j < 6; j++)
                    state[j] += dt * d[j];
                theta += state[4] * dt;
                phi += state[3] * dt;
                if ([...state, theta, phi].some(v => !finite(v)) || Math.max(Math.abs(theta), Math.abs(phi)) > 20 || Math.max(...state.slice(3).map(Math.abs)) > 20 || Math.max(...state.slice(0, 3).map(Math.abs)) > 25)
                    return rejected('Coupled transient outside local project bounds', cases);
                peak = Math.max(peak, ...state.slice(3).map(Math.abs));
                cost += dt * ((targetP - theta) ** 2 + (targetR - phi) ** 2 + .08 * (state[3] ** 2 + state[4] ** 2 + state[5] ** 2) + 2 * u.reduce((s, v) => s + v * v, 0));
                if (time >= 18)
                    caseTail = Math.max(caseTail, Math.abs(theta), Math.abs(phi));
            }
            cases++;
            worst = Math.max(worst, cost);
            tail = Math.max(tail, caseTail);
        }
    return { passed: peak <= 12 && tail <= 1, cost: worst, peakRate: peak, tailError: tail, cases, ...(peak > 12 || tail > 1 ? { reason: 'Rate or terminal tracking limit exceeded' } : {}) };
}
function aggregate(rows, regime, ratio) {
    const scores = rows.map(r => ({ session: r.session, ...scoreCoupled(r.fit, regime, ratio) }));
    return { passed: scores.every(x => x.passed), cost: Math.max(...scores.map(x => x.cost)), scores };
}
function normal(r) {
    return finite(r.session) && r.session > 0 && r.playerModel === 'Laminar Research 737-800' && r.completed === true && r.stopConfirmed === true && !r.incident && !r.gainTrial && Array.isArray(r.gaps) && !r.gaps.length && r.flightQuality?.controllerEvidenceVersion === 'adaptive-7-nonlinear-1';
}
function qualifyCoupledCandidates(training, validation) {
    const seen = new Set();
    const sourceCommit = training[0]?.sourceCommit ?? null;
    for (const r of [...training, ...validation]) {
        if (!r || !normal(r) || seen.has(r.session))
            throw Error('Use distinct, completed normal simulator sessions with controller evidence');
        if (typeof sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(sourceCommit) || r.sourceCommit !== sourceCommit)
            throw Error('Calibration requires one recorded source revision');
        seen.add(r.session);
    }
    const groups = (rows) => {
        const map = new Map();
        for (const r of rows)
            for (const [key, v] of Object.entries(r.flightQuality?.responseIdentification?.coupled?.regimes ?? {})) {
                if (!regimePattern.test(key) || !eligible(v.nonlinear))
                    continue;
                const a = map.get(key) ?? [];
                a.push({ session: r.session, fit: v.nonlinear });
                map.set(key, a);
            }
        return map;
    };
    const tr = groups(training), va = groups(validation);
    const regimes = [...new Set([...tr.keys(), ...va.keys()])].sort().map(regime => {
        const a = tr.get(regime) ?? [], b = va.get(regime) ?? [];
        const info = { regime, trainingSessions: a.map(x => x.session), validationSessions: b.map(x => x.session) };
        if (a.length < 3 || b.length < 2)
            return { ...info, status: 'unverified', reason: 'At least three training and two independent holdout models required' };
        const baseline = aggregate(a, regime, identity);
        if (!baseline.passed)
            return { ...info, status: 'unverified', reason: 'Baseline not qualified inside training-model envelopes', baseline };
        let best = { ratio: identity, score: baseline };
        for (const p of [.8, 1, 1.2])
            for (const d of [.8, 1, 1.2]) {
                const ratio = { pitchP: p, pitchD: d, rollP: p, rollD: d }, score = aggregate(a, regime, ratio);
                if (score.passed && score.cost < best.score.cost)
                    best = { ratio, score };
            }
        // Candidate selection ends before holdout evaluation. Never tune against
        // failed validation data or transfer to an unseen regime.
        const ratio = best.score.cost <= baseline.cost * .95 ? best.ratio : identity;
        const baseValidation = aggregate(b, regime, identity), candidateValidation = aggregate(b, regime, ratio);
        const baselineSelected = Object.values(ratio).every(x => x === 1);
        const accepted = baseValidation.passed && candidateValidation.passed && candidateValidation.scores.every((x, i) => x.cost <= baseValidation.scores[i].cost * 1.05) &&
            (baselineSelected || candidateValidation.cost <= baseValidation.cost * .95);
        return { ...info, status: accepted ? (baselineSelected ? 'retain-baseline' : 'validated-candidate') : 'rejected', ratio, baseline, candidateTraining: best.score, baseValidation, candidateValidation };
    });
    return { sourceCommit, scope: 'Independent coupled local simulator surrogate comparison; no actual X-Plane flight validation or gain installation', activation: 'BLOCKED', regimes };
}
//# sourceMappingURL=coupled-screening.js.map