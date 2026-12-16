"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifiedVertical = verifiedVertical;
exports.trackTrim = trackTrim;
exports.entryWindow = entryWindow;
exports.finalTrim = finalTrim;
exports.motionCommand = motionCommand;
// X-Plane feedback only. Keep the instrument channel and all of its
// independent approach, recovery and contact checks intact.
const clip = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const unit = (x) => clip(x, 0, 1);
function verifiedVertical(s, altitude, vy, indicated, dt, projected) {
    if (dt === 0)
        return null;
    const prev = s.altitude, velocity = s.velocity;
    const reset = (reason) => {
        s.altitude = s.velocity = s.history = s.source = s.residual = undefined;
        s.reason = reason;
        return null;
    };
    if (vy == null || ![vy, altitude, indicated, dt].every(Number.isFinite) || dt < 0 || dt > .2 ||
        Math.abs(vy) > 15 || Math.abs(indicated) > 12)
        return reset('invalid-sample');
    if (projected != null && (!Number.isFinite(projected) || Math.abs(projected) > 10))
        return reset('invalid-projection');
    s.altitude = altitude;
    s.velocity = vy;
    s.source = undefined;
    s.residual = undefined;
    s.reason = 'collecting';
    if (prev == null || velocity == null)
        return null;
    const rise = altitude - prev, local = dt * (velocity + vy) / 2;
    if (Math.abs(vy - velocity) > 6 * dt + .08 || Math.abs(rise) > dt * 12 + .04 || Math.abs(rise - local) > dt * 4 + .04)
        return reset('discontinuity');
    const history = s.history ??= [];
    history.push({ dt, rise, local });
    let span = history.reduce((a, b) => a + b.dt, 0);
    while (history.length > 1 && span - history[0].dt >= .24)
        span -= history.shift().dt;
    if (history.length > 64)
        return reset('sample-clock');
    if (span < .18 - 1e-8)
        return null;
    if (history.every(x => x.rise === 0) && Math.abs(indicated) > .5)
        return reset('stale-altitude');
    const offset = history.reduce((a, b) => a + b.rise - b.local, 0) / span;
    const correction = Math.abs(offset) < 1e-8 ? 0 : offset;
    // A coordinate offset changes slowly. Disagreement within the window
    // indicates a stale velocity, teleport or a change of scenery origin.
    if (Math.abs(correction) > 3.5 || history.some(x => Math.abs(x.rise - x.local - correction * x.dt) > .012 + .32 * x.dt))
        return reset('inconsistent-motion');
    const observed = vy + correction;
    if (Math.abs(observed) > 10 || Math.abs(observed - indicated) > 2.5)
        return reset('instrument-conflict');
    if (projected != null) {
        if (Math.abs(projected - observed) > .38)
            return reset('projection-conflict');
        s.source = 'sdk';
    }
    else {
        s.source = 'altitude';
    }
    s.residual = correction;
    s.reason = undefined;
    // With no SDK projection, use the measured MSL slope with the change
    // from mean to current local velocity. Never use a fixed airport offset.
    return projected == null ? observed : .8 * projected + .2 * observed;
}
function trackTrim(s, dt, lateral, distance, flare) {
    if (!Number.isFinite(dt) || dt < 0 || dt > .2 || !Number.isFinite(lateral) || !Number.isFinite(distance))
        return 0;
    if (!flare && distance > 350 && distance < 6500 && Math.abs(lateral) < 12)
        s.course = clip(s.course - lateral * .0028 * dt, -.32, .32);
    return s.course * unit((18 - Math.abs(lateral)) / 6);
}
// Use the measured runway-relative path, not terrain clearance, to
// forecast how far down the runway a high approach would start flare.
// A falling indicated sink must not move the entry gate away from us.
function entryWindow(t) {
    const { distance, gs, vy, vertical, nominal } = t;
    if (!Object.values(t).every(Number.isFinite) || gs < 45 || gs > 115 || vy > -1.5 || vy < -7 ||
        nominal < 16 || nominal > 42 || distance < 0 || distance > 5500)
        return;
    const pathDown = gs * Math.tan(Math.PI / 60);
    const travel = Math.max(0, (distance - 1.5 * gs) / gs);
    const excess = Math.max(0, -vertical + Math.min(0, vy + pathDown) * Math.min(6, travel));
    const down = -vy;
    // Backstop a lagging instrument with measured arrest distance. Limit
    // the additional lead by both energy and elapsed travel to the threshold.
    const energyHeight = 2 * down + Math.max(0, down * down - .85 ** 2) / (2 * .8);
    const floor = 15.24 + 1.45 * pathDown;
    const lead = unit((excess - .25) / 2) * unit((down - 2.5) / 1.5);
    const height = Math.min(42, nominal + 3, Math.max(nominal, energyHeight, nominal + lead * Math.max(0, floor - nominal)));
    return { height, excess, travel, projectedAlongM: -distance + gs * Math.max(0, 15.24 + distance * pathDown - vertical - height) / down };
}
function finalTrim(s, t) {
    const { dt, lateral, distance, vertical, gs, vy, speedMargin } = t;
    const closing = vy + gs * Math.tan(Math.PI / 60);
    const course = trackTrim(s, dt, lateral, distance, t.flare);
    if (!t.flare && distance > 600 && distance < 3200) {
        // Learn only the residual after current path convergence. Stop
        // accumulating if energy is low and unwind when below the path.
        // Remove persistent high-path error before flare. Keep the learned
        // bias separate from actual descent and stop learning on short final.
        const residual = -vertical + Math.min(0, closing) * 5;
        s.descent = clip(s.descent + dt * (speedMargin < 1 ? -.16 : .07 * clip(residual - .2, -5, 2)), 0, .95);
    }
    // Fade the stored correction before the threshold. Withhold it on
    // low energy, path crossing or a fast return to the glide path.
    // Correct new excess even before the integrator has learned the
    // persistent component. Withdraw the transient part well above flare.
    const e = t.entry;
    const transient = e && !t.flare ? unit((distance - 450) / 400) * unit((3200 - distance) / 400) *
        clip((e.excess - .5) / Math.max(6, e.travel), 0, .75) : 0;
    const descent = (t.flare ? 0 : Math.min(.95, s.descent + transient)) * unit((distance - 150) / 120) * unit((-vertical - .1) / .6) *
        unit((speedMargin - .5) / 2) * unit((closing + .65) / .4);
    return { course, descent };
}
function motionCommand(s, t) {
    const { dt, height, pitch, rate, load, previous, room, speedMargin, vy, along, gs, aimM } = t;
    if (!Object.values(t).every(Number.isFinite) || dt <= 0 || dt > .2 || height < 0 || height > 42 ||
        gs < 45 || gs > 115 || aimM <= 0 || room <= 3 || speedMargin < -4 || speedMargin >= 8 ||
        vy >= -.22 || vy < -7 || load <= .75 || load >= 1.15 || pitch >= 6.3 || pitch < -2 || Math.abs(rate) > 3 ||
        previous < -.45 || previous > .8) {
        s.active = false;
        s.equilibrium = s.lastVy = s.lastLoadAccel = s.accelerationResidual = undefined;
        s.profile = s.entryExcessM = s.samplePeriod = s.scheduledDownMps = s.profileWeight = undefined;
        return null;
    }
    // Estimate travel during gradual sink arrest. The indicative 0.45 m
    // clearance here never decides contact, wheel support or braking.
    const down = -vy;
    const projectedM = along + 2 * gs * Math.max(0, height - .45) / (down + .85);
    // Only adjust the early acceleration schedule with surplus speed and
    // stopping room. Never chase station during a late sink or unloading.
    // With long sample holds the load loop responds later. Filter cadence
    // to avoid switching gains on alternating short and long callbacks.
    const period = s.samplePeriod ?? dt;
    s.samplePeriod = period + dt / (.4 + dt) * (dt - period);
    const slow = unit((s.samplePeriod - .05) / .15);
    const late = unit((projectedM - aimM - 60) / 60);
    const bias = (.23 + .05 * slow + .02 * late) * unit((projectedM - aimM) / 80) * unit((height - 4 + slow) / (7 - 4 * slow)) * unit((.76 - down * down / (2 * Math.max(.5, height))) / .14) *
        unit((room - 6) / 2) * unit((speedMargin + 1) / 2) * unit((rate + .6) / .4) * unit((load - .96) / .03);
    // Preserve positive closure at coarse cadence while keeping the
    // target between 0.70 and 0.90 m/s. The load and rate limits still apply.
    const required = (down * down - (.70 + .20 * slow) ** 2) / (2 * Math.max(.32, height - .68));
    // Start arrest earlier only when the projected station has room.
    // Recheck the projection each frame. Never force a float to improve
    // indicated VSI, or add lift to a shallow or nearly settled descent.
    const lead = .18 * unit((room - 6) / 2) * unit((speedMargin + 1) / 2) * unit((aimM + 45 - projectedM) / 70) *
        unit((13 - height) / 3) * unit((down - 1) / .5) * unit((height - .8) / 1.6) * unit((5.5 - pitch) / .75);
    const measured = clip((load - 1) * 9.81, -1.5, 1.5);
    // Select the clearance profile only on an established descent with
    // measured speed and sufficient room. Never initialize it near contact.
    s.profile ??= height >= 14 && height <= 31 && down >= 3 && down <= 5.8 &&
        gs >= 60 && gs <= 100 && room > 6 && speedMargin >= 0 && projectedM >= aimM - 85;
    const baseline = clip(required - bias + lead, -.35, 1.10);
    let goal = baseline;
    s.profileWeight = 0;
    if (s.profile) {
        // Compare normal load against the observed velocity change over this
        // same interval. Limit both noisy derivatives and sustained disagreement.
        if (s.lastVy != null && s.lastLoadAccel != null) {
            const error = (vy - s.lastVy) / dt - (s.lastLoadAccel + measured) / 2;
            const prior = s.accelerationResidual ?? 0;
            s.accelerationResidual = prior + dt / (.11 + dt) * (clip(error, -.4, .4) - prior);
        }
        s.lastVy = vy;
        s.lastLoadAccel = measured;
        // Integrate a clearance-dependent acceleration schedule. Reduce
        // acceleration progressively in the last 1.72 m to keep positive
        // closure, instead of waiting for a delayed VSI to indicate arrest.
        const h = Math.max(.01, height - .45), taper = unit(h / 1.72);
        // Capture the path excess once. Recomputing it after arrest begins
        // would interpret the flare itself as an increasingly high approach.
        s.entryExcessM ??= height - 15.24 + along * Math.tan(Math.PI / 60);
        const spare = unit((6 - s.entryExcessM) / 1.75);
        const span = .406 - .03 * spare;
        const accel = .51 + span * taper;
        const work = .51 * h + span * taper * (h - .5 * Math.min(h, 1.72));
        const target = Math.sqrt(.73 ** 2 + 2 * work);
        const correction = (.52 - .17 * unit((6 - height) / 3)) * (accel - measured) - 1.23 * (s.accelerationResidual ?? 0);
        const cadence = .10 - .09 * slow - .023 * slow * slow;
        const schedule = clip(.06 * spare + accel + 1.52 * (down - target) + correction + cadence + .09 * unit((height - 10) / 5), -.16 * (1 - spare), 1.10);
        const weight = unit((room - 4) / 2) * unit((speedMargin + 2) / 2) * unit((6 - pitch) / .8) *
            unit((1.15 - load) / .035) * unit((rate + 1.6) / .75) * unit((down - .22) / .12);
        s.profileWeight = weight;
        s.scheduledDownMps = target;
        goal = baseline + weight * (schedule - baseline);
    }
    // Pitch-rate feedback remains continuous through 200 fpm. The load
    // error detects the loss of support before indicated VSI reverses.
    const rateGoal = clip((1.45 - .35 * slow) * (goal - measured) + .65 * goal + .21, -.7, 1.35) *
        unit((6.3 - pitch) / .8);
    const error = rateGoal - rate;
    const old = s.equilibrium ?? clip(previous, .05, .60);
    const equilibrium = clip(old + .13 * dt * error, .05, .76);
    const request = equilibrium + .22 * error;
    const limited = clip(request, -.45, .80);
    // Stop winding up into either the rate limit or the position limit.
    s.equilibrium = (request - limited) * error > 0 || request > previous + .85 * dt && error > 0 ||
        request < previous - .45 * dt && error < 0 ? old : equilibrium;
    Object.assign(s, { active: true, projectedM, rateGoal, accelerationGoal: goal, stationBias: bias * (1 - s.profileWeight), arrestLead: lead * (1 - s.profileWeight) });
    return limited;
}
//# sourceMappingURL=terminal-motion.js.map