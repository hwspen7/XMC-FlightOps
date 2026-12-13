"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AircraftMonitor = void 0;
const valid = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const channel = () => ({ seconds: 0, bad: 0, good: 0, latched: false });
function relative(s, v, dt, learn, limit) {
    if (s.baseline === undefined && learn && v !== null && v > 0 && dt > 0) {
        if (s.seed === undefined || Math.abs(v - s.seed) > s.seed * .1) {
            s.seed = v;
            s.seconds = 0;
        }
        s.seconds += dt;
        if (s.seconds >= 2)
            s.baseline = s.seed;
    }
    else if (s.baseline === undefined && (!learn || v === null || v === 0)) {
        s.seed = undefined;
        s.seconds = 0;
    }
    if (v === null || s.baseline === undefined) {
        s.bad = s.good = 0;
        return 'unknown';
    }
    if (v < s.baseline * limit) {
        s.bad += dt;
        s.good = 0;
        if (s.bad >= 4)
            s.latched = true;
    }
    else if (v >= s.baseline * .85) {
        s.bad = 0;
        s.good += dt;
        if (s.good >= 8)
            s.latched = false;
    }
    else {
        s.bad = s.good = 0;
    }
    return s.latched ? 'degraded' : v < s.baseline * .85 ? 'suspect' : 'normal';
}
const readback = () => ({ age: 0, good: 0, latched: false });
function compareReadback(s, command, values, dt, grace, tol) {
    if (!valid(command, 0, 1) || values.some(v => !valid(v, 0, 1))) {
        s.age = s.good = 0;
        s.command = undefined;
        return 'unknown';
    }
    if (s.command !== command || dt === 0) {
        s.command = command;
        s.age = s.good = 0;
    }
    const matches = values.every(v => Math.abs(v - command) <= tol);
    if (matches) {
        s.age = 0;
        s.good += dt;
        if (s.good >= 2)
            s.latched = false;
        return s.latched ? 'degraded' : 'normal';
    }
    s.good = 0;
    s.age += dt;
    if (s.age >= grace)
        s.latched = true;
    return s.latched ? 'degraded' : 'suspect';
}
class AircraftMonitor {
    bus = channel();
    hyd1 = channel();
    hyd2 = channel();
    cabinBad = 0;
    cabinGood = 0;
    cabinLatched = false;
    lastMass;
    fuelStart;
    fuelEmptyLatched = false;
    fuelRecoverySeconds = 0;
    gearReadback = readback();
    flapReadback = readback();
    flowBurn = 0;
    flowSeconds = 0;
    flowGaps = 0;
    lastFlow;
    airborne = false;
    observe(t, dt, command) {
        const step = valid(dt, 0, .2) ? dt : 0;
        if (step === 0) {
            for (const c of [this.bus, this.hyd1, this.hyd2]) {
                c.bad = c.good = 0;
                if (c.baseline === undefined) {
                    c.seed = undefined;
                    c.seconds = 0;
                }
            }
            this.cabinBad = this.cabinGood = 0;
        }
        if (t.onGround === 0)
            this.airborne = true;
        const learn = !this.airborne && t.onGround === 1 && t.engineRunningLeft === 1 && t.engineRunningRight === 1 && valid(t.groundSpeedKnots, 0, 2);
        const bus = valid(t.electricalBusVolts, 0, 1000) ? t.electricalBusVolts : null;
        const h1 = valid(t.hydraulicPressure1Raw, 0, 1e8) ? t.hydraulicPressure1Raw : null;
        const h2 = valid(t.hydraulicPressure2Raw, 0, 1e8) ? t.hydraulicPressure2Raw : null;
        const electrical = relative(this.bus, bus, step, learn, .65);
        const hydraulic1 = relative(this.hyd1, h1, step, learn, .45);
        const hydraulic2 = relative(this.hyd2, h2, step, learn, .45);
        const cabin = valid(t.cabinAltitudeFeet, -2000, 60000) ? t.cabinAltitudeFeet : null;
        const cabinApplicable = t.onGround === 0 && valid(t.altitudeFeet, 13000, 60000) && cabin !== null;
        if (!cabinApplicable) {
            this.cabinBad = this.cabinGood = 0;
        }
        else if (cabin > 11000) {
            this.cabinBad += step;
            this.cabinGood = 0;
            if (this.cabinBad >= 4)
                this.cabinLatched = true;
        }
        else if (cabin < 10000) {
            this.cabinBad = 0;
            this.cabinGood += step;
            if (this.cabinGood >= 8)
                this.cabinLatched = false;
        }
        else {
            this.cabinBad = this.cabinGood = 0;
        }
        const pressurization = !cabinApplicable ? 'unknown' : this.cabinLatched ? 'degraded' : cabin > 11000 ? 'suspect' : 'normal';
        const measuredMass = t.grossWeightKg;
        const massInRange = valid(measuredMass, 42000, 82000);
        // A single discontinuous airborne mass sample cannot retune the simulation controller.
        const massDiscontinuity = massInRange && this.airborne && this.lastMass !== undefined && Math.abs(measuredMass - this.lastMass) > 500;
        const massValid = massInRange && !massDiscontinuity;
        if (massValid)
            this.lastMass = measuredMass;
        const mass = this.lastMass ?? 65000;
        const massSource = massValid ? 'measured' : this.lastMass !== undefined ? 'last-valid' : 'nominal';
        // Cross-check against the last accepted mass, not a rejected discontinuous sample.
        const fuel = valid(t.fuelWeightKg, 0, 30000) && (massSource === 'nominal' || t.fuelWeightKg <= mass - 35000) ? t.fuelWeightKg : null;
        // A confirmed empty tank observation cannot be cleared by unavailable telemetry.
        if (fuel === 0) {
            this.fuelEmptyLatched = true;
            this.fuelRecoverySeconds = 0;
        }
        else if (fuel !== null && fuel > 0 && step > 0) {
            this.fuelRecoverySeconds += step;
            if (this.fuelRecoverySeconds >= 2)
                this.fuelEmptyLatched = false;
        }
        else
            this.fuelRecoverySeconds = 0;
        if (fuel !== null && this.fuelStart === undefined)
            this.fuelStart = fuel;
        const flow = valid(t.fuelFlowLeftKgS, 0, 5) && valid(t.fuelFlowRightKgS, 0, 5) ? t.fuelFlowLeftKgS + t.fuelFlowRightKgS : null;
        if (step > 0 && flow !== null && this.lastFlow !== undefined) {
            this.flowBurn += (flow + this.lastFlow) * .5 * step;
            this.flowSeconds += step;
        }
        else if (this.flowSeconds > 0 && (step === 0 || flow === null || this.lastFlow === undefined))
            this.flowGaps++;
        // Do not integrate across an invalid simulator time interval.
        this.lastFlow = step > 0 ? (flow ?? undefined) : undefined;
        const gear = compareReadback(this.gearReadback, command?.gear, [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio], step, 18, .12);
        const flap = compareReadback(this.flapReadback, command?.flap, [t.flapDeployRatio], step, 25, .08);
        const performance = { massKg: mass, massSource, massDiscontinuity, flowIntegratedKg: this.flowBurn, flowObservedSeconds: this.flowSeconds, flowGapSamples: this.flowGaps, fuelKg: fuel, fuelFlowKgS: flow, fuelUsedKg: fuel !== null && this.fuelStart !== undefined && fuel <= this.fuelStart ? this.fuelStart - fuel : null, instantEnduranceMin: fuel !== null && flow !== null && flow > .05 ? fuel / flow / 60 : null };
        const flags = [];
        if (this.bus.latched)
            flags.push('Low measured electrical bus');
        if (this.hyd1.latched && this.hyd2.latched)
            flags.push('Both hydraulic indications low');
        if (this.cabinLatched)
            flags.push('High cabin altitude');
        if (this.fuelEmptyLatched)
            flags.push('Zero measured fuel');
        if (this.gearReadback.latched)
            flags.push('Gear readback mismatch');
        if (this.flapReadback.latched)
            flags.push('Flap readback mismatch');
        const coverage = [electrical, hydraulic1, hydraulic2, pressurization].filter(x => x !== 'unknown').length;
        return { electrical, hydraulic1, hydraulic2, pressurization, coverage, flags, performance, gear, flap };
    }
}
exports.AircraftMonitor = AircraftMonitor;
//# sourceMappingURL=aircraft-health.js.map