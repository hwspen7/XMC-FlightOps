"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordGroundMotion = recordGroundMotion;
exports.qualifyGroundMotion = qualifyGroundMotion;
const gear_evidence_1 = require("./gear-evidence");
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const n = (v) => finite(v) ? v : null;
const between = (v, lo, hi) => finite(v) && v >= lo && v <= hi;
const surface = (s) => ['Pushback', 'Taxi out', 'Line up', 'Taxi in', 'Docking', 'Verifying parking brake', 'Parked', 'Runway exit', 'Exit hold', 'Runway vacated'].includes(s);
const stageKey = (s) => s.startsWith('Rollout') ? 'Rollout' : s;
const CAP = 90000;
const scope = 'Simulator ground motion, command continuity and raw gate-to-gate evidence; project screening, not aircraft certification.';
function recordGroundMotion(q, t, p, ops) {
    if (!surface(p.stage) && !p.stage.startsWith('Rollout'))
        return;
    const a = q.groundMotionEvidence ??= { revision: 'ground-motion-2', samples: [], overflow: false };
    if (a.samples.length >= CAP) {
        a.overflow = true;
        return;
    }
    a.samples.push({ clock: n(t.routeSimTimeSec), sequence: n(t.nativeSampleSequence), sourceUs: n(t.nativeSampleTimeUs), issuedMs: n(t.nativePathIssuedMs), stage: stageKey(p.stage), ground: n(t.onGround), active: n(t.routeActive), hold: n(t.routeHold), checks: n(t.routeChecks), speedKt: n(t.groundSpeedKnots),
        pitch: n(t.pitchDegrees), roll: n(t.rollDegrees), heading: n(t.headingDegrees), pitchRate: n(t.pitchRateDegreesPerSecond), rollRate: n(t.rollRateDegreesPerSecond), yawRate: n(t.yawRateDegreesPerSecond), normalG: n(t.normalLoadG), lateralM: n(p.lateralM),
        yawRequest: n(p.inputs.yaw), pitchRequest: n(p.inputs.pitch), rollRequest: n(p.inputs.roll), throttleRequest: n(p.inputs.throttle), brakeRequest: n(p.inputs.brakes), reverseRequest: n(p.inputs.reverse ?? 0),
        rudder: n(t.rudderRatio), pitchReadback: n(t.simJoystickPitchRatio), rollReadback: n(t.simJoystickRollRatio), throttleReadback: n(t.throttleRatio), brakeLeft: n(t.leftBrakeRatio), brakeRight: n(t.rightBrakeRatio), reverseDemand: n(t.routeReverseDemand), reverseStowed: n(t.routeReverseStowed), reverseLeft: n(t.routeReverseLeft), reverseRight: n(t.routeReverseRight), reverseHandle: n(t.routeReverseHandle),
        wheels: (0, gear_evidence_1.gearContact)(t) ?? null, tow: n(ops?.tow ?? 0), moment: n(ops?.moment ?? 0) });
}
function qualifyGroundMotion(r) {
    const failures = new Set(), missing = new Set(), fail = (v) => failures.add(v), miss = (v) => missing.add(v);
    const result = () => ({ status: failures.size ? 'fail' : missing.size ? 'unverified' : 'pass', failures: [...failures], missing: [...missing], scope });
    if (!r.completed)
        miss(r.surfaceMode === 'runway-to-pilot' ? 'Landing and low-speed pilot handover incomplete' : 'Gate-to-gate or surface route incomplete');
    const q = r.flightQuality, a = q?.groundMotionEvidence;
    if (!a || !['ld-r46-50-1', 'ground-motion-2'].includes(a.revision) || !Array.isArray(a.samples) || a.samples.length === 0 || a.overflow !== false || a.samples.length > CAP) {
        miss('Independent ground motion observations incomplete');
        return result();
    }
    const metrics = {};
    const order = ['Pushback', 'Taxi out', 'Line up', 'Rollout', 'Taxi in', 'Docking', 'Verifying parking brake', 'Parked', 'Runway exit', 'Exit hold', 'Runway vacated'];
    let previous, rank = -1, wheelKey, acceleration, parkedSince, parkedClock;
    let lastSource, lastAck, lastSeq, lastClock;
    for (const s of a.samples) {
        if (!s || !order.includes(s.stage)) {
            miss('Malformed ground motion observation');
            previous = undefined;
            continue;
        }
        const k = order.indexOf(s.stage);
        if (k < rank)
            fail('Ground motion stages regressed');
        rank = Math.max(rank, k);
        const values = [s.clock, s.sequence, s.speedKt, s.pitch, s.roll, s.heading, s.pitchRate, s.rollRate, s.yawRate, s.normalG, s.lateralM, s.yawRequest, s.pitchRequest, s.rollRequest, s.throttleRequest, s.brakeRequest, s.reverseRequest, s.rudder, s.pitchReadback, s.rollReadback, s.throttleReadback, s.brakeLeft, s.brakeRight, s.reverseDemand, s.reverseStowed, s.reverseLeft, s.reverseRight, s.reverseHandle, s.tow, s.moment];
        if (!values.every(finite) || !between(s.speedKt, 0, 600) || !Number.isSafeInteger(s.sequence) || !between(s.yawRequest, -1, 1) || !between(s.pitchRequest, -1, 1) || !between(s.rollRequest, -1, 1) || !between(s.throttleRequest, 0, 1) || !between(s.brakeRequest, 0, 1) || !between(s.reverseRequest, 0, 1) || !between(s.brakeLeft, 0, 1) || !between(s.brakeRight, 0, 1) || !between(s.rudder, -1, 1) || !between(s.pitchReadback, -1, 1) || !between(s.rollReadback, -1, 1) || !between(s.reverseLeft, 0, 1) || !between(s.reverseRight, 0, 1) || !between(s.reverseHandle, -1.02, 1.02) || !between(s.reverseDemand, 0, 1) || !between(s.normalG, 0, 3) || s.active !== 1 || s.hold !== 0 || s.ground !== 1 || !finite(s.checks) || !Number.isInteger(s.checks) || (s.checks & 9) !== 9) {
            miss('Raw ground motion and control readbacks unavailable');
            previous = undefined;
            acceleration = undefined;
            continue;
        }
        if (a.revision === 'ground-motion-2') {
            const source = s.sourceUs, ack = s.issuedMs, seq = s.sequence, clock = s.clock;
            const flightGap = previous?.stage === 'Line up' && s.stage === 'Rollout';
            if (!finite(source) || !Number.isSafeInteger(source) || source < 0 || !finite(ack) || !Number.isSafeInteger(ack) || ack < 0 || !finite(seq) || seq < 0 || !finite(clock) || clock < 0)
                miss('Independent ground capture identity unavailable');
            else {
                if ((lastSource !== undefined && (source <= lastSource || (!flightGap && source - lastSource > 450000))) || (lastAck !== undefined && ack < lastAck) || (lastSeq !== undefined && seq <= lastSeq) || (lastClock !== undefined && clock <= lastClock))
                    fail('Native ground capture or acknowledgement continuity contradicted');
                lastSource = source;
                lastAck = ack;
                lastSeq = seq;
                lastClock = clock;
            }
        }
        const w = s.wheels, ids = w ? [w.layout?.nose, w.layout?.left, w.layout?.right] : [];
        if (!w || ids.length !== 3 || ids.some(i => !Number.isInteger(i) || i < 0 || i >= 10) || new Set(ids).size !== 3 || [w.nose, w.left, w.right].some(x => typeof x !== 'boolean'))
            miss('Independent ground wheel geometry unavailable');
        else {
            const key = ids.join('/');
            if (wheelKey && wheelKey !== key)
                fail('Ground wheel identity changed');
            wheelKey = key;
            if (s.stage !== 'Rollout' && (!w.nose || !w.left || !w.right))
                fail('Ground surface wheel support lost');
        }
        const m = metrics[s.stage] ??= { samples: 0, seconds: 0, maxPitchRate: 0, maxRollRate: 0, maxYawRate: 0, maxNormalJerk: 0, maxSpeedAcceleration: 0, maxFilteredLongitudinalJerk: 0, maxYawCommandSlew: 0, maxBrakeCommandSlew: 0, maxThrottleCommandSlew: 0, maxCrossTrackM: 0 };
        m.samples++;
        m.maxPitchRate = Math.max(m.maxPitchRate, Math.abs(s.pitchRate));
        m.maxRollRate = Math.max(m.maxRollRate, Math.abs(s.rollRate));
        m.maxYawRate = Math.max(m.maxYawRate, Math.abs(s.yawRate));
        m.maxCrossTrackM = Math.max(m.maxCrossTrackM, Math.abs(s.lateralM));
        if (s.stage !== 'Rollout') {
            if (s.reverseRequest !== 0 || s.reverseDemand !== 0 || s.reverseStowed !== 1 || s.reverseLeft > .02 || s.reverseRight > .02 || s.reverseHandle < -.02)
                fail('Reverse active or unverified during surface motion');
            if (s.throttleRequest > .025 && s.brakeRequest > .025)
                fail('Conflicting surface throttle and brake requests');
            if (s.throttleRequest > .025 && (s.brakeLeft > .05 || s.brakeRight > .05))
                fail('Surface power requested before measured brake release');
            if (s.stage === 'Pushback' && (s.tow !== 0 || s.moment !== 0) && (s.brakeRequest > .05 || s.brakeLeft > .05 || s.brakeRight > .05 || ((s.checks ?? 0) & 4) !== 0))
                fail('Pushback force requested against measured brakes');
            if (s.stage !== 'Pushback' && (s.tow !== 0 || s.moment !== 0))
                fail('Pushback control retained after taxi handoff');
            if (m.maxPitchRate > 5 || m.maxRollRate > 5 || m.maxYawRate > 20)
                fail(s.stage + ': excessive measured ground body rate');
            if (s.speedKt > 13 * 1.94384449 || Math.abs(s.lateralM) > 30)
                fail(s.stage + ': surface speed or path bound exceeded');
        }
        if (previous) {
            const dt = s.clock - previous.clock;
            // A departure/arrival gap contains the airborne flight and is not a
            // continuous surface segment. All other gaps must be explicit failures.
            const flightGap = previous.stage === 'Line up' && s.stage === 'Rollout';
            if (!flightGap && (dt <= 0 || dt > .3 || s.sequence <= previous.sequence)) {
                miss('Ground motion observation continuity break');
                acceleration = undefined;
                parkedSince = undefined;
            }
            else if (!flightGap) {
                m.seconds += dt;
                const aRaw = (s.speedKt - previous.speedKt) / 1.94384449 / dt, filtered = acceleration === undefined ? aRaw : acceleration + dt / (.35 + dt) * (aRaw - acceleration);
                m.maxSpeedAcceleration = Math.max(m.maxSpeedAcceleration, Math.abs(aRaw));
                m.maxNormalJerk = Math.max(m.maxNormalJerk, Math.abs(s.normalG - previous.normalG) / dt);
                if (acceleration !== undefined)
                    m.maxFilteredLongitudinalJerk = Math.max(m.maxFilteredLongitudinalJerk, Math.abs(filtered - acceleration) / dt);
                acceleration = filtered;
                m.maxYawCommandSlew = Math.max(m.maxYawCommandSlew, Math.abs(s.yawRequest - previous.yawRequest) / dt);
                m.maxBrakeCommandSlew = Math.max(m.maxBrakeCommandSlew, Math.abs(s.brakeRequest - previous.brakeRequest) / dt);
                m.maxThrottleCommandSlew = Math.max(m.maxThrottleCommandSlew, Math.abs(s.throttleRequest - previous.throttleRequest) / dt);
                if (s.stage !== 'Rollout' && previous.stage === s.stage) {
                    if (m.maxNormalJerk > 8 || m.maxFilteredLongitudinalJerk > 8)
                        fail(s.stage + ': excessive measured ground jerk');
                    if (m.maxYawCommandSlew > 2 + 1e-6)
                        fail(s.stage + ': discontinuous steering command');
                }
            }
            else
                acceleration = undefined;
        }
        const parking = ['Verifying parking brake', 'Parked', 'Exit hold', 'Runway vacated'].includes(s.stage);
        if (parking && between(s.speedKt, 0, .35 * 1.94384449) && s.throttleRequest === 0 && s.brakeRequest >= .95 && s.brakeLeft >= .95 && s.brakeRight >= .95 && between(s.throttleReadback, 0, .025) && ((s.checks ?? 0) & 4) !== 0) {
            parkedSince ??= s.clock;
            if (s.stage === 'Parked' || s.stage === 'Runway vacated')
                parkedClock = s.clock;
        }
        else if (parking) {
            parkedSince = undefined;
            parkedClock = undefined;
            if (s.stage === 'Parked' || s.stage === 'Runway vacated')
                fail('Movement or released brakes after parking');
        }
        previous = s;
    }
    q.groundMotionMetrics = metrics;
    const out = r.surfaceMode === 'gate-to-gate' || r.surfaceMode === 'gate-to-runway', inbound = r.surfaceMode === 'gate-to-gate' || r.surfaceMode === 'runway-to-gate';
    const exit = r.surfaceMode === 'runway-to-exit';
    for (const name of [...(out ? ['Pushback', 'Taxi out', 'Line up'] : []), 'Rollout', ...(inbound ? ['Taxi in', 'Docking'] : []), ...(exit ? ['Runway exit', 'Exit hold'] : [])]) {
        if (!metrics[name] || metrics[name].samples < 2 || metrics[name].seconds < .1 - 1e-9)
            miss(name + ': independent ground motion coverage insufficient');
    }
    if ((inbound || exit) && (r.parking !== true || parkedSince === undefined || parkedClock === undefined || parkedClock - parkedSince < .5 - 1e-9))
        miss('Continuous ground parking hold unavailable');
    if (exit && a.samples.some(s => !['Rollout', 'Runway exit', 'Exit hold', 'Runway vacated'].includes(s.stage)))
        fail('Unexpected gate/tug phase in runway-exit mission');
    return result();
}
//# sourceMappingURL=ground-motion-evidence.js.map