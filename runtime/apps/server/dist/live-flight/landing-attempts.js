"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.partitionLandingAttempts = partitionLandingAttempts;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const integer = (v) => finite(v) && Number.isSafeInteger(v) && v >= 0;
const rank = (s) => s.stage === 'Final approach' ? 1 : s.stage === 'Flare' ? 2 : s.stage === 'Landing bounce' || s.stage.startsWith('Rollout') ? 3 : 4;
function partitionLandingAttempts(samples, transition, declared) {
    const failures = new Set(), missing = new Set(), segments = [[]];
    const frames = Array.isArray(transition?.samples) ? transition.samples : [];
    const boundaries = frames.filter(s => s?.stage === 'Go-around' && s.decision?.outcome === 'go-around' && finite(s.clock) && integer(s.sequence));
    if (transition && !Array.isArray(transition.samples))
        missing.add('Malformed recovery transition archive');
    for (let i = 1; i < boundaries.length; i++)
        if (boundaries[i].clock <= boundaries[i - 1].clock || boundaries[i].sequence <= boundaries[i - 1].sequence)
            failures.add('Recovery boundaries regressed or repeated');
    let index = 0, previous;
    const explicit = samples.some(s => s != null && s.attempt !== undefined);
    for (const s of samples) {
        if (!s || typeof s.stage !== 'string' || !s.stage) {
            missing.add('Malformed landing observation');
            continue;
        }
        if (explicit && s.reverseSource && integer(s.reverseSource.attempt) && integer(s.attempt) && s.reverseSource.attempt !== s.attempt)
            failures.add('Native reverse epoch differs from recorded landing attempt');
        if (explicit && (!integer(s.attempt) || s.attempt > 4)) {
            missing.add('Landing attempt identity unavailable');
            continue;
        }
        if (previous) {
            const advancing = explicit ? s.attempt !== previous.attempt : rank(s) < rank(previous);
            if (advancing) {
                const boundary = boundaries[index];
                const valid = !!boundary && finite(previous.clock) && finite(s.clock) && boundary.clock > previous.clock && boundary.clock < s.clock && integer(previous.sequence) && integer(s.sequence) && boundary.sequence > previous.sequence && boundary.sequence < s.sequence && (!explicit || s.attempt === previous.attempt + 1) && (!explicit || boundary.decision?.attempt === undefined || boundary.decision.attempt === previous.attempt);
                if (!valid) {
                    failures.add('Landing attempt transition not independently observed');
                }
                else {
                    index++;
                    segments.push([]);
                }
            }
            // No permitted attempt boundary can repair a regressed native clock,
            // capture sequence, source identity or command acknowledgement.
            if (!finite(previous.clock) || !finite(s.clock) || !integer(previous.sequence) || !integer(s.sequence))
                missing.add('Landing attempt clock or sequence unavailable');
            else if (s.clock <= previous.clock || s.sequence <= previous.sequence)
                failures.add('Landing attempt clock or sequence regressed');
            const a = previous.reverseSource, b = s.reverseSource;
            if (a && b) {
                if (integer(a.sourceUs) && integer(b.sourceUs) && b.sourceUs <= a.sourceUs || integer(a.issuedMs) && integer(b.issuedMs) && b.issuedMs < a.issuedMs)
                    failures.add('Native identity regressed across landing observations');
                if (integer(a.attempt) && integer(b.attempt) && (b.attempt < a.attempt || b.attempt > a.attempt + 1))
                    failures.add('Native reverse attempt identity regressed or skipped');
                if (!advancing && integer(a.attempt) && integer(b.attempt) && a.attempt !== b.attempt)
                    failures.add('Native reverse attempt changed within landing attempt');
            }
        }
        if (explicit && !previous && s.attempt !== 0)
            missing.add('Initial landing attempt not recorded');
        segments[index].push(s);
        previous = s;
    }
    if (declared !== undefined && (!integer(declared) || declared !== boundaries.length))
        missing.add('Recovery attempt count contradicts recorded go-arounds');
    // A recovery can begin before a subsequent final approach exists.
    if (boundaries.length > index) {
        missing.add('Subsequent landing attempt not yet recorded');
        segments.push([]);
    }
    if (boundaries.length < index)
        failures.add('Landing attempt boundary missing');
    for (const segment of segments.slice(0, -1)) {
        let prev, phase = 0;
        for (const s of segment) {
            if (rank(s) < phase)
                failures.add('Recorded landing phases out of order within abandoned attempt');
            phase = Math.max(phase, rank(s));
            if (s.ground !== 0 || s.wheels && (s.wheels.nose || s.wheels.left || s.wheels.right))
                missing.add('Abandoned attempt ground contact requires separate qualification');
            if ((s.reverseDemand ?? 0) > 0 || (s.reverseRequest ?? 0) > 0 || (s.reverseLeft ?? 0) > .02 || (s.reverseRight ?? 0) > .02)
                failures.add('Reverse active during abandoned airborne attempt');
            const src = s.reverseSource;
            if (!src || !integer(src.sourceUs) || !integer(src.issuedMs) || !integer(src.attempt) || !integer(src.ackAttempt))
                missing.add('Abandoned attempt native capture identity unavailable');
            else if (src.attempt !== src.ackAttempt)
                failures.add('Abandoned attempt reverse acknowledgement contradicted');
            if (prev && finite(s.clock) && finite(prev.clock) && (s.clock - prev.clock > .3 || s.clock <= prev.clock))
                missing.add('Abandoned attempt observation continuity break');
            if (prev?.reverseSource && src && integer(src.sourceUs) && integer(prev.reverseSource.sourceUs) && src.sourceUs - prev.reverseSource.sourceUs > 450000)
                missing.add('Abandoned attempt native observation gap');
            prev = s;
        }
    }
    return { segments, failures: [...failures], missing: [...missing], boundaryCount: boundaries.length };
}
//# sourceMappingURL=landing-attempts.js.map