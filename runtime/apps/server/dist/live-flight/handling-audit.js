"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HandlingAudit = void 0;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const wrap = (x) => ((x + 180) % 360 + 360) % 360 - 180;
// Project simulator acceptance thresholds, not aircraft operating limits.
// Separate contact from airborne handling; check phase boundaries explicitly.
const limits = { rate: 30, acceleration: 120, attitudeRate: 40, commandSlew: 2.0, jerk: 8 };
class HandlingAudit {
    previous;
    report = { samples: 0, continuousSeconds: 0, continuityBreaks: 0, invalidSamples: 0, phases: {}, verdict: { status: 'unverified', failures: [], missing: [], scope: 'Simulator handling continuity and project thresholds' } };
    observe(t, p) {
        const r = this.report;
        if (typeof p.actual.ground !== 'boolean') {
            r.invalidSamples++;
            this.previous = undefined;
            return;
        }
        const stage = p.stage.startsWith('Rollout') ? 'Rollout' : p.stage;
        if (p.actual.ground && !['Rotation', 'Rollout'].includes(stage)) {
            this.previous = undefined;
            return;
        }
        const clock = t.routeSimTimeSec, angles = [t.pitchDegrees, t.rollDegrees, t.headingDegrees], rates = [t.pitchRateDegreesPerSecond, t.rollRateDegreesPerSecond, t.yawRateDegreesPerSecond], axes = [p.inputs.pitch, p.inputs.roll, p.inputs.yaw, p.inputs.throttle], g = t.normalLoadG;
        if (![clock, ...angles, ...rates, ...axes, g].every(finite) || clock < 0 || axes.some((v, i) => Math.abs(v) > 1 || (i === 3 && v < 0))) {
            r.invalidSamples++;
            this.previous = undefined;
            return;
        }
        const owned = t.routeActive === 1 && ((t.routeChecks ?? 0) & 8) !== 0 && t.autopilotServosOn === 0 && t.autothrottleOn === 0 && (t.routeDirector === 0 || t.routeDirector === 3);
        const measured = [t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio, t.throttleRatio];
        const actual = owned && measured.every((v, i) => finite(v) && v >= (i === 3 ? 0 : -1) && v <= 1) ? measured : null;
        const s = { clock: clock, stage, angles: angles, rates: rates, axes, g: g, owned, measured: actual, ground: p.actual.ground === true };
        const prev = this.previous;
        if (prev && s.clock === prev.clock)
            return;
        const m = r.phases[stage] ??= { samples: 0, seconds: 0, maxRate: 0, maxAcceleration: 0, maxAttitudeStep: 0, maxCommandSlew: 0, maxJerk: 0, transitions: 0, measuredSamples: 0, missingReadback: 0, maxMeasuredSlew: 0, ownershipTransitions: 0, violations: [] };
        const fail = (reason) => { if (!m.violations.includes(reason))
            m.violations.push(reason); };
        m.samples++;
        r.samples++;
        if (s.measured)
            m.measuredSamples++;
        else if (s.owned)
            m.missingReadback++;
        m.maxRate = Math.max(m.maxRate, ...s.rates.map(Math.abs));
        if (!s.ground && m.maxRate > limits.rate)
            fail('Body rate exceeds project limit');
        this.previous = s;
        if (!prev)
            return;
        const dt = s.clock - prev.clock;
        if (dt <= 0 || dt > .3) {
            r.continuityBreaks++;
            return;
        }
        r.continuousSeconds += dt;
        m.seconds += dt;
        if (prev.stage !== s.stage)
            m.transitions++;
        if (prev.owned !== s.owned)
            m.ownershipTransitions++;
        const d = Math.max(...s.angles.map((v, i) => Math.abs(wrap(v - prev.angles[i]))));
        m.maxAttitudeStep = Math.max(m.maxAttitudeStep, d);
        if (d / dt > limits.attitudeRate)
            fail('Attitude discontinuity');
        const a = Math.max(...s.rates.map((v, i) => Math.abs(v - prev.rates[i]) / dt));
        m.maxAcceleration = Math.max(m.maxAcceleration, a);
        const jerk = Math.abs(s.g - prev.g) / dt;
        m.maxJerk = Math.max(m.maxJerk, jerk);
        if (!s.ground && !prev.ground) {
            if (a > limits.acceleration)
                fail('Angular acceleration exceeds project limit');
            if (jerk > limits.jerk)
                fail('Normal load jerk exceeds project limit');
            if (s.owned && prev.owned) {
                const slew = Math.max(...s.axes.map((v, i) => Math.abs(v - prev.axes[i]) / dt));
                m.maxCommandSlew = Math.max(m.maxCommandSlew, slew);
                if (slew > limits.commandSlew + 1e-6)
                    fail('Command slew exceeds project limit');
                if (s.measured && prev.measured) {
                    const actualSlew = Math.max(...s.measured.map((v, i) => Math.abs(v - prev.measured[i]) / dt));
                    m.maxMeasuredSlew = Math.max(m.maxMeasuredSlew, actualSlew);
                    if (actualSlew > limits.commandSlew + 1e-6)
                        fail('Measured input slew exceeds project limit');
                }
            }
        }
    }
    finish(completed) {
        const r = this.report, failures = Object.entries(r.phases).flatMap(([name, p]) => p.violations.map(v => name + ': ' + v)), missing = [];
        if (!completed)
            missing.push('Route incomplete');
        if (r.invalidSamples || r.continuityBreaks)
            missing.push('Invalid or discontinuous handling telemetry');
        for (const [stage, seconds] of [['Rotation', .2], ['Initial climb', 2], ['Final approach', 5], ['Flare', .5], ['Rollout', 1]]) {
            const p = r.phases[stage];
            if (!p || p.seconds < seconds || p.samples < 2)
                missing.push(stage + ' handling coverage insufficient');
            else if (['Rotation', 'Flare', 'Rollout'].includes(stage) && (p.measuredSamples < 2 || p.missingReadback > 0))
                missing.push(stage + ' owned-input readback insufficient');
        }
        r.verdict = { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', failures, missing, scope: 'Simulator handling continuity and project thresholds; not aircraft certification' };
        return r;
    }
}
exports.HandlingAudit = HandlingAudit;
//# sourceMappingURL=handling-audit.js.map