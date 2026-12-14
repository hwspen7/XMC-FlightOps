"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AirDataVoter = void 0;
const names = ['pilot', 'copilot', 'standby'];
const valid = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const readings = (values, lo, hi) => Object.fromEntries(names.map((n, i) => [n, valid(values[i], lo, hi) ? values[i] : null]));
function vote(r, tolerance, excluded) {
    const present = names.filter(n => r[n] !== null && !excluded.has(n));
    const unavailable = names.filter(n => r[n] === null);
    const result = { state: 'unavailable', selected: null, isolated: [], unavailable, confirmed: [...excluded], commonMode: false };
    if (present.length < 2)
        return result;
    const sorted = [...present].sort((a, b) => r[a] - r[b]);
    if (r[sorted.at(-1)] - r[sorted[0]] <= tolerance) {
        result.selected = sorted.length === 3 ? r[sorted[1]] : (r[sorted[0]] + r[sorted[1]]) / 2;
        result.state = present.length === 3 ? 'consistent' : 'isolated';
    }
    else if (sorted.length === 3) {
        const a = r[sorted[0]], b = r[sorted[1]], c = r[sorted[2]];
        const left = b - a <= tolerance, right = c - b <= tolerance;
        if (left !== right) {
            result.state = 'isolated';
            result.selected = left ? (a + b) / 2 : (b + c) / 2;
            result.isolated = [left ? sorted[2] : sorted[0]];
        }
        else
            result.state = 'ambiguous';
    }
    else
        result.state = 'ambiguous';
    return result;
}
// Latch sustained isolation; only continuous full agreement can clear it.
// The simulator physics reference can veto a common-mode disagreement but
// never selects an instrument or counts as a redundant instrument.
class TemporalVoter {
    latched = new Set();
    suspect;
    bad = 0;
    good = 0;
    observe(r, tolerance, dt, reference, referenceTolerance) {
        const raw = vote(r, tolerance, new Set());
        const mismatch = raw.selected !== null && reference !== null && Math.abs(raw.selected - reference) > referenceTolerance;
        if (dt > 0 && raw.isolated.length === 1 && !mismatch) {
            const name = raw.isolated[0];
            if (this.suspect !== name) {
                this.suspect = name;
                this.bad = 0;
            }
            this.bad += dt;
            if (this.bad >= 1 - 1e-9)
                this.latched.add(name);
        }
        else if (dt !== 0 || raw.state === 'unavailable') {
            this.suspect = undefined;
            this.bad = 0;
        }
        if (dt > 0 && raw.state === 'consistent' && !mismatch) {
            this.good += dt;
            if (this.good >= 5 - 1e-9)
                this.latched.clear();
        }
        else if (dt !== 0 || raw.state !== 'consistent' || mismatch)
            this.good = 0;
        const out = vote(r, tolerance, this.latched);
        if (mismatch || (out.selected !== null && reference !== null && Math.abs(out.selected - reference) > referenceTolerance)) {
            out.state = 'ambiguous';
            out.selected = null;
            out.commonMode = true;
        }
        out.isolated = [...new Set([...raw.isolated, ...this.latched])];
        return out;
    }
    gap() { this.bad = this.good = 0; this.suspect = undefined; }
}
class AirDataVoter {
    armed = false;
    instrumented = false;
    verified = 0;
    clock;
    breaks = 0;
    ias = new TemporalVoter();
    altitude = new TemporalVoter();
    observe(t, dt) {
        const c = t.routeSimTimeSec;
        let step = valid(dt, 0, .2) ? dt : 0, fresh = true;
        if (c != null) {
            if (!valid(c, 0, 1e9)) {
                fresh = false;
                step = 0;
            }
            else if (this.clock !== undefined) {
                const d = c - this.clock;
                if (d === 0) {
                    step = 0;
                    fresh = false;
                }
                else if (d < 0 || d > .2 + 1e-7) {
                    this.breaks++;
                    step = 0;
                    fresh = false;
                    this.ias.gap();
                    this.altitude.gap();
                    this.verified = 0;
                }
                else
                    step = Math.min(step, d);
            }
            if (valid(c, 0, 1e9) && (this.clock === undefined || c > this.clock))
                this.clock = c;
        }
        else if (this.clock !== undefined) {
            fresh = false;
            step = 0;
            this.breaks++;
            this.ias.gap();
            this.altitude.gap();
            this.verified = 0;
        }
        if (!valid(dt, 0, .2)) {
            this.ias.gap();
            this.altitude.gap();
            this.verified = 0;
        }
        const r = readings([t.pilotIasKt, t.copilotIasKt, t.standbyIasKt], 0, 500), physics = valid(t.indicatedAirspeedKnots, 0, 500) ? t.indicatedAirspeedKnots : null;
        if (names.some(n => r[n] !== null))
            this.instrumented = true;
        const out = this.ias.observe(r, 8, step, this.armed || (t.onGround === 0 && physics !== null && physics >= 80) ? physics : null, 20);
        if (!this.armed) {
            const good = t.onGround === 0 && out.state === 'consistent' && physics !== null && physics >= 80 && out.selected !== null && Math.abs(out.selected - physics) <= 10;
            if (!good)
                this.verified = 0;
            else
                this.verified += step;
            if (this.verified >= 2 - 1e-9)
                this.armed = true;
        }
        // Barometric altitude is not geometric route altitude. Compare only when
        // all three independently read settings agree; never apply an assumed QNH correction.
        const baros = [t.pilotBaroInHg, t.copilotBaroInHg, t.standbyBaroInHg];
        const sameBaro = baros.every(v => valid(v, 25, 35)) && Math.max(...baros) - Math.min(...baros) <= .02;
        const alt = this.altitude.observe(readings(sameBaro ? [t.pilotAltitudeFt, t.copilotAltitudeFt, t.standbyAltitudeFt] : [], -2000, 60000), 150, step, null, 0);
        const a = [t.pilotPitchInstrumentDeg, t.copilotPitchInstrumentDeg, t.pilotRollInstrumentDeg, t.copilotRollInstrumentDeg];
        const pitch = a.slice(0, 2).every(v => valid(v, -90, 90)) ? Math.abs(a[0] - a[1]) : null;
        const roll = a.slice(2).every(v => valid(v, -180, 180)) ? Math.abs(((a[2] - a[3] + 540) % 360) - 180) : null;
        const attitude = { state: pitch === null || roll === null ? 'unavailable' : pitch > 5 || roll > 5 ? 'ambiguous' : 'consistent', pitchDifference: pitch, rollDifference: roll };
        return { state: out.state, armed: this.armed, selectedKt: out.selected, isolated: out.isolated, unavailable: out.unavailable, readings: r, physicsReferenceKt: physics, confirmed: out.confirmed, commonMode: out.commonMode, instrumented: this.instrumented, fresh, continuityBreaks: this.breaks, altitude: alt, attitude };
    }
}
exports.AirDataVoter = AirDataVoter;
//# sourceMappingURL=air-data.js.map