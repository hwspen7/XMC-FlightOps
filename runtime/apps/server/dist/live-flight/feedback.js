"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLBACK_OBSERVATION_MS = void 0;
exports.feedbackIssue = feedbackIssue;
exports.startupMayWait = startupMayWait;
exports.stationaryLease = stationaryLease;
exports.recoveryMode = recoveryMode;
exports.nativeFaultName = nativeFaultName;
exports.nativeControlFaultName = nativeControlFaultName;
exports.flightClockStep = flightClockStep;
exports.reverseFrameIssue = reverseFrameIssue;
exports.nativeFrameIdentityIssue = nativeFrameIdentityIssue;
exports.controllerClockStep = controllerClockStep;
exports.requireControlDt = requireControlDt;
exports.discardReorderedFrame = discardReorderedFrame;
exports.deferContactDisagreement = deferContactDisagreement;
exports.callbackWindow = callbackWindow;
exports.callbackStep = callbackStep;
exports.catchUpSignal = catchUpSignal;
exports.enrouteGapStep = enrouteGapStep;
exports.resolvedRolloutFrame = resolvedRolloutFrame;
exports.unloadedLayout = unloadedLayout;
exports.releaseClockStep = releaseClockStep;
exports.releaseRebaseIssue = releaseRebaseIssue;
const gear_evidence_1 = require("./gear-evidence");
function feedbackIssue(t, now, age, sent, lastStamp) {
    if (t.routeActive !== 1)
        return 'Native physics state not active';
    if (!t.routeCapability)
        return 'Native physics capability unavailable';
    if ((t.routeFault ?? 0) !== 0)
        return 'Native physics fault: ' + nativeFaultName(t.routeFault);
    if (age == null || !Number.isFinite(age) || age < 0 || age > 300)
        return 'Heartbeat stale (' + String(age) + ' ms)';
    if (t.routeHold === 1)
        return 'Native stationary hold awaiting fresh command';
    const issued = t.nativePathIssuedMs;
    if (issued == null)
        return 'Command acknowledgement missing';
    if (now < issued)
        return 'Command acknowledgement is in the future';
    if (!sent.has(issued))
        return 'Command acknowledgement does not match sent commands (' + issued + ')';
    if (now - issued > 450)
        return 'Command acknowledgement stale (' + (now - issued) + ' ms)';
    const stamp = t.nativeSampleSequence ?? issued;
    if (stamp < lastStamp)
        return 'Out-of-order native sample (' + stamp + ' < ' + lastStamp + ')';
    return '';
}
function startupMayWait(t, age, elapsed, issue) {
    const flags = t.routeChecks ?? 0;
    return elapsed >= 0 && elapsed < 2500 &&
        t.routeActive === 1 && !!t.routeCapability &&
        (flags & 25) === 9 && t.onGround === 1 &&
        t.groundSpeedKnots != null && t.groundSpeedKnots >= 0 && t.groundSpeedKnots < 4 &&
        t.autopilotServosOn === 0 && t.autothrottleOn === 0 &&
        age != null && age >= 0 && age <= 300 &&
        (issue === 'Command acknowledgement missing' || issue.startsWith('Command acknowledgement stale') ||
            issue.startsWith('Command acknowledgement does not match sent commands'));
}
function stationaryLease(t, safeCommand) {
    return safeCommand && t.routeActive === 1 && !!t.routeCapability && (t.routeFault ?? 0) === 0 && ((t.routeChecks ?? 0) & 25) === 9 && t.onGround === 1 && t.groundSpeedKnots != null && Number.isFinite(t.groundSpeedKnots) && t.groundSpeedKnots >= 0 && t.groundSpeedKnots < 4 && t.autopilotServosOn === 0 && t.autothrottleOn === 0;
}
function recoveryMode(t, age, elapsed, sinceGood, problem, initial, safeCommand) {
    if (!problem || age == null || !Number.isFinite(age) || age < 0 || elapsed < 0 || sinceGood < 0)
        return 'stop';
    const transient = problem.startsWith('Heartbeat stale') || problem.startsWith('Command acknowledgement stale') || problem === 'Native stationary hold awaiting fresh command';
    const initialAck = initial && (problem === 'Command acknowledgement missing' || problem.startsWith('Command acknowledgement does not match sent commands'));
    if (!transient && !initialAck)
        return 'stop';
    if (t.routeActive !== 1 || !t.routeCapability || !((t.routeChecks ?? 0) & 1) || (t.routeFault ?? 0) !== 0)
        return 'stop';
    const stationary = stationaryLease(t, safeCommand);
    if (stationary && age <= 1800 && elapsed < (initial ? 2500 : 1800) && (initial || sinceGood < 1800))
        return 'brake-hold';
    // No new command is transmitted during a moving-aircraft recovery.
    const flags = (t.routeChecks ?? 0) & 25;
    const coupled = t.routeDirector === 1 || t.routeDirector === 2;
    if (!initial && transient && t.routeHold !== 1 && (coupled ? flags === 17 : flags === 9) && age <= 450 && sinceGood < 450 && elapsed < 450)
        return 'observe-only';
    return 'stop';
}
function nativeFaultName(code) {
    if (code == null)
        return 'unavailable';
    return ['none', 'aircraft-or-automation-changed', 'path-override-conflict', 'initialization-timeout', 'initial-command-timeout', 'input-acquisition-failed', 'simulator-paused', 'command-watchdog-expired', 'weather-application-failed', 'control-application-failed', 'start-rejected', 'runway-initialization-failed', 'session-command-conflict', 'simulator-clock-lock-failed', 'historical-environment-initialization-failed', 'incident-write-or-readback-failed'][code] ?? 'unknown';
}
function nativeControlFaultName(code) {
    return code == null ? 'unavailable' : ['none', 'input-ownership-conflict', 'fms-load-or-integrity', 'mcp-or-fms-entry-integrity', 'input-reacquisition', 'post-handoff-ownership-conflict', 'ground-tow', 'parking-interlock', 'external-tug', 'handoff-clock', 'foreign-reverse-state', 'reverse-stow-timeout', 'reverse-attempt-unverified'][code] ?? 'unknown';
}
function flightClockStep(current, previous, reset) {
    if (current == null || !Number.isFinite(current) || current < 0)
        throw Error('Simulator flight clock unavailable.');
    if (previous != null && current < previous)
        throw Error('Simulator flight clock reset during route.');
    if (previous == null || reset)
        return 0;
    return Math.min(0.2, current - previous);
}
/** Independent native clock and command acknowledgement for active reverse. */
function reverseFrameIssue(t, lastSequence, lastSource, sent) {
    const seq = t.nativeSampleSequence, source = t.nativeSampleTimeUs;
    if (seq == null || source == null || !Number.isSafeInteger(seq) || !Number.isSafeInteger(source) || seq < 0 || source < 0)
        return 'Native reverse source identity unavailable';
    if (seq < lastSequence || (lastSource !== null && seq === lastSequence && source !== lastSource))
        return 'Native reverse source identity regressed';
    if (lastSource !== null && seq > lastSequence && (source <= lastSource || source - lastSource > 450000))
        return 'Native reverse source clock discontinuity';
    if (!sent)
        return 'Native reverse acknowledgement has no matching request';
    if (t.routeReverseAttempt !== sent.attempt)
        return 'Native reverse attempt acknowledgement mismatch';
    if ((t.routeReverseDemand ?? 0) > 0 && (!Number.isFinite(t.routeReverseDemand) || sent.reverse <= 0 || Math.abs(t.routeReverseDemand - sent.reverse) > .025))
        return 'Native reverse demand acknowledgement mismatch';
    return '';
}
/** All physics phases require independent native capture identity. A server
 * acknowledgement is not a substitute for a native observation. */
