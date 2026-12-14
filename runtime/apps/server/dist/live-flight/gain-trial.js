"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GainTrial = void 0;
exports.parseTrialProfile = parseTrialProfile;
exports.runtimeSource = runtimeSource;
exports.loadGainTrial = loadGainTrial;
exports.reviewGainTrial = reviewGainTrial;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const neutral = { pitchP: 1, pitchD: 1, rollP: 1, rollD: 1 };
const keys = ['pitchP', 'pitchD', 'rollP', 'rollD'];
const valid = (x, a, b) => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b;
const sha = (x) => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
const regime = /^clean\/(120-180|180-250|250-350)\/(42-60t|60-72t|72-82t)$/;
function parseTrialProfile(input, sourceCommit) {
    const p = input;
    if (!p || p.kind !== 'xplane12-gain-trial-v1' || !sha(sourceCommit) || p.sourceCommit !== sourceCommit || !regime.test(p.regime) || !p.ratio || !keys.every(k => valid(p.ratio[k], .8, 1.2)) || keys.every(k => p.ratio[k] === 1))
        throw Error('Invalid, mismatched or baseline-only simulator gain trial profile.');
    if (!Array.isArray(p.trainingSessions) || !Array.isArray(p.validationSessions) || p.trainingSessions.length < 3 || p.validationSessions.length < 2 || p.trainingSessions.length + p.validationSessions.length > 200)
        throw Error('Independent gain-trial session coverage unavailable.');
    const all = [...p.trainingSessions, ...p.validationSessions];
    if (all.some(x => !valid(x, 1, 1e15)) || new Set(all).size !== all.length)
        throw Error('Duplicate or invalid gain-trial session identity.');
    return { kind: p.kind, sourceCommit: p.sourceCommit, regime: p.regime, ratio: { ...p.ratio }, trainingSessions: [...p.trainingSessions], validationSessions: [...p.validationSessions] };
}
function runtimeSource(root) {
    try {
        const p = (0, node_path_1.resolve)(root, 'BUILD-MANIFEST.json');
        if ((0, node_fs_1.statSync)(p).size > 4 * 1024 * 1024)
            return null;
        const m = JSON.parse((0, node_fs_1.readFileSync)(p, 'utf8'));
        return sha(m.sourceCommit) && ['serverSourceCommit', 'webSourceCommit', 'nativeSourceCommit'].every(k => m[k] === m.sourceCommit) ? m.sourceCommit : null;
    }
    catch {
        return null;
    }
}
function loadGainTrial(root, env) {
    const path = env.XMC_SIM_GAIN_TRIAL_PROFILE;
    if (!path)
        return undefined;
    if (env.XMC_SIM_GAIN_TRIAL_CONFIRM !== 'XPLANE12_SIMULATOR_ONLY')
        throw Error('Gain trial is disabled until explicitly confirmed locally.');
    const source = runtimeSource(root);
    if (!source)
        throw Error('Gain trial requires a matching published simulator runtime manifest.');
    const file = (0, node_path_1.resolve)(path);
    if ((0, node_fs_1.statSync)(file).size > 65536)
        throw Error('Gain trial profile exceeds limit.');
    return new GainTrial(parseTrialProfile(JSON.parse((0, node_fs_1.readFileSync)(file, 'utf8')), source));
}
class GainTrial {
    report;
    ratios = { ...neutral };
    dwell = 0;
    active = false;
    constructor(profile) { this.report = { profile, activeSeconds: 0, eligibleSeconds: 0, transitions: 0, status: 'not-exercised', maxPitchError: 0, maxBankError: 0, maxIasError: 0, maxBodyRate: 0 }; }
    reset() { if (this.active)
        this.report.transitions++; this.active = false; this.dwell = 0; this.ratios = { ...neutral }; return { ...neutral }; }
    step(t, c, dt) {
        const r = this.report;
        if (r.status === 'aborted')
            return this.reset();
        const rates = [t.pitchRateDegreesPerSecond, t.rollRateDegreesPerSecond, t.yawRateDegreesPerSecond];
        const ias = t.indicatedAirspeedKnots, flap = t.flapDeployRatio, gears = [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio];
        const finite = valid(ias, 120, 350) && valid(c.massKg, 42000, 82000) && valid(flap, 0, 1) && gears.every(v => valid(v, 0, 1)) && rates.every(v => valid(v, -100, 100)) && [c.pitchError, c.bankError, c.iasError].every(Number.isFinite);
        if (this.active && (!finite || !valid(dt, 0, .2) || c.hazard || Math.abs(c.pitchError) > 12 || Math.abs(c.bankError) > 18 || Math.abs(c.iasError) > 25 || rates.some(v => Math.abs(v) > 18))) {
            r.status = 'aborted';
            r.abortReason = 'Measured simulator trial response outside local experiment envelope';
            return this.reset();
        }
        if (!finite || !valid(dt, 0, .2) || !c.allowed || c.hazard || t.onGround !== 0 || t.routeActive !== 1 || ((t.routeChecks ?? 0) & 8) === 0 || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0 || flap >= .04 || gears.some(v => v >= .05))
            return this.reset();
        const actual = 'clean/' + (ias < 180 ? '120-180' : ias < 250 ? '180-250' : '250-350') + '/' + (c.massKg < 60000 ? '42-60t' : c.massKg < 72000 ? '60-72t' : '72-82t');
        if (actual !== r.profile.regime)
            return this.reset();
        this.dwell += dt;
        r.eligibleSeconds += dt;
        if (this.dwell < 10)
            return { ...neutral };
        if (!this.active) {
            r.transitions++;
            this.active = true;
        }
        for (const k of keys) {
            const d = r.profile.ratio[k] - this.ratios[k];
            this.ratios[k] += Math.max(-.05 * dt, Math.min(.05 * dt, d));
        }
        r.activeSeconds += dt;
        r.maxPitchError = Math.max(r.maxPitchError, Math.abs(c.pitchError));
        r.maxBankError = Math.max(r.maxBankError, Math.abs(c.bankError));
        r.maxIasError = Math.max(r.maxIasError, Math.abs(c.iasError));
        r.maxBodyRate = Math.max(r.maxBodyRate, ...rates.map(v => Math.abs(v)));
        if (r.activeSeconds >= 30)
            r.status = 'exercised';
        return { ...this.ratios };
    }
}
exports.GainTrial = GainTrial;
function reviewGainTrial(baseline, trial) {
    const missing = [], failures = [];
    const evidence = trial?.gainTrial;
    if (!baseline || !trial || !evidence)
        return { status: 'unverified', missing: ['Baseline and experimental flight reports required'], failures, activation: 'BLOCKED' };
    try {
        parseTrialProfile(evidence.profile, trial.sourceCommit ?? '');
    }
    catch {
        missing.push('Valid build-bound trial profile unavailable');
    }
    if (!sha(baseline.sourceCommit) || baseline.sourceCommit !== trial.sourceCommit)
        missing.push('Same recorded runtime revision required');
    if (!valid(baseline.session, 1, 1e15) || !valid(trial.session, 1, 1e15) || baseline.session === trial.session || [...(Array.isArray(evidence.profile?.trainingSessions) ? evidence.profile.trainingSessions : []), ...(Array.isArray(evidence.profile?.validationSessions) ? evidence.profile.validationSessions : [])].some(s => s === trial.session || s === baseline.session))
        missing.push('Distinct independent baseline and trial sessions required');
    if (baseline.gainTrial || baseline.incident || trial.incident || baseline.playerModel !== 'Laminar Research 737-800' || trial.playerModel !== baseline.playerModel || baseline.departure !== trial.departure || baseline.arrival !== trial.arrival || baseline.plannedMission !== true || trial.plannedMission !== true || baseline.weatherSource !== 'simulator' || trial.weatherSource !== 'simulator')
        missing.push('Comparable normal archive-free simulator missions required');
    for (const r of [baseline, trial]) {
        if (!r.completed || !r.stopConfirmed || !Array.isArray(r.gaps) || r.gaps.length)
            missing.push('Complete continuous simulator report ' + r.session);
        for (const [name, v] of [['Handling', r.flightQuality?.handling?.verdict], ['Landing', r.flightQuality?.landingQualification], ['Weather', r.flightQuality?.weatherQuality?.verdict]]) {
            if (v?.status === 'fail')
                failures.push(name + ' failure ' + r.session);
            else if (v?.status !== 'pass')
                missing.push(name + ' qualification unavailable ' + r.session);
        }
    }
    if (evidence.status === 'aborted')
        failures.push('Candidate trial aborted');
    if (evidence.status !== 'exercised' || !valid(evidence.activeSeconds, 30, 1e6) || !valid(evidence.eligibleSeconds, evidence.activeSeconds, 1e6))
        missing.push('Candidate exercise coverage insufficient');
    const checks = [['Pitch', evidence.maxPitchError, 12], ['Bank', evidence.maxBankError, 18], ['IAS', evidence.maxIasError, 25], ['Body rate', evidence.maxBodyRate, 18]];
    for (const [name, v, limit] of checks) {
        if (!valid(v, 0, 1e6))
            missing.push(name + ' measurement unavailable');
        else if (v > limit)
            failures.push(name + ' trial limit exceeded');
    }
    return { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', missing, failures, activation: 'BLOCKED', scope: 'Offline candidate-flight evidence review only; not proof of improved performance, report authenticity or production deployment' };
}
//# sourceMappingURL=gain-trial.js.map