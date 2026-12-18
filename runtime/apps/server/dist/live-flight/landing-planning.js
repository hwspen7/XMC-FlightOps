"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.newContactTrend = void 0;
exports.landingPlan = landingPlan;
exports.retrySchedule = retrySchedule;
exports.plannedReserve = plannedReserve;
exports.updateContactTrend = updateContactTrend;
exports.dynamicContact = dynamicContact;
exports.approachAdaptation = approachAdaptation;
exports.normalFlareSink = normalFlareSink;
exports.terminalSchedule = terminalSchedule;
exports.plannedFlareSink = plannedFlareSink;
exports.arrivalBudgetContext = arrivalBudgetContext;
exports.assessContactForecast = assessContactForecast;
exports.flareRoomSeconds = flareRoomSeconds;
exports.retainApproachConstraint = retainApproachConstraint;
exports.assessLandingBudget = assessLandingBudget;
exports.recoveryAdaptation = recoveryAdaptation;
exports.recoveryFuel = recoveryFuel;
exports.newClosureCheck = newClosureCheck;
exports.observeClosure = observeClosure;
const landing_precision_1 = require("./landing-precision");
// X-Plane simulator planning only, not a certified aircraft performance model.
// Retain the existing stopping allowance as an upper bound on assumed braking
// capability. Never credit an unobserved reverse or improve reserve on prediction.
const c = (v, a, b) => Math.max(a, Math.min(b, v));
function landingPlan(length, mass, speed, friction, retries) {
    if (![length, mass, speed, retries].every(Number.isFinite) || length <= 0 || mass <= 0 || speed < 0 || retries < 0)
        throw Error('Invalid simulator landing plan');
    // Unknown surface is kept explicitly unverified; nonzero wet/contaminated
    // codes use a conservative penalty rather than a fabricated friction table.
    // Unknown uses the existing conservative simulator penalty, not dry credit.
    const surfaceObserved = typeof friction === 'number' && Number.isFinite(friction) && friction >= 0 && Number.isInteger(friction);
    const degradedSurface = surfaceObserved && friction > 0;
    const decel = 2.7 * c(77000 / mass, .8, 1) * ((degradedSurface || !surfaceObserved) ? .75 : 1);
    const retryLevel = c(Math.floor(retries), 0, 4);
    const touchdownBudgetM = Math.min((0, landing_precision_1.precisionZone)(length).endM, Math.max(0, length - speed * speed / (2 * decel) - 2 * speed - 180));
    const speedBudgetMps = stationSpeedBudget(length, Math.min(350, length * .18), decel);
    return { decel, touchdownBudgetM, speedBudgetMps, short: touchdownBudgetM < 850 || length < 2600, degradedSurface, retryLevel, surfaceObserved };
}
function stationSpeedBudget(length, station, decel) {
    const available = Math.max(0, length - station - 180);
    return Math.max(0, -2 * decel + Math.sqrt(4 * decel * decel + 2 * decel * available));
}
// Previous attempt information only trims optional approach energy. It cannot
// alter the current attempt's stopping checks, forecast or wind protection.
function retrySchedule(plan, length, station) {
    if (station == null || !Number.isFinite(station) || station <= 350 || plan.retryLevel === 0)
        return plan;
    const cap = stationSpeedBudget(length, Math.min(station, length * .45), plan.decel);
    return { ...plan, short: true, speedBudgetMps: Math.min(plan.speedBudgetMps, cap) };
}
function plannedReserve(along, length, speed, plan) {
    return length - Math.max(0, along) - speed * speed / (2 * plan.decel) - 2 * speed - 180;
}
const newContactTrend = () => ({ accel: 0, speedRate: 0, observed: 0 });
exports.newContactTrend = newContactTrend;
function updateContactTrend(s, sink, speed, dt) {
    if (![sink, speed, dt].every(Number.isFinite) || dt < 0 || dt > .2)
        throw Error('Invalid simulator contact trend');
    if (dt === 0)
        return;
    if (s.sink !== undefined && s.speed !== undefined) {
        const a = dt / (.45 + dt);
        s.accel += a * (c((sink - s.sink) / dt, -5, 5) - s.accel);
        s.speedRate += a * (c((speed - s.speed) / dt, -4, 4) - s.speedRate);
        s.observed += dt;
    }
    s.sink = sink;
    s.speed = speed;
}
// Estimate a short measured-acceleration horizon and then constant descent.
// A trend that arrests descent before contact has no finite verified contact
// projection. Retain the constant-rate result as an independent diagnostic.
function dynamicContact(t, s, plan) {
    const unknown = { seconds: null, stationM: null, reserveM: null, status: 'unverified', trendSeconds: null, trendStationM: null, trendReserveM: null, trendSpeedMps: null, watchdogSeconds: null, limitingReserveM: null, limitingBasis: 'unverified', trendObserved: false, accel: Number.isFinite(s.accel) ? s.accel : 0 };
    if (!Object.values(t).every(Number.isFinite) || ![s.accel, s.speedRate, s.observed, plan.decel].every(Number.isFinite) || s.observed < 0 || plan.decel <= 0 || t.height < 0 || t.speed <= 0 || t.length <= 0 || t.sink >= -.3)
        return unknown;
    const seconds = t.height / -t.sink, stationM = t.along + t.speed * seconds, reserveM = plannedReserve(stationM, t.length, t.speed, plan);
    const horizon = s.observed >= .35 ? Math.min(1, seconds) : 0;
    const accel = c(s.accel, -1.5, 1.5), a = accel;
    const endSink = t.sink + a * horizon, remaining = t.height + t.sink * horizon + .5 * a * horizon * horizon;
    let trendSeconds = null;
    if (remaining <= 0) {
        // Bisection is stable at zero acceleration and near a repeated root.
        let lo = 0, hi = horizon;
        for (let i = 0; i < 24; i++) {
            const m = (lo + hi) / 2;
            if (t.height + t.sink * m + .5 * a * m * m > 0)
                lo = m;
            else
                hi = m;
        }
        trendSeconds = hi;
    }
    else if (endSink < -.3)
        trendSeconds = horizon + remaining / -endSink;
    // Use observed positive ground acceleration over the same bounded
    // horizon. Do not credit extrapolated deceleration for runway protection.
    const speedAccel = s.observed >= .35 ? c(s.speedRate, 0, 1) : 0;
    const travelHorizon = trendSeconds === null ? 0 : Math.min(horizon, trendSeconds);
    const trendSpeedMps = trendSeconds === null ? null : t.speed + speedAccel * travelHorizon;
    const trendStationM = trendSeconds === null ? null : t.along + t.speed * trendSeconds + speedAccel * travelHorizon * (trendSeconds - .5 * travelHorizon);
    const trendReserveM = trendStationM === null || trendSpeedMps === null ? null : plannedReserve(trendStationM, t.length, trendSpeedMps, plan);
    const outside = (x, r) => x < 0 || x > t.length * .45 || r < 0;
    const status = outside(stationM, reserveM) || trendStationM !== null && trendReserveM !== null && outside(trendStationM, trendReserveM) ? 'outside-window' : seconds > 8 || trendSeconds === null || trendSeconds > 8 ? 'unverified' : 'within-window';
    const limitingBasis = trendReserveM !== null && trendReserveM < reserveM ? 'trend' : 'constant';
    return { seconds, stationM, reserveM, status, trendSeconds, trendStationM, trendReserveM, trendSpeedMps, watchdogSeconds: trendSeconds === null ? null : Math.max(seconds, trendSeconds), limitingReserveM: Math.min(reserveM, trendReserveM ?? reserveM), limitingBasis, trendObserved: s.observed >= .35, accel: a };
}
function approachAdaptation(plan, reference, remaining, headwind, measuredIasTasRatio) {
    const level = plan.short ? 1 : 0;
    const retry = plan.retryLevel;
    // Earlier energy/configuration stabilization; never command below reference.
    const addition = Math.max(1, 5 - level * 2 - retry);
    const distance = Math.max(0, remaining - (6000 + level * 3000 + retry * 1000));
    const minimum = reference + 1;
    const scheduled = c(reference + addition + distance * .0035, reference + addition, Math.max(220, reference + addition));
    const windAddition = c((headwind - 10) * .35, 0, 10);
    // Translate the conservative ground-speed budget into IAS only when the
    // simulator supplies a valid conversion. It may trim optional excess speed,
    // never the reference or the wind addition, and is not a clearance to land.
    const budgetIasKt = typeof measuredIasTasRatio === 'number' && Number.isFinite(measuredIasTasRatio) && measuredIasTasRatio >= .35 && measuredIasTasRatio <= 1.15 && Number.isFinite(headwind)
        ? Math.max(0, (plan.speedBudgetMps * 1.94384449 + headwind) * measuredIasTasRatio) : null;
    const budgetFeasible = budgetIasKt === null ? null : budgetIasKt >= minimum + windAddition;
    const weight = c((18000 - remaining) / 9000, 0, 1);
    const limited = budgetIasKt === null ? scheduled : Math.max(minimum, Math.min(scheduled, budgetIasKt - windAddition));
    const target = scheduled + weight * (limited - scheduled);
    return { targetKt: target, windAddition, gearDistanceM: 15000 + level * 3000 + retry * 1500, flareSinkBlend: Math.min(.35, level * .15 + retry * .05), budgetIasKt, budgetFeasible };
}
// Use the same linear height profile for normal flare and the planning
// estimate. Integrating dh / |sink(h)| gives the nominal time to contact.
// This estimate trims discretionary speed only. Guards always use live data.
function normalFlareSink(height, start, entry, constrained = false) {
    if (![height, start, entry].every(Number.isFinite) || start <= 0)
        throw Error('Invalid normal simulator flare geometry');
    const end = constrained ? -.95 : -.75;
    return end + (c(entry, -7, -1.2) - end) * c(height / start, 0, 1);
}
function terminalSchedule(plan, length, reference, context) {
    if (!plan.short || !context)
        return plan;
    const wind = c((context.headwind - 10) * .35, 0, 10);
    const gs = ((reference + 1 + wind) / context.ratio - context.headwind) / 1.94384449;
    if (!Number.isFinite(gs) || gs <= 0)
        return plan;
    const down = c(gs * Math.tan(3 * Math.PI / 180), 1.2, 7);
    const station = 15.24 * gs * Math.log(down / .75) / (down - .75);
    return { ...plan, speedBudgetMps: Math.min(plan.speedBudgetMps, stationSpeedBudget(length, Math.min(length * .45, station), plan.decel)) };
}
// Shape the late sink target without lowering its original near-contact floor.
// Earlier in the flare, a less abrupt reduction is requested on a constrained
// runway; the measured sink and stopping guards remain authoritative.
function plannedFlareSink(base, entry, height, start, blend) {
    if (![base, entry, height, start, blend].every(Number.isFinite) || start <= 0)
        throw Error('Invalid planned simulator flare sink');
    const f = c(height / start, 0, 1);
    // Wash out the runway adjustment before the last quarter of the flare.
    const x = c((f - .25) / .25, 0, 1);
    return Math.min(-.75, base + Math.min(0, entry - base) * c(blend, 0, .35) * 4 * f * (1 - f) * x * x * (3 - 2 * x));
}
/** Simulator planning: use the destination runway axis, not the aircraft
 * heading or a turn intercept course. Reject clipped/fabricated ratios. */