function nativeFrameIdentityIssue(t, lastSequence, lastSource, stationaryResync = false) {
    const sequence = t.nativeSampleSequence, source = t.nativeSampleTimeUs;
    if (typeof sequence !== 'number' || typeof source !== 'number' || !Number.isSafeInteger(sequence) || !Number.isSafeInteger(source) || sequence < 0 || source < 0)
        return 'Native physics source identity unavailable';
    if (sequence < lastSequence)
        return 'Native physics sequence regressed';
    if (lastSource !== null) {
        if (sequence === lastSequence)
            return source === lastSource ? '' : 'Native physics duplicate sequence changed source time';
        if (source <= lastSource)
            return 'Native physics source clock regressed';
        if (source - lastSource > 450000 && !stationaryResync)
            return 'Native physics source clock discontinuity';
    }
    return '';
}
/** A derivative observation must use its own physical interval. Do not
 * manufacture intermediate samples or silently compress an excessive gap.
 * A stationary preparation lease may rebase without accruing dwell. */
function controllerClockStep(current, previous, stationaryRebase) {
    if (current == null || !Number.isFinite(current) || current < 0)
        throw Error('Simulator flight clock unavailable.');
    if (previous !== null && (!Number.isFinite(previous) || previous < 0 || current < previous))
        throw Error('Simulator flight clock reset during route.');
    if (previous === null || stationaryRebase)
        return 0;
    const dt = current - previous;
    // The simulator clock is exposed through a float DataRef.
    if (dt > .2005)
        throw Error('Simulator control interval exceeds observed controller limit.');
    return Math.min(.2, dt);
}
function requireControlDt(dt) {
    if (!Number.isFinite(dt) || dt < 0 || dt > .2)
        throw Error('Invalid simulator controller time step.');
    return dt;
}
// A genuinely older datagram may be discarded without advancing the
// controller, refreshing the native lease or treating it as a valid sample.
// Inconsistent identities, unknown ACKs, active reverse and lost ownership
// are not eligible. The wall and source budgets cannot renew on repeats.
function discardReorderedFrame(t, x) {
    const { now, age, lastFeedback, lastSequence, lastSource, lastApplied, sent, activeReverse } = x;
    const seq = t.nativeSampleSequence, source = t.nativeSampleTimeUs, ack = t.nativePathIssuedMs;
    if (activeReverse || t.routeActive !== 1 || !t.routeCapability || t.routeFault !== 0 || t.routeHold !== 0 || t.routeDirector === 1 || t.routeDirector === 2 || ((t.routeChecks ?? 0) & 25) !== 9 || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0)
        return false;
    if (age == null || !Number.isFinite(age) || age < 0 || age > 150 || !Number.isFinite(now) || !Number.isFinite(lastFeedback) || lastFeedback <= 0 || now < lastFeedback || now - lastFeedback >= 180)
        return false;
    if (!Number.isSafeInteger(lastSequence) || lastSource === null || !Number.isSafeInteger(lastSource) || !Number.isSafeInteger(lastApplied) || seq == null || source == null || ack == null || !Number.isSafeInteger(seq) || !Number.isSafeInteger(source) || !Number.isSafeInteger(ack))
        return false;
    return seq >= 0 && seq < lastSequence && source >= 0 && source < lastSource && lastSource - source <= 150000 && ack >= 0 && ack <= lastApplied && ack <= now && now - ack <= 450 && sent.has(ack);
}
function quietContact(t, x) {
    const { stage, now, lastFeedback, age, activeReverse, brakeRequest, spoilerRequest } = x;
    const within = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    if (!['Flare', 'Rollout', 'Landing bounce', 'Go-around'].includes(stage ?? ''))
        return false;
    if (activeReverse || !within(now - lastFeedback, 0, 200) || !within(lastFeedback, 1, Number.MAX_SAFE_INTEGER) || !within(age, 0, 150))
        return false;
    if (t.routeActive !== 1 || !t.routeCapability || t.routeFault !== 0 || t.routeHold !== 0 || t.routeDirector === 1 || t.routeDirector === 2 || ((t.routeChecks ?? 0) & 25) !== 9 || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0)
        return false;
    if (!within(t.aglFeet, 0, 20) || !within(t.pitchDegrees, -2, 10) || !within(t.rollDegrees, -8, 8) || !within(brakeRequest, 0, .12) || !within(spoilerRequest, 0, .2) || !within(t.leftBrakeRatio, 0, .12) || !within(t.rightBrakeRatio, 0, .12) || !within(t.speedbrakeRatio, 0, .2))
        return false;
    if (t.routeReverseStowed !== 1 || t.routeReverseDemand !== 0 || !within(t.routeReverseLeft, 0, .02) || !within(t.routeReverseRight, 0, .02) || !within(t.routeReverseHandle, -.025, .025))
        return false;
    return true;
}
function deferContactDisagreement(t, x) {
    if (!quietContact(t, x) || x.now - x.lastFeedback >= 180)
        return false;
    const observation = (0, gear_evidence_1.landingContactObservation)(t);
    return observation.status === 'contradictory' && !!observation.wheels && !observation.wheels.nose;
}
const valid = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
function enrouteEnvelope(t) {
    if (t.routeActive !== 1 || !t.routeCapability || t.routeHold !== 0 || t.routeFault !== 0 || t.routeControlFault !== 0 ||
        ((t.routeChecks ?? 0) & 25) !== 9 || !(t.routeDirector === 0 || t.routeDirector === 3) || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0 ||
        t.onGround !== 0 || t.engineRunningLeft !== 1 || t.engineRunningRight !== 1 || t.routeReverseStowed !== 1 || t.routeReverseDemand !== 0 ||
        t.routeFmsLegSync === 2 || !valid(t.aglFeet, 1500, 60000) || !valid(t.indicatedAirspeedKnots, 160, 320) ||
        !valid(t.pitchDegrees, -10, 18) || !valid(t.rollDegrees, -27, 27) || !valid(t.pitchRateDegreesPerSecond, -5, 5) ||
        !valid(t.rollRateDegreesPerSecond, -8, 8) || !valid(t.yawRateDegreesPerSecond, -5, 5) || !valid(t.normalLoadG, .7, 1.4) ||
        !valid(t.verticalSpeedFpm, -6000, 6000) || !valid(t.flapDeployRatio, 0, .04) ||
        ![t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].every(v => valid(v, 0, .05)) ||
        ![t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio].every(v => valid(v, -1, 1)) || !valid(t.throttleRatio, 0, 1))
        return false;
    const readings = [t.pilotIasKt, t.copilotIasKt, t.standbyIasKt];
    if (!readings.every(v => valid(v, 160, 320)))
        return false;
    const ias = readings;
    if (Math.max(...ias) - Math.min(...ias) > 8 || Math.abs(ias.slice().sort((a, b) => a - b)[1] - t.indicatedAirspeedKnots) > 10)
        return false;
    return true;
}
// This path is only for a measured interruption of X-Plane callbacks. A
// delayed packet, a stale ACK or a cumulative loop-gap maximum is not proof.
exports.CALLBACK_OBSERVATION_MS = 200;
const CALLBACK_GAP_MS = 1050;
// The matching native plugin can reserve the unused part of the original
// callback budget. Only the initial marker can establish this deadline.
function callbackWindow(t, lastClock, paired) {
    const ms = t.routeStallMs, window = t.routeStallWindowMs, clock = t.routeSimTimeSec;
    if (!paired && valid(ms, 300, CALLBACK_GAP_MS) && Number.isInteger(ms) && window === CALLBACK_GAP_MS - ms &&
        window > exports.CALLBACK_OBSERVATION_MS && t.routeStallWaitMs === 0 && t.routeStallAgeMs === 0 &&
        lastClock !== null && valid(clock, lastClock, lastClock + .10025))
        return window;
    return exports.CALLBACK_OBSERVATION_MS;
}
function callbackStep(t, x, onReject) {
    const ms = t.routeStallMs, a = x.anchor;
    const { nativeSampleSequence: seq, nativeSampleTimeUs: source, routeSimTimeSec: clock, nativePathIssuedMs: ack } = t;
    const silence = ms === 0 && !a && x.age != null && x.age > 300 && seq === x.lastSequence;
    if (!silence && !a && !ms)
        return 'normal';
    const reject = (reason) => { onReject?.(reason); return 'stop'; };
    const wall = x.now - x.lastFeedback;
    // Only the verified second member of a pair may use the cooldown.
    // Count accepted control frames between the two gaps, never silent time.
    const paired = x.lastRecovery > 0 && x.now - x.lastRecovery < 10000;
    const ready = x.briefRecoveryAt === x.lastRecovery && x.lastFeedback - x.lastRecovery >= 500 && (x.stableFrames ?? 0) >= 6;
    if (!x.eligible || !['Climb', 'Cruise', 'Descent'].includes(x.stage ?? '') || !enrouteEnvelope(t) ||
        !valid(t.aglFeet, 5000, 60000))
        return silence ? 'normal' : reject('ineligible flight state');
    if (x.recoveries >= 3 || (paired && !ready))
        return silence ? 'normal' : reject('recovery limit or cooldown');
    if (!valid(wall, 0, 1249) || x.lastFeedback <= 0 || !valid(x.lastClock, 0, 1e9) || !valid(x.lastSource, 0, Number.MAX_SAFE_INTEGER) ||
        !valid(clock, x.lastClock, x.lastClock + .30) || !valid(ack, x.lastApplied, x.lastFeedback + 150) ||
        !x.sent.has(ack) || !valid(source, x.lastSource, Number.MAX_SAFE_INTEGER) || !valid(seq, x.lastSequence, Number.MAX_SAFE_INTEGER) ||
        ![seq, source, ack].every(Number.isSafeInteger))
        return silence ? 'normal' : reject('invalid clock, identity or acknowledgement');
    if (silence)
        return clock === x.lastClock && source === x.lastSource && ack === x.lastApplied && valid(x.age, 301, 1249) ? 'silent' : reject('inconsistent silent frame');
    if (a && x.now >= a.deadline)
        return reject('observation deadline expired');
    if (!valid(ms, 300, 1050) || !Number.isInteger(ms) || seq <= x.lastSequence || source <= x.lastSource ||
        ack > x.now || x.now - ack > 1400)
        return reject('invalid stall marker or pre-stall command');
    // A poll can see the same accepted anchor until the native observation
    // window closes. It can only wait. New evidence still has to be fresh.
    const duplicate = a != null && seq === a.sequence;
    const window = a ? callbackWindow(a.telemetry, x.lastClock, paired) : exports.CALLBACK_OBSERVATION_MS;
    if (!valid(x.age, 0, duplicate ? window - 1 : 150))
        return reject('stale callback sample');
    const nativeWait = t.routeStallWaitMs ?? 0;
    const extended = !!a && !duplicate && nativeWait >= exports.CALLBACK_OBSERVATION_MS;
    const limit = duplicate || extended ? window : exports.CALLBACK_OBSERVATION_MS;
    if (!valid(nativeWait, 0, limit - 1) || nativeWait + x.age >= limit)
        return reject('native observation deadline expired');
    const sourceMs = (source - x.lastSource) / 1000;
    if (Math.abs(sourceMs - (wall - x.age)) > 150 || sourceMs < ms - 100 || (!extended && sourceMs > ms + 300))
        return reject('source and wall clocks disagree');
    if (!a)
        return clock - x.lastClock <= (paired ? .10025 : .2005) ? 'anchor' : reject('pre-anchor simulator interval exceeded');
    if (ms !== a.telemetry.routeStallMs || ack !== a.ack || seq < a.sequence || source < a.source || clock < a.clock)
        return reject('stall identity changed or time regressed');
    if (duplicate)
        return source === a.source && clock === a.clock && t.routeStallWaitMs === a.telemetry.routeStallWaitMs &&
            t.routeStallWindowMs === a.telemetry.routeStallWindowMs && t.routeStallAgeMs === a.telemetry.routeStallAgeMs ?
            'wait' : reject('duplicate sequence changed timing');
    if (extended) {
        // No third observation can substitute for the first post-anchor callback.
        // Both native clocks must show the second freeze, to within one telemetry period.
        const elapsed = (source - a.source) / 1000;
        if (window <= exports.CALLBACK_OBSERVATION_MS || t.routeStallWindowMs !== window || seq !== a.sequence + 1 ||
            t.routeStallAgeMs !== 0 || !Number.isInteger(nativeWait) || elapsed <= 0 || Math.abs(elapsed - nativeWait) > 25 ||
            clock <= a.clock || clock - a.clock > .10025)
            return reject('unverified consecutive callback freeze');
        return 'resume';
    }
    if (source <= a.source || source - a.source > 200500)
        return reject('invalid post-anchor source interval');
    if (clock === a.clock)
        return 'wait';
    return clock - a.clock <= .2005 ? 'resume' : reject('post-anchor simulator interval exceeded');
}
// A 1x setting does not guarantee a 1:1 ratio between the physics and
// monotonic capture clocks. Prefer processing each available measurement.
function catchUpSignal(t) {
    return valid(t.routeSceneryLoadAgeMs, 0, 1000) || valid(t.simRate, 1.5, 6);
}
// A second large advance cannot be used as a controller step. Require two
// clean adjacent native samples and independent evidence of accelerated
// physics before establishing a zero-duration baseline at the newer one.
function verifiedCatchUp(t, a, step, sourceUs) {
    const locked = (v) => v.routeClockReady === 1 && v.routeSimRateSet === 1 && v.routeGroundRateSet === 1 &&
        v.routeStallMs === 0 && valid(v.aglFeet, 5000, 60000);
    if (!locked(a.telemetry) || !locked(t) || !catchUpSignal(t) || t.nativeSampleSequence !== a.sequence + 1 ||
        !valid(step, 0, .30) || !valid(sourceUs, 25000, 200500))
        return false;
    // The plugin samples at most once per 25 ms. Bound the ratio as well as
    // both intervals so a normal-speed second gap or clock reset cannot pass.
    return valid(step * 1e6 / sourceUs, 1.5, 6);
}
function enrouteGapStep(t, x) {
    const clock = t.routeSimTimeSec, seq = t.nativeSampleSequence, source = t.nativeSampleTimeUs, ack = t.nativePathIssuedMs;
    if (!valid(clock, 0, 1e9) || !valid(x.lastClock, 0, 1e9) || clock < x.lastClock)
        return 'stop';
    const gap = clock - x.lastClock;
    if (!x.anchor && gap <= .2005)
        return 'normal';
    if (!x.eligible || !['Climb', 'Cruise', 'Descent'].includes(x.stage ?? '') || !valid(x.now - x.lastFeedback, 0, 449) || x.lastFeedback <= 0 || !valid(x.age, 0, 150) ||
        !enrouteEnvelope(t))
        return 'stop';
    if (!Number.isSafeInteger(seq) || !Number.isSafeInteger(source) || !Number.isSafeInteger(ack) ||
        !valid(seq, x.lastSequence + 1, Number.MAX_SAFE_INTEGER) || !valid(x.lastSource, 0, Number.MAX_SAFE_INTEGER) ||
        !valid(source, x.lastSource + 1, x.lastSource + 450000) || !valid(ack, x.lastApplied, x.now) || x.now - ack > 450)
        return 'stop';
    if (x.anchor) {
        const a = x.anchor;
        if (x.now >= a.deadline || seq < a.sequence || source < a.source || ack < a.ack || clock < a.clock)
            return 'stop';
        if (seq === a.sequence)
            return source === a.source && clock === a.clock && ack === a.ack ? 'wait' : 'stop';
        if (source <= a.source)
            return 'stop';
        if (clock === a.clock)
            return 'wait';
        const step = clock - a.clock, sourceUs = source - a.source;
        if (gap <= .45 && step <= .2005 && sourceUs <= 200500)
            return 'resume';
        if (!verifiedCatchUp(t, a, step, sourceUs))
            return 'stop';
        return step <= .2005 ? 'resume' : 'rebase';
    }
    // Retain the original 200.5 ms integration limit. Only a small gap can
    // supply an observation anchor, and only three isolated events per mission.
    if (gap > .30 || x.recoveries >= 3 || (x.lastRecovery > 0 && x.now - x.lastRecovery < 10000))
        return 'stop';
    return 'anchor';
}
function resolvedRolloutFrame(t, x, anchor, lastClock, lastSource, attempt) {
    if (x.stage !== 'Rollout' || !quietContact(t, x) || x.brakeRequest !== 0 || x.spoilerRequest !== 0 ||
        t.routeControlFault !== 0 || t.routeReverseReady !== 1 || t.routeReverseState !== 0 ||
        t.routeReverseAttempt !== attempt || !(t.routeDirector === 0 || t.routeDirector === 3))
        return false;
    const { routeSimTimeSec: clock, nativeSampleTimeUs: source, nativeSampleSequence: sequence, nativePathIssuedMs: ack } = t;
    if (clock == null || source == null || sequence == null || ack == null || lastClock == null || lastSource == null ||
        ![clock, lastClock, anchor.clock].every(Number.isFinite) ||
        ![source, sequence, ack, lastSource, anchor.sequence, anchor.source, anchor.ack].every(Number.isSafeInteger))
        return false;
    const contact = (0, gear_evidence_1.landingContactObservation)(t);
    return contact.status === 'verified' && !!contact.wheels && !contact.wheels.nose &&
        clock > anchor.clock && anchor.clock > lastClock && clock - lastClock <= .2005 &&
        source > anchor.source && anchor.source > lastSource && source - lastSource <= 200500 &&
        sequence > anchor.sequence && ack >= anchor.ack;
}
// During tire release the aggregate ground bit can lag all three tires.
// A conflicting frame may establish timing and wheel identity only. It must
// never advance the controller, assert liftoff, or refresh a command.
function unloadedLayout(t, x, attempt) {
    if (x.stage !== 'Rollout' || !quietContact(t, x) || t.routeControlFault !== 0 ||
        !(t.routeDirector === 0 || t.routeDirector === 3) || t.routeReverseReady !== 1 ||
        t.routeReverseState !== 0 || t.routeReverseAttempt !== attempt ||
        t.throttleRatio == null || Math.abs(t.throttleRatio) > .025 || !Number.isFinite(t.throttleRatio) ||
        t.aglFeet > 6 || t.pitchDegrees < 1 || t.pitchDegrees > 7 || Math.abs(t.rollDegrees) > 4)
        return;
    const wheels = (0, gear_evidence_1.landingContactObservation)(t).wheels;
    if (!wheels || wheels.left || wheels.right || wheels.nose)
        return;
    const { left, right, nose } = wheels.layout, forces = (0, gear_evidence_1.wheelForceObservation)(t);
    if (forces[left] === 0 && forces[right] === 0 && forces[nose] === 0)
        return [nose, left, right].join('/');
}
// A fresh airborne snapshot can reseed the controller without integrating
// across the conflict. Bound both clocks independently, including every hop.
function releaseClockStep(fromClock, fromSource, clock, source) {
    const sim = clock - fromClock, native = (source - fromSource) / 1e6;
    return Number.isSafeInteger(source) && Number.isSafeInteger(fromSource) &&
        sim > 0 && sim <= .1 && native > 0 && native <= .1 && Math.abs(sim - native) <= .005;
}
function releaseRebaseIssue(t, x, anchor, lastClock, lastSource, attempt) {
    const { routeSimTimeSec: clock, nativeSampleTimeUs: source, nativeSampleSequence: seq, nativePathIssuedMs: ack } = t;
    if (!anchor.unloadedLayout || t.onGround !== 0 || unloadedLayout(t, x, attempt) !== anchor.unloadedLayout)
        return 'Unloaded wheels, command limits or ownership unverified';
    if (clock == null || source == null || seq == null || ack == null || lastClock == null || lastSource == null ||
        ![seq, ack, anchor.sequence, anchor.ack].every(Number.isSafeInteger) || seq <= anchor.sequence || ack < anchor.ack ||
        !releaseClockStep(anchor.clock, anchor.source, clock, source))
        return 'Release identity or timing discontinuity';
    const sim = clock - lastClock, native = (source - lastSource) / 1e6, wall = (x.now - x.lastFeedback) / 1000;
    if (!(anchor.clock > lastClock && anchor.source > lastSource && sim <= .24 && native <= .24 &&
        Math.abs(sim - native) <= .005 && Math.abs(wall - native) <= .04))
        return 'Release clock budget or agreement exceeded';
    if (((t.routeChecks ?? 0) & 27) !== 11 || ((t.routeControlMatched ?? 0) & 304) !== 304 ||
        t.normalLoadG == null || !(t.normalLoadG >= .8 && t.normalLoadG <= 1.2) ||
        t.pitchRateDegreesPerSecond == null || !(Math.abs(t.pitchRateDegreesPerSecond) <= 2) ||
        t.mslVelocityMps == null || !(Math.abs(t.mslVelocityMps) <= 1.3))
        return 'Release motion or readback unverified';
    return '';
}
//# sourceMappingURL=feedback.js.map