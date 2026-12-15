"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.newApproachGuard = newApproachGuard;
exports.assessApproach = assessApproach;
function newApproachGuard() { return { seconds: 0, previous: false, reasons: [] }; }
function assessApproach(s, t) {
    if (![t.height, t.distance, t.dt, s.seconds].every(Number.isFinite) || t.dt < 0 || t.dt > .2 || s.seconds < 0)
        throw Error('Invalid simulator approach observation');
    const immediate = t.flaring || t.height <= 45 || t.distance <= 650;
    const hard = [...t.hard, ...(immediate ? t.moderate : [])];
    const moderate = immediate ? [] : t.moderate;
    const limit = t.height >= 100 && t.distance >= 1000 ? 1.2 : .65;
    // A duplicate physics instant must not create a new timing baseline.
    // Charge a bounded half interval on a transition into a deviation,
    // after an independently observed baseline. A single good observation
    // does not erase the accumulated exposure. Fully healthy intervals decay.
    if (t.dt > 0) {
        if (moderate.length) {
            if (s.previous)
                s.seconds += t.dt;
            else if (s.observed)
                s.seconds += .5 * t.dt;
            s.reasons = [...new Set([...s.reasons, ...moderate])].sort();
        }
        else if (!s.previous) {
            s.seconds = Math.max(0, s.seconds - .5 * t.dt);
            if (s.seconds <= 1e-9) {
                s.seconds = 0;
                s.reasons = [];
            }
        }
        s.previous = moderate.length > 0;
        s.observed = true;
    }
    const expired = moderate.length > 0 && s.seconds >= limit - 1e-9;
    return { revision: 'approach-observation-1', mode: hard.length || expired ? 'go-around' : moderate.length ? 'correcting' : s.seconds > 0 ? 'settling' : 'stable',
        seconds: s.seconds, limitSeconds: limit, reasons: hard.length ? hard : expired ? s.reasons : moderate.length ? moderate : s.reasons };
}
//# sourceMappingURL=approach-guard.js.map