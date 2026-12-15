"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.groundSlew = void 0;
exports.newTaxiMotion = newTaxiMotion;
exports.taxiMotion = taxiMotion;
exports.groundHeadingError = groundHeadingError;
exports.observeStop = observeStop;
exports.stoppingMargin = stoppingMargin;
// X-Plane simulator ground-command shaping, not a vehicle dynamics model.
const clip = (v, a, b) => Math.max(a, Math.min(b, v));
const groundSlew = (old, target, rate, dt) => clip(target, old - rate * dt, old + rate * dt);
exports.groundSlew = groundSlew;
function newTaxiMotion(seed) {
    const brake = clip(seed?.brakes ?? 1, 0, 1);
    return { yaw: clip(seed?.yaw ?? 0, -1, 1), throttle: brake > 0 ? 0 : clip(seed?.throttle ?? 0, 0, .25), brake, mode: 'coast' };
}
function taxiMotion(s, t) {
    if (![t.speed, t.target, t.headingError, t.yawRate, t.dt].every(Number.isFinite) || t.speed < 0 || t.target < 0 || t.dt < 0 || t.dt > .2)
        throw Error('Invalid simulator taxi motion observation');
    const dt = t.dt;
    if (dt === 0)
        return { yaw: s.yaw, throttle: s.throttle, brake: s.brake, target: s.target ?? t.speed };
    s.speed ??= t.speed;
    s.target ??= t.speed;
    s.yawRate ??= t.yawRate;
    s.speed += dt / (.35 + dt) * (t.speed - s.speed);
    s.yawRate += dt / (.22 + dt) * (t.yawRate - s.yawRate);
    s.target = (0, exports.groundSlew)(s.target, t.stop ? 0 : t.target, t.target < s.target ? 1.25 : .65, dt);
    const error = s.target - s.speed;
    // Deadband plus hysteresis separates propulsion and braking. Never pulse
    // throttle and wheel brakes around the target because of a single sample.
    if (t.stop || error < -.35)
        s.mode = 'brake';
    else if (s.mode === 'brake' && error > -.12)
        s.mode = 'coast';
    if (!t.stop && s.mode !== 'brake') {
        if (error > .30)
            s.mode = 'drive';
        else if (error < -.10)
            s.mode = 'coast';
    }
    const yawLimit = clip(.85 - t.speed * .055, .28, .85);
    const desiredYaw = t.stop ? 0 : clip(.026 * t.headingError - .055 * s.yawRate, -yawLimit, yawLimit);
    s.yaw = (0, exports.groundSlew)(s.yaw, desiredYaw, .7, dt);
    const brakeDemand = t.stop ? (t.speed < .35 ? 1 : clip(.18 + .18 * t.speed, .25, .85)) : s.mode === 'brake' ? clip(-.28 * error, 0, .8) : 0;
    const powerDemand = !t.stop && t.powerAllowed && s.mode !== 'brake' ? clip(.035 + .055 * error, 0, .20) : 0;
    // Transfer through idle before increasing brakes; release brakes before
    // requesting power. A terminal stop can cut propulsion immediately.
    if (t.stop)
        s.throttle = 0;
    else
        s.throttle = (0, exports.groundSlew)(s.throttle, s.brake > 1e-6 || brakeDemand > 0 || !t.powerAllowed ? 0 : powerDemand, .28, dt);
    if (!t.powerAllowed)
        s.throttle = 0;
    s.brake = (0, exports.groundSlew)(s.brake, s.throttle > 1e-6 ? 0 : brakeDemand, brakeDemand > s.brake ? .7 : .6, dt);
    if (t.stop && t.speed < .35)
        s.brake = 1;
    if (s.brake > 1e-6)
        s.throttle = 0;
    return { yaw: s.yaw, throttle: s.throttle, brake: s.brake, target: s.target };
}
function groundHeadingError(axis, heading, lateral, speed, lookahead) {
    if (![axis, heading, lateral, speed, lookahead].every(Number.isFinite) || speed < 0 || lookahead <= 0)
        throw Error('Invalid simulator ground geometry');
    const wrap = (v) => ((v + 180) % 360 + 360) % 360 - 180;
    return wrap(axis - clip(Math.atan2(lateral, lookahead) * 180 / Math.PI, -32, 32) - heading);
}
function observeStop(s, speed, dt) {
    if (!Number.isFinite(speed) || speed < 0 || !Number.isFinite(dt) || dt < 0 || dt > .2)
        throw Error('Invalid simulator stop observation');
    if (dt === 0)
        return;
    if (s.speed !== undefined) {
        const d = clip((s.speed - speed) / dt, -3, 9), alpha = dt / (.65 + dt);
        s.decel += alpha * (d - s.decel);
        s.decelVariation = (s.decelVariation ?? 0) + alpha * (Math.abs(d - s.decel) - (s.decelVariation ?? 0));
        s.measuredSeconds = (s.measuredSeconds ?? 0) + dt;
    }
    s.speed = speed;
}
function stoppingMargin(s, speed, remaining) {
    if (!Number.isFinite(speed) || speed < 0 || !Number.isFinite(remaining))
        throw Error('Invalid simulator stopping margin observation');
    if (speed < .35)
        return remaining - 180;
    // Do not extrapolate an isolated peak or claim a positive margin when
    // there is no measured deceleration. No friction coefficient is invented.
    if ((s.measuredSeconds ?? 0) < .5 || s.decel <= .4)
        return null;
    const effective = clip(s.decel - .5 * (s.decelVariation ?? 0), .25, 3.5);
    return Math.max(0, remaining - 180 - speed * .8) - speed * speed / (2 * effective);
}
//# sourceMappingURL=ground-motion.js.map