"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.newFlareResponse = exports.newRolloutState = void 0;
exports.smoothTarget = smoothTarget;
exports.controlGains = controlGains;
exports.flareBlend = flareBlend;
exports.scheduledFlap = scheduledFlap;
exports.energyGuard = energyGuard;
exports.crosswindBlend = crosswindBlend;
exports.speedEnvelope = speedEnvelope;
exports.limitSpeedTarget = limitSpeedTarget;
exports.landingReserve = landingReserve;
exports.energyAllocation = energyAllocation;
exports.goAroundFlap = goAroundFlap;
exports.disturbanceStep = disturbanceStep;
exports.rolloutBrake = rolloutBrake;
exports.bounceRecoverable = bounceRecoverable;
exports.boundTarget = boundTarget;
exports.flapExtensionAllowed = flapExtensionAllowed;
exports.exitControl = exitControl;
exports.verticalDisturbanceStep = verticalDisturbanceStep;
exports.flareEntryHeight = flareEntryHeight;
exports.flareSinkTarget = flareSinkTarget;
exports.flarePower = flarePower;
exports.independentSpeedTarget = independentSpeedTarget;
exports.enrouteStage = enrouteStage;
exports.flareAttemptReference = flareAttemptReference;
exports.adaptiveFlareEntry = adaptiveFlareEntry;
exports.adaptiveFlareSink = adaptiveFlareSink;
exports.adaptiveFlarePitch = adaptiveFlarePitch;
exports.adaptiveFlarePower = adaptiveFlarePower;
exports.landingPitchCommand = landingPitchCommand;
exports.derotationTarget = derotationTarget;
exports.forwardThrottleObservation = forwardThrottleObservation;
exports.nativeReverseFeedbackValid = nativeReverseFeedbackValid;
exports.coordinatedRollout = coordinatedRollout;
exports.lateFlareSupport = lateFlareSupport;
exports.flareArrestReserve = flareArrestReserve;
exports.measuredFlare = measuredFlare;
exports.contactPitchCommand = contactPitchCommand;
exports.flareContactWindow = flareContactWindow;
exports.flareTimeExceeded = flareTimeExceeded;
exports.boundedBias = boundedBias;
exports.normalContactPitch = normalContactPitch;
exports.rolloutPitchStep = rolloutPitchStep;
exports.normalDerotationTarget = normalDerotationTarget;
exports.normalFlareTimeExceeded = normalFlareTimeExceeded;
exports.recoveryPitchDemand = recoveryPitchDemand;
const terminal_motion_1 = require("./terminal-motion");
const ground_motion_1 = require("./ground-motion");
function smoothTarget(state, demand, dt, rate, accel, lag) {
    if (!Number.isFinite(dt) || dt <= 0 || dt > .3 || !Number.isFinite(demand))
        return state.value;
    const desired = Math.max(-rate, Math.min(rate, (demand - state.value) / lag));
    state.rate = Math.max(state.rate - accel * dt, Math.min(state.rate + accel * dt, desired));
    state.value += state.rate * dt;
    return state.value;
}
function controlGains(ias, mass, flap) {
    const q = Math.max(.78, Math.min(1.20, Math.pow(170 / Math.max(125, ias), .55)));
    const inertia = Math.max(.9, Math.min(1.1, mass / 65000));
    return { p: q * inertia * (1 - .05 * flap), d: Math.sqrt(q * inertia) };
}
function flareBlend(height, start) {
    const x = Math.max(0, Math.min(1, 1 - height / Math.max(1, start)));
    return x * x * (3 - 2 * x);
}
function scheduledFlap(previous, demand, ias, approach, missed) {
    if (!approach || missed)
        return demand;
    if (demand === previous)
        return previous;
    const threshold = previous >= 7 ? 165 : previous >= 5 ? 185 : previous >= 3 ? 210 : 235;
    if (demand < previous)
        return ias > threshold + 3 ? demand : previous;
    const next = previous < 1 ? 1 : previous < 3 ? 3 : previous < 5 ? 5 : 7;
    const extend = next === 1 ? 235 : next === 3 ? 210 : next === 5 ? 185 : 165;
    return ias < extend - 3 ? Math.min(next, demand) : previous;
}
function energyGuard(ias, target, reference, final) {
    // Only act outside the ordinary tracking band. The approach reference
    // remains a modeled reference, not an aircraft-certified Vref schedule.
    const floor = final ? reference - 8 : Math.max(reference, target - 24);
    const low = Math.max(0, Math.min(1, (floor - ias) / 18));
    return { low, maxClimbMps: 18 - 22 * low, minThrottle: 0.78 * low };
}
function crosswindBlend(wind, fromTrue, courseTrue, blend) {
    const cross = wind * Math.sin((fromTrue - courseTrue) * Math.PI / 180);
    // Small, bounded bank feedforward only during decrab. Ground-track
    // feedback still provides the primary correction.
    return (Math.max(-2.5, Math.min(2.5, cross * .12)) * Math.max(0, Math.min(1, blend))) || 0;
}
function speedEnvelope(ias, mach, altitudeM, flap, gear, vfe, vne) {
    const valid = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
    let ceiling = altitudeM < 3050 ? 250 : 315;
    if (valid(vne, 200, 450))
        ceiling = Math.min(ceiling, vne - 10);
    if (valid(mach, .1, 1) && ias > 0)
        ceiling = Math.min(ceiling, ias * .79 / mach);
    const configuredFlap = flap > .04, configuredGear = gear > .05;
    if (configuredGear)
        ceiling = Math.min(ceiling, 245);
    // Single simulator Vfe is advisory, not a certified detent table.
    const flapLimit = valid(vfe, 100, 270) ? vfe : 235;
    if (configuredFlap) {
        const detent = flap * 8;
        const modeled = detent > 5.1 ? 165 : detent > 3.1 ? 185 : detent > 1.1 ? 210 : 235;
        ceiling = Math.min(ceiling, flapLimit - 3, modeled - 3);
    }
    ceiling = Math.max(60, ceiling);
    const high = Math.max(0, Math.min(1, (ias - ceiling - 3) / 18));
    return { ceiling, high, flapLimit, configuredFlap, configuredGear };
}
function limitSpeedTarget(state, demand, dt, ceiling, reset) {
    const bound = Math.min(demand, ceiling);
    if (reset || state.value === 0) {
        state.value = bound;
        state.rate = 0;
        return bound;
    }
    const next = smoothTarget(state, bound, dt, 5, 4, 1);
    if (next > ceiling) {
        state.value = ceiling;
        state.rate = Math.min(0, state.rate);
    }
    return state.value;
}
function landingReserve(along, runwayLength, gs) {
    const stop = gs * gs / (2 * 2.7) + gs * 2 + 180;
    return runwayLength - Math.max(0, along) - stop;
}
function energyAllocation(low, high, vs, power, allowDescent) {
    // Resolve competing speed priorities only outside the ordinary band.
    // Never command a descent solely because of overspeed.
    const vertical = low > 0 ? Math.min(vs, 18 - 22 * low) : high > 0 && allowDescent ? Math.max(vs, -17 + 13 * high) : vs;
    return { vertical, throttle: low > 0 ? Math.max(power, .78 * low) : Math.min(power, 1 - .92 * high) };
}
function goAroundFlap(previous, demand, actual, climb, agl, ias) {
    if (demand >= previous || climb <= .5 || agl < 10 || Math.abs(previous - actual * 8) > .4)
        return previous;
    const next = previous >= 7 ? 5 : previous >= 5 ? 3 : previous >= 3 ? 1 : 0;
    const minimum = next === 5 ? 135 : next === 3 ? 145 : next === 1 ? 175 : 190;
    return ias >= minimum ? Math.max(next, demand) : previous;
}
function disturbanceStep(s, dt, ias, headwind, reference, climb, active) {
    if (active && [ias, headwind, reference, climb].every(Number.isFinite) && dt === 0)
        return s.seconds >= .75;
    if (!active || ![ias, headwind, reference, climb, dt].every(Number.isFinite) || dt < 0 || dt > .2) {
        s.ias = undefined;
        s.wind = undefined;
        s.iasRate = s.windRate = s.seconds = 0;
        return false;
    }
    if (s.ias === undefined || s.wind === undefined) {
        s.ias = ias;
        s.wind = headwind;
        return false;
    }
    const a = dt / (.65 + dt);
    s.iasRate += a * ((ias - s.ias) / dt - s.iasRate);
    s.windRate += a * ((headwind - s.wind) / dt - s.windRate);
    s.ias = ias;
    s.wind = headwind;
    const loss = s.iasRate < -4 && s.windRate < -3 && (ias < reference + 8 || climb < -6);
    s.seconds = loss ? s.seconds + dt : Math.max(0, s.seconds - 2 * dt);
    return s.seconds >= .75;
}
function rolloutBrake(s, gs, remaining, old, dt, ground) {
    if (!ground) {
        s.speed = undefined;
        s.decel = 0;
        return 0;
    }
    if (dt === 0)
        return old;
    if (dt < 0 || dt > .2) {
        s.speed = undefined;
        s.decel = 0;
        return old;
    }
    if (s.speed !== undefined) {
        const measured = Math.max(-2, Math.min(8, (s.speed - gs) / dt));
        s.decel += dt / (.65 + dt) * (measured - s.decel);
    }
    s.speed = gs;
    const available = Math.max(1, remaining - 180);
    if (gs < 1)
        return 1;
    const required = gs * gs / (2 * available), goal = Math.max(1.7, Math.min(4.5, required + .35));
    const demand = Math.max(.25, Math.min(1, goal / 4.5 + .12 * (goal - s.decel)));
    if (required >= 4.0)
        return 1;
    return Math.max(0, Math.min(1, old + Math.max(-.55 * dt, Math.min(.8 * dt, demand - old))));
}
function bounceRecoverable(ias, reference, agl, climb, remaining, gs, bank, pitch, spoiler, nose, circuit, gear, headingError, lateral, width) {
    return !nose && !circuit && gear && Number.isFinite(spoiler) && Math.abs(spoiler) <= .05 && ias >= reference - 5 && ias <= reference + 30 && agl >= 2 && agl <= 12 && climb >= -.5 &&
        Math.abs(bank) <= 6 && pitch >= 0 && pitch <= 10 && Math.abs(headingError) <= 8 && Math.abs(lateral) < width * .35 && remaining > Math.max(1200, gs * 12);
}
function boundTarget(state, lower, upper) {
    const value = Math.max(lower, Math.min(upper, state.value));
    if (value !== state.value) {
        if (value === upper)
            state.rate = Math.min(state.rate, 0);
        else
            state.rate = Math.max(state.rate, 0);
        state.value = value;
    }
    return value;
}
function flapExtensionAllowed(previous, demand, actual, ias, vfe) {
    if (demand <= previous)
        return demand;
    if (Math.abs(previous - actual * 8) > .4)
        return previous;
    const limit = demand >= 7 ? 165 : demand >= 5 ? 185 : demand >= 3 ? 210 : 235;
    const advisory = Number.isFinite(vfe) && vfe >= 100 && vfe <= 270 ? vfe : 235;
    return ias <= Math.min(limit, advisory) - 3 ? demand : previous;
}
function exitControl(s, speed, gap, runwayRemaining, dt, ground) {
    if (![speed, gap, runwayRemaining, dt].every(Number.isFinite) || speed < 0 || dt < 0)
        throw Error('Invalid simulator runway exit observation');
    if (!ground) {
        s.speed = undefined;
        s.decel = 0;
        s.brake = 0;
        s.throttle = 0;
        s.spoiler = 0;
        return { brake: 0, throttle: 0, spoiler: 0 };
    }
    if (dt <= 0 || dt > .2)
        return { brake: s.brake, throttle: s.throttle, spoiler: s.spoiler ?? 0 };
    s.spoiler ??= speed >= 7 ? 1 : 0;
    s.spoiler = Math.max(0, Math.min(1, s.spoiler + Math.max(-1.2 * dt, Math.min(1.2 * dt, (speed >= 7 ? 1 : 0) - s.spoiler))));
    if (s.speed !== undefined)
        s.decel += dt / (.7 + dt) * (Math.max(-2, Math.min(8, (s.speed - speed) / dt)) - s.decel);
    s.speed = speed;
    const reserve = Math.max(1, Math.min(gap - 60, runwayRemaining - 180));
    const required = Math.max(0, (speed * speed - 16) / (2 * reserve));
    const goal = Math.min(4.5, Math.max(0, required + .25));
    const demand = speed >= 7 ? Math.max(.12, Math.min(1, goal / 4.5 + .1 * (goal - s.decel))) : Math.max(0, Math.min(1, (speed - 4) * .3));
    s.brake = required >= 4 ? 1 : Math.max(0, Math.min(1, s.brake + Math.max(-.65 * dt, Math.min(.85 * dt, demand - s.brake))));
    const power = speed < 7 && s.brake <= 1e-6 && s.spoiler <= .05 && gap > 0 ? Math.max(0, Math.min(.2, (4 - speed) * .06)) : 0;
    s.throttle = s.brake > 1e-6 ? 0 : Math.max(0, Math.min(.2, s.throttle + Math.max(-.4 * dt, Math.min(.2 * dt, power - s.throttle))));
    return { brake: s.brake, throttle: s.throttle, spoiler: s.spoiler };
}
function verticalDisturbanceStep(s, dt, climb, expected, active) {
    // Simulator-specific approach monitor, separate from horizontal wind data.
    // Do not infer meteorological cause from observed flight response.
    if (!active || ![climb, expected, dt].every(Number.isFinite) || dt < 0 || dt > .2) {
        s.filtered = undefined;
        s.seconds = 0;
        return false;
    }
    if (dt === 0)
        return s.seconds >= 1;
    if (s.filtered === undefined) {
        s.filtered = climb;
        return false;
    }
    s.filtered += dt / (.5 + dt) * (climb - s.filtered);
    const abnormal = s.filtered < Math.min(-8, expected - 4);
    s.seconds = abnormal ? s.seconds + dt : Math.max(0, s.seconds - 2 * dt);
    return s.seconds >= 1;
}
// X-Plane-only flare shaping. Maintain the same nominal descent profile while
// adapting to a faster measured entry sink; never use archived vertical speed.
function flareEntryHeight(sinkMps, aglM) {
    if (!Number.isFinite(sinkMps) || !Number.isFinite(aglM) || aglM < 0)
        return null;
    return Math.max(12, Math.min(28, 12 + Math.max(0, -sinkMps) * 1.4));
}
function flareSinkTarget(height, entryHeight, entrySink, measuredSink) {
    if (![height, entryHeight, entrySink, measuredSink].every(Number.isFinite) || entryHeight <= 0)
        throw Error('Flare measurement unavailable.');
    const f = Math.max(0, Math.min(1, height / entryHeight));
    const nominal = -.85 + (Math.max(-7, Math.min(-1.2, entrySink)) + .85) * f ** 3;
    // Extra sink feedback only outside nominal tracking tolerance. The
    // correction is continuous at the threshold and vanishes at flare entry.
    const correction = Math.max(0, Math.min(.45, (nominal - measuredSink - 1.2) * .18)) * (1 - f);
    return Math.min(-.4, nominal + correction);
}
function flarePower(entry, elapsed, targetSink, actualSink, ias, reference) {
    if (![entry, elapsed, targetSink, actualSink, ias, reference].every(Number.isFinite))
        throw Error('Flare energy measurement unavailable.');
    const taper = Math.max(0, Math.min(1, entry)) * (1 - Math.max(0, Math.min(1, elapsed / 3)));
    // Bounded energy assistance, not a replayed throttle or a force injection.
    const sinkSupport = Math.max(0, Math.min(.15, (targetSink - actualSink - 1.2) * .035));
    const speedSupport = Math.max(0, Math.min(.15, (reference - ias - 4) * .012));
    return Math.max(taper, Math.min(.35, sinkSupport + speedSupport));
}
// Independent simulator mission speed schedule: continuous rather than a
// 50 kt command step at the modeled 3050 m transition.
function independentSpeedTarget(altitudeM, massKg) {
    if (!Number.isFinite(altitudeM) || !Number.isFinite(massKg) || massKg <= 0)
        throw Error('Invalid simulator speed schedule input');
    const fraction = Math.max(0, Math.min(1, (altitudeM - 3050) / 1500));
    return (230 + 50 * fraction) * Math.max(.94, Math.min(1.06, Math.sqrt(massKg / 65000)));
}
// Dwell and asymmetric thresholds prevent transient energy management
// from becoming a phase change; use profile slope as an independent input.
function enrouteStage(state, vertical, slope, dt) {
    if (![vertical, slope, dt].every(Number.isFinite) || dt < 0 || dt > .2) {
        state.candidate = undefined;
        state.seconds = 0;
        return state.phase ?? 'Cruise';
    }
    const next = slope > .006 || vertical > 2 ? 'Climb' : slope < -.006 || vertical < -2 ? 'Descent' : 'Cruise';
    if (!state.phase) {
        state.phase = next;
        return next;
    }
    if (next === state.phase) {
        state.candidate = undefined;
        state.seconds = 0;
        return state.phase;
    }
    if (state.candidate !== next) {
        state.candidate = next;
        state.seconds = 0;
    }
    state.seconds += dt;
    if (state.seconds >= 6 - 1e-8) {
        state.phase = next;
        state.candidate = undefined;
        state.seconds = 0;
    }
    return state.phase;
}
// Simulator-only adaptive landing envelope. The stopping-distance calculation
// is a local prediction, not certified aircraft performance. Preserve the
// independent route and do not synthesize any aircraft force or position.
// Snapshot the mass-derived approach reference for one simulator flare. Do
// not reschedule it from an isolated airborne mass/configuration sample.
function flareAttemptReference(reference, prior) {
    const value = prior ?? reference;
    if (!Number.isFinite(value) || value <= 0)
        throw Error('Invalid simulator flare reference');
    return value;
}
function adaptiveFlareEntry(sink, gs, agl) {
    if (![sink, gs, agl].every(Number.isFinite) || gs <= 0 || agl < 0)
        return null;
    const down = Math.max(0, -sink);
    const height = Math.max(16, Math.min(42, down * 2.5 + Math.max(0, down * down - .85 * .85) / (2 * .75)));
    return { height, lookAhead: Math.max(350, Math.min(850, gs * (height / Math.max(1.5, down) + 1.2))) };
}
function adaptiveFlareSink(height, start, entry) {
    if (![height, start, entry].every(Number.isFinite) || start <= 0)
        throw Error('Invalid simulator flare observation');
    const f = Math.max(0, Math.min(1, height / start));
    return -0.75 + (Math.max(-7, Math.min(-1.2, entry)) + .75) * f * f;
}
function adaptiveFlarePitch(sink, measured, gs, aoa) {
    if (![sink, measured, gs, aoa].every(Number.isFinite))
        throw Error('Invalid simulator flare attitude');
    const err = sink - measured;
    return Math.max(.5, Math.min(8, Math.max(1, Math.min(8, aoa)) + Math.atan2(sink, Math.max(50, gs)) * 180 / Math.PI + 1.6 * err));
}
function adaptiveFlarePower(entry, elapsed, target, actual, ias, reference) {
    if (![entry, elapsed, target, actual, ias, reference].every(Number.isFinite))
        throw Error('Invalid simulator flare energy');
    const deficit = Math.max(0, target - actual - .4);
    const base = Math.max(0, Math.min(.55, entry)) * (1 - Math.max(0, Math.min(1, elapsed / 5)));
    const support = Math.max(0, Math.min(.28, .075 * deficit + Math.max(0, reference - ias - 2) * .012));
    return Math.max(base, support);
}
function landingPitchCommand(target, actual, rate, bias, flare, ground) {
    if (![target, actual, rate, bias].every(Number.isFinite))
        throw Error('Invalid landing pitch feedback');
    if (ground)
        return Math.max(-.3, Math.min(.65, .12 * (target - actual) - .16 * rate));
    if (flare)
        return Math.max(-.45, Math.min(.8, .13 * (target - actual) - .09 * rate + Math.max(-.1, Math.min(.25, bias))));
    return 0;
}
function derotationTarget(contactPitch, elapsed, nose) {
    if (![contactPitch, elapsed].every(Number.isFinite))
        throw Error('Invalid contact attitude');
    const x = Math.max(0, Math.min(1, (elapsed - .35) / 3.5));
    return nose ? 0 : Math.max(0, Math.min(8, contactPitch)) * (1 - x * x * (3 - 2 * x));
}
function forwardThrottleObservation(raw, state, demand, handle) {
    if (raw == null || !Number.isFinite(raw) || Math.abs(raw) > 1)
        return null;
    // Native state 1/2 requires a verified signed negative handle readback.
    // The generic throttle channel reports its magnitude in these states.
    if (handle !== undefined) {
        if (handle === null || !Number.isFinite(handle) || Math.abs(handle) > 1.02)
            return null;
        if (state === 1 || state === 2)
            return demand != null && Number.isFinite(demand) && demand > 0 && demand <= 1 && handle < 0 && Math.abs(handle + demand) <= .025 && (Math.abs(raw) <= .025 || Math.abs(Math.abs(raw) - demand) <= .025) ? 0 : null;
        if (handle < -.02)
            return null;
    }
    if (state === 1 || state === 2)
        return demand != null && Number.isFinite(demand) && demand > 0 && demand <= 1 && Math.abs(Math.abs(raw) - demand) <= .025 ? 0 : null;
    if (raw < 0 || state === 5 || (demand != null && (!Number.isFinite(demand) || demand !== 0)))
        return null;
    return raw;
}
// Strict native observations are separate from legacy synthetic plants.
function nativeReverseFeedbackValid(t) {
    const ratio = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
    if (!ratio(t.demand) || !ratio(t.left) || !ratio(t.right) || t.handle == null || !Number.isFinite(t.handle) || Math.abs(t.handle) > 1.02 || t.state == null || !Number.isInteger(t.state) || t.state < 0 || t.state > 5)
        return false;
    const doorsStowed = t.left <= .02 && t.right <= .02;
    if (t.stowed && (!doorsStowed || t.handle < -.02))
        return false;
    if (t.state === 1 || t.state === 2)
        return t.demand > 0 && t.handle < 0 && Math.abs(t.handle + t.demand) <= .025 && !t.stowed && (t.state !== 2 || t.left >= .9 && t.right >= .9);
    return t.state !== 5 && t.demand === 0 && t.handle >= -.02 && (t.state !== 0 || doorsStowed && t.stowed);
}
const newRolloutState = () => ({ speed: undefined, reverseTarget: undefined, reverseStowSeconds: undefined, decelVariation: undefined, measuredSeconds: undefined, stopLatched: undefined, negativeMarginSeconds: undefined, heldPrevious: undefined, decel: 0, brake: 0, reverse: 0, spoiler: 0, contact: 0, groundSeconds: 0, stopSeconds: 0, weakSeconds: 0, reverseBlocked: false, reversePending: 0, stationaryUnverified: 0, reversePhase: 'waiting', reverseAcknowledged: false, noseSeen: false, urgent: false });
exports.newRolloutState = newRolloutState;
function coordinatedRollout(s, t) {
    const { speed, remaining, dt } = t;
    if (![speed, remaining, dt].every(Number.isFinite) || speed < 0 || dt < 0 || dt > .2)
        throw Error('Invalid simulator rollout observation');
    if (!t.ground) {
        // A bounce is not a new landing attempt. Do not erase a used reverse cycle.
        const used = s.reverseBlocked || s.reversePhase !== 'waiting';
        Object.assign(s, (0, exports.newRolloutState)());
        if (used) {
            s.reverseBlocked = true;
            s.reversePhase = 'blocked';
        }
        return { decelMps2: 0, targetDecelMps2: 0, stopMarginM: null, reverse: 0, brake: 0, spoiler: 0, stopped: false, reversePhase: s.reversePhase, forwardReadback: null };
    }
    const c = (v, a, b) => Math.max(a, Math.min(b, v));
    (0, ground_motion_1.observeStop)(s, speed, dt);
    s.contact = t.main && !s.contactGap ? s.contact + dt : 0;
    s.contactGap = false;
    s.groundSeconds += dt;
    s.noseSeen ||= t.nose;
    const settled = t.noseStable ?? s.noseSeen;
    // A compressed nose strut can rebound while wheel contact is still true.
    const unstablePitch = t.manualHandover
        ? !Number.isFinite(t.pitchRate) || Math.abs(t.pitchRate) > 2 || !t.nose
        : t.pitchRate != null && Number.isFinite(t.pitchRate) && t.pitchRate < -2;
    const stableForNewReverse = settled && !unstablePitch;
    const feedbackValid = !t.strictReverse || nativeReverseFeedbackValid({ state: t.reverseState, demand: t.reverseDemand, handle: t.reverseHandle, left: t.reverseLeft, right: t.reverseRight, stowed: t.reverseStowed });
    const forward = feedbackValid ? forwardThrottleObservation(t.forward, t.reverseState, t.reverseDemand, t.strictReverse ? t.reverseHandle ?? null : undefined) : null;
    const acknowledged = (t.reverseState === 1 || t.reverseState === 2) && forward === 0;
    const verified = acknowledged && (!t.strictReverse || t.reverseState === 2) && t.reverseLeft != null && t.reverseRight != null && t.reverseLeft >= .9 && t.reverseRight >= .9;
    const active = s.reversePhase === 'deploying' || s.reversePhase === 'deployed';
    if (active) {
        s.reversePending = verified ? 0 : s.reversePending + dt;
        s.reverseAcknowledged ||= acknowledged;
    }
    if (t.reverseState === 5 || s.reversePending > 4)
        s.reverseBlocked = true;
    // Measured deceleration only; never credit unobserved reverse or friction.
    const reserve = Math.max(0, remaining - 180 - speed * .8);
    const needed = speed * speed / (2 * Math.max(1, reserve));
    const margin = (0, ground_motion_1.stoppingMargin)(s, speed, remaining);
    const goal = c(needed + .35, 1.8, 4.5);
    const hard = needed >= 3.8;
    // During derotation a negative extrapolation from undeveloped braking
    // force is not by itself a geometric emergency. Retain hard protection.
    const established = settled && s.groundSeconds >= 3 && s.contact >= 2;
    const deficit = margin !== null && margin < 0 || margin === null && needed >= 2.3;
    s.negativeMarginSeconds = t.manualHandover && established && deficit ? (s.negativeMarginSeconds ?? 0) + dt : 0;
    const needsUrgent = t.manualHandover ? hard || needed >= 2.3 && !settled && s.groundSeconds >= 2.5 || established && ((s.negativeMarginSeconds ?? 0) >= 1 || speed > 15 && s.groundSeconds >= 5 && margin === null && !t.exitTravel) : hard || s.groundSeconds >= 1.5 && (margin !== null && margin < 0 || margin === null && needed >= 2.3) || !t.exitTravel && s.groundSeconds >= 2.5 && margin === null;
    s.urgent = needsUrgent || (s.urgent && speed > 5 && (margin === null && !t.exitTravel && (!t.manualHandover || speed > 15) || margin !== null && margin < 100 || needed > 3.3));
    const urgent = s.urgent;
    const slew = (old, next, rate) => c(next, old - rate * dt, old + rate * dt);
    const eligible = feedbackValid && t.reverseReady && t.main && s.contact >= .35 && t.normal && t.spoilerVerified;
    const rawDemand = c((speed - 14) / 18, 0, 1) * .65;
    // Once the deployment begins, a noisy increase in speed cannot restart
    // the positive ramp. The target is a non-increasing envelope per attempt.
    const demand = s.reverseTarget === undefined ? rawDemand : Math.min(s.reverseTarget, rawDemand);
    if (dt > 0 && s.reversePhase !== 'waiting')
        s.reverseTarget = demand;
    // One deployment cycle per continuous simulator rollout.
    if (s.reversePhase === 'waiting' && s.reverseBlocked)
        s.reversePhase = 'blocked';
    if (s.reversePhase === 'waiting' && dt > 0 && eligible && forward !== null && forward <= .025 && t.reverseStowed && demand > 0 && (stableForNewReverse || urgent)) {
        s.reversePhase = 'deploying';
        s.reversePending = 0;
        s.reverseTarget = demand;
    }
    if (s.reversePhase === 'deploying' || s.reversePhase === 'deployed') {
        const conflict = !eligible || forward === null || forward > .025 || t.reverseState === 3 || t.reverseState === 4 || (s.reverseAcknowledged && !acknowledged) || (s.reversePhase === 'deployed' && !verified);
        if (s.reverseBlocked || conflict) {
            s.reverseBlocked = true;
            s.reversePhase = 'stowing';
            s.reverse = 0;
        }
        else if (demand <= 0) {
            s.reversePhase = 'stowing';
            s.reverse = 0;
        }
        else {
            if (verified)
                s.reversePhase = 'deployed';
            s.reverse = slew(s.reverse, demand, .6);
        }
    }
    if (s.reversePhase === 'stowing') {
        s.reverse = 0;
        if (t.reverseStowed && (t.reverseDemand ?? 0) === 0 && !acknowledged && t.reverseLeft != null && t.reverseRight != null && t.reverseLeft <= .02 && t.reverseRight <= .02 && forward !== null && forward <= .025) {
            s.reversePhase = s.reverseBlocked ? 'blocked' : 'stowed';
            s.reverseStowSeconds = 0;
        }
        else {
            s.reverseStowSeconds = (s.reverseStowSeconds ?? 0) + dt;
            if (s.reverseStowSeconds >= 4 - 1e-9)
                throw Error('Simulator reverse stow observation timed out');
        }
    }
    if (s.reversePhase === 'waiting' || s.reversePhase === 'stowed' || s.reversePhase === 'blocked')
        s.reverse = 0;
    // Shape initial contact only with adequate stopping reserve.
    const gentle = (!settled || unstablePitch) && !urgent && needed < 2.3;
    // Moderate lift dumping during derotation; never retract already deployed
    // spoilers solely because the nose unloads with bilateral mains verified.
    const relief = t.manualHandover && t.main && !t.nose && t.normal && gentle && Number.isFinite(t.unloadRelief)
        ? c(t.unloadRelief, 0, 1) : 0;
    const spoilerGoal = speed <= 5 ? 0 : gentle ? Math.max(s.spoiler, t.manualHandover ? .12 + .08 * relief : .18) : 1;
    s.spoiler = t.main && s.contact >= .15 ? slew(s.spoiler, spoilerGoal, gentle ? .45 : 2) : 0;
    const feed = goal / 5 + (goal - s.decel) * .17;
    // Initial compression only pauses a brake increase. On a developed
    // nose drop, ease the small pre-nose brake demand with ample geometric
    // reserve. Never defer urgent braking or release a stop latch.
    const cushion = t.manualHandover && t.normal && t.main && !t.nose && t.mainImpact === true && gentle &&
        s.groundSeconds <= .65 && needed < 1.8 && remaining > speed * speed / (2 * 2.025) + 2 * speed + 300;
    const brakeRelief = t.manualHandover && t.normal && t.main && !s.noseSeen && gentle &&
        !s.stopLatched && s.reversePhase === 'waiting' && s.contact >= .3 && s.groundSeconds < 3.5 &&
        t.pitchRate != null && t.pitchRate < -.95 && Number.isFinite(t.derotationEase) &&
        speed > 35 && needed < 1.8 && remaining > speed * speed / (2 * 2.025) + 2 * speed + 300
        ? c(t.derotationEase, 0, 1) : 0;
    const brake = c(feed - (verified && t.spoilerVerified ? .15 : 0), 0, gentle ? Math.min(cushion ? s.brake : .10, .10 * (1 - Math.max(relief, brakeRelief))) : 1);
    if (t.exitTravel)
        s.stopLatched = false;
    else
        s.stopLatched ||= speed < .35;
    s.brake = !t.main ? 0 : s.stopLatched || urgent && (!t.manualHandover || hard) ? 1 : slew(s.brake, urgent ? 1 : brake, urgent ? 1.1 : brake > s.brake ? .7 : .55);
    if (!t.exitTravel && s.brake > .9 && speed > 5 && s.decel < .4 && s.groundSeconds > 3)
        s.weakSeconds += dt;
    else
        s.weakSeconds = 0;
    if (s.weakSeconds > 5)
        throw Error('Simulator rollout braking response insufficient');
    const held = !t.exitTravel && feedbackValid && speed < .35 && t.main && t.nose && settled && t.reverseStowed && s.reverse === 0 && s.brake >= .95 && t.brakesVerified && forward !== null && forward <= .025;
    s.stopSeconds = held ? (s.heldPrevious ? s.stopSeconds + dt : 0) : 0;
    if (dt > 0 || !held)
        s.heldPrevious = held;
    s.stationaryUnverified = !t.exitTravel && speed < .35 && !held ? s.stationaryUnverified + dt : 0;
    if (s.stationaryUnverified > 8)
        throw Error('Simulator stopped, but wheel/brake or reverser stow evidence unavailable');
    return { decelMps2: s.decel, targetDecelMps2: goal, stopMarginM: margin, reverse: s.reverse, brake: s.brake, spoiler: s.spoiler, stopped: s.stopSeconds >= 2, reversePhase: s.reversePhase, forwardReadback: forward, urgent, noseStable: settled, brakeRelief };
}
const newFlareResponse = () => ({ entryPitch: 0, entryPower: 0, entryCommand: 0, pitch: 0, power: 0, command: 0, lastSink: 0, lastIas: 0, iasRate: 0, accel: 0, sinkBias: 0, filteredError: 0, initialized: false });
exports.newFlareResponse = newFlareResponse;
// Simulator-only late-flare reserve during a measured sink deficit.
function lateFlareSupport(height, error, filteredError, pitchRate, ias, iasRate, reference) {
    if (![height, error, filteredError, pitchRate, ias, iasRate, reference].every(Number.isFinite) || height < 0 || reference <= 0)
        return 0;
    const c = (x) => Math.max(0, Math.min(1, x));
    const projectedIas = ias + 1.5 * Math.min(0, iasRate);
    return c((12 - height) / 6) * c((Math.min(error, filteredError) - .1) / .65) * c((.35 - pitchRate) / 1.0) * c((reference + 5 - projectedIas) / 5) * c((reference + 6 - ias) / 3);
}
// X-Plane normal-landing-only support against premature pitch release.
// A 250 fpm quality objective is not a go-around threshold. Preserve the
// existing protection and actuator limits; smoothly remove this reserve when
// the descent is arrested, error closes, or excess speed/pitch response exists.
function flareArrestReserve(height, sink, error, filteredError, pitchRate, ias, reference) {
    if (![height, sink, error, filteredError, pitchRate, ias, reference].every(Number.isFinite) || height < 0 || ias < 0 || reference <= 0)
        return 0;
    const c = (x) => Math.max(0, Math.min(1, x));
    return c((14 - height) / 5) * c((-sink - 1.27) / .9) * c((Math.min(error, filteredError) - .08) / .55) * c((.30 - pitchRate) / .7) * c((reference + 8 - ias) / 4);
}
function measuredFlare(s, t) {
    if (![t.dt, t.height, t.start, t.sink, t.target, t.pitch, t.rate, t.g, t.ias, t.reference, t.power, t.command].every(Number.isFinite) || t.dt < 0 || t.dt > .2 || t.start <= 0 || t.height < 0 || t.ias < 0 || t.reference <= 0 || t.power < 0 || t.power > 1 || Math.abs(t.command) > 1)
        throw Error('Invalid measured simulator flare feedback');
    const c = (x, a, b) => Math.max(a, Math.min(b, x));
    if (t.previousRequest && (!Number.isFinite(t.previousRequest.pitch) || Math.abs(t.previousRequest.pitch) > 1 || !Number.isFinite(t.previousRequest.power) || t.previousRequest.power < 0 || t.previousRequest.power > 1))
        throw Error('Invalid previous simulator flare request');
    // Duplicate/zero-duration observations must not initialize or replace the derivative baseline.
    if (t.dt === 0)
        return { pitch: s.initialized ? s.pitch : t.pitch, command: s.initialized ? s.command : t.command, power: c(s.initialized ? s.power : t.power, 0, .55), accel: s.accel, sinkBias: s.sinkBias };
    if (!s.initialized) {
        const tas = t.tasKt != null && Number.isFinite(t.tasKt) && t.tasKt > 70 && t.ias / t.tasKt >= .35 && t.ias / t.tasKt <= 1.15 ? t.tasKt : t.ias;
        Object.assign(s, { entrySink: t.sink, entrySpeed: Math.max(50, tas / 1.94384449), entryPitch: t.pitch, entryPower: t.power, entryCommand: t.command, pitch: t.pitch, power: t.power, command: t.command, lastSink: t.sink, lastIas: t.ias, iasRate: 0, accel: 0, sinkBias: 0, filteredError: t.target - t.sink, initialized: true });
        if (t.thrustN != null && Number.isFinite(t.thrustN) && t.thrustN > 1000)
            s.entryThrustN = t.thrustN;
    }
    const dt = t.dt, blend = c(1 - t.height / t.start, 0, 1), err = t.target - t.sink;
    // Track the previous issued request, not a delayed actuator readback. The
    // outer route limiter remains authoritative and can never be bypassed.
    const sync = t.normalLanding === true && t.previousRequest !== undefined;
    s.requestSync = sync;
    if (sync && t.previousRequest) {
        s.command = t.previousRequest.pitch;
        s.power = t.previousRequest.power;
    }
    if (dt > 0)
        s.accel += dt / (.45 + dt) * (c((t.sink - s.lastSink) / dt, -5, 5) - s.accel);
    s.lastSink = t.sink;
    s.iasRate += dt / (.7 + dt) * (c((t.ias - s.lastIas) / dt, -10, 10) - s.iasRate);
    s.lastIas = t.ias;
    s.filteredError += dt / (.45 + dt) * (err - s.filteredError);
    // In normal mode follow the change in flight-path angle required by
    // the sink profile. A fixed 3.8-degree rise can command a climb even
    // when the observed descent has already arrested. Keep the speed and
    // attitude baseline fixed for the attempt, independent of instantaneous AoA.
    const legacy = c(s.entryPitch + 3.8 * Math.min(1, blend * 2.5), .5, 6.3);
    const speed = s.entrySpeed ?? Math.max(50, t.ias / 1.94384449);
    const correction = (Math.atan2(t.target, speed) - Math.atan2(s.entrySink ?? t.sink, speed)) * 180 / Math.PI;
    const nominalFloor = c(s.entryPitch + correction, .5, 6.3);
    // Restore bounded support if a sustained late sink is still developing.
    const supportWeight = c((12 - t.height) / 6, 0, 1) * c((Math.min(err, s.filteredError) - .4) / .8, 0, 1) * c((.45 - s.accel) / .45, 0, 1);
    const floor = t.normalLanding ? nominalFloor + supportWeight * Math.max(0, legacy - nominalFloor) : legacy;
    // Relief is conditional on measured excess lift and sufficient energy.
    // Do not retain the entry-referenced floor during an arrested descent.
    // Restore the original sink-deficit response as soon as descent resumes.
    const floatRelief = t.normalLanding && t.height > 3 && t.ias >= t.reference - 1 && s.iasRate > -2.5 && err < -.35 && s.filteredError < -.15 ? c(.55 * (-err - .35) + .25 * Math.max(0, s.accel), 0, 1.2) : 0;
    const base = Math.max(.5, floor - floatRelief);
    // Native X-Plane already calculates ground effect. Use only the measured
    // load residual and vertical acceleration; never add a second lift model.
    // Bound the contribution of a single load excursion to the feedback term.
    const loadResidual = c(1 - t.g, -1, 1);
    // Project the moving sink target and measured nose-down motion over a
    // short response horizon. Temporary sink-target agreement is not an
    // arrested descent. Use measured state and preserve the float protections.
    const profileRise = Math.max(0, (-.75 - (s.entrySink ?? t.sink)) / t.start) * Math.max(0, -t.sink);
    // Track the actual scheduled sink profile (including constrained and
    // blended schedules) instead of treating the nominal linear slope as
    // exact. Seed from geometry, filter, and bound a schedule discontinuity.
    const previousRate = s.targetRate ?? profileRise;
    const targetRate = s.lastTarget === undefined ? profileRise : c((t.target - s.lastTarget) / dt, -1.5, 1.5);
    s.targetRate = previousRate + dt / (.3 + dt) * (targetRate - previousRate);
    s.lastTarget = t.target;
    const projectedError = err + .9 * ((sync ? c(s.targetRate, 0, 1.5) : profileRise) - s.accel);
    s.projectedError = projectedError;
    const pitchDecay = .65 * Math.max(0, -t.rate);
    const terminalNeed = t.normalLanding
        ? c((12 - t.height) / 5, 0, 1) * c((-t.sink - .75) / .5, 0, 1) * c((Math.min(err, s.filteredError) + .35) / .35, 0, 1)
            * c((Math.max(projectedError, pitchDecay) - .05) / .45, 0, 1) * c((t.reference + 8 - t.ias) / 4, 0, 1)
            * c((1.15 - t.g) / .10, 0, 1) * c((1.5 - t.rate) / .75, 0, 1)
        : 0;
    s.terminalSupport = terminalNeed;
    // Reduce only premature unloading, never the correction for worsening sink.
    const target = c(base + 1.15 * (.65 * err + .35 * s.filteredError) - .38 * (s.accel - .65 * terminalNeed * Math.max(0, s.accel)) + .8 * loadResidual, .5, 8);
    // All supplemental reserve branches must share the same hard exit
    // conditions. In particular a high load must not leave instant reserve
    // active after the memory hold gate has closed.
    const reserveAllowed = t.normalLanding === true && t.sink < -.75 && t.ias < t.reference + 8 && t.rate < 1.5 && t.g < 1.15 && Math.min(err, s.filteredError) > -.35;
    // Estimate how much upward acceleration is still needed to reach the
    // comfort objective by ground level. Use load only to limit the credit
    // given to a lagging vertical-speed derivative during unloading.
    const down = Math.max(0, -t.sink);
    const required = c((down * down - 1.016 ** 2) / (2 * Math.max(.55, t.height)), 0, 1.5);
    const observed = c(Math.min(s.accel, (t.g - 1) * 9.81), -1.5, 1.5);
    s.requiredAccel = required;
    s.observedAccel = observed;
    const unloading = c((.85 - t.rate) / .75, 0, 1);
    // The simulator 200 fpm model objective (1.016 m/s) is a comfort
    // reference only. Preserve the original go-around and qualification limits.
    const room = t.runwayRoomSec;
    const allowance = room != null && Number.isFinite(room) ? c((room - 3) / 3, 0, 1) : 0;
    const eligible = allowance > 0 && sync && reserveAllowed && t.height < 12 && down > 1.016 && t.pitch < 6.3 && t.g > .75;
    const need = eligible ? c((12 - t.height) / 5, 0, 1) * c((down - 1.016) / .6, 0, 1)
        * c((Math.min(err, s.filteredError) + .35) / .35, 0, 1) * c((t.reference + 8 - t.ias) / 4, 0, 1)
        * c((1.15 - t.g) / .10, 0, 1) * c((6.3 - t.pitch) / 1.3, 0, 1)
        * unloading * c((required - observed + .65) / .55, 0, 1) : 0;
    const priorDemand = s.landingDemand ?? 0;
    // Require sustained demand. Loss of valid geometry or a hard exit clears
    // the extra contribution immediately; actual commands remain rate limited.
    s.landingDemand = eligible ? Math.min(allowance, priorDemand + dt / (.20 + dt) * (allowance * need - priorDemand)) : 0;
    // A brief match with the moving sink target can mask a developing nose
    // drop while the filtered vertical acceleration is still positive. Count
    // time BETWEEN consecutive qualifying samples, never the first sample.
    const wasUnloading = s.unloadSeconds;
    const confirmed = wasUnloading !== undefined && wasUnloading >= .12;
    const canDamp = eligible && t.height < 7 && t.g < 1.04;
    const acquiring = err <= .1 && t.rate < -.30;
    if (!canDamp || !(confirmed ? t.rate < .12 : acquiring))
        s.unloadSeconds = undefined;
    else
        s.unloadSeconds = wasUnloading === undefined ? 0 : Math.min(.12, wasUnloading + dt);
    // Keep the same hard exits and fade independently near each boundary.
    // The nose-rate damper and the descent correction share one budget.
    const falling = c((.12 - t.rate) / .70, 0, 1);
    const light = c((1.04 - t.g) / .05, 0, 1);
    const damping = s.unloadSeconds === .12 ? allowance * falling * light * c((7 - t.height) / 2, 0, 1)
        * c((Math.min(err, s.filteredError) + .35) / .08, 0, 1) * c((down - 1.016) / .075, 0, 1)
        * c((t.reference + 8 - t.ias) / 4, 0, 1) * c((6.3 - t.pitch) / 1.3, 0, 1) : 0;
    s.unloadAssist = damping;
    // Avoid prolonging a shallow, long flare. Keep the measured nose-drop
    // damper and the primary sink response independent of this comfort trim.
    const precision = Number.isFinite(t.precisionAllowance) ? c(t.precisionAllowance, 0, 1) : 1;
    const protection = c((down - 1.27) / .55, 0, 1);
    const assistance = Math.max(s.landingDemand * Math.max(precision, protection), damping);
    const instantArrest = reserveAllowed ? flareArrestReserve(t.height, t.sink, err, s.filteredError, t.rate, t.ias, t.reference) : 0;
    // Do not withdraw the acquired reserve just because the moving target catches
    // up with the descent. Retain bounded support through the terminal descent;
    // measured arrest, float, excessive pitch response or speed clear the memory.
    const holdGate = reserveAllowed && t.height < 14
        ? c((-t.sink - .75) / .5, 0, 1) * c((Math.min(err, s.filteredError) + .35) / .35, 0, 1) * c((t.reference + 8 - t.ias) / 4, 0, 1) * c((1.5 - t.rate) / .75, 0, 1) * c((1.14 - t.g) / .10, 0, 1)
        : 0;
    s.arrestMemory = holdGate > 0 ? Math.max(instantArrest, Math.max(0, (s.arrestMemory ?? 0) - .10 * dt)) : 0;
    const arrest = Math.max(instantArrest, s.arrestMemory * holdGate);
    const reserve = reserveAllowed ? Math.max(arrest, lateFlareSupport(t.height, err, s.filteredError, t.rate, t.ias, s.iasRate, t.reference)) : 0;
    s.reserve = reserve;
    const rawGoal = c(Math.max(t.normalLanding && err < 0 ? base - .5 : base, target) + .55 * reserve + .30 * arrest, .5, 8);
    const terminalPitch = c(t.pitch + .5 * Math.max(0, -t.rate), .5, 6.3);
    const pitchGoal = c(rawGoal + terminalNeed * Math.max(0, terminalPitch - rawGoal), .5, 8);
    const release = (blend > .45 && (s.filteredError > .1 || s.accel < -.15) ? .55 : 1.1) * (1 - .55 * reserve) * (1 - .4 * arrest) * (1 - .65 * terminalNeed);
    s.pitch = c(pitchGoal, s.pitch - release * dt, s.pitch + 4.0 * dt);
    // Compensate persistent measured sink deficit only in the late flare.
    // Reset on a new attempt, unwind on overshoot, and never integrate into saturation.
    if (blend <= .45)
        s.sinkBias = Math.max(0, s.sinkBias - dt * .12);
    else if (err <= .1)
        s.sinkBias = Math.max(0, s.sinkBias - dt * .12 * (1 - terminalNeed));
    else if (s.command < .75)
        s.sinkBias = c(s.sinkBias + dt * .055 * (err - .1), 0, .12);
    // At saturation hold the bounded correction; do not keep integrating or
    // erase it while the measured deficit persists. Unwind after sink arrest.
    // Anticipate developing downward acceleration instead of waiting for sink error.
    const projectedDeficit = Math.max(0, err, err - .65 * Math.min(0, s.accel), terminalNeed * c(projectedError, 0, 1.5));
    // Measured normal-mode response adds a bounded lead on a still-developing sink,
    // then reduces it as positive vertical acceleration becomes established.
    const responseLead = t.normalLanding ? c(.025 * Math.max(0, err) * Math.max(0, 1 - Math.max(0, s.accel)), 0, .08) : 0;
    // An established secondary descent can arrive while IAS is still near
    // reference. Use filtered acceleration and persistent error, never a single
    // downward sample. Remove this lead when the sink is recovering or climbing.
    const worsening = t.normalLanding && t.height < 12 && t.height > .3 && t.sink < -.75 && err > .1 &&
        s.accel < -.08 && s.filteredError > 0 && t.ias < t.reference + 3 && t.rate < 1.5 && t.g < 1.12 && reserveAllowed;
    s.secondarySeconds = worsening ? Math.min(.6, (s.secondarySeconds ?? 0) + dt) : 0;
    const lead = c((s.secondarySeconds - .15) / .35, 0, 1) * c(-s.accel * .65 + err * .3, 0, 1);
    const primary = c(s.entryCommand + .13 * (s.pitch - t.pitch) - .12 * t.rate + .12 * projectedDeficit - .035 * s.accel + s.sinkBias - .08 * floatRelief + responseLead + .055 * lead + .035 * reserve + .025 * arrest + .06 * terminalNeed * c(-t.rate / .6, 0, 1), -.45, .8);
    // Preserve half of the unused positive command range for changes in the
    // primary feedback. Never hold a saturated request on comfort grounds.
    // Select exactly one pitch law. Keep the baseline current for a
    // rate-limited handback if verification, energy or runway room is lost.
    const mode = s.motion ??= {};
    // Pre-flare trend history can make runway room available immediately.
    // Establish the initial pitch response before learning equilibrium. Use
    // measured descent through a fraction of entry vertical speed, not a timer.
    const established = t.height <= t.start - .35 * Math.max(0, -(s.entrySink ?? t.sink));
    // The independent short-horizon projection can maintain rate feedback
    // only. It never funds the energy floors or discretionary flare support.
    const motionRoom = room ?? t.motionRoomSec;
    const active = established && sync && t.motion && motionRoom != null ? (0, terminal_motion_1.motionCommand)(mode, { ...t.motion, dt, height: t.height,
        pitch: t.pitch, rate: t.rate, load: t.g, previous: s.command, room: motionRoom, speedMargin: t.ias - t.reference }) : null;
    if (active === null)
        s.motion = undefined;
    // Do not add an aft pulse solely because the VSI trend dropped out
    // during measured shallow closure. Restore full response on renewed sink.
    const settling = t.closingWithoutTrend && t.normalLanding && sync && active === null && t.motion &&
        t.motion.vy >= -.65 && t.motion.vy < -.25 && t.ias >= t.reference && t.g >= 1 && t.g < 1.12 &&
        t.pitch >= 3 && t.rate >= -1 && t.sink >= -1.3;
    const fallback = primary + Math.min(.18, .5 * (.8 - primary)) * assistance;
    const shallowRelease = settling ? .20 * dt * c((.55 + t.motion.vy) / .2, 0, 1) * c((t.rate + 1) / .35, 0, 1) : 0;
    const desired = active ?? (settling ? Math.min(s.command - Math.min(Math.max(0, s.command), shallowRelease), fallback) : fallback);
    s.desiredCommand = desired;
    s.command = c(desired, s.command - .45 * dt, s.command + (sync ? .85 : .9) * dt);
    // Do not cut the captured energy solely on elapsed flare time. The
    // height-based taper retains modest support while downward acceleration
    // or underspeed is observed, with a bounded low-height idle transition.
    const taper = c(t.height / Math.max(1, s.entryPower > 0 ? t.start * .55 : t.start), 0, 1);
    // Retain bounded energy support through a developing secondary sink and IAS decay.
    // The existing measured contact window and flare watchdog remain authoritative.
    const developingSink = err > -.65 || s.accel < -.15;
    const projectedIas = t.ias + 1.5 * Math.min(0, s.iasRate);
    const speedDeficit = developingSink ? Math.max(0, t.reference + 1 - projectedIas) : Math.max(0, t.reference - t.ias);
    const support = c(.085 * Math.max(0, projectedDeficit - .2, s.filteredError - .2) + .05 * Math.max(0, -s.accel) + .014 * speedDeficit + (err > .1 ? .35 * s.sinkBias : 0), 0, .28);
    const nominal = c(s.entryPower, 0, .55) * taper * (1 - .2 * floatRelief / 1.2);
    // Protect energy earlier in the measured secondary descent instead of
    // waiting until the sink error is large at only a few feet AGL. Preserve
    // the existing cap and do not retain entry power during a float/overspeed.
    const retention = t.height <= 14 && t.ias < t.reference && s.iasRate < -.25 && err > -.4 && t.sink < -.5 ? c(s.entryPower * c(.55 + .10 * speedDeficit, .55, 1), 0, .28) : 0;
    // Retain modest extra energy when the latest near-ground observations
    // show developing sink and IAS below reference, not during a float.
    const lateSupport = t.normalLanding && t.height <= 12 && t.sink < -.75 && err > .15 && t.ias < t.reference ? c(retention + .025 * Math.max(0, err) + .012 * speedDeficit, 0, .32) : 0;
    const secondary = lead > 0 ? c(Math.max(support, nominal) + .045 * lead, 0, .30) : 0;
    // Retain bounded energy earlier; no additional reserve when sink is arrested.
    const earlyReserve = reserve > 0 ? c(nominal + .075 * reserve + .035 * arrest, 0, .28) : 0;
    // Condition the terminal energy floor on actual bilateral engine thrust
    // when available. Missing/invalid thrust never creates a thrust estimate.
    const measuredThrust = s.entryThrustN !== undefined && t.thrustN != null && Number.isFinite(t.thrustN) && t.thrustN >= 0
        ? c((.85 - t.thrustN / s.entryThrustN) / .35, 0, 1) : null;
    const terminalPower = c(s.entryPower * (measuredThrust === null ? .65 : .55 + .15 * measuredThrust) * terminalNeed, 0, .28);
    // Use the existing energy floor and captured power instead of summing
    // multiple throttle corrections. Avoid holding energy during overspeed.
    const arrestPower = Math.min(.28, s.entryPower * .8 * assistance);
    const pGoal = Math.max(nominal, support, retention, lateSupport, secondary, earlyReserve, terminalPower, arrestPower);
    s.powerGoal = pGoal;
    s.power = c(pGoal, s.power - .12 * dt, s.power + .35 * dt);
    // In rate mode the attitude is a short horizon reference for evidence.
    const pitch = active === null ? s.pitch : c(t.pitch + .5 * mode.rateGoal, -2, 6.3);
    return { pitch, command: s.command, power: c(s.power, 0, .55), accel: s.accel, sinkBias: s.sinkBias };
}
function contactPitchCommand(target, actual, rate, entry, elapsed, nose, recovering = false) {
    if (![target, actual, rate, entry, elapsed].every(Number.isFinite) || elapsed < 0 || Math.abs(entry) > 1)
        throw Error('Invalid simulator contact feedback');
    if (nose || recovering) {
        const groundTarget = Math.max(-.25, Math.min(.35, target));
        return Math.max(-.25, Math.min(.45, .16 * (groundTarget - actual) - .23 * rate));
    }
    const hold = Math.max(0, Math.min(.8, entry)) * Math.max(0, 1 - elapsed / 5);
    return Math.max(-.3, Math.min(.8, hold + .13 * (target - actual) - .25 * rate));
}
// X-Plane geometry-only prediction. Never use as a certified landing or
// takeoff-performance calculation. Keep the existing runway and stopping
// reserve limits; elapsed flare time alone is not a contact observation.
function flareContactWindow(t) {
    const unknown = { seconds: null, stationM: null, reserveM: null, status: 'unverified' };
    if (!Object.values(t).every(Number.isFinite) || t.height < 0 || t.speed <= 0 || t.length <= 0 || t.sink >= -.3)
        return unknown;
    const seconds = t.height / (-t.sink), stationM = t.along + t.speed * seconds;
    const reserveM = landingReserve(stationM, t.length, t.speed);
    const status = stationM < 0 || stationM > t.length * .45 || reserveM < 0 ? 'outside-window' : seconds > 8 ? 'unverified' : 'within-window';
    return { seconds, stationM, reserveM, status };
}
function flareTimeExceeded(elapsed, w) {
    // The old 12-second watchdog still rejects unobserved or prolonged float.
    // It does not create a new recovery command when measured descent predicts
    // imminent contact within the unchanged runway/stop-reserve envelope.
    // A measured imminent contact may use at most the original three-second
    // grace interval. Repeated favorable projections cannot renew that budget.
    return !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 15 || elapsed > 12 && !(w.status === 'within-window' && w.seconds !== null && w.seconds <= 3 && elapsed + w.seconds <= 15);
}
/** Conditional integration: at either actuator limit, permit only a
 * correction towards the usable range, not further windup. */
