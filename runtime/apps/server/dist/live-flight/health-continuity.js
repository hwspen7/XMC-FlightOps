"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthContinuityAudit = exports.healthFlags = void 0;
const valid = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
exports.healthFlags = ['Low measured electrical bus', 'Both hydraulic indications low', 'High cabin altitude', 'Zero measured fuel', 'Gear readback mismatch', 'Flap readback mismatch'];
class HealthContinuityAudit {
    report = { samples: 0, gaps: 0, massMeasured: 0, massFallback: 0, massRejected: 0, massViolations: 0, channels: Object.fromEntries(exports.healthFlags.map(k => [k, { confirmed: 0, missingWhileConfirmed: 0, lostLatch: 0, recoveredAfterMissing: 0 }])) };
    episodes = new Map();
    clock;
    acceptedMass;
    observe(t, h, ground) {
        const c = t.routeSimTimeSec, r = this.report;
        if (!valid(c, 0, 1e9) || typeof ground !== 'boolean') {
            r.gaps++;
            this.episodes.clear();
            return;
        }
        if (c === this.clock)
            return;
        const dt = this.clock === undefined ? 0 : c - this.clock;
        if (this.clock !== undefined && (dt <= 0 || dt > .3)) {
            r.gaps++;
            this.episodes.clear();
        }
        this.clock = c;
        r.samples++;
        const mass = t.grossWeightKg, p = h.performance;
        const inRange = valid(mass, 42000, 82000), jump = inRange && !ground && this.acceptedMass !== undefined && Math.abs(mass - this.acceptedMass) > 500;
        if (inRange && !jump) {
            r.massMeasured++;
            if (p.massSource !== 'measured' || Math.abs(p.massKg - mass) > 1e-6)
                r.massViolations++;
            this.acceptedMass = mass;
        }
        else {
            r.massFallback++;
            if (jump)
                r.massRejected++;
            if (p.massSource !== (this.acceptedMass === undefined ? 'nominal' : 'last-valid') || Math.abs(p.massKg - (this.acceptedMass ?? 65000)) > 1e-6)
                r.massViolations++;
        }
        if (!valid(p.massKg, 42000, 82000) || p.fuelKg !== null && (!valid(p.fuelKg, 0, 30000) || p.massSource !== 'nominal' && p.fuelKg > p.massKg - 35000))
            r.massViolations++;
        const available = {
            'Low measured electrical bus': valid(t.electricalBusVolts, 0, 1000) && h.electrical !== 'unknown',
            'Both hydraulic indications low': valid(t.hydraulicPressure1Raw, 0, 1e8) && valid(t.hydraulicPressure2Raw, 0, 1e8) && h.hydraulic1 !== 'unknown' && h.hydraulic2 !== 'unknown',
            'High cabin altitude': valid(t.cabinAltitudeFeet, -2000, 60000) && h.pressurization !== 'unknown',
            'Zero measured fuel': valid(t.fuelWeightKg, 0, 30000) && p.fuelKg !== null,
            'Gear readback mismatch': [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].every(v => valid(v, 0, 1)) && h.gear !== undefined && h.gear !== 'unknown',
            'Flap readback mismatch': valid(t.flapDeployRatio, 0, 1) && h.flap !== undefined && h.flap !== 'unknown'
        };
        for (const k of exports.healthFlags) {
            const count = r.channels[k], active = h.flags.includes(k), observed = available[k];
            let e = this.episodes.get(k);
            if (!e) {
                if (active && observed) {
                    count.confirmed++;
                    this.episodes.set(k, { active: true, missing: false, good: 0 });
                }
                continue;
            }
            if (!observed) {
                e.good = 0;
                if (active) {
                    e.missing = true;
                    count.missingWhileConfirmed++;
                }
                else {
                    count.lostLatch++;
                    this.episodes.delete(k);
                }
                continue;
            }
            if (active) {
                e.good += dt > 0 && dt <= .3 ? dt : 0;
                continue;
            }
            // Actual valid recovery must follow the missing episode; count a loss
            // on a first valid sample instead of crediting an instantaneous clear.
            if (e.missing) {
                if (e.good + Math.max(0, Math.min(dt, .3)) >= 1.8)
                    count.recoveredAfterMissing++;
                else
                    count.lostLatch++;
            }
            this.episodes.delete(k);
        }
    }
}
exports.HealthContinuityAudit = HealthContinuityAudit;
//# sourceMappingURL=health-continuity.js.map