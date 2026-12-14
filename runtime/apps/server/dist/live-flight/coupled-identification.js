"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoupledIdentifier = void 0;
const O = 6;
const predictors = ['bias', 'u/50', 'v/10', 'w/10', 'p/10', 'q/10', 'r/10', 'elevator', 'aileron', 'rudder', 'throttle', 'pitch/10', 'bank/10'];
const nonlinearPredictors = [...predictors, 'aileron*rudder', 'elevator*throttle'];
const outputs = ['u_dot', 'v_dot', 'w_dot', 'p_dot', 'q_dot', 'r_dot'];
const stats = (N = 13) => ({ n: 0, seconds: 0, gram: Array.from({ length: N }, () => Array(N).fill(0)), rhs: Array.from({ length: O }, () => Array(N).fill(0)), yy: Array(O).fill(0), min: Array(N).fill(Infinity), max: Array(N).fill(-Infinity) });
function add(s, x, y, dt) {
    const N = x.length;
    s.n++;
    s.seconds += dt;
    for (let i = 0; i < N; i++) {
        s.min[i] = Math.min(s.min[i], x[i]);
        s.max[i] = Math.max(s.max[i], x[i]);
    }
    for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++)
            s.gram[i][j] += dt * x[i] * x[j];
    for (let k = 0; k < O; k++) {
        s.yy[k] += dt * y[k] * y[k];
        for (let i = 0; i < N; i++)
            s.rhs[k][i] += dt * x[i] * y[k];
    }
}
function solve(s) {
    const N = s.rhs[0].length;
    // Center non-intercept columns before equilibration. This removes the
    // artificial collinearity between nonzero mean airspeed and intercept.
    const mean = s.gram[0].map(x => x / s.seconds), center = (i, j) => s.gram[i][j] - s.seconds * mean[i] * mean[j];
    const scale = mean.map((_, i) => i === 0 ? 1 : Math.sqrt(Math.max(0, center(i, i))));
    if (scale.slice(1).some(x => !(x > 1e-5)))
        return;
    const A = Array.from({ length: N - 1 }, (_, ii) => {
        const i = ii + 1;
        return [...Array.from({ length: N - 1 }, (_, jj) => center(i, jj + 1) / (scale[i] * scale[jj + 1])), ...s.rhs.map(b => (b[i] - mean[i] * b[0]) / scale[i])];
    });
    let pivot = 1;
    for (let i = 0; i < N - 1; i++) {
        let k = i;
        for (let j = i + 1; j < N - 1; j++)
            if (Math.abs(A[j][i]) > Math.abs(A[k][i]))
                k = j;
        [A[i], A[k]] = [A[k], A[i]];
        const p = A[i][i];
        pivot = Math.min(pivot, Math.abs(p));
        if (!Number.isFinite(p) || Math.abs(p) < .003)
            return;
        for (let j = i; j < N - 1 + O; j++)
            A[i][j] /= p;
        for (let j = 0; j < N - 1; j++)
            if (j !== i) {
                const q = A[j][i];
                for (let k = i; k < N - 1 + O; k++)
                    A[j][k] -= q * A[i][k];
            }
    }
    const matrix = outputs.map((_, k) => {
        const b = A.map((r, i) => r[N - 1 + k] / scale[i + 1]);
        return [s.rhs[k][0] / s.seconds - b.reduce((v, x, i) => v + x * mean[i + 1], 0), ...b];
    });
    return { matrix, minPivot: pivot };
}
function error(s, b, k) {
    const N = b.length;
    let e = s.yy[k];
    for (let i = 0; i < N; i++) {
        e -= 2 * b[i] * s.rhs[k][i];
        for (let j = 0; j < N; j++)
            e += b[i] * s.gram[i][j] * b[j];
    }
    return Math.max(0, e);
}
function fit(pair) {
    const { train: a, test: v } = pair, result = { status: 'insufficient', trainSamples: a.n, validationSamples: v.n, trainSeconds: a.seconds, validationSeconds: v.seconds };
    if (a.n < 500 || v.n < 150 || a.seconds < 25 || v.seconds < 8)
        return result;
    const N = a.rhs[0].length;
    if (N > 13 && (a.n < 1500 || v.n < 400 || a.seconds < 75 || v.seconds < 20))
        return result;
    const solved = solve(a);
    if (!solved) {
        result.status = 'ill-conditioned';
        return result;
    }
    const { matrix, minPivot } = solved;
    result.minPivot = minPivot;
    result.validation = matrix.map((b, k) => {
        const mean = Array(N).fill(0);
        mean[0] = a.rhs[k][0] / a.seconds;
        const baseline = error(v, mean, k), e = error(v, b, k);
        return { axis: outputs[k], rmse: Math.sqrt(e / v.seconds), r2: baseline / v.seconds > 1e-4 ? 1 - e / baseline : null };
    });
    if (result.validation.some(s => s.r2 == null || !Number.isFinite(s.r2) || s.r2 < .45 || !Number.isFinite(s.rmse)) || matrix.some(b => b.some(x => !Number.isFinite(x) || Math.abs(x) > 500))) {
        result.status = 'rejected';
        return result;
    }
    result.status = 'observed-fit';
    result.coefficients = matrix;
    result.reference = a.gram[0].map(x => x / a.seconds);
    result.predictorMin = [...a.min];
    result.predictorMax = [...a.max];
    return result;
}
class CoupledIdentifier {
    previous;
    bins = new Map();
    accepted = 0;
    rejected = 0;
    breaks = 0;
    observe(t) {
        const clock = t.routeSimTimeSec, ias = t.indicatedAirspeedKnots, mass = t.grossWeightKg, flap = t.flapDeployRatio, trim = t.elevatorTrimRatio;
        const v = t.trueAirspeedKnots, alpha = t.angleOfAttackDegrees, beta = t.sideslipDegrees;
        const rates = [t.rollRateDegreesPerSecond, t.pitchRateDegreesPerSecond, t.yawRateDegreesPerSecond], control = [t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio, t.throttleRatio], attitude = [t.pitchDegrees, t.rollDegrees], gear = [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio];
        const vals = [clock, ias, mass, flap, trim, v, alpha, beta, ...rates, ...control, ...attitude, ...gear];
        if (t.onGround !== 0 || (t.aglFeet ?? 0) < 500 || t.routeActive !== 1 || ((t.routeChecks ?? 0) & 8) === 0 || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0 || t.routeDirector === 1 || t.routeDirector === 2 || t.routeTrimState === 2 || !vals.every(x => x != null && Number.isFinite(x))) {
            this.previous = undefined;
            this.rejected++;
            return;
        }
        const tas = v / 1.94384449, ar = alpha * Math.PI / 180, br = beta * Math.PI / 180;
        const state = [tas * Math.cos(ar) * Math.cos(br), tas * Math.sin(br), tas * Math.sin(ar) * Math.cos(br), ...rates];
        const s = { clock: clock, ias: ias, mass: mass, flap: flap, trim: trim, gear: gear, state, control: control, attitude: attitude, regime: '' };
        if (s.ias < 120 || s.ias > 350 || s.mass < 42000 || s.mass > 82000 || tas < 45 || tas > 280 || Math.abs(alpha) > 15 || Math.abs(beta) > 12 || s.control.slice(0, 3).some(x => Math.abs(x) > .85) || s.control[3] < 0 || s.control[3] > 1 || s.state.slice(3).some(x => Math.abs(x) > 25) || s.gear.some(x => x < 0 || x > 1) || s.flap < 0 || s.flap > 1) {
            this.previous = undefined;
            this.rejected++;
            return;
        }
        const config = s.flap < .04 && s.gear.every(x => x < .05) ? 'clean' : s.flap >= .6 && s.gear.every(x => x > .95) ? 'landing' : 'transition';
        if (config === 'transition') {
            this.previous = undefined;
            this.rejected++;
            return;
        }
        s.regime = config + '/' + (s.ias < 180 ? '120-180' : s.ias < 250 ? '180-250' : '250-350') + '/' + (s.mass < 60000 ? '42-60t' : s.mass < 72000 ? '60-72t' : '72-82t');
        const p = this.previous;
        this.previous = s;
        if (!p)
            return;
        const dt = s.clock - p.clock;
        if (dt === 0) {
            this.previous = p;
            return;
        }
        if (dt < .025 || dt > .2) {
            this.breaks++;
            return;
        }
        const block = Math.floor(s.clock / 5);
        if (Math.floor(p.clock / 5) !== block || s.regime !== p.regime || Math.abs(s.ias - p.ias) > 2 || Math.abs(s.mass - p.mass) > 50 || Math.abs(s.trim - p.trim) > .0005 || Math.abs(s.flap - p.flap) > .005 || s.gear.some((x, i) => Math.abs(x - p.gear[i]) > .005)) {
            this.rejected++;
            return;
        }
        const y = s.state.map((x, i) => (x - p.state[i]) / dt);
        if (y.some((x, i) => Math.abs(x) > (i < 3 ? 25 : 120))) {
            this.rejected++;
            return;
        }
        const mid = s.state.map((x, i) => (x + p.state[i]) / 2 / (i === 0 ? 50 : 10));
        const x = [1, ...mid, ...s.control.map((x, i) => (x + p.control[i]) / 2), ...s.attitude.map((x, i) => (x + p.attitude[i]) / 20)];
        let pair = this.bins.get(s.regime);
        if (!pair) {
            pair = { train: stats(), test: stats(), nonlinearTrain: stats(nonlinearPredictors.length), nonlinearTest: stats(nonlinearPredictors.length) };
            this.bins.set(s.regime, pair);
        }
        add(block % 4 === 3 ? pair.test : pair.train, x, y, dt);
        const z = [...x, x[8] * x[9], x[7] * x[10]];
        add(block % 4 === 3 ? pair.nonlinearTest : pair.nonlinearTrain, z, y, dt);
        this.accepted++;
    }
    report() {
        const regimes = {};
        for (const [name, p] of this.bins) {
            const linear = fit(p), nonlinear = fit({ train: p.nonlinearTrain, test: p.nonlinearTest });
            let preferred = 'unverified';
            if (linear.status === 'observed-fit')
                preferred = 'linear';
            if (nonlinear.status === 'observed-fit' && linear.status === 'observed-fit') {
                const a = linear.validation, b = nonlinear.validation;
                if (b.every((v, i) => v.rmse <= a[i].rmse * 1.05 + 1e-8) && b.reduce((v, x, i) => v + x.rmse / Math.max(a[i].rmse, 1e-6), 0) / 6 < .9)
                    preferred = 'nonlinear';
            }
            regimes[name] = { ...linear, nonlinear: { ...nonlinear, predictors: nonlinearPredictors }, preferred };
        }
        return { method: 'local six-state observational derivative; air-relative body velocities and body rates; centered scaled regression; blocked validation', predictors, outputs, acceptedPairs: this.accepted, rejectedSamples: this.rejected, continuityBreaks: this.breaks, regimes };
    }
}
exports.CoupledIdentifier = CoupledIdentifier;
//# sourceMappingURL=coupled-identification.js.map