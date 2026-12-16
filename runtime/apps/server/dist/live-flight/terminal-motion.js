"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifiedVertical = verifiedVertical;
exports.finalTrim = finalTrim;
exports.motionCommand = motionCommand;
// X-Plane feedback only. Keep the instrument channel and all of its
// independent approach, recovery and contact checks intact.
const clip = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const unit = (x) => clip(x, 0, 1);
function verifiedVertical(s, altitude, vy, indicated, dt) {
    if (dt === 0)
        return null;
    const prev = s.altitude, velocity = s.velocity;
    if (vy == null || ![vy, altitude, indicated, dt].every(Number.isFinite) || dt < 0 || dt > .2 ||
        Math.abs(vy) > 10 || Math.abs(vy - indicated) > 2.5) {
        s.altitude = s.velocity = s.elapsed = s.error = undefined;
        return null;
    }
    s.altitude = altitude;
    s.velocity = vy;
    // Check local velocity against successive MSL samples, never the
    // derivative of terrain clearance. Allow small position quantization.
    const residual = prev == null || velocity == null ? 0 : altitude - prev - dt * (velocity + vy) / 2;
    // A stuck velocity can pass individual frames at high sample rates.
    s.error = (s.error ?? 0) * Math.exp(-dt / .35) + residual;
    if (prev == null || velocity == null || Math.abs(vy - velocity) > 6 * dt + .08 ||
        Math.abs(residual) > .045 + dt * .7 || Math.abs(s.error) > .13) {
        s.elapsed = s.error = 0;
        return null;
    }
    s.elapsed = Math.min(.18, (s.elapsed ?? 0) + dt);
    return s.elapsed >= .18 ? vy : null;
}
function finalTrim(s, t) {
    const { dt, lateral, distance, vertical, gs, vy, speedMargin } = t;
    const closing = vy + gs * Math.tan(Math.PI / 60);
    // Cancel a persistent track bias before flare. Freeze through the
    // transition, never accumulate while intercepting or on the ground.
    if (!t.flare && distance > 350 && distance < 6500 && Math.abs(lateral) < 12) {
        s.course = clip(s.course - lateral * .0028 * dt, -.32, .32);
    }
    if (!t.flare && distance > 600 && distance < 3200) {
        // Learn only the residual after current path convergence. Stop
        // accumulating if energy is low and unwind when below the path.
        const residual = -vertical + Math.min(0, closing) * 5;
        s.descent = clip(s.descent + dt * (speedMargin < 1 ? -.16 : .032 * clip(residual - 1, -5, 2)), 0, .68);
    }
    const descent = s.descent * unit((distance - 200) / 420) * unit((-vertical + .25) / 2.5) *
        unit((speedMargin - .5) / 2) * unit((closing + 1.3) / .55);
    return { course: s.course * unit((18 - Math.abs(lateral)) / 6), descent };
}
function motionCommand(s, t) {
    const { dt, height, pitch, rate, load, previous, room, speedMargin, vy, along, gs, aimM } = t;
    if (!Object.values(t).every(Number.isFinite) || dt <= 0 || dt > .2 || height < 0 || height > 42 ||
        gs < 45 || gs > 115 || aimM <= 0 || room <= 3 || speedMargin < -4 || speedMargin >= 8 ||
        vy >= -.22 || vy < -7 || load <= .75 || load >= 1.15 || pitch >= 6.3 || pitch < -2 || Math.abs(rate) > 3 ||
        previous < -.45 || previous > .8) {
        s.active = false;
        s.equilibrium = undefined;
        return null;
    }
    // Estimate travel during gradual sink arrest. The indicative 0.45 m
    // clearance here never decides contact, wheel support or braking.
    const down = -vy;
    const projectedM = along + 2 * gs * Math.max(0, height - .45) / (down + .85);
    // Only adjust the early acceleration schedule with surplus speed and
    // stopping room. Never chase station during a late sink or unloading.
    const bias = .20 * unit((projectedM - aimM) / 100) * unit((height - 4) / 7) * unit((.76 - down * down / (2 * Math.max(.5, height))) / .14) *
        unit((room - 6) / 2) * unit((speedMargin + 1) / 2) * unit((rate + .6) / .4) * unit((load - .96) / .03);
    const required = (down * down - .70 ** 2) / (2 * Math.max(.32, height - .68));
    const goal = clip(required - bias, -.35, 1.10);
    const measured = clip((load - 1) * 9.81, -1.5, 1.5);
    // Pitch-rate feedback remains continuous through 200 fpm. The load
    // error detects the loss of support before indicated VSI reverses.
    const rateGoal = clip(1.45 * (goal - measured) + .65 * goal + .21, -.7, 1.35) *
        unit((6.3 - pitch) / .8);
    const error = rateGoal - rate;
    const old = s.equilibrium ?? clip(previous, .05, .60);
    const equilibrium = clip(old + .13 * dt * error, .05, .76);
    const request = equilibrium + .22 * error;
    const limited = clip(request, -.45, .80);
    // Stop winding up into either the rate limit or the position limit.
    s.equilibrium = (request - limited) * error > 0 || request > previous + .85 * dt && error > 0 ||
        request < previous - .45 * dt && error < 0 ? old : equilibrium;
    Object.assign(s, { active: true, projectedM, rateGoal, accelerationGoal: goal, stationBias: bias });
    return limited;
}
//# sourceMappingURL=terminal-motion.js.map