function boundedBias(value, error, dt, gain, limit, actuator, low, high) {
    if (![value, error, dt, gain, limit, actuator, low, high].every(Number.isFinite) || dt < 0 || dt > .2 || gain < 0 || limit < 0 || low >= high)
        throw Error('Invalid simulator integrator state.');
    if ((actuator <= low && error < 0) || (actuator >= high && error > 0))
        return Math.max(-limit, Math.min(limit, value));
    return Math.max(-limit, Math.min(limit, value + error * dt * gain));
}
// Normal simulator contact feedback with explicit bounded pitch authority.
function normalContactPitch(target, actual, rate, entry, elapsed, nose, recovering) {
    if (![target, actual, rate, entry, elapsed].every(Number.isFinite) || elapsed < 0 || Math.abs(entry) > 1)
        throw Error('Invalid normal contact feedback');
    const c = (x, a, b) => Math.max(a, Math.min(b, x));
    if (nose || recovering) {
        // Do not chase the negative static deck angle back to zero with sustained
        // aft elevator. Retain damping through compression and nose-wheel unload.
        const attitude = c(target, -.25, .35) - actual;
        const restoring = attitude > 0 ? attitude * c(-rate / 2, 0, 1) : attitude;
        return c(.22 * restoring - .31 * rate, -.25, .65);
    }
    const hold = c(entry, 0, .9) * Math.max(0, 1 - elapsed / 5);
    return c(hold + .16 * (target - actual) - .32 * rate, -.30, .95);
}
// Increase only the release of residual aft demand, with bilateral support.
function rolloutPitchStep(previous, desired, rate, dt, noseLatched, bilateral) {
    if (![previous, desired, rate, dt].every(Number.isFinite) || dt < 0 || dt > .2)
        throw Error('Invalid rollout pitch transition');
    const base = noseLatched ? .6 : .9;
    const release = noseLatched && bilateral && previous > 0 && desired < previous
        ? .9 * Math.max(0, Math.min(1, (rate + 2) / 2)) : 0;
    // Extra slew can reach neutral but cannot add nose-down authority.
    const lower = Math.max(previous - (base + release) * dt, Math.min(0, previous - base * dt));
    return Math.max(lower, Math.min(previous + base * dt, desired));
}
function normalDerotationTarget(contactPitch, elapsed, nose) {
    if (![contactPitch, elapsed].every(Number.isFinite))
        throw Error('Invalid normal contact attitude');
    const x = Math.max(0, Math.min(1, (elapsed - .60) / 4.0));
    return nose ? 0 : Math.max(0, Math.min(8, contactPitch)) * (1 - x * x * (3 - 2 * x));
}
// Simulator-only terminal contact grace. Unlike a forecast deadline, the
// hard attempt age cannot be renewed by successive favorable predictions.
// A late exception requires actual low height, downward motion, a short
// valid contact projection and positive stopping reserve. Other approach
// gates (alignment, runway end, gear, energy, terrain) remain independent.
function normalFlareTimeExceeded(elapsed, w, height, sink) {
    if (![elapsed, height, sink].every(Number.isFinite) || elapsed < 0 || height < 0 || elapsed > 18)
        return true;
    if (!flareTimeExceeded(elapsed, w))
        return false;
    return !(height <= 3.5 && sink < -.3 && w.status === 'within-window' && w.seconds !== null && w.seconds > 0 && w.seconds <= 3 && w.reserveM !== null && w.reserveM > 0);
}
// Preserve the pre-recovery command through a bounded near-ground transition,
// rather than discarding its steady-state contribution when resetting bias.
function recoveryPitchDemand(nominal, entry, target, actual, rate, elapsed) {
    if (![nominal, entry, target, actual, rate, elapsed].every(Number.isFinite) || elapsed < 0)
        throw Error('Invalid simulator recovery pitch feedback');
    const c = (v, a, b) => Math.max(a, Math.min(b, v));
    const retain = c(entry, 0, .8) * Math.max(0, 1 - elapsed / 4);
    return c(Math.max(nominal, retain + .10 * (target - actual) - .12 * rate), -.75, .8);
}
//# sourceMappingURL=guidance-shaping.js.map