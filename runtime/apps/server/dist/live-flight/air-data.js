"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AirDataVoter = void 0;
const names = ['pilot', 'copilot', 'standby'];
const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 500;
// Simulator-only instrument voter. Physics reference is used only to check the
// initial calibration; it is never counted as an independent instrument vote.
class AirDataVoter {
    armed = false;
    verified = 0;
    observe(t, dt) {
        const values = [t.pilotIasKt, t.copilotIasKt, t.standbyIasKt];
        const readings = Object.fromEntries(names.map((n, i) => [n, finite(values[i]) ? values[i] : null]));
        const present = names.filter(n => readings[n] !== null);
        const unavailable = names.filter(n => readings[n] === null);
        const physics = finite(t.indicatedAirspeedKnots) ? t.indicatedAirspeedKnots : null;
        const result = { state: 'unavailable', armed: this.armed, selectedKt: null, isolated: [], unavailable: [...unavailable], readings, physicsReferenceKt: physics };
        const tolerance = 8;
        if (present.length >= 2) {
            const sorted = [...present].sort((a, b) => readings[a] - readings[b]);
            if (readings[sorted.at(-1)] - readings[sorted[0]] <= tolerance) {
                result.selectedKt = sorted.length === 3 ? readings[sorted[1]] : (readings[sorted[0]] + readings[sorted[1]]) / 2;
                result.state = present.length === 3 ? 'consistent' : 'isolated';
            }
            else if (sorted.length === 3) {
                const a = readings[sorted[0]], b = readings[sorted[1]], c = readings[sorted[2]];
                const left = b - a <= tolerance, right = c - b <= tolerance;
                if (left !== right) {
                    result.state = 'isolated';
                    result.selectedKt = left ? (a + b) / 2 : (b + c) / 2;
                    result.isolated = [left ? sorted[2] : sorted[0]];
                }
                else
                    result.state = 'ambiguous';
            }
            else
                result.state = 'ambiguous';
        }
        // Establish instrument availability only from continuous agreement with
        // the simulator reference in motion; no qualification from parked zeros.
        if (!this.armed) {
            const good = t.onGround === 0 && result.state === 'consistent' && physics !== null && physics >= 80 && result.selectedKt !== null && Math.abs(result.selectedKt - physics) <= 10 && Number.isFinite(dt) && dt > 0 && dt <= .2;
            this.verified = good ? this.verified + dt : 0;
            if (this.verified >= 2)
                this.armed = true;
        }
        result.armed = this.armed;
        return result;
    }
}
exports.AirDataVoter = AirDataVoter;
//# sourceMappingURL=air-data.js.map