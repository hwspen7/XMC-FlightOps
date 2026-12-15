"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthorityIdentifier = void 0;
const axes = ['pitch', 'roll', 'yaw'];
const valid = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const unknown = (regime, reason) => ({ status: 'unknown', regime, ratio: null, surfaceRatio: null, angularRatio: null, baselineSamples: 0, samples: 0, confidence: 'unverified', reason });
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
// Train on two consecutive blocks and validate on the final, disjoint block.
// Center/equilibrate predictors; reject collinearity and inadequate excitation.
function regress(train, test, features, output, zeroTolerance) {
    const x = train.map(features), y = train.map(output), n = x[0].length;
    const center = Array.from({ length: n }, (_, j) => mean(x.map(r => r[j]))), scale = center.map((c, j) => Math.sqrt(mean(x.map(r => (r[j] - c) ** 2))));
    if (scale[0] < .035 || scale.some(v => !Number.isFinite(v) || v < 1e-5))
        return null;
    const y0 = mean(y), a = Array.from({ length: n }, () => Array(n + 1).fill(0));
    for (let k = 0; k < x.length; k++) {
        const r = x[k].map((v, j) => (v - center[j]) / scale[j]);
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++)
                a[i][j] += r[i] * r[j];
            a[i][n] += r[i] * (y[k] - y0);
        }
    }
    for (let i = 0; i < n; i++) {
        let best = i;
        for (let j = i + 1; j < n; j++)
            if (Math.abs(a[j][i]) > Math.abs(a[best][i]))
                best = j;
        [a[i], a[best]] = [a[best], a[i]];
        const p = a[i][i];
        if (Math.abs(p) < train.length * .005)
            return null;
        for (let j = i; j <= n; j++)
            a[i][j] /= p;
        for (let k = 0; k < n; k++)
            if (k !== i) {
                const q = a[k][i];
                for (let j = i; j <= n; j++)
                    a[k][j] -= q * a[i][j];
            }
    }
    const coeff = a.map((r, i) => r[n] / scale[i]);
    if (coeff.some(v => !Number.isFinite(v)))
        return null;
    const testY = test.map(output), testU = test.map(r => r.u);
    if (Math.sqrt(mean(testU.map(v => (v - mean(testU)) ** 2))) < .025)
        return null;
    const err = mean(test.map((r, i) => (y0 + features(r).reduce((s, v, j) => s + coeff[j] * (v - center[j]), 0) - testY[i]) ** 2));
    const variance = mean(testY.map(v => (v - mean(testY)) ** 2));
    if (Math.sqrt(err) > zeroTolerance && (!(variance > 0) || 1 - err / variance < .5))
        return null;
    return coeff[0];
}
function fit(rows, baseline) {
    if (rows.length < 180)
        return null;
    const cut = Math.floor(rows.length * 2 / 3), a = rows.slice(0, cut), b = rows.slice(cut);
    const surface = rows[0].surface.map((_, i) => regress(a, b, r => [r.u], r => r.surface[i], .3));
    // Angular response is independent of surface movement. Account for rate
    // damping and attitude; do not infer remaining authority from switch state.
    const angular = regress(a, b, r => [r.u, r.rate, r.angle], r => r.accel, .7);
    if (surface.some(v => v === null))
        return null;
    // Constant measured output under sustained bidirectional input can be a
    // complete loss, not merely an ill-conditioned angular regression. Require
    // a previously qualified local baseline and both independent observations.
    if (angular === null && baseline && surface.every((v, i) => Math.abs(v) < .1 * Math.abs(baseline.surface[i]))) {
        const meanAccel = mean(rows.map(r => r.accel)), rms = Math.sqrt(mean(rows.map(r => r.accel * r.accel)));
        if (Math.abs(meanAccel) < .15 && rms < .3 && rows.every(r => Math.abs(r.rate) < 2))
            return { surface: surface, angular: 0, count: rows.length };
    }
    if (angular === null)
        return null;
    return { surface: surface, angular, count: rows.length };
}
function sample(t, healthy) {
    const u = [t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio], rates = [t.pitchRateDegreesPerSecond, t.rollRateDegreesPerSecond, t.yawRateDegreesPerSecond], angles = [t.pitchDegrees, t.rollDegrees, t.sideslipDegrees], gear = [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio];
    const surfaces = [[t.elevatorLeftDeg, t.elevatorRightDeg], [t.aileronLeftDeg, t.aileronRightDeg], [t.rudderDeflectionDeg]];
    if (t.routeActive !== 1 || t.routeHold === 1 || ((t.routeChecks ?? 0) & 8) === 0 || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0 || t.routeDirector === 1 || t.routeDirector === 2 || t.onGround !== 0 || !valid(t.aglFeet, 500, 60000) || !valid(t.routeSimTimeSec, 0, 1e9) || !valid(t.indicatedAirspeedKnots, 120, 350) || !valid(t.grossWeightKg, 42000, 82000) || !valid(t.elevatorTrimRatio, -1, 1) || !valid(t.flapDeployRatio, 0, 1) || !gear.every(v => valid(v, 0, 1)))
        return null;
    const config = t.flapDeployRatio < .04 && gear.every(v => v < .05) ? 'clean' : t.flapDeployRatio >= .6 && gear.every(v => v > .95) ? 'landing' : null;
    if (!config)
        return null;
    const ias = t.indicatedAirspeedKnots, mass = t.grossWeightKg;
    const eligible = axes.map((_, i) => valid(u[i], -.85, .85) && valid(rates[i], -30, 30) && valid(angles[i], -45, 45) && surfaces[i].every(v => valid(v, -90, 90)) && (i !== 0 || t.routeTrimState !== 2));
    if (!eligible.some(Boolean))
        return null;
    return { eligible, healthy: healthy && t.incidentApplied === 0, clock: t.routeSimTimeSec, regime: config + '/' + Math.floor(ias / 20) + '/' + Math.floor(mass / 5000), u: u, rates: rates, angles: angles, surfaces: surfaces, trim: t.elevatorTrimRatio, ias, mass };
}
class AuthorityIdentifier {
    bins = new Map();
    latched = new Map();
    previous;
    accepted = 0;
    rejected = 0;
    gaps = 0;
    current = { axes: { pitch: unknown(null, 'No measured excitation'), roll: unknown(null, 'No measured excitation'), yaw: unknown(null, 'No measured excitation') }, acceptedSamples: 0, rejectedSamples: 0, gaps: 0 };
    // A failure selector is not a measurement. It may only block learning of a
    // new nominal reference; observed surface/body response determines the result.
    observe(t, healthy) {
        const s = sample(t, healthy), p = this.previous;
        if (!s) {
            this.rejected++;
            this.previous = undefined;
            for (const b of this.bins.values()) {
                b.rows = [];
                b.degraded = b.recovery = 0;
            }
            return this.unavailable('No valid direct-control surface/body samples');
        }
        if (p && s.clock === p.clock)
            return this.current;
        // Sub-25 ms simulator updates are valid; accumulate to the minimum
        // identification interval rather than clearing a whole observation window.
        if (p && s.clock > p.clock && s.clock - p.clock < .025) {
            if (s.regime === p.regime && s.eligible.every((v, i) => v === p.eligible[i]) && s.healthy === p.healthy && Math.abs(s.trim - p.trim) <= .002)
                return this.current;
        }
        this.previous = s;
        if (!p)
            return this.unavailable('Awaiting continuous measured response');
        const dt = s.clock - p.clock;
        if (dt < .025 || dt > .2 + 1e-8 || s.regime !== p.regime || Math.abs(s.ias - p.ias) > 2 || Math.abs(s.mass - p.mass) > 50) {
            if (dt < .025 || dt > .2 + 1e-8)
                this.gaps++;
            for (const b of this.bins.values()) {
                b.rows = [];
                b.degraded = b.recovery = 0;
            }
            return this.unavailable('Response segment interrupted');
        }
        this.accepted++;
        for (let i = 0; i < 3; i++) {
            const axis = axes[i], key = s.regime + '/' + axis;
            let b = this.bins.get(key);
            if (!b) {
                if (this.bins.size >= 192)
                    continue;
                b = { rows: [], state: unknown(s.regime, 'Insufficient local excitation'), lastFit: -Infinity, degraded: 0, recovery: 0 };
                this.bins.set(key, b);
            }
            if (!s.eligible[i] || !p.eligible[i] || (i === 0 && Math.abs(s.trim - p.trim) > .002)) {
                b.rows = [];
                b.degraded = b.recovery = 0;
                b.state = { ...unknown(s.regime, i === 0 && t.routeTrimState === 2 ? 'Active pitch trim; pitch fit deferred' : 'Axis-specific observation unavailable'), baselineSamples: b.base?.count ?? 0 };
                const old = this.latched.get(axis);
                if (old)
                    this.latched.set(axis, { ...old, confidence: 'unverified', reason: b.state.reason });
                continue;
            }
            const accel = (s.rates[i] - p.rates[i]) / dt;
            if (Math.abs(accel) > 120) {
                b.rows = [];
                b.degraded = b.recovery = 0;
                const old = this.latched.get(axis);
                if (old)
                    this.latched.set(axis, { ...old, confidence: 'unverified', reason: 'Angular transient outside local fit envelope' });
                continue;
            }
            b.rows.push({ healthy: s.healthy && p.healthy, clock: s.clock, u: (s.u[i] + p.u[i]) / 2, surface: s.surfaces[i].map((v, j) => (v + p.surfaces[i][j]) / 2), rate: (s.rates[i] + p.rates[i]) / 2, angle: (s.angles[i] + p.angles[i]) / 2, accel });
            if (b.rows.length > 300)
                b.rows.shift();
            if (b.rows.length >= 180 && s.clock - b.lastFit >= 3) {
                b.lastFit = s.clock;
                const f = fit(b.rows, b.base);
                if (!f) {
                    b.degraded = b.recovery = 0;
                    if (b.state.status === 'reduced' || b.state.status === 'lost')
                        b.state = { ...b.state, confidence: 'unverified', reason: 'Current response excitation insufficient' };
                    else {
                        const cut = Math.floor(b.rows.length * 2 / 3), train = b.rows.slice(0, cut), test = b.rows.slice(cut);
                        const spread = (r) => { const u = r.map(x => x.u); return Math.sqrt(mean(u.map(x => (x - mean(u)) ** 2))); };
                        b.state = { ...unknown(s.regime, spread(train) < .035 || spread(test) < .025 ? 'Insufficient independent input excitation' : 'Surface or angular holdout fit not validated'), baselineSamples: b.base?.count ?? 0, samples: b.rows.length };
                    }
                }
                else if (!b.base) {
                    if (b.rows.every(r => r.healthy) && f.surface.every(v => Math.abs(v) >= 2) && f.angular >= 3) {
                        if (b.candidate && b.candidateClock !== undefined && b.rows[0].clock > b.candidateClock && f.surface.every((v, j) => Math.abs(v / b.candidate.surface[j] - 1) <= .25) && Math.abs(f.angular / b.candidate.angular - 1) <= .25) {
                            b.base = { surface: f.surface.map((v, j) => (v + b.candidate.surface[j]) / 2), angular: (f.angular + b.candidate.angular) / 2, count: f.count + b.candidate.count };
                        }
                        else if (!b.candidate || b.candidateClock === undefined || b.rows[0].clock > b.candidateClock) {
                            b.candidate = f;
                            b.candidateClock = s.clock;
                            b.state = { ...unknown(s.regime, 'One qualified fit; independent second window required'), samples: f.count };
                        }
                    }
                }
                if (f && b.base) {
                    const a = b.base, surfaceRatio = Math.min(...f.surface.map((v, j) => Math.max(0, v / a.surface[j]))), angularRatio = Math.max(0, f.angular / a.angular);
                    const ratio = Math.min(1, surfaceRatio, angularRatio);
                    // Require both independent estimates to support a degradation. A
                    // disagreement is unknown, not a license to retune a control axis.
                    const agree = Math.abs(Math.min(1, surfaceRatio) - Math.min(1, angularRatio)) <= .3;
                    if (!agree) {
                        b.degraded = b.recovery = 0;
                        if (b.state.status === 'nominal' || b.state.status === 'unknown')
                            b.state = { ...unknown(s.regime, 'Surface and angular estimates disagree'), surfaceRatio, angularRatio, baselineSamples: a.count, samples: f.count };
                        else
                            b.state = { ...b.state, confidence: 'unverified', reason: 'Current surface and angular estimates disagree' };
                    }
                    else {
                        const status = ratio < .15 ? 'lost' : ratio < .65 ? 'reduced' : 'nominal';
                        if (status === 'nominal') {
                            b.recovery++;
                            b.degraded = 0;
                        }
                        else {
                            b.degraded++;
                            b.recovery = 0;
                        }
                        const accepted = status === 'nominal' ? b.recovery >= 2 || b.state.status === 'unknown' : b.degraded >= 2;
                        if (accepted) {
                            b.state = { status, regime: s.regime, ratio, surfaceRatio, angularRatio, baselineSamples: a.count, samples: f.count, confidence: 'observed', reason: 'Independent surface and angular holdout fits' };
                            if (status !== 'nominal')
                                this.latched.set(axis, b.state);
                            else if (b.recovery >= 2 && this.latched.get(axis)?.regime === s.regime)
                                this.latched.delete(axis);
                        }
                    }
                }
            }
        }
        this.current = { axes: Object.fromEntries(axes.map(axis => { const b = this.bins.get(s.regime + '/' + axis); const fault = this.latched.get(axis); return [axis, fault ? (b?.state === fault ? fault : { ...fault, confidence: 'unverified', reason: 'Confirmed loss retained; current regime response unverified' }) : b?.state ?? unknown(s.regime, 'No baseline')]; })), acceptedSamples: this.accepted, rejectedSamples: this.rejected, gaps: this.gaps };
        return this.current;
    }
    unavailable(reason) {
        for (const [axis, a] of this.latched)
            this.latched.set(axis, { ...a, confidence: 'unverified', reason });
        // Preserve confirmed reduced/lost states across missing data; mark the
        // measurement unavailable rather than clearing a confirmed degradation.
        this.current = { axes: Object.fromEntries(axes.map(axis => { const a = this.latched.get(axis) ?? this.current.axes[axis]; return [axis, a.status === 'lost' || a.status === 'reduced' ? { ...a, confidence: 'unverified', reason } : unknown(null, reason)]; })), acceptedSamples: this.accepted, rejectedSamples: this.rejected, gaps: this.gaps };
        return this.current;
    }
}
exports.AuthorityIdentifier = AuthorityIdentifier;
//# sourceMappingURL=control-authority.js.map