"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.qualifyLanding = qualifyLanding;
exports.landingCompletionMessage = landingCompletionMessage;
function qualifyLanding(q, completed) {
    const failures = [], missing = [];
    const touchdown = q.touchdown, gear = q.gearEvidence;
    if (!q.phases || typeof q.phases !== 'object')
        return { status: 'unverified', failures, missing: ['Flight phase evidence unavailable'], scope: 'Project landing-quality targets only; not flightworthiness or certification' };
    const check = (condition, reason) => { if (!condition)
        missing.push(reason); };
    const limit = (value, predicate, reason) => { if (value == null || !Number.isFinite(value))
        missing.push(reason + ' unavailable');
    else if (!predicate(value))
        failures.push(reason); };
    check(completed, 'Route did not complete');
    check(!!touchdown, 'Continuous touchdown bracket unavailable');
    if (touchdown) {
        limit(touchdown.sinkFpm, x => x >= -360 && x <= 0, 'Touchdown vertical speed outside project band [-360,0] fpm');
        limit(touchdown.pitchDeg, x => x >= 0 && x <= 8, 'Touchdown pitch outside project band [0,8] deg');
        limit(touchdown.normalG, x => x > 0 && x <= 1.5, 'Touchdown normal load exceeds project limit 1.5 G');
        limit(touchdown.bankDeg, x => Math.abs(x) <= 5, 'Touchdown bank exceeds project target 5 deg');
        limit(touchdown.headingErrorDeg, x => Math.abs(x) <= 8, 'Touchdown heading error exceeds project target 8 deg');
    }
    check(q.derotationSource === 'wheel contact', 'Nose-wheel contact not independently verified');
    if (q.derotationSource === 'wheel contact')
        limit(q.derotationSeconds, x => x >= .2 && x <= 8, 'Main-to-nose contact interval outside project band [0.2,8] s');
    check(!!gear, 'Main/nose wheel sequence incomplete');
    if (gear) {
        const main = gear.mainContactSeconds, both = gear.bothMainContactSeconds, nose = gear.noseContactSeconds;
        check([main, both, nose].every(v => typeof v === 'number' && Number.isFinite(v)), 'Finite main/nose wheel sequence required');
        if (gear.noseFirst === true)
            failures.push('Nose contact before or simultaneous with observed main contact');
        else
            check(gear.noseFirst === false, 'Nose-first evidence unavailable');
        if (!Number.isInteger(gear.bounces) || gear.bounces < 0)
            missing.push('Wheel bounce count unavailable');
        else if (gear.bounces > 0)
            failures.push('Main-wheel bounce observed');
        if ((gear.noseRecontacts ?? 0) > 0)
            failures.push('Nose-wheel recontact observed');
        if (!Number.isInteger(gear.continuityBreaks) || gear.continuityBreaks !== 0)
            missing.push('Wheel contact sampling gaps or unknown continuity');
        if (main != null && both != null && nose != null && [main, both, nose].every(Number.isFinite)) {
            if (main < 0 || both < main || nose <= main || nose < both)
                failures.push('Invalid observed contact order');
            if (q.derotationSeconds != null && Number.isFinite(q.derotationSeconds) && Math.abs(q.derotationSeconds - (nose - main)) > .3)
                failures.push('Derotation interval inconsistent with measured contact sequence');
        }
        const layout = gear.layout;
        check(!!layout && [layout.nose, layout.left, layout.right].every(v => Number.isInteger(v) && v >= 0 && v < 10) && new Set([layout.nose, layout.left, layout.right]).size === 3, 'Independent wheel layout unavailable');
    }
    for (const [stage, seconds] of [['Final approach', 5], ['Flare', .5], ['Rollout', 1]]) {
        const p = q.phases[stage];
        if (!p || !Number.isFinite(p.seconds) || !Number.isInteger(p.samples) || p.seconds < seconds || p.samples < 5)
            missing.push(stage + ' coverage insufficient');
        else if (p.continuityBreaks !== 0)
            missing.push(stage + ' sampling gaps');
    }
    const rollout = q.phases.Rollout;
    if (rollout && Number.isFinite(rollout.maxPitchRate) && rollout.maxPitchRate > 5)
        failures.push('Rollout pitch rate exceeds project limit 5 deg/s');
    if (rollout?.maxNormalG != null && Number.isFinite(rollout.maxNormalG) && rollout.maxNormalG > 1.5)
        failures.push('Rollout normal load exceeds project limit 1.5 G');
    if ((q.phases['Landing bounce']?.samples ?? 0) > 0)
        failures.push('Airborne interval after touchdown observed');
    if (q.bounceRecovery)
        failures.push('Rejected landing after sustained bounce');
    if (q.trim?.fault)
        failures.push('Trim controller inhibited by readback conflict');
    return { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', failures, missing, scope: 'Project landing-quality targets only; not flightworthiness or certification' };
}
// Completion of movement/parking is distinct from landing quality. Preserve the
// original operational outcome, but never display a completed landing as an
// unqualified success when its quality verdict is missing or negative.
function landingCompletionMessage(message, completed, verdict) {
    if (!completed)
        return message;
    const status = verdict?.status ?? 'unverified';
    return message + ' Landing quality: ' + (status === 'pass' ? 'PASS' : status === 'fail' ? 'FAIL' : 'UNVERIFIED') + '.';
}
//# sourceMappingURL=landing-qualification.js.map