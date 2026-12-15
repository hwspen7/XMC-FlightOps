"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.qualifyRecoveryContact = qualifyRecoveryContact;
const gear_evidence_1 = require("./gear-evidence");
const route_1 = require("./route");
const trajectory_1 = require("./trajectory");
const landing_planning_1 = require("./landing-planning");
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const range = (x, a, b) => finite(x) && x >= a && x <= b;
const integer = (x) => finite(x) && Number.isSafeInteger(x) && x >= 0;
const layout = (w) => w ? [w.layout.nose, w.layout.left, w.layout.right].join('/') : null;
function wheels(s) {
    const c = s.contactDetails;
    if (!c)
        return null;
    const arrays = [s.wheelRadius, s.wheelGround, c.tireX, c.attachX, c.deploy];
    if (!arrays.every(a => Array.isArray(a) && a.length === 10))
        return null;
    const keys = ['wheelRadius', 'wheelGround', 'wheelX', 'wheelAttachX', 'wheelDeploy'];
    const t = Object.fromEntries(arrays.flatMap((a, j) => a.map((v, i) => [keys[j] + i, v])));
    return (0, gear_evidence_1.gearObservation)(t).contact;
}
function continuous(a, b) {
    return finite(a.clock) && finite(b.clock) && b.clock > a.clock && b.clock - a.clock <= .3 + 1e-8 && integer(a.sequence) && integer(b.sequence) && b.sequence > a.sequence && integer(a.sourceUs) && integer(b.sourceUs) && b.sourceUs > a.sourceUs && b.sourceUs - a.sourceUs <= 450000 && integer(a.issuedMs) && integer(b.issuedMs) && b.issuedMs >= a.issuedMs;
}
function matches(s, e) {
    return !!e && integer(s.sequence) && finite(s.clock) && s.sequence === e.sequence && s.clock === e.clock && s.ground === e.ground && s.lat === e.latitude && s.lon === e.longitude && s.aglFt === e.aglFt && s.sinkFpm === e.sinkFpm && s.speedKt === e.speedKt;
}
/** Offline audit only. It neither supplies control decisions nor overrides any
 * other recovery verdict. The raw frame must support each claimed event. */