function arrivalBudgetContext(ias, tas, wind, from, course) {
    if (!Number.isFinite(ias) || ias <= 0 || typeof tas !== 'number' || !Number.isFinite(tas) || tas <= 70 || typeof wind !== 'number' || !Number.isFinite(wind) || wind < 0 || typeof from !== 'number' || !Number.isFinite(from) || !Number.isFinite(course))
        return null;
    const ratio = ias / tas;
    if (ratio < .35 || ratio > 1.15)
        return null;
    return { ratio, headwind: wind * Math.cos((from - course) * Math.PI / 180) };
}
// Keep model time, station and reserve paired. A distant/unverified
// prediction cannot borrow the other model's finite near-contact time.
// No additional grace is granted near the ground, and the existing
// physical stopping and flare watchdog checks remain independent.
function assessContactForecast(w, length, height) {
    const models = [{ basis: 'constant', time: w.seconds, station: w.stationM, reserve: w.reserveM }, { basis: 'trend', time: w.trendSeconds, station: w.trendStationM, reserve: w.trendReserveM }];
    const valid = (m) => (m.basis === 'constant' || w.trendObserved) && m.time !== null && Number.isFinite(m.time) && m.time >= 0 && m.station !== null && Number.isFinite(m.station) && m.reserve !== null && Number.isFinite(m.reserve);
    const outside = (m) => valid(m) && (m.station < 0 || m.station > length * .45 || m.reserve < 0);
    const timely = (m) => valid(m) && m.time <= 8;
    const verified = Number.isFinite(length) && length > 0 && Number.isFinite(height) && height >= 0;
    const unsafe = verified ? models.filter(m => timely(m) && outside(m)).map(m => m.basis) : [];
    const uncertain = verified ? models.filter(m => !timely(m)).map(m => m.basis) : models.map(m => m.basis);
    const disagreement = verified && models.some(outside) && models.some(m => timely(m) && !outside(m));
    // The final near-ground gate retains conservative cross-model rejection.
    const nearGroundConflict = verified && height <= 3.5 && models.some(outside) && models.some(timely);
    const mode = !verified ? 'unverified' : unsafe.length || nearGroundConflict ? 'outside' : uncertain.length || w.status !== 'within-window' ? 'unverified' : 'within';
    return { mode, unsafe, uncertain, disagreement, nearGroundConflict };
}
// Additional room beyond BOTH predicted contact stations, after accounting
// for the stopping model and hard landing envelope. This is a limit on
// discretionary flare support only, never a replacement for the hard guards.
function flareRoomSeconds(w, length, speed) {
    if (!w.trendObserved || w.status !== 'within-window' || w.stationM == null || w.trendStationM == null ||
        w.reserveM == null || w.trendReserveM == null || w.trendSpeedMps == null || w.seconds == null || w.trendSeconds == null ||
        ![length, speed, w.stationM, w.trendStationM, w.reserveM, w.trendReserveM, w.trendSpeedMps, w.seconds, w.trendSeconds].every(Number.isFinite) ||
        length <= 0 || speed <= 0 || w.trendSpeedMps <= 0 || Math.min(w.stationM, w.trendStationM, w.seconds, w.trendSeconds) < 0 ||
        Math.max(w.seconds, w.trendSeconds) > 8)
        return null;
    const zone = length * .45 - Math.max(w.stationM, w.trendStationM);
    return Math.max(0, Math.min(zone, w.reserveM, w.trendReserveM)) / Math.max(speed, w.trendSpeedMps);
}
// A short-runway schedule cannot toggle back to its higher-energy mode
// within one approach just because instantaneous speed crossed a boundary.
function retainApproachConstraint(plan, latched) {
    return { ...plan, short: plan.short || latched };
}
/** Model feasibility, not a certified landing performance limit. Only
 * observed context can establish model incompatibility; a constrained
 * nominal touchdown budget is not itself proof that landing is impossible. */
