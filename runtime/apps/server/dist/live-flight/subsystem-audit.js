"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubsystemAudit = exports.subsystemNames = void 0;
exports.subsystemNames = ['battery', 'generatorLeft', 'generatorRight', 'engineHydraulicLeft', 'engineHydraulicRight', 'electricHydraulic1', 'electricHydraulic2', 'engineFuelPumpLeft', 'engineFuelPumpRight', 'pitotPilot', 'pitotCopilot', 'pitotStandby', 'wingAntiIce', 'engineBleedLeft', 'engineBleedRight', 'packLeft', 'packRight', 'packCenter', 'cowlAntiIceLeft', 'cowlAntiIceRight'];
const mask = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1048575;
class SubsystemAudit {
    report = { samples: 0, unavailableSamples: 0, invalidSamples: 0, inhibitedSamples: 0, channels: Object.fromEntries(exports.subsystemNames.map(x => [x, { requested: 0, matched: 0, mismatched: 0, unavailable: 0 }])) };
    clock;
    observe(t) {
        const c = t.routeSimTimeSec, r = this.report, e = t.routeSystemsExpected, m = t.routeSystemsMatched, f = t.routeSystemsMismatch, i = t.routeSystemsInhibited;
        if (t.routeActive !== 1 || t.routeHold === 1)
            return;
        if (typeof c !== 'number' || !Number.isFinite(c) || c < 0) {
            r.unavailableSamples++;
            return;
        }
        if (this.clock !== undefined && c <= this.clock) {
            if (c < this.clock)
                r.invalidSamples++;
            return;
        }
        this.clock = c;
        if (e == null || m == null || f == null || i == null) {
            r.unavailableSamples++;
            return;
        }
        if (!mask(e) || !mask(m) || !mask(f) || (i !== 0 && i !== 1) || (m & f) !== 0 || ((m | f) & ~e) !== 0 || (i === 1 && e !== 0)) {
            r.invalidSamples++;
            return;
        }
        if (i === 1) {
            r.inhibitedSamples++;
            return;
        }
        if (!e) {
            r.unavailableSamples++;
            return;
        }
        r.samples++;
        exports.subsystemNames.forEach((name, k) => { const b = 1 << k; if (!(e & b))
            return; const q = r.channels[name]; q.requested++; if (m & b)
            q.matched++;
        else if (f & b)
            q.mismatched++;
        else
            q.unavailable++; });
    }
}
exports.SubsystemAudit = SubsystemAudit;
//# sourceMappingURL=subsystem-audit.js.map