function qualifyRecoveryContact(frames, events, before) {
    const fail = new Set(), missing = new Set();
    const result = () => ({ status: fail.size ? 'fail' : missing.size ? 'unverified' : 'pass', failures: [...fail], missing: [...missing], scope: 'Observed simulator transient recovery contact only' });
    const first = frames[0], runway = first?.runway, firstW = first && wheels(first), key = layout(firstW);
    if (!first || !runway || ![runway.lat, runway.lon, runway.course, runway.length, runway.width].every(Number.isFinite) || runway.length <= 0 || runway.width <= 0 || first.stage !== 'Go-around' || first.ground !== 0 || !finite(first.clock) || !firstW || firstW.nose || firstW.left || firstW.right || before.stage !== 'Flare' || before.ground !== 0 || !before.wheels || layout(before.wheels) !== key || before.wheels.nose || before.wheels.left || before.wheels.right || !range(before.flareContext?.referenceKt, 100, 200)) {
        missing.add('Independent recovery contact initiation unavailable');
        return result();
    }
    const contact = new Map(), air = new Map();
    for (const e of events) {
        if (!e || !integer(e.sequence) || e.decision?.attempt !== first.attempt) {
            missing.add('Recovery contact event identity unavailable');
            continue;
        }
        const map = e.decision.outcome === 'recovery-contact' ? contact : e.decision.outcome === 'recovery-airborne' ? air : null;
        if (!map || map.has(e.sequence)) {
            fail.add('Recovery contact event identity contradicted');
            continue;
        }
        map.set(e.sequence, e);
    }
    let dwell = 0, single = 0, rising = 0, contactCount = 0, awaitClimb = false, prev = first, prevRising = false, completed = false;
    for (const s of frames.slice(1)) {
        const ev = integer(s.sequence) ? contact.get(s.sequence) : undefined, release = integer(s.sequence) ? air.get(s.sequence) : undefined;
        if (s.ground !== 1 && !awaitClimb && !ev && !release) {
            prev = s;
            continue;
        }
        if (!continuous(prev, s)) {
            missing.add('Recovery contact observation continuity break');
            prev = s;
            prevRising = false;
            rising = 0;
            continue;
        }
        const dt = s.clock - prev.clock, w = wheels(s), c = s.contactDetails;
        if (!w || layout(w) !== key || !c) {
            missing.add('Recovery contact raw wheel geometry unavailable or changed');
            prev = s;
            prevRising = false;
            rising = 0;
            continue;
        }
        if (s.ground === 1) {
            contactCount++;
            awaitClimb = true;
            completed = false;
            rising = 0;
            prevRising = false;
            dwell += dt;
            if (w.left !== w.right)
                single += dt;
            if (!matches(s, ev) || !ev?.wheels || layout(ev.wheels) !== key || ev.wheels.nose !== w.nose || ev.wheels.left !== w.left || ev.wheels.right !== w.right)
                missing.add('Recovery contact event does not match native observation');
            else
                contact.delete(s.sequence);
            if (!finite(s.clock) || s.clock - first.clock > 4 || s.stage !== 'Go-around' || w.nose || !w.left && !w.right || dwell > 2.5 + 1e-8 || single > .30 + 1e-8 || s.epoch !== first.attempt - 1)
                fail.add('Recovery contact duration, wheel sequence or phase outside recorded envelope');
            if (!range(s.aglFt, 0, 3 / .3048) || !range(s.sinkFpm, -4 * 60 / .3048, 3 * 60 / .3048) || !range(c.pitch, 0, 10) || !range(c.bank, -8, 8) || Math.abs(c.bank) >= 8 || !finite(c.heading) || Math.abs((0, trajectory_1.shortest)(runway.course - c.heading)) >= 12)
                fail.add('Recovery contact attitude or alignment outside observed envelope');
            if (!Array.isArray(c.gear) || c.gear.length !== 3 || !c.gear.every(x => range(x, .95, 1.01) && x > .95) || c.engineLeft !== 1 || c.engineRight !== 1 || c.controlFault !== 0)
                missing.add('Recovery contact native configuration unavailable');
            if (!range(c.spoiler, 0, .05) || !range(c.brakeLeft, 0, .025) || !range(c.brakeRight, 0, .025) || s.reverseDemand !== 0 || s.reverseStowed !== 1 || !range(s.reverseLeft, 0, .02) || !range(s.reverseRight, 0, .02) || s.ackReverse !== 0)
                fail.add('Recovery contact deceleration-device evidence unsafe or unavailable');
            if (!range(c.mass, 1, 200000) || !range(c.vso, 85, 140) || !integer(c.friction) || !range(c.ias, 0, 600) || !range(s.speedKt, 0, 600) || !finite(s.lat) || !finite(s.lon))
                missing.add('Recovery contact measured energy context unavailable');
            else {
                const d = (0, route_1.offset)(runway, { lat: s.lat, lon: s.lon }, runway.course), gs = s.speedKt / 1.94384449;
                const reference = Math.max(before.flareContext.referenceKt, Math.max(127, Math.min(158, (c.vso > 85 && c.vso < 140 ? 1.29 * c.vso : 143) * Math.sqrt(c.mass / 65000))));
                const plan = (0, landing_planning_1.landingPlan)(runway.length, c.mass, gs, c.friction, 0);
                if (d.along < 0 || d.along > runway.length || Math.abs(d.lateral) > runway.width / 2 || (0, landing_planning_1.plannedReserve)(d.along, runway.length, gs, plan) <= 0 || c.ias < reference - 16)
                    fail.add('Recovery contact runway or measured energy budget outside envelope');
            }
        }
        else {
            if (s.ground !== 0 || w.nose || w.left || w.right)
                fail.add('Recovery ground flag contradicts wheel observation');
            const nowRising = s.ground === 0 && !w.nose && !w.left && !w.right && finite(s.aglFt) && s.aglFt >= 1.5 / .3048 && finite(s.sinkFpm) && s.sinkFpm > .5 * 60 / .3048;
            rising = nowRising && prevRising ? rising + dt : 0;
            prevRising = nowRising;
            if (ev)
                fail.add('Recovery contact event without ground observation');
            if (release) {
                if (!awaitClimb || rising < .30 - 1e-8 || !matches(s, release) || !release.wheels || layout(release.wheels) !== key || release.wheels.nose || release.wheels.left || release.wheels.right)
                    missing.add('Recovery airborne release lacks continuous measured climb');
                else {
                    air.delete(s.sequence);
                    awaitClimb = false;
                    completed = true;
                }
            }
        }
        prev = s;
    }
    if (!contactCount || contact.size || air.size || !completed || awaitClimb)
        missing.add('Complete native recovery contact and airborne release sequence unavailable');
    return result();
}
//# sourceMappingURL=recovery-contact-evidence.js.map