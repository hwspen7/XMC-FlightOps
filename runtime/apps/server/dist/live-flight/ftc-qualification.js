"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewFtc = reviewFtc;
exports.qualifyFtcMatrix = qualifyFtcMatrix;
const finite = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const sha = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s);
const sensors = {
    rel_pitot: { instrument: 'ias', channel: 'pilot' }, rel_pitot2: { instrument: 'ias', channel: 'copilot' }, rel_pitot_stby: { instrument: 'ias', channel: 'standby' },
    rel_static: { instrument: 'altitude', channel: 'pilot' }, rel_static2: { instrument: 'altitude', channel: 'copilot' }, rel_static_stby: { instrument: 'altitude', channel: 'standby' }
};
const representative = { rel_elv_U: 'pitch', rel_ail_L: 'roll', rel_rud_L: 'yaw' };
const required = ['normal', 'rel_pitot', 'rel_pitot2', 'rel_pitot_stby', 'rel_static', 'rel_static2', 'rel_static_stby', 'rel_elv_U', 'rel_ail_L', 'rel_rud_L', 'no-consensus', 'no-authority'];
// Reported outcome is deliberately separate from injection, independent
// diagnostic confirmation, and observed reconfiguration. These are fixture-
// testable checks; they cannot authenticate simulator provenance.
function reviewFtc(r) {
    const missing = [], failures = [], covered = [];
    const q = r?.flightQuality, incident = r?.incident, diagnostic = q?.sensorIntegrity, authority = q?.controlAuthority, law = q?.faultControl;
    if (!r || r.playerModel !== 'Laminar Research 737-800' || !sha(r.sourceCommit) || !finite(r.session, 1, 1e15) || q?.ftcRevision !== 'observed-ftc-1' || r.gainTrial)
        missing.push('Matching native simulator FTC report identity required');
    if (!r?.stopConfirmed)
        missing.push('Simulator stop not confirmed');
    if (!diagnostic || !finite(diagnostic.armedSamples, 20, 1e8) || !Array.isArray(diagnostic.events) || !diagnostic.events.length || diagnostic.events.length >= 400)
        missing.push('Instrument coverage or bounded diagnostic history insufficient');
    if (!law || !Array.isArray(law.events) || !law.events.length || law.events.length >= 300)
        missing.push('Reconfiguration evidence unavailable or truncated');
    const stableOutcome = r?.completed && Array.isArray(r.gaps) && r.gaps.length === 0 && q?.landingQualification?.status === 'pass' && q?.handling?.verdict.status === 'pass';
    const stoppedOutcome = !r?.completed && r?.stopConfirmed && law?.latest.mode === 'stop-required';
    const terminalClock = law?.terminalClock;
    if (!incident) {
        if (!stableOutcome)
            missing.push('Completed normal reference flight required');
        if (diagnostic?.events.some(e => e.confirmed.length || e.altitudeConfirmed.length || e.commonMode || e.attitude === 'ambiguous') || law?.events.some(e => e.mode !== 'normal'))
            failures.push('False diagnosis or unexpected degraded mode in normal reference flight');
        if (!missing.length && !failures.length)
            covered.push('normal');
    }
    else {
        if (incident.mode !== 'scheduled' || !finite(incident.startClock, 0, 1e9) || !Array.isArray(incident.events) || !incident.events.length)
            missing.push('Scheduled incident and simulator clock origin required');
        if (incident.events?.length === 1 && !stoppedOutcome) {
            const event = incident.events[0], selector = event.selector ?? '', confirmation = event.confirmed?.seconds;
            if (!finite(confirmation, 0, 86400) || !event.response || !finite(event.response.seconds, confirmation, 86400) || !event.signalLabel)
                missing.push('Selector and independent effect evidence required');
            const after = finite(incident.startClock, 0, 1e9) && finite(confirmation, 0, 86400) ? incident.startClock + confirmation : Infinity;
            const s = sensors[selector], axis = representative[selector];
            if (s) {
                const diag = diagnostic?.events.find(e => e.clock >= after && (s.instrument === 'ias' ? e.confirmed : e.altitudeConfirmed).includes(s.channel));
                if (!diag)
                    missing.push('Correct confirmed instrument isolation after fault effect unavailable');
                if (diagnostic?.events.some(e => e.clock >= after && (s.instrument === 'ias' ? e.confirmed : e.altitudeConfirmed).some(x => x !== s.channel)))
                    failures.push('Incorrect additional instrument isolation');
                if (!diag || !law?.events.some(e => e.clock >= after && e.mode === 'sensor-degraded'))
                    missing.push('Independent sensor-degraded control transition unavailable');
                if (!stableOutcome)
                    missing.push('Recoverable sensor case requires a completed qualified landing');
            }
            else if (axis) {
                const a = authority?.events.find(e => e.clock >= after && e.axis === axis && e.status === 'reduced' && e.confidence === 'observed' && finite(e.ratio, .15, .65) && finite(e.surfaceRatio, 0, 2) && finite(e.angularRatio, 0, 2) && finite(e.baselineSamples, 180, 10000) && finite(e.samples, 180, 10000));
                if (!a)
                    missing.push('Independent partial-axis authority identification unavailable');
                if (!a || !law?.events.some(e => e.clock >= after && e.mode === 'limited-control' && e.reasons.some(x => x.startsWith(axis + ' '))))
                    missing.push('Matching limited-control reconfiguration unavailable');
                if (!stableOutcome)
                    missing.push('Recoverable partial-axis case requires completed qualified landing');
            }
            else
                missing.push('Selector outside representative FTC qualification matrix');
            if (!missing.length && !failures.length)
                covered.push(selector);
        }
        else if (incident.events?.length >= 1) {
            if (!incident.events.every(e => finite(e.confirmed?.seconds, 0, 86400) && e.requested))
                missing.push('Multiple failure selectors not independently confirmed');
            if (!stoppedOutcome)
                missing.push('Verified simulator stop required for unsupported total-loss case');
            const reason = law?.latest.reasons.join(' ') ?? '', after = finite(incident.startClock, 0, 1e9) ? incident.startClock + Math.max(...incident.events.map(e => e.confirmed?.seconds ?? Infinity)) : Infinity;
            if (!finite(after, 0, 1e9) || !finite(terminalClock, after, 1e9))
                missing.push('Fault timing unavailable');
            else if (reason.includes('airspeed consensus') && q?.airData?.latest.selectedKt === null && q.airData.latest.state !== 'consistent' && incident.events.length >= 2 && incident.events.every(e => sensors[e.selector ?? '']?.instrument === 'ias'))
                covered.push('no-consensus');
            else if (reason.includes('control authority') && authority && Object.values(authority.latest.axes).some(a => a.status === 'lost' && a.confidence === 'observed' && finite(a.ratio, 0, .15) && finite(a.surfaceRatio, 0, .2) && finite(a.angularRatio, 0, .2) && finite(a.baselineSamples, 180, 10000) && finite(a.samples, 180, 10000)) && incident.events.every(e => /^rel_(elv_|ail_|rud_|fcon_)/.test(e.selector ?? '')))
                covered.push('no-authority');
            else
                missing.push('Independent complete-loss diagnosis unavailable');
        }
    }
    return { session: r?.session, status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', covered: failures.length || missing.length ? [] : covered, missing, failures };
}
function qualifyFtcMatrix(reports) {
    const seen = new Set(), revision = reports[0]?.sourceCommit, results = reports.map(reviewFtc), missing = [];
    if (!sha(revision) || reports.some(r => r?.sourceCommit !== revision))
        missing.push('One recorded runtime revision required');
    for (const r of reports) {
        if (!finite(r?.session, 1, 1e15) || seen.has(r.session))
            missing.push('Duplicate or invalid session');
        else
            seen.add(r.session);
    }
    const coverage = new Set(results.flatMap(r => r.status === 'pass' ? r.covered : []));
    missing.push(...required.filter(x => !coverage.has(x)));
    if (results.some(r => r.status !== 'pass'))
        missing.push('Every supplied report must be qualified');
    return { scope: 'Representative X-Plane native B738 FTC cases only; not full failure catalogue, aircraft certification or authenticated provenance', sourceCommit: revision ?? null, required, covered: [...coverage], missing, results, status: results.some(r => r.status === 'fail') ? 'fail' : missing.length ? 'unverified' : 'pass' };
}
//# sourceMappingURL=ftc-qualification.js.map