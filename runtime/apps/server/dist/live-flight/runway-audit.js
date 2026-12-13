"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RunwayAudit = void 0;
const route_1 = require("./route");
const valid = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const v = (x, lo, hi) => valid(x, lo, hi) ? x : null;
class RunwayAudit {
    report = { continuityBreaks: 0, rejected: 0 };
    previous;
    start;
    mode;
    airborne = false;
    invalid = false;
    observe(t, p, departure, arrival) {
        const c = t.routeSimTimeSec, ground = p.actual.ground;
        const takeoff = ['Takeoff roll', 'Rotation'].includes(p.stage) || (this.mode === 'takeoff' && this.start !== undefined && ground === false);
        const landing = p.stage === 'Flare' || p.stage.startsWith('Rollout') || p.stage === 'Landing bounce';
        if (ground === false && !takeoff)
            this.airborne = true;
        if (!takeoff && !landing) {
            if (this.mode === 'landing' && this.start) {
                this.report.rejected++;
                this.start = undefined;
            }
            this.previous = undefined;
            this.mode = undefined;
            return;
        }
        const mode = takeoff ? 'takeoff' : 'landing', runway = takeoff ? departure : arrival;
        if (this.mode !== mode) {
            this.previous = this.start = undefined;
            this.invalid = false;
            this.mode = mode;
        }
        if (typeof ground !== 'boolean' || !valid(c, 0, 1e9) || !valid(p.actual.lat, -85, 85) || !valid(p.actual.lon, -180, 180) || !valid(p.actual.speedMps, 0, 450)) {
            this.invalid = true;
            this.report.rejected++;
            this.previous = undefined;
            return;
        }
        const pos = (0, route_1.offset)(runway, p.actual, runway.course);
        if (!Number.isFinite(pos.along) || !Number.isFinite(pos.lateral) || Math.abs(pos.lateral) > runway.width * .6) {
            this.invalid = true;
            this.report.rejected++;
            return;
        }
        const wind = valid(t.windSpeedKnots, 0, 600) && valid(t.windFromTrueDegrees, 0, 360) ? t.windSpeedKnots * Math.cos((t.windFromTrueDegrees - runway.course) * Math.PI / 180) : null;
        const s = { clock: c, along: pos.along, speed: p.actual.speedMps, ground, runway, massKg: v(t.grossWeightKg, 42000, 82000), density: v(t.airDensity, .05, 2), regionFrictionCode: valid(t.regionRunwayFrictionCode, 0, 15) && Number.isInteger(t.regionRunwayFrictionCode) ? t.regionRunwayFrictionCode : null, headwindKt: wind };
        const prev = this.previous;
        if (prev && c === prev.clock)
            return;
        if (prev && (c <= prev.clock || c - prev.clock > .3)) {
            this.invalid = true;
            this.report.continuityBreaks++;
        }
        this.previous = s;
        if (mode === 'takeoff') {
            if (!this.start && !this.airborne && ground && s.speed <= 5)
                this.start = s;
            if (this.start && prev?.ground && !ground && !this.report.takeoff) {
                this.finish('takeoff', s);
                this.airborne = true;
            }
        }
        else if (this.airborne) {
            if (prev && !prev.ground && ground && !this.start && !this.report.landing)
                this.start = s;
            if (this.start && !ground) {
                this.invalid = true;
                this.report.rejected++;
            }
            if (this.start && ground && s.speed <= 5 && !this.report.landing)
                this.finish('landing', s);
        }
    }
    finish(mode, s) {
        const a = this.start;
        this.start = undefined;
        const distance = s.along - a.along, elapsed = s.clock - a.clock;
        if (this.invalid || distance <= 0 || distance > s.runway.length || elapsed <= 0 || a.runway.name !== s.runway.name || a.regionFrictionCode !== s.regionFrictionCode) {
            this.report.rejected++;
            return;
        }
        const row = { runway: s.runway.name, runwayLengthM: s.runway.length, massKg: a.massKg, density: a.density, regionFrictionCode: a.regionFrictionCode, headwindKt: a.headwindKt, startSpeedMps: a.speed, endSpeedMps: s.speed, distanceM: distance, elapsedSeconds: elapsed, startClock: a.clock, endClock: s.clock };
        this.report[mode] = row;
    }
}
exports.RunwayAudit = RunwayAudit;
//# sourceMappingURL=runway-audit.js.map