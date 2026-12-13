"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.screenGain = screenGain;
exports.screenResponse = screenResponse;
const guidance_shaping_1 = require("./guidance-shaping");
const clip = (x, a, b) => Math.max(a, Math.min(b, x));
function score(c, gain, axis) {
    let worst = 0, peakRate = 0, tailError = 0, passed = true;
    // Independent coefficient uncertainty and bounded transient disturbance,
    // actuator slew and one control sample delay in the scalar surrogate.
    for (const a of [.8, 1, 1.2])
        for (const d of [.8, 1, 1.2])
            for (const k of [.8, 1, 1.2])
                for (const sign of [-1, 1]) {
                    let angle = 0, rate = 0, input = 0, previous = 0, cost = 0, tail = 0, maxRate = 0;
                    const dt = .05, target = axis === 'pitch' ? 5 : 12, limit = axis === 'pitch' ? 8 : 12, slew = axis === 'pitch' ? .6 : .85;
                    for (let i = 0; i < 400; i++) {
                        const t = i * dt, ref = t < 1 ? 0 : t < 10 ? sign * target : 0;
                        const disturbance = t >= 4 && t < 5 ? sign * (axis === 'pitch' ? 1.5 : 2) : 0;
                        const req = clip(gain.p * (ref - angle) - gain.d * rate, -.75, .75);
                        input += clip(req - input, -slew * dt, slew * dt);
                        rate += dt * (a * c.input * previous + d * c.rate * rate + k * c.angle * angle + disturbance);
                        previous = input;
                        angle += dt * rate;
                        if (!Number.isFinite(angle + rate) || Math.abs(angle) > 45 || Math.abs(rate) > 40) {
                            passed = false;
                            break;
                        }
                        maxRate = Math.max(maxRate, Math.abs(rate));
                        cost += dt * ((ref - angle) ** 2 + .12 * rate * rate + 5 * input * input);
                        if (t >= 18)
                            tail = Math.max(tail, Math.abs(angle));
                    }
                    peakRate = Math.max(peakRate, maxRate);
                    tailError = Math.max(tailError, tail);
                    worst = Math.max(worst, cost);
                    if (maxRate > limit || tail > target * .20)
                        passed = false;
                }
    return { cost: worst, peakRate, tailError, passed };
}
function screenGain(f, base, axis) {
    const result = { status: 'unverified', baseline: base, cases: 54, scope: 'offline scalar surrogate; never applied to active controller' };
    const c = f.coefficients;
    if (f.status !== 'observed-fit' || !c || !Number.isFinite(c.input + c.rate + c.angle) || c.input <= 0 || c.rate >= 0 || (f.validationR2 ?? 0) < .8)
        return result;
    const baseline = score(c, base, axis);
    result.baselineScore = baseline;
    let best;
    for (const p of [.8, .9, 1, 1.1, 1.2])
        for (const d of [.8, .9, 1, 1.1, 1.2]) {
            const gain = { p: base.p * p, d: base.d * d }, candidate = score(c, gain, axis);
            if (!candidate.passed || candidate.peakRate > Math.max(baseline.peakRate, axis === 'pitch' ? 5 : 8) * 1.05)
                continue;
            if (!best || candidate.cost < best.score.cost)
                best = { gain, score: candidate };
        }
    if (!best) {
        result.status = 'no-robust-candidate';
        return result;
    }
    if (baseline.passed && best.score.cost >= baseline.cost * .95) {
        result.status = 'retain-baseline';
        return result;
    }
    result.status = 'candidate';
    result.candidate = best.gain;
    result.candidateScore = best.score;
    return result;
}
function screenResponse(response) {
    const out = {};
    for (const [regime, fit] of Object.entries(response.regimes)) {
        const [config, velocity, weight] = regime.split('/');
        const speed = velocity?.split('-').map(Number), mass = weight?.replace('t', '').split('-').map(Number);
        if (speed?.length !== 2 || mass?.length !== 2 || !speed.every(Number.isFinite) || !mass.every(Number.isFinite))
            continue;
        const g = (0, guidance_shaping_1.controlGains)((speed[0] + speed[1]) / 2, (mass[0] + mass[1]) * 500, config === 'landing' ? .875 : 0);
        out[regime] = { pitch: screenGain(fit.pitch, { p: .065 * g.p, d: .08 * g.d }, 'pitch'), roll: screenGain(fit.roll, { p: .033 * g.p, d: .042 * g.d }, 'roll') };
    }
    return out;
}
//# sourceMappingURL=gain-screening.js.map