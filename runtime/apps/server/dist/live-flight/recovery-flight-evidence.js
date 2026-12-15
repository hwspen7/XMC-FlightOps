"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordRecoveryFlight = recordRecoveryFlight;
exports.qualifyRecoveryFlight = qualifyRecoveryFlight;
const gear_evidence_1 = require("./gear-evidence");
const route_1 = require("./route");
const trajectory_1 = require("./trajectory");
const recovery_contact_evidence_1 = require("./recovery-contact-evidence");
const recovery_terrain_evidence_1 = require("./recovery-terrain-evidence");
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const integer = (v) => finite(v) && Number.isSafeInteger(v) && v >= 0;
const n = (v) => finite(v) ? v : null;
const range = (v, a, b) => finite(v) && v >= a && v <= b;
const CAP = 120000;
const scope = 'Continuous observed X-Plane recovery interval; independent post-flight DEM screening for changed routes when available; not preflight route approval, procedure or aircraft certification.';
function recordRecoveryFlight(q, t, p, ack, runway) {
    const attempt = p.attempts ?? 0;
    if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > 4)
        return;
    const prior = q.recoveryFlightEvidence?.samples.at(-1);
    if (prior?.attempt === attempt && prior.stage === 'Final approach')
        return;
    const e = q.recoveryFlightEvidence ??= { revision: 'recovery-flight-1', samples: [], overflow: false };
    if (e.samples.length >= CAP) {
        e.overflow = true;
        return;
    }
    const raw = (0, gear_evidence_1.gearObservation)(t).raw;
    const contactDetails = p.stage === 'Go-around' ? { tireX: raw.tireX, attachX: raw.attachX, deploy: raw.deploy, gear: [n(t.gearDeploy0Ratio), n(t.gearDeploy1Ratio), n(t.gearDeploy2Ratio)], pitch: n(t.pitchDegrees), bank: n(t.rollDegrees), heading: n(t.headingDegrees), ias: n(t.indicatedAirspeedKnots), mass: n(t.grossWeightKg), vso: n(t.speedVsoKnots), friction: n(t.regionRunwayFrictionCode), spoiler: n(t.speedbrakeRatio), brakeLeft: n(t.leftBrakeRatio), brakeRight: n(t.rightBrakeRatio), engineLeft: n(t.engineRunningLeft), engineRight: n(t.engineRunningRight), controlFault: n(t.routeControlFault) } : undefined;
    const fms = t.routeFmsEpoch == null ? undefined : { epoch: n(t.routeFmsEpoch), staging: n(t.routeFmsStaging), received: n(t.routeFmsReceived), loaded: n(t.routeLoaded), leg: n(t.routeLeg), director: n(t.routeDirector), servos: n(t.autopilotServosOn), throttle: n(t.autothrottleOn) };
    e.samples.push({ fms, contactDetails, runway: runway ? { ...runway } : undefined, trackTrue: n(t.groundTrackTrue), mslM: finite(t.altitudeFeet) ? t.altitudeFeet * .3048 : null, attempt, stage: p.stage, clock: n(t.routeSimTimeSec), sequence: n(t.nativeSampleSequence), sourceUs: n(t.nativeSampleTimeUs), issuedMs: n(t.nativePathIssuedMs), epoch: n(t.routeReverseAttempt), ackEpoch: n(ack?.attempt), ackReverse: n(ack?.reverse), active: n(t.routeActive), hold: n(t.routeHold), checks: n(t.routeChecks), fault: n(t.routeFault), ground: n(t.onGround), aglFt: n(t.aglFeet), sinkFpm: n(t.verticalSpeedFpm), speedKt: n(t.groundSpeedKnots), lat: n(t.latitudeDegrees), lon: n(t.longitudeDegrees), clearance: n(t.routeClearance), scenery: n(t.routeSceneryStatus), reverseDemand: n(t.routeReverseDemand), reverseStowed: n(t.routeReverseStowed), reverseLeft: n(t.routeReverseLeft), reverseRight: n(t.routeReverseRight), wheelRadius: raw.radius, wheelGround: raw.ground });
}
function landingIdentity(s) { return { clock: s.clock, sequence: s.sequence, sourceUs: s.reverseSource?.sourceUs ?? null, issuedMs: s.reverseSource?.issuedMs ?? null }; }
function validIdentity(s) { return finite(s.clock) && s.clock >= 0 && integer(s.sequence) && integer(s.sourceUs) && integer(s.issuedMs); }
function same(a, b) { return validIdentity(a) && validIdentity(b) && a.clock === b.clock && a.sequence === b.sequence && a.sourceUs === b.sourceUs && a.issuedMs === b.issuedMs; }
function continuous(a, b) { return validIdentity(a) && validIdentity(b) && b.clock > a.clock && b.clock - a.clock <= .3 + 1e-8 && b.sequence > a.sequence && b.sourceUs > a.sourceUs && b.sourceUs - a.sourceUs <= 450000 && b.issuedMs >= a.issuedMs; }
function airborneWheels(s) {
    if (!Array.isArray(s.wheelRadius) || s.wheelRadius.length !== 10 || !s.wheelRadius.every(x => finite(x) && x >= 0) || !Array.isArray(s.wheelGround) || s.wheelGround.length !== 10)
        return false;
    const ids = s.wheelRadius.flatMap((v, i) => v > .05 ? [i] : []);
    return ids.length === 3 && ids.every(i => s.wheelGround[i] === 0);
}
function positionValid(s) { return range(s.lat, -90, 90) && range(s.lon, -180, 180); }
function traveled(a, b) {
    const rad = Math.PI / 180, dlat = (b.lat - a.lat) * rad, dlon = (b.lon - a.lon) * rad;
    const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}
