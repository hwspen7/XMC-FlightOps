"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordLandingTransition = recordLandingTransition;
exports.recordLandingRollout = recordLandingRollout;
exports.captureLandingTerminal = captureLandingTerminal;
exports.alignedLandingPitchReadbackRate = alignedLandingPitchReadbackRate;
exports.qualifyRollout = qualifyRollout;
exports.qualifyLandingReport = qualifyLandingReport;
const motion_coverage_1 = require("./motion-coverage");
const landing_precision_1 = require("./landing-precision");
const landing_attempts_1 = require("./landing-attempts");
const contact_prediction_calibration_1 = require("./contact-prediction-calibration");
const recovery_flight_evidence_1 = require("./recovery-flight-evidence");
const gear_evidence_1 = require("./gear-evidence");
const landing_qualification_1 = require("./landing-qualification");
const ground_motion_evidence_1 = require("./ground-motion-evidence");
const surface_1 = require("./surface");
const route_1 = require("./route");
const manual_handover_1 = require("./manual-handover");
const guidance_shaping_1 = require("./guidance-shaping");
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const n = (v) => finite(v) ? v : null;
const between = (v, a, b) => finite(v) && v >= a && v <= b;
const mask = (v) => between(v, 0, 32767) && Number.isInteger(v);
const binary = (v) => v === 0 || v === 1;
const landing = (s) => ['Final approach', 'Flare', 'Landing bounce'].includes(s) || s.startsWith('Rollout');
const taxi = (s) => ['Taxi in', 'Docking', 'Verifying parking brake', 'Parked', 'Runway exit', 'Exit hold', 'Runway vacated'].includes(s);
const scope = 'X-Plane project landing and rollout evidence only; supplied observations are not authenticated provenance or flightworthiness.';
const CAP = 60000;
const TRANSITION_CAP = 12000;
function recordLandingTransition(q, t, stage, reason, decision, rejected = false) {
    const e = q.landingTransitionEvidence ??= { revision: 'ld-r12-18-1', samples: [], overflow: false };
    const frame = {
        mslM: finite(t.altitudeFeet) ? t.altitudeFeet * .3048 : null, mslVelocityMps: n(t.mslVelocityMps), localVy: n(t.localVy),
        clock: n(t.routeSimTimeSec), sequence: n(t.nativeSampleSequence), stage, reason, decision: decision ? { ...decision, reasons: [...decision.reasons] } : null,
        ground: n(t.onGround), aglFt: n(t.aglFeet), sinkFpm: n(t.verticalSpeedFpm), speedKt: n(t.groundSpeedKnots), pitchDeg: n(t.pitchDegrees), bankDeg: n(t.rollDegrees), normalG: n(t.normalLoadG), latitude: n(t.latitudeDegrees), longitude: n(t.longitudeDegrees), pitchRate: n(t.pitchRateDegreesPerSecond), pitchReadback: n(t.simJoystickPitchRatio), throttleReadback: n(t.throttleRatio), spoilerReadback: n(t.speedbrakeRatio), brakeLeft: n(t.leftBrakeRatio), brakeRight: n(t.rightBrakeRatio), reverseDemand: n(t.routeReverseDemand), reverseStowed: n(t.routeReverseStowed), wheels: (0, gear_evidence_1.gearContact)(t) ?? null
    };
    if (rejected) {
        e.rejected = frame;
        return;
    }
    if (e.samples.length >= TRANSITION_CAP) {
        e.overflow = true;
        return;
    }
    e.samples.push(frame);
}
function recordLandingRollout(q, t, p, remaining, reverseAck) {
    if (!landing(p.stage) && !(q.landingRolloutEvidence && taxi(p.stage)))
        return;
    const a = q.landingRolloutEvidence ??= { revision: 'ld12-2', samples: [], overflow: false };
    if (a.samples.length >= CAP) {
        a.overflow = true;
        return;
    }
    const observation = (0, gear_evidence_1.gearObservation)(t);
    a.samples.push({
        mslVelocityMps: p.stage === 'Flare' ? n(t.mslVelocityMps) : undefined,
        motionControl: p.stage === 'Flare' && p.flareController ? {
            controllerState: p.flareController.controllerState, verticalSource: p.flareController.verticalSource,
            verifiedVy: p.flareController.verifiedVy, limitedPitchCommand: p.flareController.limitedPitchCommand,
            requestSynchronized: p.flareController.requestSynchronized, runwayRoomSec: p.flareController.runwayRoomSec
        } : undefined,
        localVy: p.stage === 'Flare' ? n(t.localVy) : undefined, mslM: p.stage === 'Flare' && finite(t.altitudeFeet) ? t.altitudeFeet * .3048 : undefined,
        runwayLengthM: p.landingDecision?.outcome === 'touchdown' ? n(p.landingDecision.runwayLengthM) : undefined,
        approachPrecision: p.approachPrecision, attempt: p.attempts ?? 0, exitGuidance: p.exitGuidance, handoverDwellSeconds: p.handoverDwellSeconds, latitude: n(t.latitudeDegrees), longitude: n(t.longitudeDegrees), clock: n(t.routeSimTimeSec), sequence: n(t.nativeSampleSequence), stage: p.stage, ground: n(t.onGround), active: n(t.routeActive), hold: n(t.routeHold), checks: n(t.routeChecks), wheels: observation.contact, wheelObservation: { reason: observation.reason, source: observation.source, raw: observation.raw },
        speedKt: n(t.groundSpeedKnots), sinkFpm: n(t.verticalSpeedFpm), pitchDeg: n(t.pitchDegrees), bankDeg: n(t.rollDegrees), pitchRate: n(t.pitchRateDegreesPerSecond), normalG: n(t.normalLoadG),
        derotation: p.rolloutControl?.derotation,
        wheelForceN: (0, gear_evidence_1.wheelForceObservation)(t),
        flareContext: { aglFt: n(t.aglFeet), iasKt: n(t.indicatedAirspeedKnots), massKg: n(t.grossWeightKg), cgMac: n(t.cgPercentMac), flapRatio: n(t.flapDeployRatio), density: n(t.airDensity), aoaDeg: n(t.angleOfAttackDegrees), targetIasKt: n(p.targetKt), referenceKt: n(p.flareReferenceKt) },
        pitchRequest: n(p.inputs.pitch), pitchReadback: n(t.simJoystickPitchRatio), throttleRequest: n(p.inputs.throttle), throttleReadback: n(t.throttleRatio),
        brakeRequest: n(p.inputs.brakes), brakeLeft: n(t.leftBrakeRatio), brakeRight: n(t.rightBrakeRatio), spoilerRequest: n(p.inputs.spoiler), spoilerReadback: n(t.speedbrakeRatio),
        expected: n(t.routeControlExpected), matched: n(t.routeControlMatched), mismatch: n(t.routeControlMismatch),
        reverseSource: { sourceUs: n(t.nativeSampleTimeUs), issuedMs: n(t.nativePathIssuedMs), attempt: n(t.routeReverseAttempt), ackRequest: n(reverseAck?.reverse), ackAttempt: n(reverseAck?.attempt) },
        engineThrustN: [n(t.engThrust0), n(t.engThrust1)],
        reverseRequest: n(p.inputs.reverse), reverseHandle: n(t.routeReverseHandle), reverseDemand: n(t.routeReverseDemand), reverseReady: n(t.routeReverseReady), reverseState: n(t.routeReverseState), reverseStowed: n(t.routeReverseStowed), reverseLeft: n(t.routeReverseLeft), reverseRight: n(t.routeReverseRight),
        forwardThrottleReadback: n(p.rolloutControl?.forwardReadback), reversePhase: p.rolloutControl?.reversePhase,
        targetSinkFpm: n(p.targetVerticalFpm), targetPitch: n(p.targetPitch), decelEstimateMps2: n(p.rolloutControl?.decelMps2), targetDecelMps2: n(p.rolloutControl?.targetDecelMps2), predictedStopMarginM: n(p.rolloutControl?.stopMarginM), runwayRemainingM: n(remaining)
    });
}
function captureLandingTerminal(r, sim) {
    const a = r.flightQuality?.landingRolloutEvidence;
    if (!a)
        return;
    const t = sim.telemetry;
    const terminal = { latitude: n(t.latitudeDegrees), longitude: n(t.longitudeDegrees), session: n(sim.livePlugin?.session), fresh: sim.telemetryFresh === true, state: sim.livePlugin?.state ?? null, paused: sim.simPaused === true,
        active: n(t.routeActive), checks: n(t.routeChecks), fault: n(t.routeFault), ground: n(t.onGround), speedKt: n(t.groundSpeedKnots), ap: n(t.autopilotServosOn), autothrottle: n(t.autothrottleOn),
        reverseHandle: n(t.routeReverseHandle), reverseReady: n(t.routeReverseReady), reverseStowed: n(t.routeReverseStowed), reverseLeft: n(t.routeReverseLeft), reverseRight: n(t.routeReverseRight), wheels: (0, gear_evidence_1.gearContact)(t) ?? null };
    a.terminal = terminal;
}
const layout = (w) => w && [w.layout?.nose, w.layout?.left, w.layout?.right].every(x => Number.isInteger(x) && x >= 0 && x < 10) && new Set([w.layout.nose, w.layout.left, w.layout.right]).size === 3 && [w.nose, w.left, w.right].every(x => typeof x === 'boolean');
const allWheels = (w) => !!(layout(w) && w?.nose && w.left && w.right);
const stowed = (s) => s.reverseReady === 1 && s.reverseStowed === 1 && between(s.reverseLeft, 0, .02) && between(s.reverseRight, 0, .02);
const matched = (s, bits) => mask(s.expected) && mask(s.matched) && mask(s.mismatch) && (s.expected & bits) === bits && (s.matched & bits) === bits && (s.mismatch & bits) === 0;
// Native feedback can lag the just-computed request by one command.
// Reassociate only a proven consecutive pair; otherwise retain raw timing.
function alignedLandingPitchReadbackRate(older, previous, current) {
    if (!older || older.attempt !== previous.attempt || previous.attempt !== current.attempt)
        return null;
    if (![older, previous, current].every(s => landing(s.stage) && s.active === 1 && s.hold === 0 && matched(s, 2) && between(s.pitchRequest, -1, 1) && between(s.pitchReadback, -1, 1) && finite(s.clock) && finite(s.sequence)))
        return null;
    const a = older.reverseSource, b = previous.reverseSource, c = current.reverseSource;
    if (!a || !b || !c || ![a.sourceUs, b.sourceUs, c.sourceUs, a.issuedMs, b.issuedMs, c.issuedMs].every(v => finite(v) && Number.isSafeInteger(v) && v >= 0))
        return null;
    if (!(a.sourceUs < b.sourceUs && b.sourceUs < c.sourceUs && b.sourceUs - a.sourceUs <= 450000 && c.sourceUs - b.sourceUs <= 450000 && a.issuedMs < b.issuedMs && b.issuedMs < c.issuedMs))
        return null;
    if (!(older.sequence < previous.sequence && previous.sequence < current.sequence))
        return null;
    const priorDt = previous.clock - older.clock, dt = current.clock - previous.clock;
    if (!(priorDt > 0 && priorDt <= .3 && dt > 0 && dt <= .3))
        return null;
    if (Math.abs(previous.pitchReadback - older.pitchRequest) > 1e-5 || Math.abs(current.pitchReadback - previous.pitchRequest) > 1e-5)
        return null;
    return Math.max(Math.abs(current.pitchReadback - previous.pitchReadback), Math.abs(previous.pitchRequest - older.pitchRequest)) / priorDt;
}
function qualifyRollout(r, terrainReviews) {
    const failures = new Set(), missing = new Set();
    const fail = (s) => failures.add(s), miss = (s) => missing.add(s);
    const result = () => ({ status: failures.size ? 'fail' : missing.size ? 'unverified' : 'pass', failures: [...failures], missing: [...missing], scope });
    if (r.completed !== true)
        miss('Flight did not complete');
    if ((r.feedbackDiagnostics?.isolatedContactFrames ?? 0) > 0)
        miss('Near-ground contact disagreement isolated; continuous contact evidence incomplete');
    if (r.stopConfirmed !== true)
        miss('Native stop/release acknowledgement unavailable');
    const transition = r.flightQuality?.landingTransitionEvidence;
    if (transition) {
        if (transition.revision !== 'ld-r12-18-1' || transition.overflow !== false || !Array.isArray(transition.samples) || transition.samples.length > TRANSITION_CAP)
            miss('Landing transition observations incomplete');
        if (transition.rejected) {
            fail('Controller rejected a measured flight update');
            const x = transition.rejected;
            if (typeof x.stage === 'string' && x.stage.trim() && typeof x.reason === 'string' && x.reason.trim()) {
                const attempt = x.decision?.attempt;
                const identity = Number.isSafeInteger(attempt) && attempt >= 0 ? ' · attempt ' + attempt : '';
                fail('Measured update rejected [' + x.stage.slice(0, 80) + identity + ']: ' + x.reason.trim().slice(0, 500));
            }
        }
        if (Array.isArray(transition.samples)) {
            if (transition.samples.some(s => s?.decision?.outcome === 'recovery-contact' && !Number.isSafeInteger(s.decision.attempt)))
                miss('Go-around ground transition requires separate simulator recovery qualification');
            if (transition.samples.some(s => s?.decision?.outcome === 'touchdown' && finite(s.decision.performance?.actualReserveM) && s.decision.performance.actualReserveM < 0))
                fail('Measured stopping reserve exhausted at touchdown');
            if (transition.samples.some(s => !s || !finite(s.clock) || !finite(s.sequence) || !s.decision || !Array.isArray(s.decision.reasons) || s.decision.outcome === 'rejected-contact'))
                miss('Malformed landing transition observation');
        }
    }
    // Clear derived verdicts before recomputing, including missing archives.
    if (r.flightQuality) {
        delete r.flightQuality.motionCoverage;
        delete r.flightQuality.landingPrecision;
        delete r.flightQuality.recoveryFlightQualification;
        delete r.flightQuality.landingAttemptAudit;
    }
    const all = r.flightQuality?.landingRolloutEvidence;
    let a = all;
    if (all && Array.isArray(all.samples)) {
        if (all.overflow !== false || all.samples.length > CAP)
            miss('Landing/rollout observation buffer incomplete');
        const attempts = (0, landing_attempts_1.partitionLandingAttempts)(all.samples, transition, r.normalRecovery?.attempts);
        attempts.failures.forEach(fail);
        attempts.missing.forEach(miss);
        if (r.flightQuality)
            r.flightQuality.landingAttemptAudit = { attempts: attempts.segments.map((s, i) => ({ attempt: i, samples: s.length, firstClock: s[0]?.clock ?? null, lastClock: s.at(-1)?.clock ?? null, outcome: i < attempts.segments.length - 1 ? 'abandoned' : 'terminal' })), goArounds: attempts.boundaryCount };
        if (attempts.segments.length > 1) {
            a = { ...all, samples: attempts.segments.at(-1) };
            // Recompute the observed interval rather than assuming that a final landing
            // proves a completed circuit. HGT changed-route screening stays independent.
            const recovery = (0, recovery_flight_evidence_1.qualifyRecoveryFlight)(r, attempts.segments, attempts.boundaryCount, terrainReviews);
            if (r.flightQuality)
                r.flightQuality.recoveryFlightQualification = recovery;
            recovery.failures.forEach(fail);
            recovery.missing.forEach(miss);
            if (recovery.status !== 'pass')
                miss('Repeated recovery flight requires separate full mission qualification');
        }
    }
    if (Array.isArray(transition?.samples) && transition.samples.some(s => s?.decision?.outcome === 'recovery-contact') && r.flightQuality?.recoveryFlightQualification?.status !== 'pass')
        miss('Go-around ground transition requires separate simulator recovery qualification');
    if (!a || (a.revision !== 'ld12-1' && a.revision !== 'ld12-2') || !Array.isArray(a.samples) || a.samples.length === 0) {
        miss('LD-12 full landing/rollout observations unavailable');
        return result();
    }
    if (a.overflow !== false || a.samples.length > CAP)
        miss('Landing/rollout observation buffer incomplete');
    let lastPhysicalSource, lastPhysicalAck;
    let older, previous, contact, preContact, lastRoll;
    let reverseObserved = false, reverseStarted = false, reverseWithdrawn = false, brakesObserved = false, spoilerObserved = false, stowAfterReverse = false, stoppedSince, stopDuration = 0, initialSpeed;
    let approach = 0, flare = 0, rollout = 0, taxiObserved = false;
    let approachSeconds = 0, flareSeconds = 0, rolloutSeconds = 0;
    let wheelLayout, mainClock, bothClock, noseClock;
    let maxLoad = 0, maxPitchRate = 0, phaseRank = 0;
    const deepLanding = ['flare-response-10', 'flare-response-11', 'flare-response-12', 'flare-response-13', 'flare-response-14', 'flare-response-15', 'flare-response-16', 'flare-response-17', 'flare-response-18', 'flare-response-19', 'flare-response-20', 'flare-response-21', 'flare-response-22', 'flare-response-23', 'flare-response-24', 'flare-response-25', 'flare-response-26', 'flare-response-27', 'flare-response-28', 'flare-response-29'].includes(r.flightQuality?.landingControlRevision ?? '');
    const deepReverse = deepLanding || r.flightQuality?.landingControlRevision === 'flare-response-8' || r.flightQuality?.landingControlRevision === 'flare-response-9';
    let capturedFlareReference;
    const impactCovered = { left: false, right: false, nose: false };
    const strictReverse = deepReverse || r.flightQuality?.landingControlRevision === 'flare-response-7';
    let thrustSamples = 0, thrustSeconds = 0, peakThrustDifferenceN = 0, peakRelativeDifference = 0, priorThrustPair = false;
    let lastReverseSource, lastReverseIssued, lastReverseAttempt;
    let serverPeak = 0, nativePeak = 0, serverReduced = false, nativeReduced = false;
    const current = strictReverse || r.flightQuality?.landingControlRevision === 'flare-response-6';
    let requestStarted = false, requestWithdrawn = false, bilateralSeconds = 0, maxBilateralSeconds = 0;
    const lost = { left: false, right: false, nose: false };
    const impact = {};
    let parkingSince, parkingDuration = 0, parkedObserved = false;
    for (const s of a.samples.slice(0, CAP)) {
        if (!s || typeof s.stage !== 'string' || (!landing(s.stage) && !taxi(s.stage))) {
            miss('Malformed landing observation');
            continue;
        }
        if (!finite(s.clock) || s.clock < 0 || !finite(s.sequence) || !Number.isInteger(s.sequence) || s.sequence < 0 || s.active !== 1 || s.hold !== 0 || !binary(s.ground)) {
            miss('Invalid or inactive landing observation');
        }
        if (a.revision === 'ld12-2') {
            const src = s.reverseSource, source = src?.sourceUs, ack = src?.issuedMs;
            if (!finite(source) || !Number.isSafeInteger(source) || source < 0 || !finite(ack) || !Number.isSafeInteger(ack) || ack < 0 || !finite(s.sequence) || !Number.isSafeInteger(s.sequence))
                miss('Independent native capture identity unavailable');
            else {
                if (lastPhysicalSource !== undefined && (source <= lastPhysicalSource || source - lastPhysicalSource > 450000) || lastPhysicalAck !== undefined && ack < lastPhysicalAck)
                    fail('Native landing observation source or acknowledgement continuity contradicted');
                lastPhysicalSource = source;
                lastPhysicalAck = ack;
            }
        }
        const dt = finite(s.clock) && finite(previous?.clock) ? s.clock - previous.clock : null;
        const continuous = !!previous && dt !== null && dt > 0 && dt <= .3 && finite(s.sequence) && finite(previous.sequence) && s.sequence > previous.sequence;
        if (previous && !continuous) {
            miss('Landing/rollout observation continuity break');
            stoppedSince = parkingSince = undefined;
            stopDuration = parkingDuration = 0;
        }
        const rank = s.stage === 'Final approach' ? 1 : s.stage === 'Flare' ? 2 : s.stage === 'Landing bounce' ? 3 : s.stage.startsWith('Rollout') ? 3 : 4;
        if (rank < phaseRank)
            fail('Recorded landing phases out of order');
        if (rank > phaseRank + 1)
            miss('Recorded landing phase transition incomplete');
        phaseRank = Math.max(phaseRank, rank);
        if ((rank === 1 || rank === 2) && s.ground === 1)
            fail('Ground contact recorded during airborne approach or flare');
        if (rank === 4 && s.ground !== 1)
            fail('Arrival taxi without observed ground contact');
        if (!between(s.speedKt, 0, 600) || !finite(s.sinkFpm) || !finite(s.pitchDeg) || !finite(s.bankDeg) || !finite(s.pitchRate) || !finite(s.normalG) || !between(s.pitchReadback, -1, 1) || !finite(s.throttleReadback) || (landing(s.stage) && (!finite(s.targetSinkFpm) || !finite(s.targetPitch))))
            miss('Measured attitude, motion or control evidence unavailable');
        if ((current || r.flightQuality?.landingControlRevision === 'flare-response-5') && s.stage === 'Flare') {
            const f = s.flareContext;
            if (!f || !between(f.aglFt, 0, 1000) || !between(f.iasKt, 0, 600) || !between(f.massKg, 42000, 82000) || !between(f.cgMac, -20, 80) || !between(f.flapRatio, 0, 1) || !between(f.density, .05, 2) || !between(f.aoaDeg, -90, 90) || !between(f.targetIasKt, 0, 600))
                miss('Current flare configuration and native near-ground observations incomplete');
            if (deepLanding) {
                if (!f || !between(f.referenceKt, 1, 600))
                    miss('Measured flare attempt reference unavailable');
                else {
                    capturedFlareReference ??= f.referenceKt;
                    if (Math.abs(f.referenceKt - capturedFlareReference) > 1e-6)
                        fail('Measured flare reference changed within attempt');
                }
            }
        }
        if (s.stage !== 'Final approach' && !layout(s.wheels))
            miss('Independent wheel contact observations unavailable');
        if (current && rank <= 3 && !s.wheelObservation)
            miss('Current landing raw wheel geometry unavailable');
        if (s.wheelObservation) {
            const raw = s.wheelObservation.raw;
            if (!raw || ![raw.radius, raw.tireX, raw.attachX, raw.deploy, raw.ground].every(v => Array.isArray(v) && v.length === 10 && v.every(x => x === null || finite(x))))
                miss('Malformed raw wheel observation');
            else {
                const t = {};
                for (const [k, vs] of [['wheelRadius', raw.radius], ['wheelX', raw.tireX], ['wheelAttachX', raw.attachX], ['wheelDeploy', raw.deploy], ['wheelGround', raw.ground]])
                    for (let i = 0; i < 10; i++)
                        t[(k + i)] = vs[i];
                const observed = (0, gear_evidence_1.gearObservation)(t);
                const w = s.wheels, c = observed.contact;
                if (observed.reason !== s.wheelObservation.reason || observed.source !== s.wheelObservation.source || !!w !== !!c || (w && c && (!layout(w) || w.layout.nose !== c.layout.nose || w.layout.left !== c.layout.left || w.layout.right !== c.layout.right || w.nose !== c.nose || w.left !== c.left || w.right !== c.right)))
                    fail('Wheel contact summary contradicts raw wheel observations');
            }
        }
        if (current && continuous && previous && rank <= 3 && phaseRank <= 3) {
            if (!between(s.pitchRequest, -1, 1) || !between(previous.pitchRequest, -1, 1) || !between(s.pitchReadback, -1, 1) || !between(previous.pitchReadback, -1, 1))
                miss('Contact authority pitch evidence unavailable');
            else {
                const requestRate = Math.abs(s.pitchRequest - previous.pitchRequest) / dt;
                const rawRate = Math.abs(s.pitchReadback - previous.pitchReadback) / dt;
                const observedRate = rawRate > 2 + 1e-6 && a.revision === 'ld12-2' ? (alignedLandingPitchReadbackRate(older, previous, s) ?? rawRate) : rawRate;
                if (Math.max(requestRate, observedRate) > 2 + 1e-6)
                    fail('Measured landing pitch authority discontinuity');
            }
        }
        if (layout(s.wheels) && s.wheels && finite(s.clock)) {
            const w = s.wheels, key = [w.layout.nose, w.layout.left, w.layout.right].join('/');
            // A global ground bit is not independent wheel-contact evidence.
            if (binary(s.ground) && (s.ground === 1) !== (w.nose || w.left || w.right))
                fail('Global ground state contradicts independent wheel contact');
            wheelLayout ??= key;
            if (wheelLayout !== key)
                miss('Independent wheel layout changed during landing');
            if (w.left || w.right)
                mainClock ??= s.clock;
            if (w.left && w.right)
                bothClock ??= s.clock;
            if (w.nose) {
                noseClock ??= s.clock;
                if (mainClock === undefined || bothClock === undefined || noseClock <= mainClock || (deepLanding && noseClock <= bothClock))
                    fail('Recorded nose-first or simultaneous contact');
            }
            if (mainClock !== undefined && !w.left && !w.right)
                fail('Recorded main-wheel contact lost after touchdown');
            if (current) {
                if (noseClock !== undefined && !w.nose)
                    lost.nose = true;
                if (lost.nose && w.nose)
                    fail('Recorded nose-wheel recontact after liftoff');
                if (w.nose && (!w.left || !w.right))
                    fail('Recorded nose contact without bilateral main support');
                if (continuous && previous && layout(previous.wheels) && previous.wheels && [previous.wheels.layout.nose, previous.wheels.layout.left, previous.wheels.layout.right].join('/') === key) {
                    for (const axis of ['left', 'right', 'nose']) {
                        const force = s.wheelForceN?.[w.layout[axis]];
                        if (axis !== 'nose' && impact[axis] && !w[axis])
                            lost[axis] = true;
                        if (axis !== 'nose' && lost[axis] && w[axis])
                            fail('Recorded individual main-wheel recontact: ' + axis);
                        const validImpact = Array.isArray(s.wheelForceN) && s.wheelForceN.length === 10 && finite(force) && finite(s.normalG) && finite(s.pitchRate);
                        if (deepLanding && impact[axis] && !impactCovered[axis] && s.clock - impact[axis].clock >= .3 - 1e-9) {
                            if (validImpact && dt <= .15 + 1e-9 && impact[axis].observedSeconds >= .15 - 1e-9)
                                impactCovered[axis] = true;
                            else
                                miss('Incomplete wheel impact sampling window: ' + axis);
                        }
                        if (!previous.wheels[axis] && w[axis] && !impact[axis]) {
                            if (!validImpact || (deepLanding && dt > .15 + 1e-9))
                                miss('Independent wheel impact observation unavailable: ' + axis);
                            else
                                impact[axis] = { clock: s.clock, bracketMs: dt * 1000, forceN: force, normalG: s.normalG, pitchRateDegS: s.pitchRate, peakAbsForceN: Math.abs(force), peakNormalG: s.normalG, peakAbsPitchRateDegS: Math.abs(s.pitchRate), samples: 1, observedSeconds: 0 };
                        }
                        else {
                            const event = impact[axis];
                            if (event && s.clock - event.clock <= .3 + 1e-9) {
                                if (!validImpact || (deepLanding && dt > .15 + 1e-9))
                                    miss('Incomplete wheel impact sampling window: ' + axis);
                                else {
                                    event.samples++;
                                    event.observedSeconds = s.clock - event.clock;
                                    event.peakAbsForceN = Math.max(event.peakAbsForceN, Math.abs(force));
                                    event.peakNormalG = Math.max(event.peakNormalG, s.normalG);
                                    event.peakAbsPitchRateDegS = Math.max(event.peakAbsPitchRateDegS, Math.abs(s.pitchRate));
                                }
                            }
                        }
                    }
                }
            }
        }
        if (!mask(s.expected) || !mask(s.matched) || !mask(s.mismatch) || (s.matched & s.mismatch) !== 0 || ((s.matched | s.mismatch) & ~s.expected) !== 0)
            miss('Invalid actuator readback masks');
        if (s.reverseReady !== 1 || !between(s.reverseLeft, 0, 1) || !between(s.reverseRight, 0, 1) || !between(s.reverseDemand, 0, 1))
            miss('Independent reverse demand/deployment evidence unavailable');
        if (s.ground === 0) {
            if (finite(s.reverseDemand) && s.reverseDemand > 0)
                fail('Native reverse demand observed airborne');
            if ((finite(s.reverseLeft) && s.reverseLeft > .02) || (finite(s.reverseRight) && s.reverseRight > .02))
                fail('Reverser deployment observed airborne');
        }
        if (deepReverse) {
            const src = s.reverseSource;
            const integer = (v) => finite(v) && Number.isSafeInteger(v) && v >= 0;
            if (!src || !integer(src.sourceUs) || !integer(src.issuedMs) || !between(src.attempt, 0, 4) || !integer(src.attempt) || !between(src.ackAttempt, 0, 4) || !integer(src.ackAttempt) || !between(src.ackRequest, 0, 1))
                miss('Current reverse source and acknowledged request unavailable');
            else {
                if ((lastReverseSource !== undefined && (src.sourceUs <= lastReverseSource || src.sourceUs - lastReverseSource > 450000)) || (lastReverseIssued !== undefined && src.issuedMs < lastReverseIssued) || (lastReverseAttempt !== undefined && src.attempt < lastReverseAttempt) || src.attempt !== src.ackAttempt)
                    fail('Native reverse source or attempt continuity contradicted');
                if ((s.reverseDemand ?? 0) > 0 && Math.abs(s.reverseDemand - src.ackRequest) > .025)
                    fail('Native reverse demand contradicts acknowledged request');
                lastReverseSource = src.sourceUs;
                lastReverseIssued = src.issuedMs;
                lastReverseAttempt = src.attempt;
            }
            const request = s.reverseRequest ?? 0, demand = s.reverseDemand ?? 0;
            if (request < serverPeak - 1e-5)
                serverReduced = true;
            if (demand < nativePeak - 1e-5)
                nativeReduced = true;
            if (serverReduced && finite(previous?.reverseRequest) && request > previous.reverseRequest + 1e-5)
                fail('Server reverse magnitude renewed after reduction');
            if (nativeReduced && finite(previous?.reverseDemand) && demand > previous.reverseDemand + 1e-5)
                fail('Native reverse magnitude renewed after reduction');
            serverPeak = Math.max(serverPeak, request);
            nativePeak = Math.max(nativePeak, demand);
            const deployed = s.reverseState === 2 && between(s.reverseLeft, .9, 1) && between(s.reverseRight, .9, 1) && (s.reverseDemand ?? 0) > 0;
            if (deployed) {
                const pair = s.engineThrustN;
                if (!pair || !Array.isArray(pair) || pair.length !== 2 || !finite(pair[0]) || !finite(pair[1])) {
                    miss('Independent bilateral engine thrust observations unavailable');
                    priorThrustPair = false;
                }
                else {
                    const magnitude = Math.max(Math.abs(pair[0]), Math.abs(pair[1])), difference = Math.abs(pair[0] - pair[1]);
                    if (magnitude === 0) {
                        miss('Independent bilateral engine thrust observations unavailable');
                        priorThrustPair = false;
                    }
                    else if (pair[0] === 0 || pair[1] === 0 || Math.sign(pair[0]) !== Math.sign(pair[1])) {
                        fail('Observed bilateral engine thrust response inconsistent');
                        priorThrustPair = false;
                    }
                    else {
                        thrustSamples++;
                        if (priorThrustPair && continuous)
                            thrustSeconds += dt;
                        priorThrustPair = true;
                        peakThrustDifferenceN = Math.max(peakThrustDifferenceN, difference);
                        peakRelativeDifference = Math.max(peakRelativeDifference, difference / magnitude);
                    }
                }
            }
            else
                priorThrustPair = false;
        }
        if (strictReverse) {
            if (!between(s.reverseHandle, -1.02, 1.02) || !between(s.reverseDemand, 0, 1) || !between(s.reverseLeft, 0, 1) || !between(s.reverseRight, 0, 1) || !between(s.reverseState, 0, 5) || !binary(s.reverseStowed))
                miss('Signed native reverse lifecycle observation unavailable');
            else if (!(0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: s.reverseState, demand: s.reverseDemand, handle: s.reverseHandle, left: s.reverseLeft, right: s.reverseRight, stowed: s.reverseStowed === 1 }))
                fail('Signed reverse handle or bilateral deployment contradicts native lifecycle');
            if ((s.reverseRequest ?? 0) > 0) {
                if (requestWithdrawn)
                    fail('Server reverse request reactivated after withdrawal');
                requestStarted = true;
            }
            else if (requestStarted)
                requestWithdrawn = true;
            if (((s.reverseRequest ?? 0) > 0 || (s.reverseDemand ?? 0) > 0) && (!finite(s.throttleRequest) || s.throttleRequest > .025))
                fail('Forward throttle requested during reverse lifecycle');
            const bilateral = s.reverseState === 2 && between(s.reverseDemand, .000001, 1) && between(s.reverseLeft, .9, 1) && between(s.reverseRight, .9, 1) && between(s.reverseHandle, -1.02, 0) && Math.abs(s.reverseHandle + s.reverseDemand) <= .025;
            if (bilateral && continuous && previous?.reverseState === 2)
                bilateralSeconds += dt;
            else
                bilateralSeconds = 0;
            maxBilateralSeconds = Math.max(maxBilateralSeconds, bilateralSeconds);
        }
        if (s.reverseState === 5)
            fail('Native reverse actuator fault observed');
        if (s.ground === 1 && finite(s.reverseDemand) && s.reverseDemand > 0 && layout(s.wheels) && (!s.wheels.left || !s.wheels.right))
            fail('Native reverse demand without both main wheels in contact');
        if (s.stage === 'Final approach') {
            approach++;
            if (previous?.stage === s.stage && dt !== null && dt > 0 && dt <= .3)
                approachSeconds += dt;
        }
        if (s.stage === 'Flare') {
            flare++;
            if (previous?.stage === s.stage && dt !== null && dt > 0 && dt <= .3)
                flareSeconds += dt;
        }
        if (s.stage === 'Landing bounce')
            fail('Airborne interval after touchdown observed');
        if (s.stage.startsWith('Rollout')) {
            rollout++;
            lastRoll = s;
            if (previous?.stage.startsWith('Rollout') && dt !== null && dt > 0 && dt <= .3)
                rolloutSeconds += dt;
            if (s.ground !== 1)
                fail('Rollout without observed ground contact');
            if (!contact && previous?.ground === 0 && s.ground === 1 && dt !== null && dt > 0 && dt <= .3) {
                contact = s;
                preContact = previous;
                initialSpeed = s.speedKt ?? undefined;
            }
            if (!between(s.brakeLeft, 0, 1) || !between(s.brakeRight, 0, 1) || !between(s.spoilerReadback, 0, 1) || !between(s.brakeRequest, 0, 1) || !between(s.spoilerRequest, 0, 1))
                miss('Rollout brake/spoiler observation unavailable');
            if (!between(s.reverseReady, 0, 1) || s.reverseReady !== 1 || !between(s.reverseDemand, 0, 1) || !between(s.reverseState, 0, 5) || !Number.isInteger(s.reverseState) || !binary(s.reverseStowed) || !between(s.reverseLeft, 0, 1) || !between(s.reverseRight, 0, 1) || !between(s.reverseRequest, 0, 1))
                miss('Independent reverse demand/deployment evidence unavailable');
            if (mask(s.mismatch) && (s.mismatch & 304) !== 0)
                fail('Native brake or spoiler readback mismatch observed');
            if (s.reverseStowed === 1 && ((finite(s.reverseLeft) && s.reverseLeft > .02) || (finite(s.reverseRight) && s.reverseRight > .02)))
                fail('Reverse stow contradicts deployment readback');
            if (continuous && finite(s.reverseDemand)) {
                if (s.reverseDemand > 0) {
                    if (reverseWithdrawn)
                        fail('Native reverse demand reactivated after withdrawal');
                    reverseStarted = true;
                }
                else if (reverseStarted)
                    reverseWithdrawn = true;
            }
            if (current || r.flightQuality?.landingControlRevision === 'flare-response-4' || r.flightQuality?.landingControlRevision === 'flare-response-5' || s.reversePhase !== undefined) {
                if (!['waiting', 'deploying', 'deployed', 'stowing', 'stowed', 'blocked'].includes(s.reversePhase ?? '') || s.forwardThrottleReadback === undefined)
                    miss('Revised reverse lifecycle evidence unavailable');
                else if (s.forwardThrottleReadback !== (0, guidance_shaping_1.forwardThrottleObservation)(s.throttleReadback, s.reverseState, s.reverseDemand, strictReverse ? s.reverseHandle ?? null : undefined))
                    fail('Resolved forward throttle contradicts native demand and raw throttle observation');
                if (s.reverseDemand != null && s.reverseDemand > 0 && s.forwardThrottleReadback !== 0)
                    miss('Forward throttle idle not independently resolved during reverse');
            }
            if (s.reverseDemand != null && s.reverseDemand > 0 && s.reverseReady === 1 && between(s.reverseLeft, .9, 1) && between(s.reverseRight, .9, 1))
                reverseObserved = true;
            if (reverseObserved && stowed(s))
                stowAfterReverse = true;
            if (matched(s, 48) && between(s.brakeLeft, .05, 1) && between(s.brakeRight, .05, 1))
                brakesObserved = true;
            if (matched(s, 256) && between(s.spoilerReadback, .95, 1))
                spoilerObserved = true;
            const e = s.exitGuidance;
            // A low-speed steady approach has no instantaneous measured stopping-distance estimate.
            // Require explicit geometry, a bounded target and a real turn-in; do not invent a margin.
            const exitTravel = r.surfaceMode === 'runway-to-exit' && e?.revision === 'exit-profile-1' && ['approach', 'turn-in'].includes(e.phase) && between(s.speedKt, 0, 15 * 1.94384449) && between(e.targetMps, 0, 11) && finite(e.gapM) && finite(e.remainingM) && e.gapM >= -5 && e.remainingM >= 0;
            const manualCoast = r.surfaceMode === 'runway-to-pilot' && s.stage === 'Rollout · pilot handover' && between(s.speedKt, 0, 12 * 1.94384449) && finite(s.runwayRemainingM) && s.runwayRemainingM >= 180 && allWheels(s.wheels) && stowed(s) && s.reverseDemand === 0;
            if ((contact && finite(contact.clock) && finite(s.clock) && s.clock - contact.clock > 1.5 && !finite(s.predictedStopMarginM) && !exitTravel && !manualCoast) || !finite(s.targetDecelMps2) || !finite(s.decelEstimateMps2) || !finite(s.runwayRemainingM))
                miss('Rollout distance/deceleration observation unavailable');
            else if (s.runwayRemainingM < 0)
                fail('Observed rollout exceeded runway endpoint');
            if (finite(s.normalG))
                maxLoad = Math.max(maxLoad, s.normalG);
            if (finite(s.pitchRate))
                maxPitchRate = Math.max(maxPitchRate, Math.abs(s.pitchRate));
            const held = between(s.speedKt, 0, .35 * 1.94384449) && allWheels(s.wheels) && stowed(s) && matched(s, 48) && between(s.brakeLeft, .95, 1) && between(s.brakeRight, .95, 1) && between(s.throttleReadback, 0, .025) && s.reverseDemand === 0;
            if (held && finite(s.clock)) {
                stoppedSince ??= s.clock;
                stopDuration = s.clock - stoppedSince;
            }
            else {
                stoppedSince = undefined;
                stopDuration = 0;
            }
        }
        else if (taxi(s.stage)) {
            taxiObserved = true;
            if (!stowed(s) || s.reverseDemand !== 0)
                miss('Arrival taxi reverse stow not independently verified');
            if (!layout(s.wheels) || !allWheels(s.wheels))
                miss('Arrival taxi wheel contact evidence unavailable');
            if (mask(s.mismatch) && (s.mismatch & 304) !== 0)
                fail('Native brake or spoiler readback mismatch observed');
            const parking = (s.stage === 'Verifying parking brake' || s.stage === 'Parked' || s.stage === 'Exit hold' || s.stage === 'Runway vacated') && mask(s.checks) && (s.checks & 4) === 4 && s.ground === 1 && allWheels(s.wheels) && stowed(s) && s.reverseDemand === 0 && between(s.speedKt, 0, .35 * 1.94384449) && between(s.throttleReadback, 0, .025);
            if (parking && finite(s.clock)) {
                parkingSince ??= s.clock;
                parkingDuration = s.clock - parkingSince;
                parkedObserved = s.stage === 'Parked' || s.stage === 'Runway vacated';
            }
            else {
                parkingSince = undefined;
                parkingDuration = 0;
                parkedObserved = false;
            }
        }
        older = previous;
        previous = s;
    }
    if (approach < 5 || flare < 5 || rollout < 5 || approachSeconds < 5 - 1e-6 || flareSeconds < .5 - 1e-6 || rolloutSeconds < 1)
        miss('Final approach, flare and full rollout observations required');
    if (!contact || !preContact)
        miss('Continuous airborne-to-ground touchdown observation unavailable');
    else {
        const td = r.flightQuality?.touchdown;
        if (!td || !finite(preContact.sinkFpm) || !finite(contact.normalG))
            miss('Touchdown summary cannot be corroborated');
        else {
            if (!finite(td.sinkFpm) || Math.abs(td.sinkFpm - preContact.sinkFpm) > 1 || !finite(td.normalG) || Math.abs(td.normalG - contact.normalG) > .02 || !finite(contact.pitchDeg) || !finite(td.pitchDeg) || Math.abs(td.pitchDeg - contact.pitchDeg) > .1 || !finite(contact.bankDeg) || !finite(td.bankDeg) || Math.abs(td.bankDeg - contact.bankDeg) > .1)
                fail('Touchdown summary contradicts recorded observations');
            if (preContact.sinkFpm < -360 || preContact.sinkFpm > 0)
                fail('Recorded touchdown sink outside project target');
            if (contact.normalG > 1.5 || contact.normalG <= 0)
                fail('Recorded touchdown load outside project target');
        }
    }
    if (!finite(mainClock) || !finite(bothClock) || !finite(noseClock))
        miss('Raw main and nose wheel contact sequence incomplete');
    else {
        const g = r.flightQuality?.gearEvidence;
        if (!g || !finite(g.mainContactSeconds) || !finite(g.bothMainContactSeconds) || !finite(g.noseContactSeconds))
            miss('Wheel contact summary cannot be corroborated');
        else if (Math.abs(g.mainContactSeconds - mainClock) > .3 || Math.abs(g.bothMainContactSeconds - bothClock) > .3 || Math.abs(g.noseContactSeconds - noseClock) > .3 || Math.abs((r.flightQuality?.derotationSeconds ?? Infinity) - (noseClock - mainClock)) > .3)
            fail('Wheel contact summary contradicts recorded observations');
    }
    if (r.flightQuality && ['flare-response-17', 'flare-response-18', 'flare-response-19', 'flare-response-20', 'flare-response-21', 'flare-response-22', 'flare-response-23', 'flare-response-24', 'flare-response-25', 'flare-response-26', 'flare-response-27', 'flare-response-28', 'flare-response-29'].includes(r.flightQuality.landingControlRevision ?? '') && contact) {
        // Station is independently rejectable even after an interrupted rollout.
        const length = contact.runwayLengthM;
        if (finite(length) && length > 0 && finite(contact.runwayRemainingM)) {
            const station = length - contact.runwayRemainingM;
            if (!finite(r.touchdown?.along))
                miss('Touchdown station summary unavailable');
            else if (Math.abs(r.touchdown.along - station) > 1)
                fail('Touchdown station contradicts runway distance');
            if (['flare-response-19', 'flare-response-20', 'flare-response-21', 'flare-response-22', 'flare-response-23', 'flare-response-24', 'flare-response-25', 'flare-response-26', 'flare-response-27', 'flare-response-28', 'flare-response-29'].includes(r.flightQuality.landingControlRevision ?? '') && length >= 2700) {
                const zone = (0, landing_precision_1.precisionZone)(length);
                if (station < zone.earlyM || station > zone.lateM)
                    fail('Main-wheel contact outside 350-600 m precision target');
            }
            if (station < 0 || station > (0, landing_precision_1.precisionZone)(length).endM)
                fail('Main-wheel touchdown outside project touchdown zone');
        }
        const projected = ['flare-response-20', 'flare-response-21', 'flare-response-22', 'flare-response-23', 'flare-response-24', 'flare-response-25', 'flare-response-26', 'flare-response-27', 'flare-response-28', 'flare-response-29'].includes(r.flightQuality.landingControlRevision ?? '');
        if (projected && r.surfaceMode === 'runway-to-pilot') {
            const plan = Array.isArray(transition?.samples) ? transition.samples.find(x => x?.clock === contact?.clock && x?.decision?.outcome === 'touchdown')?.decision?.performance : undefined;
            if (!finite(length) || length <= 0)
                miss('Runway length unavailable for motion review');
            if (!plan?.surfaceObserved)
                miss('Touchdown surface evidence unavailable for motion review');
            const required = finite(length) && length >= 2700 && plan?.degradedSurface !== true && plan?.short !== true;
            const coverage = (0, motion_coverage_1.measureMotionCoverage)(a.samples, contact, required);
            r.flightQuality.motionCoverage = coverage;
            if (coverage.contradictions)
                fail('Flare motion feedback contradicts measured rate or issued pitch');
            if (required) {
                if (coverage.sdkFrames < coverage.frames * .8)
                    miss('Native MSL projection not independently verified');
                if (coverage.activeFraction < .8 || coverage.longestFallbackSeconds > .5 + 1e-6)
                    fail('Insufficient verified flare motion control');
            }
            if (!finite(coverage.preContactMps))
                miss('Pre-contact MSL vertical motion unavailable');
            else if (coverage.preContactMps < -250 * .00508 || coverage.preContactMps > 0)
                fail('MSL touchdown sink outside 250 fpm target');
            if (finite(preContact?.sinkFpm) && preContact.sinkFpm < -250)
                fail('Indicated touchdown sink exceeds 250 fpm target');
            if (finite(contact.pitchDeg) && contact.pitchDeg < 2)
                fail('Main-wheel contact pitch below 2 deg project target');
            if (finite(noseClock) && finite(contact.clock) && noseClock - contact.clock < 1)
                fail('Nose gear contacted within first second');
        }
        const m = finite(noseClock) ? (0, landing_precision_1.measurePrecision)(a.samples, contact, noseClock) : undefined;
        if (!m)
            miss('Touchdown position or derotation measurements unavailable');
        else {
            r.flightQuality.landingPrecision = m;
            if (projected) {
                const rate = r.flightQuality.motionCoverage?.preContactMps;
                m.verticalFpm = finite(rate) ? rate / .00508 : null;
                m.rawLocalFpm = finite(preContact?.localVy) ? preContact.localVy / .00508 : null;
                if (r.surfaceMode === 'runway-to-pilot') {
                    if (m.maxPitchDropHalfSec > 1 || m.levelSeconds != null && m.levelSeconds < 1)
                        fail('Early main-wheel pitch hold lost');
                    if ((m.peakImpactG ?? 0) > 1.5)
                        fail('Initial main-wheel impact exceeds 1.5 G');
                }
            }
            else if (r.flightQuality.landingControlRevision === 'flare-response-19') {
                const raw = preContact?.localVy;
                m.verticalFpm = finite(raw) ? raw / .00508 : null;
                if (r.surfaceMode === 'runway-to-pilot') {
                    if (!finite(raw) || !finite(preContact?.mslM))
                        miss('Pre-contact native vertical motion unavailable');
                    else if (raw < -360 * .00508 || raw > 0)
                        fail('Native vertical velocity outside touchdown target');
                    if (finite(contact.pitchDeg) && contact.pitchDeg < 2)
                        fail('Main-wheel contact pitch below 2 deg project target');
                }
            }
            if (m.maxNoseDownDegS > 3)
                fail('Main-to-nose pitch drop exceeds 3 deg/s');
            if (m.peakTrackingErrorDeg > 1.5)
                fail('Initial main-wheel pitch tracking error exceeds 1.5 deg');
            if (Math.abs(m.noseContactRateDegS) > 2)
                fail('Nose-wheel contact pitch rate exceeds 2 deg/s');
        }
    }
    if (current) {
        r.flightQuality.wheelContactLoads = impact;
        for (const axis of ['left', 'right', 'nose']) {
            const event = impact[axis];
            if (!event)
                miss('Independent wheel impact observation unavailable: ' + axis);
            else if (event.samples < 2 || event.observedSeconds < .1 - 1e-9 || (deepLanding && !impactCovered[axis]))
                miss('Incomplete wheel impact sampling window: ' + axis);
        }
    }
    if (maxLoad > 1.5)
        fail('Recorded rollout normal load exceeds project target');
    if (maxPitchRate > 5)
        fail('Recorded rollout pitch rate exceeds project target');
    if (!reverseObserved)
        miss('Both reversers not observed deployed under native demand');
    if (strictReverse && maxBilateralSeconds < .2 - 1e-6)
        miss('Continuous verified bilateral reverse deployment unavailable');
    if (deepReverse) {
        r.flightQuality.reverseThrustEvidence = { samples: thrustSamples, observedSeconds: thrustSeconds, peakDifferenceN: peakThrustDifferenceN, peakRelativeDifference, source: 'raw per-engine thrust_n; direction and force symmetry require simulator validation' };
        if (thrustSamples < 2 || thrustSeconds < .2 - 1e-6)
            miss('Continuous independent bilateral engine thrust observations unavailable');
    }
    if (!stowAfterReverse)
        miss('Post-deployment reverser stow not observed');
    if (!brakesObserved || !spoilerObserved)
        miss('Independent brake and spoiler readbacks required');
    if (!finite(initialSpeed) || !finite(lastRoll?.speedKt) || initialSpeed - lastRoll.speedKt < 10)
        miss('Measured rollout speed reduction unavailable');
    const manual = r.surfaceMode === 'runway-to-pilot';
    const exitOnly = r.surfaceMode === 'runway-to-exit';
    if (manual) {
        const m = r.manualHandover, last = a.samples.at(-1), z = a.terminal;
        let start, previous, dwell = 0;
        for (const s of a.samples) {
            const valid = s.stage === 'Rollout · pilot handover' && finite(s.clock) && between(s.speedKt, 0, 15) && allWheels(s.wheels) && stowed(s) && s.reverseDemand === 0 && between(s.brakeLeft, 0, .12) && between(s.brakeRight, 0, .12) && between(s.spoilerReadback, 0, .05) && between(s.throttleReadback, 0, .025) && between(s.pitchRate, -2, 2) && s.ground === 1 && s.active === 1 && mask(s.checks) && (s.checks & 29) === 9 && !!m && finite(s.latitude) && finite(s.longitude) && (0, manual_handover_1.onHandoverRunway)(m.runway, { lat: s.latitude, lon: s.longitude });
            if (!valid) {
                start = previous = undefined;
                dwell = 0;
                continue;
            }
            const clock = s.clock;
            if (previous === undefined || clock <= previous || clock - previous > .3)
                start = clock;
            previous = clock;
            dwell = clock - start;
        }
        if (dwell < .4 - 1e-6)
            miss('Continuous raw low-speed handover dwell unavailable');
        if (!m?.handoverRequested || !r.pilotHandoverConfirmed || !m.position || !m.terminalPosition || !(0, manual_handover_1.onHandoverRunway)(m.runway, m.position) || !(0, manual_handover_1.onHandoverRunway)(m.runway, m.terminalPosition) || !last || last.stage !== 'Rollout · pilot handover' || !between(last.speedKt, 0, 15) || !between(last.handoverDwellSeconds, .5, 150) || !allWheels(last.wheels) || !stowed(last) || !between(last.brakeLeft, 0, .12) || !between(last.brakeRight, 0, .12) || !between(last.spoilerReadback, 0, .05) || !between(last.throttleReadback, 0, .025) || !finite(last.latitude) || !finite(last.longitude) || !(0, manual_handover_1.onHandoverRunway)(m.runway, { lat: last.latitude, lon: last.longitude }) || !finite(z?.latitude) || !finite(z?.longitude) || !(0, manual_handover_1.onHandoverRunway)(m.runway, { lat: z.latitude, lon: z.longitude }))
            miss('Independent low-speed manual pilot handover evidence unavailable');
    }
    const inbound = exitOnly || r.surfaceMode === 'gate-to-gate' || r.surfaceMode === 'runway-to-gate';
    if (exitOnly) {
        const e = r.runwayExit, last = a.samples.at(-1), z = a.terminal;
        if (e?.guidanceRevision === 'exit-profile-1') {
            const turn = a.samples.find(s => s.exitGuidance?.phase === 'turn-in');
            if (!turn || !turn.exitGuidance || !between(turn.speedKt, 0, 5 * 1.94384449) || !between(turn.exitGuidance.gapM, -5, 8) || !finite(turn.latitude) || !finite(turn.longitude) || !e.path?.length || (0, route_1.delta)(e.path[0], { lat: turn.latitude, lon: turn.longitude }).distance > 18 || turn.exitGuidance.name !== e.exit || !a.samples.some(s => s.exitGuidance?.phase === 'approach') || !a.samples.some(s => s.exitGuidance?.phase === 'surface') || last?.exitGuidance?.phase !== 'vacated')
                miss('Continuous dynamic runway exit and measured turn-in evidence unavailable');
        }
        if (!e?.position || !e.terminalPosition || !e.handoverRequested || !r.pilotHandoverConfirmed || !Array.isArray(e.path) || e.path.length < 2 || !finite(last?.latitude) || !finite(last?.longitude) || last.stage !== 'Runway vacated' || !finite(z?.latitude) || !finite(z?.longitude) || (0, surface_1.runwayExitClearance)(e.runways, { lat: last.latitude, lon: last.longitude }) < 0 || (0, surface_1.runwayExitClearance)(e.runways, { lat: z.latitude, lon: z.longitude }) < 0 || (0, surface_1.runwayExitClearance)(e.runways, e.position) < 0 || (0, surface_1.runwayExitClearance)(e.runways, e.terminalPosition) < 0)
            miss('Measured runway footprint clearance and unpaused pilot handover unavailable');
    }
    if (inbound) {
        if (!taxiObserved || r.parking !== true || !lastRoll || !between(lastRoll.speedKt, 0, 5 * 1.94384449) || !stowed(lastRoll))
            miss('Low-speed runway exit and arrival parking evidence incomplete');
        if (!parkedObserved || parkingDuration < .5 - 1e-6)
            miss('Continuous measured parking brake dwell unavailable');
    }
    else if (taxiObserved)
        fail('Arrival taxi recorded for runway-only arrival');
    if (!inbound && !manual && (!lastRoll || !stowed(lastRoll) || stopDuration < 1.8))
        miss('Continuous stationary wheel/brake/stow dwell unavailable');
    const z = a.terminal;
    if (!z || z.session !== r.session || z.fresh !== true || z.paused !== !(exitOnly || manual) || z.state !== 'stopped' || z.active !== 0 || !mask(z.checks) || (z.checks & 25) !== 17 || z.ap !== 0 || z.autothrottle !== 0 || z.fault !== 0 || z.ground !== 1 || !between(z.speedKt, 0, manual ? 15 : 2) || !allWheels(z.wheels) || !stowed(z))
        miss('Independent same-session terminal stop, wheel and reverse stow evidence incomplete');
    if (strictReverse && (!z || !between(z.reverseHandle, -.02, .025)))
        miss('Terminal signed reverse handle idle unavailable');
    if (z && layout(z.wheels) && wheelLayout !== [z.wheels.layout.nose, z.wheels.layout.left, z.wheels.layout.right].join('/'))
        miss('Terminal wheel layout differs from landing observations');
    return result();
}
function qualifyLandingReport(r, terrainReviews) {
    const q = r.flightQuality;
    if (!q)
        return { status: 'unverified', failures: [], missing: ['Flight quality evidence unavailable'], scope };
    const base = (0, landing_qualification_1.qualifyLanding)(q, r.completed), roll = qualifyRollout(r, terrainReviews);
    // Runtime UI and offline reviewer use the same raw evidence rules, never
    // accept the cached verdict as input. Keep the two sub-verdicts distinguishable.
    q.landingRolloutQualification = roll;
    const ground = (['flare-response-9', 'flare-response-10', 'flare-response-11', 'flare-response-12', 'flare-response-13', 'flare-response-14', 'flare-response-15', 'flare-response-16', 'flare-response-17', 'flare-response-18', 'flare-response-19', 'flare-response-20', 'flare-response-21', 'flare-response-22', 'flare-response-23', 'flare-response-24', 'flare-response-25', 'flare-response-26', 'flare-response-27', 'flare-response-28', 'flare-response-29'].includes(q.landingControlRevision ?? '')) && r.surfaceMode && r.surfaceMode !== 'runway-to-runway' ? (0, ground_motion_evidence_1.qualifyGroundMotion)(r) : undefined;
    if (ground)
        q.groundMotionQualification = ground;
    else
        delete q.groundMotionQualification;
    q.contactPredictionCalibration = (0, contact_prediction_calibration_1.calibrateContactPredictions)(r, roll.status === 'pass');
    const failures = [...new Set([...base.failures, ...roll.failures, ...(ground?.failures ?? [])])], missing = [...new Set([...base.missing, ...roll.missing, ...(ground?.missing ?? [])])];
    return { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', failures, missing, scope };
}
//# sourceMappingURL=landing-rollout-evidence.js.map