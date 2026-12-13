"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResponseIdentifier = void 0;
const axes = ['pitch', 'roll', 'yaw'];
const stats = () => ({ n: 0, seconds: 0, gram: Array.from({ length: 4 }, () => [0, 0, 0, 0]), rhs: [0, 0, 0, 0], yy: 0 });
function add(s, x, y, dt) {
    s.n++;
    s.seconds += dt;
    s.yy += dt * y * y;
    for (let i = 0; i < 4; i++) {
        s.rhs[i] += dt * x[i] * y;
        for (let j = 0; j < 4; j++)
            s.gram[i][j] += dt * x[i] * x[j];
    }
}
function solve(s) {
    // Scale each column to unit weighted norm; reject weak pivots rather than
    // regularizing an unobservable model into a plausible-looking answer.
    const scale = s.gram.map((r, i) => Math.sqrt(r[i]));
    if (scale.some(x => !(x > 1e-8)))
        return;
    const A = s.gram.map((r, i) => [...r.map((v, j) => v / (scale[i] * scale[j])), s.rhs[i] / scale[i]]);
    let minPivot = 1;
    for (let i = 0; i < 4; i++) {
        let k = i;
        for (let j = i + 1; j < 4; j++)
            if (Math.abs(A[j][i]) > Math.abs(A[k][i]))
                k = j;
        [A[i], A[k]] = [A[k], A[i]];
        const p = A[i][i];
        minPivot = Math.min(minPivot, Math.abs(p));
        if (Math.abs(p) < .015)
            return;
        for (let j = i; j < 5; j++)
            A[i][j] /= p;
        for (let j = 0; j < 4; j++)
            if (j !== i) {
                const q = A[j][i];
                for (let k = i; k < 5; k++)
                    A[j][k] -= q * A[i][k];
            }
    }
    return { b: A.map((r, i) => r[4] / scale[i]), minPivot };
}
function variance(s, i) {
    return Math.max(0, s.gram[i][i] / s.seconds - (s.gram[0][i] / s.seconds) ** 2);
}
function error(s, b) {
    let e = s.yy;
    for (let i = 0; i < 4; i++) {
        e -= 2 * b[i] * s.rhs[i];
        for (let j = 0; j < 4; j++)
            e += b[i] * s.gram[i][j] * b[j];
    }
    return Math.max(0, e);
}
function fit(p) {
    const { train: a, test: v } = p;
    const result = { status: 'insufficient', trainSamples: a.n, validationSamples: v.n, trainSeconds: a.seconds, validationSeconds: v.seconds };
    if (a.n < 100 || v.n < 40 || a.seconds < 12 || v.seconds < 4)
        return result;
    if (variance(a, 1) < .0004 || variance(v, 1) < .0001 || variance(a, 2) < .001 || variance(a, 3) < .001) {
        result.status = 'low-excitation';
        return result;
    }
    const fit = solve(a);
    if (!fit) {
        result.status = 'ill-conditioned';
        return result;
    }
    const { b, minPivot } = fit;
    const baseline = error(v, [a.rhs[0] / a.seconds, 0, 0, 0]);
    if (baseline / v.seconds < .01) {
        result.status = 'low-excitation';
        return result;
    }
    const rmse = Math.sqrt(error(v, b) / v.seconds), r2 = 1 - error(v, b) / baseline;
    result.validationRmse = rmse;
    result.validationR2 = r2;
    result.minPivot = minPivot;
    // This is a conditional, closed-loop observational fit, not an identified
    // open-loop aerodynamic derivative or a license to retune the autopilot.
    if (!Number.isFinite(r2) || r2 < .35 || b[1] <= 0 || b[1] > 300 || b[2] >= 0 || b[2] < -150) {
        result.status = 'rejected';
        return result;
    }
    result.status = 'observed-fit';
    result.coefficients = { bias: b[0], input: b[1], rate: b[2] / 10, angle: b[3] / 10 };
    return result;
}
class ResponseIdentifier {
    previous;
    bins = new Map();
    accepted = 0;
    rejected = 0;
    breaks = 0;
    observe(t) {
        const clock = t.routeSimTimeSec, ias = t.indicatedAirspeedKnots, mass = t.grossWeightKg, flap = t.flapDeployRatio, trim = t.elevatorTrimRatio;
        const u = [t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio];
        const rates = [t.pitchRateDegreesPerSecond, t.rollRateDegreesPerSecond, t.yawRateDegreesPerSecond];
        const angles = [t.pitchDegrees, t.rollDegrees, t.sideslipDegrees];
        const gear = [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio];
        const vals = [clock, ias, mass, flap, trim, ...u, ...rates, ...angles, ...gear];
        const valid = t.onGround === 0 && (t.aglFeet ?? 0) > 500 && t.routeActive === 1 && ((t.routeChecks ?? 0) & 8) !== 0 &&
            t.autopilotServosOn === 0 && t.autothrottleOn === 0 && t.routeDirector !== 1 && t.routeDirector !== 2 &&
            t.routeTrimState !== 2 && vals.every(x => x != null && Number.isFinite(x));
        if (!valid) {
            this.previous = undefined;
            this.rejected++;
            return;
        }
        const s = { clock: clock, ias: ias, mass: mass, flap: flap, trim: trim, gear: gear, u: u, rates: rates, angles: angles, regime: '' };
        if (s.ias < 120 || s.ias > 350 || s.mass < 42000 || s.mass > 82000 || s.flap < 0 || s.flap > 1 ||
            s.u.some(x => Math.abs(x) > .85) || s.rates.some(x => Math.abs(x) > 25) || s.gear.some(x => x < 0 || x > 1)) {
            this.previous = undefined;
            this.rejected++;
            return;
        }
        const config = s.flap < .04 && s.gear.every(x => x < .05) ? 'clean' : s.flap >= .6 && s.gear.every(x => x > .95) ? 'landing' : 'transition';
        // Do not mix gear/flap transitions or unknown configuration in a local model.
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
        if (Math.floor(p.clock / 5) !== block || s.regime !== p.regime || Math.abs(s.ias - p.ias) > 2 ||
            Math.abs(s.mass - p.mass) > 50 || Math.abs(s.trim - p.trim) > .0005 || Math.abs(s.flap - p.flap) > .005 ||
            s.gear.some((x, i) => Math.abs(x - p.gear[i]) > .005)) {
            this.rejected++;
            return;
        }
        const y = s.rates.map((x, i) => (x - p.rates[i]) / dt);
        if (y.some(x => Math.abs(x) > 120)) {
            this.rejected++;
            return;
        }
        let bin = this.bins.get(s.regime);
        if (!bin) {
            bin = axes.map(() => ({ train: stats(), test: stats() }));
            this.bins.set(s.regime, bin);
        }
        // Blocked holdout, no training on neighboring samples in validation blocks.
        for (let i = 0; i < 3; i++) {
            const x = [1, (s.u[i] + p.u[i]) / 2, (s.rates[i] + p.rates[i]) / 20, (s.angles[i] + p.angles[i]) / 20];
            add(block % 4 === 3 ? bin[i].test : bin[i].train, x, y[i], dt);
        }
        this.accepted++;
    }
    report() {
        const regimes = {};
        for (const [name, bin] of this.bins)
            regimes[name] = { pitch: fit(bin[0]), roll: fit(bin[1]), yaw: fit(bin[2]) };
        return { method: 'passive local angular-rate fit; blocked validation; no automatic retuning', acceptedPairs: this.accepted, rejectedSamples: this.rejected, continuityBreaks: this.breaks, regimes };
    }
}
exports.ResponseIdentifier = ResponseIdentifier;
//# sourceMappingURL=response-identification.js.map