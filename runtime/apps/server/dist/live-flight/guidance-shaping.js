"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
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
exports.adaptiveFlareEntry = adaptiveFlareEntry;
exports.adaptiveFlareSink = adaptiveFlareSink;
exports.adaptiveFlarePitch = adaptiveFlarePitch;
exports.adaptiveFlarePower = adaptiveFlarePower;
exports.landingPitchCommand = landingPitchCommand;
exports.derotationTarget = derotationTarget;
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
    if (!ground) {
        s.speed = undefined;
        s.decel = 0;
        s.brake = 0;
        s.throttle = 0;
        return { brake: 0, throttle: 0, spoiler: 0 };
    }
    if (dt <= 0 || dt > .2)
        return { brake: s.brake, throttle: s.throttle, spoiler: speed >= 7 ? 1 : 0 };
    if (s.speed !== undefined)
        s.decel += dt / (.7 + dt) * (Math.max(-2, Math.min(8, (s.speed - speed) / dt)) - s.decel);
    s.speed = speed;
    const reserve = Math.max(1, Math.min(gap - 60, runwayRemaining - 180));
    const required = Math.max(0, (speed * speed - 16) / (2 * reserve));
    const goal = Math.min(4.5, Math.max(0, required + .25));
    const demand = speed >= 7 ? Math.max(.12, Math.min(1, goal / 4.5 + .1 * (goal - s.decel))) : Math.max(0, Math.min(1, (speed - 4) * .3));
    s.brake = required >= 4 ? 1 : Math.max(0, Math.min(1, s.brake + Math.max(-.65 * dt, Math.min(.85 * dt, demand - s.brake))));
    const power = speed < 7 && s.brake < .05 && gap > 0 ? Math.max(0, Math.min(.2, (4 - speed) * .06)) : 0;
    s.throttle = s.brake >= .05 ? 0 : Math.max(0, Math.min(.2, s.throttle + Math.max(-.4 * dt, Math.min(.2 * dt, power - s.throttle))));
    return { brake: s.brake, throttle: s.throttle, spoiler: speed >= 7 ? 1 : 0 };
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
//# sourceMappingURL=guidance-shaping.js.map