const circuitStages = ['Go-around', 'Crosswind', 'Downwind', 'Base', 'Final intercept', 'Final approach'];
function validRunway(r) { return !!r && typeof r.name === 'string' && r.name.length > 0 && range(r.lat, -85, 85) && range(r.lon, -180, 180) && range(r.course, 0, 360) && finite(r.elevation) && finite(r.length) && r.length > 0 && finite(r.width) && r.width > 0; }
function sameRunway(a, b) { return a.name === b.name && a.lat === b.lat && a.lon === b.lon && a.course === b.course && a.length === b.length && a.width === b.width && a.elevation === b.elevation; }
const replanStages = new Set(['Go-around', 'Crosswind', 'Route rejoin', 'Initial climb', 'Climb', 'Cruise', 'Descent', 'Approach', 'Final approach']);
function qualifyRecoveryFlight(r, segments, count, terrainReviews) {
    const fail = new Set(), missing = new Set();
    const result = () => ({ status: fail.size ? 'fail' : missing.size ? 'unverified' : 'pass', failures: [...fail], missing: [...missing], scope });
    const e = r.flightQuality?.recoveryFlightEvidence;
    if (!integer(count) || count < 1 || count > 4 || segments.length !== count + 1) {
        missing.add('Complete recovery attempt boundaries required');
        return result();
    }
    if (!e || e.revision !== 'recovery-flight-1' || e.overflow !== false || !Array.isArray(e.samples) || !e.samples.length || e.samples.length > CAP) {
        missing.add('Continuous recovery observation archive unavailable');
        return result();
    }
    const raw = r.flightQuality?.landingTransitionEvidence?.samples;
    const boundaries = Array.isArray(raw) ? raw.filter(x => x?.stage === 'Go-around' && x.decision?.outcome === 'go-around') : [];
    if (boundaries.length !== count)
        missing.add('Recovery decision boundaries unavailable');
    if (Array.isArray(raw) && raw.some(s => s?.decision && (s.decision.outcome === 'recovery-contact' || s.decision.outcome === 'recovery-airborne') && (!integer(s.decision.attempt) || s.decision.attempt < 1 || s.decision.attempt > count)))
        fail.add('Recovery contact event belongs to an invalid attempt');
    const groups = Array.from({ length: count }, () => []);
    let lastAttempt = 1;
    for (const s of e.samples) {
        if (!s || !integer(s.attempt) || s.attempt < 1 || s.attempt > count || typeof s.stage !== 'string') {
            missing.add('Invalid recovery observation');
            continue;
        }
        if (s.attempt < lastAttempt || s.attempt > lastAttempt + 1)
            fail.add('Recovery archive attempt sequence contradicted');
        lastAttempt = s.attempt;
        groups[s.attempt - 1].push(s);
    }
    for (let i = 0; i < count; i++) {
        const g = groups[i], start = g[0], end = g.at(-1), b = boundaries[i], before = segments[i]?.at(-1), after = segments[i + 1]?.[0];
        if (!start || !end || !before || !after || !b) {
            missing.add('Recovery initiation or subsequent final approach unavailable');
            continue;
        }
        if (start.stage !== 'Go-around' || end.stage !== 'Final approach' || after.stage !== 'Final approach' || start.clock !== b.clock || start.sequence !== b.sequence || !continuous(landingIdentity(before), start) || !same(end, landingIdentity(after)))
            missing.add('Recovery archive does not bridge exact landing boundaries');
        let prev, climb = 0, peakClimb = 0, low = 0, epoch = i, travel = 0, speedIntegral = 0, phase = -1;
        const decisions = Array.isArray(r.normalRecovery?.decisions) ? r.normalRecovery.decisions.filter(d => d?.attempt === i + 1) : [];
        if (decisions.length > 1)
            fail.add('Conflicting recovery route decisions');
        const decision = decisions[0], changed = decision?.action === 'Runway change' || decision?.action === 'Divert';
        if (changed && (!decision.from || !decision.selected || decision.from === decision.selected))
            fail.add('Recovery route change identity contradicted');
        const runway = start.runway;
        let side = 0;
        if (!validRunway(runway))
            missing.add('Recovery runway geometry unavailable');
        if (changed) {
            if (r.fmsExpected > 0) {
                const transfers = Array.isArray(r.recoveryFms) ? r.recoveryFms.filter(v => v?.attempt === i + 1) : [];
                const tx = transfers[0];
                if (transfers.length !== 1 || !tx || !integer(tx.count) || tx.count < 2 || tx.count > 96 || !finite(tx.started) || !finite(tx.confirmed) || tx.confirmed <= tx.started || tx.confirmed - tx.started > 20 || tx.leg !== 2 || r.normalRecovery?.fmsOriginalOnly || !r.verified)
                    missing.add('Verified replacement FMS transfer unavailable');
                else {
                    let received = 0, committed = false;
                    for (const s of g) {
                        const f = s.fms;
                        if (!f || !integer(f.epoch) || !integer(f.staging) || !integer(f.received) || !integer(s.checks) || (s.checks & 2) === 0) {
                            missing.add('Recovery FMS raw readback unavailable');
                            continue;
                        }
                        if (f.servos !== 0 || f.throttle !== 0 || f.director !== 0 && f.director !== 3)
                            fail.add('Recovery FMS authority contradicted');
                        if (f.epoch === i + 1) {
                            if (!committed && (received !== tx.count - 1 || f.leg !== 2))
                                missing.add('Incomplete recovery FMS staging or destination');
                            if (f.loaded !== tx.count || f.staging !== 0 || f.received !== 0)
                                fail.add('Recovery FMS commit contradicted');
                            committed = true;
                        }
                        else if (committed || f.epoch > i + 1)
                            fail.add('Recovery FMS epoch contradicted');
                        else if (f.staging === i + 1) {
                            if (f.received < received || f.received > received + 1 || f.received >= tx.count || f.received === 0)
                                fail.add('Recovery FMS staging discontinuity');
                            received = f.received;
                        }
                        else if (received || f.staging || f.received)
                            fail.add('Recovery FMS staging identity contradicted');
                    }
                    if (!committed)
                        missing.add('Recovery FMS commit unavailable');
                }
            }
            const terrain = terrainReviews?.get(i + 1);
            if (!terrain || !(0, recovery_terrain_evidence_1.matchesRecoveryTerrainReview)(terrain, g, decision))
                missing.add('Changed-route independent corridor qualification unavailable');
            else {
                terrain.failures.forEach(x => fail.add(x));
                terrain.missing.forEach(x => missing.add(x));
                if (terrain.status === 'fail')
                    fail.add('Changed-route independent corridor failed');
                else if (terrain.status !== 'pass')
                    missing.add('Changed-route independent corridor qualification unavailable');
            }
        }
        const contactEvents = Array.isArray(raw) ? raw.filter(s => s?.decision?.attempt === i + 1 && (s.decision.outcome === 'recovery-contact' || s.decision.outcome === 'recovery-airborne')) : [];
        const hasContact = g.some(s => s.ground === 1) || contactEvents.length > 0;
        const contact = hasContact ? (0, recovery_contact_evidence_1.qualifyRecoveryContact)(g, contactEvents, before) : undefined;
        contact?.failures.forEach(x => fail.add(x));
        contact?.missing.forEach(x => missing.add(x));
        for (const s of g) {
            if (!validIdentity(s))
                missing.add('Recovery native capture identity unavailable');
            if (prev && !continuous(prev, s))
                missing.add('Recovery native observation continuity break');
            if (s.active !== 1 || s.hold !== 0 || s.fault !== 0 || !integer(s.checks) || (s.checks & 25) !== 9)
                missing.add('Continuous recovery native ownership unverified');
            if (!range(s.aglFt, 0, 60000) || !range(s.speedKt, 0, 600) || !finite(s.sinkFpm) || !range(s.lat, -90, 90) || !range(s.lon, -180, 180))
                missing.add('Measured recovery motion unavailable');
            if (s.ground === 0 ? !airborneWheels(s) : s.ground !== 1 || contact?.status !== 'pass')
                missing.add('Recovery airborne wheel continuity unverified');
            if (!range(s.reverseDemand, 0, 0) || s.reverseStowed !== 1 || !range(s.reverseLeft, 0, .02) || !range(s.reverseRight, 0, .02) || !range(s.ackReverse, 0, 0))
                missing.add('Recovery reverse stow or acknowledgement unavailable');
            if ((s.reverseDemand ?? 0) > 0 || (s.reverseLeft ?? 0) > .02 || (s.reverseRight ?? 0) > .02 || (s.ackReverse ?? 0) > 0)
                fail.add('Reverse active during recovery flight');
            if (!integer(s.epoch) || !integer(s.ackEpoch))
                missing.add('Recovery reverse epoch unavailable');
            else if (s.epoch !== s.ackEpoch || s.epoch < epoch || s.epoch > i + 1)
                fail.add('Recovery reverse epoch or acknowledgement contradicted');
            else
                epoch = s.epoch;
            if (s.stage === 'Final approach' && s !== end)
                fail.add('Recovery archive continued beyond final re-entry');
            if (changed) {
                if (!replanStages.has(s.stage))
                    missing.add('Unexpected changed-route recovery stage');
            }
            else {
                const next = circuitStages.indexOf(s.stage);
                if (next < phase || next < 0)
                    fail.add('Recovery circuit stage order contradicted');
                if (next > phase + 1)
                    missing.add('Recovery circuit stage coverage incomplete');
                // Check observed position at each phase boundary against the archived
                // runway geometry. Stage labels and integrated speed alone are not proof.
                if (validRunway(runway) && validRunway(s.runway) && sameRunway(runway, s.runway) && positionValid(s)) {
                    const d = (0, route_1.offset)(runway, { lat: s.lat, lon: s.lon }, runway.course);
                    if (next > phase && next > 0) {
                        if (next === 2)
                            side = Math.sign(d.lateral);
                        const gate = next === 1 ? d.along > 5500 && finite(s.aglFt) && s.aglFt * .3048 > 410 : next === 2 ? Math.abs(d.lateral) > 8000 : next === 3 ? d.along < -18600 : next === 4 ? side !== 0 && d.lateral * side < 2600 : Math.abs(d.lateral) < 650 && d.along < -11000 && finite(s.trackTrue) && Math.abs((0, trajectory_1.shortest)(runway.course - s.trackTrue)) < 25;
                        if (!gate)
                            missing.add('Recovery circuit geometric gate unverified');
                    }
                }
                else
                    missing.add('Recovery runway geometry unavailable or inconsistent');
                phase = Math.max(phase, next);
            }
            if (!finite(s.clearance) || s.scenery !== 1 && s.scenery !== 2)
                missing.add('Recovery terrain observation unavailable');
            const dt = prev && continuous(prev, s) ? s.clock - prev.clock : 0;
            if (prev && dt > 0 && positionValid(prev) && positionValid(s) && range(prev.speedKt, 0, 600) && range(s.speedKt, 0, 600)) {
                const distance = traveled(prev, s), expected = .5 * (prev.speedKt + s.speedKt) * .514444 * dt;
                if (distance > Math.max(20, expected * 4 + 10))
                    fail.add('Recovery position discontinuity');
                travel += distance;
                speedIntegral += expected;
            }
            const rising = (x) => x.ground === 0 && range(x.aglFt, 115, 60000) && finite(x.sinkFpm) && x.sinkFpm > 0;
            climb = prev && rising(prev) && rising(s) ? climb + dt : 0;
            peakClimb = Math.max(peakClimb, climb);
            const conflict = (x) => range(x.aglFt, 115, 60000) && finite(x.clearance) && x.clearance < 12;
            low = prev && conflict(prev) && conflict(s) ? low + dt : 0;
            if (low >= .4 - 1e-8)
                fail.add('Sustained measured recovery terrain conflict');
            prev = s;
        }
        if (!changed && phase !== circuitStages.length - 1)
            missing.add('Recovery circuit stage coverage incomplete');
        if (speedIntegral <= 0 || travel < .6 * speedIntegral || travel > 1.4 * speedIntegral)
            missing.add('Recovery measured motion inconsistent with observed speed');
        if (epoch !== i + 1 || end.epoch !== i + 1)
            missing.add('Recovery reverse epoch rearm not observed');
        if (peakClimb < 2 - 1e-8)
            missing.add('Continuous positive recovery climb unavailable');
    }
    if (!r.completed)
        missing.add('Recovery mission did not complete');
    return result();
}
//# sourceMappingURL=recovery-flight-evidence.js.map