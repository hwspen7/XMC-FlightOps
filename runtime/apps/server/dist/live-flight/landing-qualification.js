"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.qualifyLanding = qualifyLanding;
function qualifyLanding(q, completed) {
    const failures = [], missing = [];
    const touchdown = q.touchdown, gear = q.gearEvidence;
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
        limit(touchdown.bankDeg, x => Math.abs(x) <= 5, 'Touchdown bank exceeds project target 5 deg');
        limit(touchdown.headingErrorDeg, x => Math.abs(x) <= 8, 'Touchdown heading error exceeds project target 8 deg');
    }
    check(q.derotationSource === 'wheel contact', 'Nose-wheel contact not independently verified');
    if (q.derotationSource === 'wheel contact')
        limit(q.derotationSeconds, x => x >= .2 && x <= 8, 'Main-to-nose contact interval outside project band [0.2,8] s');
    check(!!gear && gear.mainContactSeconds != null && gear.bothMainContactSeconds != null && gear.noseContactSeconds != null, 'Main/nose wheel sequence incomplete');
    if (gear) {
        if (gear.noseFirst)
            failures.push('Nose contact before or simultaneous with observed main contact');
        if (gear.bounces > 0)
            failures.push('Main-wheel bounce observed');
        if (gear.mainContactSeconds != null && gear.noseContactSeconds != null && gear.noseContactSeconds <= gear.mainContactSeconds)
            failures.push('Invalid observed contact order');
        if (gear.continuityBreaks > 0)
            missing.push('Wheel contact sampling gaps');
    }
    for (const [stage, seconds] of [['Final approach', 5], ['Flare', .5], ['Rollout', 1]]) {
        const p = q.phases[stage];
        if (!p || p.seconds < seconds || p.samples < 5)
            missing.push(stage + ' coverage insufficient');
        else if (p.continuityBreaks > 0)
            missing.push(stage + ' sampling gaps');
    }
    if ((q.phases['Landing bounce']?.samples ?? 0) > 0)
        failures.push('Airborne interval after touchdown observed');
    if (q.bounceRecovery)
        failures.push('Rejected landing after sustained bounce');
    if (q.trim?.fault)
        failures.push('Trim controller inhibited by readback conflict');
    return { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', failures, missing, scope: 'Project landing-quality targets only; not flightworthiness or certification' };
}
//# sourceMappingURL=landing-qualification.js.map