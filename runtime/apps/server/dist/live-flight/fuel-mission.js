"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FuelMissionAudit = void 0;
exports.remainingFuelDistances = remainingFuelDistances;
exports.calibrateMissionFuel = calibrateMissionFuel;
const performance_model_1 = require("./performance-model");
const phases = ['taxi', 'climb', 'cruise', 'descent', 'approach'];
const zero = () => ({ taxi: 0, climb: 0, cruise: 0, descent: 0, approach: 0 });
const valid = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
function remainingFuelDistances(route, remaining) {
    const out = { climb: 0, cruise: 0, descent: 0, approach: 0 };
    const start = route.total - Math.max(0, Math.min(route.total, Number.isFinite(remaining) ? remaining : route.total));
    for (let i = 1; i < route.points.length; i++) {
        const a = route.distances[i - 1], b = route.distances[i], lo = Math.max(a, start);
        if (b <= lo)
            continue;
        // Cut at approach boundary rather than classifying an entire long leg as approach.
        const boundary = route.total - 20000, approach = Math.max(0, b - Math.max(lo, boundary)), other = b - lo - approach;
        const slope = (route.points[i].mslM - route.points[i - 1].mslM) / Math.max(.01, b - a);
        out.approach += approach;
        out[slope > .002 ? 'climb' : slope < -.002 ? 'descent' : 'cruise'] += other;
    }
    return out;
}
class FuelMissionAudit {
    initial;
    final;
    firstTank = null;
    finalTank = null;
    previous;
    clock;
    burn = 0;
    phaseBurn = zero();
    seconds = zero();
    samples = 0;
    gaps = 0;
    invalid = 0;
    refuel = false;
    observe(t, p, plan) {
        const c = t.routeSimTimeSec;
        if (valid(c, 0, 1e9) && c === this.clock)
            return;
        this.initial ??= { ...plan, phaseKg: plan.phaseKg ? { ...plan.phaseKg } : undefined };
        this.final = plan;
        const tank = t.fuelWeightKg, l = t.fuelFlowLeftKgS, r = t.fuelFlowRightKgS;
        if (!valid(c, 0, 1e9) || !valid(tank, 0, 30000) || !valid(l, 0, 5) || !valid(r, 0, 5)) {
            this.invalid++;
            this.previous = undefined;
            return;
        }
        if (this.clock !== undefined && c <= this.clock) {
            this.gaps++;
            this.previous = undefined;
            return;
        }
        this.clock = c;
        this.samples++;
        this.firstTank ??= tank;
        this.finalTank = tank;
        const s = { clock: c, tank, flow: l + r, phase: (0, performance_model_1.fuelPhase)(p.stage) }, prev = this.previous;
        this.previous = s;
        if (!prev)
            return;
        const dt = c - prev.clock;
        if (dt > .3) {
            this.gaps++;
            return;
        }
        if (tank > prev.tank + 2)
            this.refuel = true;
        const burn = (prev.flow + s.flow) * .5 * dt;
        this.burn += burn;
        this.phaseBurn[prev.phase] += burn;
        this.seconds[prev.phase] += dt;
    }
    finish(completed) {
        if (!this.initial || !this.final)
            return;
        const missing = [], failures = [];
        const tank = this.firstTank === null || this.finalTank === null ? null : this.firstTank - this.finalTank;
        if (!completed || this.samples < 20 || this.invalid || this.gaps || tank === null)
            missing.push('Complete continuous fuel-flow and tank evidence required');
        if (!this.initial.phaseKg || this.initial.requiredKg === null || this.initial.availableKg === null || this.initial.inputCoverage?.mass === false || this.initial.inputCoverage?.wind === false)
            missing.push('Initial full mission budget or alternate unavailable');
        if (this.firstTank !== null && this.initial.availableKg !== null && Math.abs(this.firstTank - this.initial.availableKg) > 2)
            missing.push('Initial budget and first measured tank are not aligned');
        if (this.refuel || tank !== null && tank < 0)
            failures.push('Unplanned fuel mass increase');
        if (tank !== null && Math.abs(tank - this.burn) > Math.max(15, .05 * Math.abs(tank)))
            failures.push('Integrated fuel flow disagrees with measured tank depletion');
        if (this.initial.status === 'below-plan')
            failures.push('Initial fuel below simulator budget');
        if (this.finalTank !== null && this.initial.alternateKg !== null && this.finalTank < this.initial.reserveKg + this.initial.alternateKg)
            failures.push('Arrival below planned alternate and reserve budget');
        for (const phase of phases)
            if ((this.initial.phaseKg?.[phase] ?? 0) > 0 && this.seconds[phase] < 1)
                missing.push('No measured ' + phase + ' fuel coverage');
        return { initial: this.initial, final: this.final, initialTankKg: this.firstTank, finalTankKg: this.finalTank, flowBurnKg: this.burn, tankBurnKg: tank, phaseBurnKg: { ...this.phaseBurn }, phaseSeconds: { ...this.seconds }, samples: this.samples, gaps: this.gaps, invalid: this.invalid, refuel: this.refuel, verdict: { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', missing, failures, scope: 'Simulator full-mission tank and flow reconciliation; not dispatch approval' } };
    }
}
exports.FuelMissionAudit = FuelMissionAudit;
const sha = (x) => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
function calibrateMissionFuel(training, holdout) {
    const sourceCommit = training[0]?.sourceCommit, seen = new Set();
    for (const r of [...training, ...holdout]) {
        const e = r?.flightQuality?.fuelMission;
        if (!r || !sha(sourceCommit) || r.sourceCommit !== sourceCommit || !valid(r.session, 1, 1e15) || seen.has(r.session) || r.playerModel !== 'Laminar Research 737-800' || !r.plannedMission || r.incident || r.gainTrial || !r.completed || !r.stopConfirmed || !Array.isArray(r.gaps) || r.gaps.length || !e || e.verdict.status !== 'pass' || !e.initial.phaseKg || !valid(e.tankBurnKg, 1, 30000) || !valid(e.flowBurnKg, 1, 30000) || e.gaps !== 0 || e.invalid !== 0 || e.refuel || Math.abs(e.tankBurnKg - e.flowBurnKg) > Math.max(15, .05 * e.tankBurnKg))
            throw Error('Use distinct same-build qualified independent full-mission fuel reports');
        if (phases.some(k => !valid(e.initial.phaseKg[k], 0, 30000) || !valid(e.phaseBurnKg[k], 0, 30000)))
            throw Error('Invalid phase fuel observation');
        seen.add(r.session);
    }
    if (training.length < 3 || holdout.length < 2)
        return { status: 'unverified', sourceCommit, reason: 'Three training and two independent holdout missions required' };
    const factors = zero();
    const ranges = {};
    for (const k of phases) {
        const e = training.map(r => r.flightQuality.fuelMission).filter(x => x.initial.phaseKg[k] >= 1);
        if (e.length < 3)
            return { status: 'unverified', sourceCommit, reason: 'Insufficient phase ' + k };
        const predicted = e.map(x => x.initial.phaseKg[k]);
        factors[k] = e.reduce((sum, x) => sum + x.phaseBurnKg[k] / x.initial.phaseKg[k], 0) / e.length;
        ranges[k] = { min: Math.min(...predicted), max: Math.max(...predicted) };
        if (!valid(factors[k], .25, 4))
            return { status: 'rejected', sourceCommit, reason: 'Implausible phase correction ' + k };
    }
    const results = holdout.map(r => {
        const e = r.flightQuality.fuelMission, p = e.initial.phaseKg;
        const within = phases.every(k => p[k] >= ranges[k].min - 1e-6 && p[k] <= ranges[k].max + 1e-6);
        const predicted = phases.reduce((sum, k) => sum + p[k] * factors[k], 0), actual = e.tankBurnKg, error = predicted - actual;
        const phasePass = phases.every(k => Math.abs(p[k] * factors[k] - e.phaseBurnKg[k]) <= Math.max(10, .15 * e.phaseBurnKg[k]));
        return { session: r.session, predicted, actual, error, within, phasePass, pass: within && phasePass && Math.abs(error) <= Math.max(30, .08 * actual) };
    });
    return { status: results.every(r => r.pass) ? 'validated' : 'rejected', sourceCommit, factors, ranges, results, trainingSessions: training.map(r => r.session), validationSessions: holdout.map(r => r.session), activation: 'BLOCKED', scope: 'Independent whole-mission simulator fuel prediction; no automatic deployment' };
}
//# sourceMappingURL=fuel-mission.js.map