function assessLandingBudget(plan, length, reference, context, massObserved, ceiling, configured) {
    const unavailable = { status: 'unverified', thresholdReserveM: null, referenceFloorKt: null, ceilingConflict: false };
    if (!massObserved || !plan.surfaceObserved || !context || ![length, reference, ceiling, plan.decel, context.ratio, context.headwind].every(Number.isFinite) || length <= 0 || reference <= 0 || ceiling <= 0 || plan.decel <= 0 || context.ratio < .35 || context.ratio > 1.15)
        return unavailable;
    const windAddition = c((context.headwind - 10) * .35, 0, 10);
    const floor = reference + 1 + windAddition;
    const gs = Math.max(0, (floor / context.ratio - context.headwind) / 1.94384449);
    const thresholdReserveM = plannedReserve(0, length, gs, plan);
    const ceilingConflict = configured && ceiling < reference;
    const constrained = gs > plan.speedBudgetMps || configured && ceiling < floor;
    const status = thresholdReserveM < 0 || ceilingConflict ? 'infeasible' : constrained ? 'constrained' : 'feasible';
    return { status, thresholdReserveM, referenceFloorKt: floor, ceilingConflict };
}
/** Existing simulator adaptation schedule selection, not new flight gains.
 * A low-speed or wind-loss event cannot be used as evidence to trim the
 * optional speed margin on the next approach. Retain independent runway
 * and reference constraints; no credit for an unobserved speed direction. */
