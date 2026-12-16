"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.measureMotionCoverage = measureMotionCoverage;
const terminal_motion_1 = require("./terminal-motion");
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
// Rebuild the terminal attempt from the measured timebase. Do not credit
// a selected mode unless its measured rate and issued pitch agree.
function measureMotionCoverage(samples, contact, required) {
    const out = { frames: 0, verifiedFrames: 0, activeFrames: 0, sdkFrames: 0,
        activeFraction: 0, longestFallbackSeconds: 0, required, contradictions: 0, preContactMps: null };
    let start, previous, history = {};
    let outage = 0, total = 0, active = 0;
    for (const x of samples) {
        if (x === contact)
            break;
        out.preContactMps = null;
        if (x?.stage !== 'Flare' || x.ground !== 0 || !finite(x.clock)) {
            previous = undefined;
            history = {};
            continue;
        }
        out.frames++;
        start ??= x.clock;
        const elapsed = previous == null ? 0 : x.clock - previous;
        // Same float-clock tolerance as controllerClockStep, without accepting a gap.
        const dt = elapsed > .2 && elapsed <= .2005 ? .2 : elapsed;
        const duration = Math.max(0, Math.min(elapsed, x.clock - start - .75));
        if (previous == null || dt <= 0 || dt > .2) {
            history = {};
            if (previous != null)
                out.contradictions++;
        }
        previous = x.clock;
        const v = (0, terminal_motion_1.verifiedVertical)(history, x.mslM ?? NaN, x.localVy, (x.sinkFpm ?? NaN) * .00508, dt > 0 && dt <= .2 ? dt : .05, x.mslVelocityMps);
        out.preContactMps = v;
        const m = x.motionControl;
        const verified = v != null && finite(m?.verifiedVy) && Math.abs(m.verifiedVy - v) < .06 && history.source === m.verticalSource;
        if (verified) {
            out.verifiedFrames++;
            if (history.source === 'sdk')
                out.sdkFrames++;
        }
        const credited = verified && m?.controllerState === 'active' && m.requestSynchronized === true &&
            finite(m.runwayRoomSec) && m.runwayRoomSec > 3 && finite(x.pitchRequest) &&
            finite(m.limitedPitchCommand) && Math.abs(m.limitedPitchCommand - x.pitchRequest) < 1e-5;
        if (credited)
            out.activeFrames++;
        // The live verifier may have final-approach history. Allow acquisition
        // only at entry, never reset the allowance after a dropout.
        if (x.clock - start < .75)
            continue;
        if (m?.controllerState === 'active' && !credited)
            out.contradictions++;
        total += duration;
        if (credited) {
            active += duration;
            outage = 0;
        }
        else {
            outage += duration;
            out.longestFallbackSeconds = Math.max(out.longestFallbackSeconds, outage);
        }
    }
    out.activeFraction = total > 0 ? active / total : 0;
    return out;
}
//# sourceMappingURL=motion-coverage.js.map