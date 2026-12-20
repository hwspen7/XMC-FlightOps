"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.precisionZone = precisionZone;
exports.precisionApproach = precisionApproach;
exports.precisionAllowance = precisionAllowance;
exports.mainGearPitch = mainGearPitch;
exports.measurePrecision = measurePrecision;
exports.stationFlareSink = stationFlareSink;
exports.mainUnloadRelief = mainUnloadRelief;
exports.derotationSupport = derotationSupport;
exports.settlingPitch = settlingPitch;
exports.compressionPitch = compressionPitch;
// Simulator quality and shaping targets. These never authorize a landing,
// relax a stopping constraint, or reject a ground transition.
const unit = (x) => Math.max(0, Math.min(1, x));
function precisionZone(length) {
    if (!Number.isFinite(length) || length <= 0)
        throw Error('Invalid simulator runway length');
    const endM = Math.min(900, length / 3);
    return { endM, earlyM: endM * 350 / 900, aimM: endM * 500 / 900, lateM: endM * 600 / 900 };
}
// Remove persistent excess height on the established 3-degree path, well
// before flare. Use runway-referenced MSL error for control. Terrain AGL
// only inhibits the correction. Do not chase terrain or steepen a late flare.
function precisionApproach(t) {
    const idle = { correctionMps: 0, trimKt: 0, projectedM: null };
    if (!Object.values(t).every(Number.isFinite) || t.length <= 0 || t.gs < 35 || t.gs > 125 || t.reference <= 0 ||
        t.distance <= 450 || t.distance >= 5500 || t.agl <= 40 || t.ias < t.reference + 1 || t.sink >= 0)
        return idle;
    const z = precisionZone(t.length);
    const slope = Math.tan(Math.PI / 60);
    const pathDown = slope * t.gs;
    // Estimate excess height left after a short period of observed closure.
    // Never take credit for correcting more than six seconds into the future.
    const excess = Math.max(0, -t.vertical + Math.min(0, t.sink + pathDown) * 6);
    const projectedM = (15.24 + excess) * t.gs * Math.log(pathDown / .95) / (pathDown - .95);
    const weight = unit((5500 - t.distance) / 1400) * unit((t.distance - 450) / 500) * unit((t.agl - 40) / 18)
        * unit((t.ias - t.reference - 1) / 3) * unit((projectedM - z.aimM) / (z.lateM - z.aimM));
    const correctionMps = weight * Math.min(.85, Math.max(0, (excess - 1) / 5), Math.max(0, t.sink + pathDown + 1.2));
    // This is an optional reduction of the calm-air additive only.
    const trimKt = weight * unit((excess - 1) / 6) * 1.5;
    return { correctionMps, trimKt, projectedM };
}
// Both models must agree before reducing discretionary lift. In particular
// one late trend extrapolation must not create a new low-altitude go-around.
function precisionAllowance(length, constant, trend) {
    if (constant == null || trend == null || !Number.isFinite(constant) || !Number.isFinite(trend))
        return 1;
    const z = precisionZone(length);
    return unit((z.endM - Math.min(constant, trend)) / (z.endM - z.lateM));
}
// The first observed positive pitch rate can be a compression transient.
// Blend into a bounded rate target while the mains support the aircraft.
// Keep the existing nose-wheel and bounce controllers independent.
function mainGearPitch(target, actual, rate, entry, elapsed, load) {
    if (![target, actual, rate, entry, elapsed, load].every(Number.isFinite) || elapsed < 0 || Math.abs(entry) > 1)
        throw Error('Invalid simulator main gear feedback');
    const base = Math.max(0, Math.min(.9, entry));
    const shock = unit((load - 1.08) / .35) * unit((.55 - elapsed) / .30) * unit((1.4 - rate) / .65) * unit((6.5 - actual) / 1.5);
    const initial = base * unit(1 - elapsed / 3.5);
    // Track attitude without commanding a second rotation to retrieve an
    // already lost pitch angle. Dampen excessive nose fall until nose contact.
    const deficit = Math.min(.85, Math.max(-2, target - actual));
    const descent = .35 + .8 * unit(elapsed / 1.3);
    const excess = Math.max(0, -rate - descent);
    const demand = initial + .14 * deficit - .20 * rate + .18 * excess;
    // Arrest a second nose drop near the deck, but don't hold back
    // against a level or rising nose. No integral windup at the limit.
    const closing = unit((2.0 - actual) / 1.2) * unit((3.5 - elapsed) / .8);
    // Give back authority gradually as the drop slows. Avoid a second
    // full-aft pulse for a normal, slow descent through the last degree.
    const settling = unit((elapsed - .65) / .55) * unit((1.65 + rate) / .8) * unit((1.20 - load) / .12);
    const nearDeck = closing * unit(-rate / .6) * (.87 + .08 * unit((-rate - .4) / .48) - .28 * settling);
    // During strut compression, preserve the airborne request even when a
    // positive pitch-rate transient briefly masks loss of pitch support.
    // Fade out on unloading, upward rotation or the scheduled derotation.
    const hold = unit((.8 - elapsed) / .35) * unit((.9 - rate) / .6) * unit((6 - actual) / 1.5) * unit((load - .88) / .12);
    const capture = hold * (base + .12 * unit(-rate / .8));
    const support = Math.max(shock * (base + .18), nearDeck, capture);
    return Math.max(-.30, Math.min(.95, support > 0 ? Math.max(demand, support) : demand));
}
// Recompute from the terminal attempt. The caller independently verifies
// wheel layout, impact loads, frame continuity and the contact bracket.
function measurePrecision(rows, contact, noseClock) {
    const length = contact.runwayLengthM, remaining = contact.runwayRemainingM, clock = contact.clock;
    if (length == null || length <= 0 || remaining == null || clock == null || contact.pitchDeg == null ||
        ![length, remaining, clock, contact.pitchDeg, noseClock].every(Number.isFinite) || noseClock <= clock)
        return;
    const stationM = length - remaining, z = precisionZone(length);
    let maxNoseDownDegS = 0, maxPitchDropHalfSec = 0, peakTrackingErrorDeg = 0, saturatedSeconds = 0;
    let previous, saturated = false, levelSeconds = null, peakImpactG = 0;
    const first = rows.indexOf(contact);
    if (first < 0)
        return;
    for (let i = first; i < rows.length; i++) {
        const x = rows[i];
        if (!x || x.clock == null || x.clock > noseClock || x.pitchRate == null || x.pitchDeg == null || x.targetPitch == null ||
            x.pitchReadback == null || x.pitchRequest == null || !x.wheels || x.ground !== 1 ||
            ![x.clock, x.pitchRate, x.pitchDeg, x.targetPitch, x.pitchReadback, x.pitchRequest].every(Number.isFinite))
            return;
        if (levelSeconds === null && x.pitchDeg <= 0)
            levelSeconds = x.clock - clock;
        if (x.clock - clock <= .5 && x.normalG != null && Number.isFinite(x.normalG))
            peakImpactG = Math.max(peakImpactG, x.normalG);
        const dt = previous === undefined ? 0 : x.clock - previous;
        if (previous !== undefined && (dt <= 0 || dt > .3))
            return;
        const atLimit = x.pitchReadback >= .94 && x.pitchRequest >= .94;
        if (saturated && atLimit)
            saturatedSeconds += dt;
        saturated = atLimit;
        previous = x.clock;
        maxNoseDownDegS = Math.max(maxNoseDownDegS, -x.pitchRate);
        if (x.clock - clock <= .5)
            maxPitchDropHalfSec = Math.max(maxPitchDropHalfSec, contact.pitchDeg - x.pitchDeg);
        if (x.clock - clock <= .6 && !x.wheels.nose)
            peakTrackingErrorDeg = Math.max(peakTrackingErrorDeg, Math.abs(x.targetPitch - x.pitchDeg));
        if (x.clock === noseClock && x.wheels.nose) {
            return { mainPitchDeg: contact.pitchDeg, levelSeconds, peakImpactG, stationM, zoneEndM: z.endM, aimM: z.aimM, offsetM: stationM - z.aimM,
                inTargetBand: stationM >= z.earlyM && stationM <= z.lateM, maxNoseDownDegS, maxPitchDropHalfSec,
                noseContactRateDegS: x.pitchRate, peakTrackingErrorDeg, saturatedSeconds };
        }
    }
}
// Distance remaining to a scheduled touchdown using the local linear
// sink profile. Remove only early excess lift when the measured descent
// is already arresting. Fade out above the last 3 m and on pitch unloading.
function stationFlareSink(base, t) {
    if (![base, ...Object.values(t)].every(Number.isFinite) || t.length <= 0 || t.start <= 0 || t.gs <= 0 ||
        t.length < 2700 || t.height <= 3 || t.down <= 0 || base >= -.75 || t.load > 1.15 || t.rate > 1.1 || t.constant < 0 || t.trend < 0)
        return base;
    const z = precisionZone(t.length);
    const projected = t.along + t.gs * t.height * Math.log(-base / .75) / (-base - .75);
    const early = unit((t.height - 3) / 2) * unit((t.start - t.height) / 5);
    const tracking = unit((.9 - (t.down + base)) / .5) * unit((t.rate + .12) / .38) * unit(t.accel / .3) * unit((t.load - .96) / .04);
    const margin = unit((t.room - 6) / 2) * unit((t.speedMargin + 2) / 2);
    const long = unit((projected - z.aimM) / 180) * unit((Math.min(t.constant, t.trend) - z.earlyM * .6) / 140);
    return base - margin * Math.min(.45, .65 * long * early * tracking);
}
// An unloading strut can still report contact. Only relieve additional
// aft demand above the nose-down damping region after bilateral capture.
// Forces gate relief only, never wheel identity, landing or reverse.
function mainUnloadRelief(t) {
    const { left, right, mass, pitch, rate, load, elapsed } = t;
    if (left == null || right == null || ![left, right, mass, pitch, rate, load, elapsed].every(Number.isFinite) ||
        mass < 35000 || mass > 95000 || left < 0 || right < 0 || left + right <= 0 || elapsed < .12 || elapsed >= 1.2)
        return 0;
    const fraction = (left + right) / (mass * 9.81);
    // During early decompression start easing before the struts are almost
    // unloaded. Keep the original response for lower attitudes or fast nose drop.
    const high = unit((pitch - 2.8) / .5) * unit((rate + 1.05) / .4);
    return unit((.14 + .035 * high - fraction) / .085) * unit((pitch - 2.4) / 1.1) * unit((rate + 1.45) / .65) *
        unit((1.16 - load) / .1) * unit((load - .75) / .15) * unit((1.2 - elapsed) / .35);
}
// Loaded mains only. Arrest a developing nose drop before reaching the
// last degree of pitch. Return to the nominal law as descent slows.
function derotationSupport(t) {
    const { left, right, mass, pitch, rate, elapsed, load, readback } = t;
    const inactive = { add: 0, extra: 0, ease: 0 };
    if (left == null || right == null || readback == null ||
        ![left, right, mass, pitch, rate, elapsed, load, readback].every(Number.isFinite) ||
        mass < 35000 || mass > 95000 || Math.min(left, right) <= 0 || left + right > mass * 9.81 * 1.5 ||
        readback < 0 || readback > 1 || pitch < -1.5 || rate < -5 ||
        load < .85 || load > 1.35 || rate >= -.95 || elapsed < .65 || elapsed >= 3.5)
        return inactive;
    const weight = mass * 9.81;
    const supported = unit((Math.min(left, right) / weight - .035) / .04) * unit((3.5 - elapsed) / .5);
    const closing = unit((2.35 - pitch) / .8) * unit((elapsed - .65) / .4) * supported;
    const ease = closing * unit((-rate - .95) / .34);
    const add = .21 * ease;
    // Use the last 5% of normalized simulator travel only with measured
    // aft response and a continuing nose drop. No integral state to unwind.
    const extra = .05 * closing * unit((2.05 - pitch) / .70) * unit((-rate - 1.02) / .31) * unit((readback - .8) / .1);
    return { add, extra, ease };
}
// Avoid retrieving the original touchdown attitude as the mains unload.
// Never push through neutral or suppress damping during a fast nose drop.
function settlingPitch(request, previous, entry, angle, rate, seconds) {
    const ease = unit((angle - 1.6) / 1.1) * unit((rate + 1.45) / .65);
    const cap = Math.max(0, Math.min(previous, entry - .13 - .12 * unit(seconds / .6)));
    return request - ease * Math.max(0, request - cap);
}
// High initial attitude with light strut loading: avoid increasing aft
// demand during compression. Fade out if the nose is dropping rapidly.
function compressionPitch(request, previous, entry, t) {
    const { left, right, mass, pitch, rate, elapsed, load } = t;
    if (left == null || right == null || left <= 0 || right <= 0 || mass < 35000 || mass > 95000 ||
        ![left, right, mass, pitch, rate, elapsed, load].every(Number.isFinite) || elapsed < 0 || load < .85 || load > 1.35)
        return request;
    const share = (left + right) / (mass * 9.81);
    const early = unit((.9 - elapsed) / .25);
    const high = unit((pitch - 2.85) / .5) * unit((rate + 1.2) / .45);
    const light = unit((.22 - share) / .065);
    const cap = Math.max(0, Math.min(previous, entry + .06 - .19 * unit((.155 - share) / .1)));
    // As the nose starts to settle, the high-attitude blend can fade while
    // both mains still carry very little weight. Keep the cap through a
    // moderate descent, releasing it for a fast drop or low attitude.
    const unloading = unit((.18 - share) / .03) * unit((pitch - 2.85) / .35) * unit((rate + 1.4) / .32);
    const limited = request - early * high * light * Math.max(0, request - cap);
    return limited - early * unloading * Math.max(0, limited - Math.max(0, previous));
}
//# sourceMappingURL=landing-precision.js.map