function recoveryAdaptation(reason, ias, reference) {
    const reasons = reason.split(',').map(s => s.trim());
    const categories = new Set();
    const measured = typeof ias === 'number' && Number.isFinite(ias) && typeof reference === 'number' && Number.isFinite(reference) && reference > 0;
    let eligible = false;
    for (const r of reasons) {
        switch (r) {
            case 'Projected touchdown outside landing window':
            case 'Landing stopping reserve exhausted':
            case 'Landing runway budget infeasible at modeled threshold':
                categories.add('runway');
                eligible = true;
                break;
            case 'Speed':
                if (!measured || ias === reference)
                    categories.add('unknown-speed');
                else if (ias < reference)
                    categories.add('low-speed');
                else {
                    categories.add('high-speed');
                    eligible = true;
                }
                break;
            case 'Flare energy / sink margin':
                if (!measured)
                    categories.add('unknown-speed');
                else if (ias < reference)
                    categories.add('low-speed');
                else if (ias > reference)
                    categories.add('high-speed');
                else
                    categories.add('vertical');
                break;
            case 'Flare watchdog: imminent valid contact unverified':
            case 'Sink rate':
            case 'Vertical path':
                categories.add('vertical');
                eligible = true;
                break;
            case 'Observed abnormal approach descent':
            case 'Measured descent arrest; contact projection unverified':
                categories.add('vertical');
                break;
            case 'Observed rapid wind / airspeed loss':
                categories.add('disturbance');
                break;
            case 'Gear':
            case 'Flaps':
            case 'Landing reference and configured speed ceiling incompatible':
                categories.add('configuration');
                break;
            case 'Alignment':
            case 'Bank':
            case 'No aligned final approach.':
            case 'Final approach corridor':
                categories.add('alignment');
                break;
            case 'Sustained bounce · conditional recovery':
                categories.add('bounce');
                break;
            case 'Console request':
                categories.add('manual');
                break;
            default: categories.add('other');
        }
    }
    // Keep the prior schedule for ambiguous or contradictory energy indications.
    // Also reject a known low-energy observation even if the triggering reason
    // was a runway or vertical-path violation.
    const lowObserved = measured && ias < reference;
    const constrain = eligible && !lowObserved && !categories.has('low-speed') && !categories.has('unknown-speed') && !categories.has('disturbance') && !categories.has('configuration');
    return { categories: [...categories], action: constrain ? 'constrain' : 'retain', iasKt: measured ? ias : null, referenceKt: measured ? reference : null };
}
// Simulator fuel planning. Keep the existing 30 minute reserve and flow floor,
// but budget the complete remaining path, including the initial turning legs.
function recoveryFuel(fuel, flow, distanceM) {
    if (fuel == null || flow == null || ![fuel, flow, distanceM].every(Number.isFinite) || fuel < 0 || flow <= 0 || distanceM < 0)
        return { status: 'unknown', requiredKg: null, marginKg: null };
    const requiredKg = Math.max(2, flow) * (1800 + Math.max(600, distanceM / 90 + 180));
    if (!Number.isFinite(requiredKg))
        return { status: 'unknown', requiredKg: null, marginKg: null };
    return { status: fuel >= requiredKg ? 'sufficient' : 'low', requiredKg, marginKg: fuel - requiredKg };
}
// Landing-only cross-check for the missing root of the VSI acceleration
// projection. Use actual displacement in BOTH height channels. A projection
// remains unverified for the watchdog and discretionary energy support.
function newClosureCheck() {
    return { spent: 0, unconfirmed: 0, history: [] };
}
function observeClosure(s, t) {
    const { time, dt, agl, msl, sdk, sink, speed, along, length, plan } = t;
    const h = s.history, last = h.at(-1);
    if (!t.eligible || ![time, dt, agl, msl, sink, speed, along, length].every(Number.isFinite) ||
        dt <= 0 || dt > .2 || agl <= 0 || agl > 3 || speed < 45 || speed > 105 || along < 0 ||
        !plan.surfaceObserved || plan.degradedSurface || plan.short || length < 2700) {
        h.length = 0;
        return;
    }
    if (last && (Math.abs(time - last.time - dt) > .001 || msl >= last.msl || agl > last.agl + .015 ||
        last.msl - msl > dt * 3 + .01 || last.agl - agl > dt * 3 + .04))
        h.length = 0;
    h.push({ time, agl, msl, sdk });
    while (h.length > 1 && time - h[1].time >= .20)
        h.shift();
    if (h.length > 64) {
        h.length = 0;
        return;
    }
    const span = time - h[0].time;
    if (!t.missingTrend || span < .20 - 1e-9 || agl > 1.8 || sink >= -.3 || sink < -1.6 ||
        sdk == null || !Number.isFinite(sdk) || sdk >= -.25 || sdk < -1.6 || s.spent + dt > 2.5 + 1e-9)
        return;
    const terrainDown = (h[0].agl - agl) / span, mslDown = (h[0].msl - msl) / span;
    const down = Math.min(terrainDown, mslDown, -sdk, -sink);
    if (down < .25 || Math.abs(mslDown - terrainDown) > .35 || Math.abs(mslDown + sdk) > .3)
        return;
    // Bound even the conservative time to zero AGL. Do not subtract an
    // assumed wheel height, credit deceleration or refill on a model toggle.
    const seconds = agl / down;
    const station = along + (speed + 2) * (seconds + .3);
    if (seconds > 3.5 || station > plan.touchdownBudgetM || plannedReserve(station, length, speed + 2, plan) < 300)
        return;
    // Bound acceleration using the larger upward signal from the SDK
    // change over the observed interval and current load. Extrapolate for
    // one measured interval, then require continuing positive closure.
    let motionRoomSec, rateStation;
    if (t.load != null && t.load >= .9 && t.load <= 1.12 && h.every(x => x.sdk != null && Number.isFinite(x.sdk) && x.sdk < 0)) {
        const accel = Math.max(0, (sdk - h[h.length - 2].sdk) / dt, (t.load - 1) * 9.81);
        const horizon = Math.min(.2, span);
        const endDown = down - accel * horizon;
        if (endDown >= .25) {
            const projection = horizon + Math.max(0, agl - horizon * (down + endDown) / 2) / endDown;
            const worst = Math.max(seconds, projection);
            const bound = along + (speed + 2) * (worst + .3);
            const reserve = plannedReserve(bound, length, speed + 2, plan);
            const room = Math.min(length * .45 - bound, reserve) / (speed + 2);
            if (worst <= 3.5 && bound <= plan.touchdownBudgetM && reserve >= 300 && room > 3) {
                motionRoomSec = room;
                rateStation = bound;
            }
        }
    }
    if (motionRoomSec === undefined) {
        if (s.unconfirmed + dt > 1.25 + 1e-9)
            return;
        s.unconfirmed += dt;
    }
    s.spent += dt;
    return { span, terrainDown, mslDown, sdkDown: -sdk, seconds, station, spent: s.spent, motionRoomSec, rateStation };
}
//# sourceMappingURL=landing-planning.js.map