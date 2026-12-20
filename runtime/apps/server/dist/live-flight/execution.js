"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RouteExecution = void 0;
exports.buildFms = buildFms;
exports.normalLightMask = normalLightMask;
const published_profile_1 = require("./published-profile");
const recovery_fms_1 = require("./recovery-fms");
const feedback_1 = require("./feedback");
const guidance_shaping_1 = require("./guidance-shaping");
const gear_evidence_1 = require("./gear-evidence");
const route_1 = require("./route");
const performance_model_1 = require("./performance-model");
const fuel_mission_1 = require("./fuel-mission");
const surface_1 = require("./surface");
const trajectory_1 = require("./trajectory");
const manual_handover_1 = require("./manual-handover");
const exit_guidance_1 = require("./exit-guidance");
// Split the most poorly represented segment first. Include vertical error so
// top of climb and descent remain represented even on straight routes.
function buildFms(route) {
    const fixes = route.points, dist = route.distances;
    function segment(first, last) {
        let score = 1, index = -1;
        const a = fixes[first], b = fixes[last];
        for (let i = first + 1; i < last; i++) {
            if (Math.min(dist[i] - dist[first], dist[last] - dist[i]) < 700)
                continue;
            const f = (dist[i] - dist[first]) / (dist[last] - dist[first]);
            const point = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (0, trajectory_1.shortest)(b.lon - a.lon) * f };
            const error = Math.max((0, route_1.delta)(point, fixes[i]).distance / 350, Math.abs(a.mslM + f * (b.mslM - a.mslM) - fixes[i].mslM) / 90);
            if (error > score) {
                score = error;
                index = i;
            }
        }
        return { first, last, index, score };
    }
    const mandatory = new Map();
    if (route.plan.navigation?.procedures)
        for (const fix of (0, published_profile_1.namedFixes)(route.plan.navigation)) {
            const i = fixes.findIndex(p => (0, route_1.delta)(p, fix).distance < 1);
            if (i < 0)
                throw Error('Published FMS waypoint unavailable: ' + fix.id);
            mandatory.set(i, fix.id);
        }
    const indices = [...new Set([0, ...mandatory.keys(), fixes.length - 1])].sort((a, b) => a - b), queue = indices.slice(1).map((n, i) => segment(indices[i], n));
    if (indices.length > 96)
        throw Error('Published FMS waypoint capacity exceeded');
    while (indices.length < 96) {
        const best = queue.sort((a, b) => b.score - a.score).shift();
        if (!best || best.index < 0)
            break;
        indices.push(best.index);
        queue.push(segment(best.first, best.index), segment(best.index, best.last));
    }
    return indices
        .sort((a, b) => a - b)
        .map((i) => ({
        lat: fixes[i].lat,
        lon: fixes[i].lon,
        altitude: Math.round(fixes[i].mslM / 0.3048),
        distance: dist[i],
        ...(mandatory.has(i) ? { ident: mandatory.get(i) } : {}),
    }));
}
const clip = (x, a, b) => Math.min(b, Math.max(a, x));
class RouteExecution {
    flight;
    fms;
    surface;
    cockpitSync;
    exitOnly;
    exitPlan;
    manualHandover;
    ops;
    start;
    driver;
    elapsed = 0;
    loading = true;
    released = '';
    originalFmsOnly = false;
    transfer;
    committedEpoch = 0;
    fmsTransfers = [];
    get fmsPending() { return !!this.transfer; }
    recoveryRouteChanged(t) {
        const ops = this.ops;
        if (!ops || !this.fms.length)
            return;
        if (this.transfer || !this.flight.recoveryDirect || ops.engage || this.loading)
            throw Error('Recovery FMS replacement unavailable.');
        const fixes = buildFms(this.flight.path);
        const attempt = this.flight.reverseAttempt;
        const transfer = new recovery_fms_1.RecoveryFms(attempt, this.committedEpoch, this.elapsed, fixes.length, this.fms.length);
        const staged = { ...ops, count: fixes.length };
        if (transfer.step(t, this.elapsed, staged, fixes))
            throw Error('Unexpected initial FMS commit.');
        this.transfer = transfer;
        this.fmsTransfers.push({ attempt, count: fixes.length, started: this.elapsed });
        this.fms.splice(0, this.fms.length, ...fixes);
        Object.assign(ops, staged);
        this.originalFmsOnly = true;
        this.released = 'Replanned arrival · awaiting native FMS readback';
    }
    waiting = 0;
    releasing = 0;
    lastLeg = 0;
    previousAck = 0;
    chosenExit;
    exitChange;
    exitTime = 0;
    exitControlState = { decel: 0, brake: 0, throttle: 0 };
    exitUnavailable = false;
    exitTaxiAuthority = false;
    exitTravel;
    exitBestGap = Infinity;
    exitNoProgress = 0;
    lastExitBrake = 0;
    handoverCoast = false;
    handoverDwell = 0;
    handoverSpoiler = 1;
    handoverBrake = 0;
    handoverSeconds = 0;
    hadAP = false;
    inbound = false;
    propulsion = false;
    engineWait = 0;
    fuel;
    fuelPlanner;
    deviationSeconds = 0;
    progress;
    inputs = (0, route_1.initialInputs)();
    finished = false;
    constructor(flight, fms, surface, cockpitSync = false, alternateDistanceM = null, alternatePhaseDistances, exitOnly = false, exitPlan, manualHandover = false) {
        this.flight = flight;
        this.fms = fms;
        this.surface = surface;
        this.cockpitSync = cockpitSync;
        this.exitOnly = exitOnly;
        this.exitPlan = exitPlan;
        this.manualHandover = manualHandover;
        flight.manualHandover = manualHandover;
        this.fuelPlanner = new performance_model_1.FuelPlanner(alternateDistanceM, surface?.outbound ? 10 : 0, surface?.inbound ? 8 : 0, alternatePhaseDistances);
        const r = flight.plan.departure;
        this.start = surface?.outbound
            ? { ...r, ...surface.outbound.nodes[0], course: surface.outbound.heading }
            : { ...r, ...(0, route_1.station)(r, 55) };
        if (surface?.outbound)
            this.driver = new surface_1.SurfaceDriver(surface.outbound, true);
        if (surface || fms.length || cockpitSync) {
            this.ops = {
                count: fms.length,
                index: 0,
                fix: fms[0],
                engage: false,
                knots: 0,
                selected: 0,
                tow: 0,
                moment: 0,
                park: false,
                ground: !!(surface?.outbound || surface?.inbound),
                ...(cockpitSync ? { mcp: true, headingTrue: this.start.course, verticalFpm: 0 } : {}),
            };
        }
    }
    onGround(p, stage, goal, course) {
        const plan = this.flight.plan;
        const landing = this.inbound;
        p.at = this.flight.path.sample(landing ? this.flight.path.total : 0).at;
        this.progress = {
            stage,
            actual: p,
            distanceM: landing ? this.flight.path.total : 0,
            remainingM: landing ? 0 : this.flight.path.total,
            lateralM: (0, route_1.offset)(goal, p, course).lateral,
            verticalM: 0,
            targetKt: 0,
            targetBank: 0,
            targetPitch: 0,
            elapsed: this.elapsed,
            inputs: { ...this.inputs },
            fmsCount: this.fms.length,
            gate: this.driver?.leg.gate,
            surfaceRemaining: this.driver?.remaining,
            exitGuidance: this.exitOnly && landing && this.chosenExit ? { revision: 'exit-profile-1', phase: stage === 'Runway vacated' ? 'vacated' : stage === 'Exit hold' ? 'hold' : 'surface', name: this.chosenExit.via[0] || this.chosenExit.gate, entry: this.chosenExit.nodes[0], gapM: (0, route_1.offset)(plan.arrival, this.chosenExit.nodes[0], plan.arrival.course).along - (0, route_1.offset)(plan.arrival, p, plan.arrival.course).along, stationM: (0, route_1.offset)(plan.arrival, this.chosenExit.nodes[0], plan.arrival.course).along, remainingM: plan.arrival.length - (0, route_1.offset)(plan.arrival, p, plan.arrival.course).along, targetMps: this.driver?.speed ?? 0, turnMps: 0, brakingMarginM: null, measuredDecelMps2: null, candidates: this.surface?.alternatives?.length ?? 1 } : undefined,
            guidance: this.driver ? 'Surface controls' : 'Preparing',
        };
        return {
            at: p.at,
            lat: goal.lat,
            lon: goal.lon,
            mslM: (landing ? plan.arrival : plan.departure).elevation,
            track: course,
            speedMps: 0,
            climbMps: 0,
            ground: true,
        };
    }
    next(t, dt) {
        this.elapsed += dt;
        const o = this.ops, f = this.flight;
        const flags = t.routeChecks ?? 0;
        if (!(flags & 1))
            throw Error('Player path override is active or unverified.');
        const coupled = t.routeDirector === 1 || t.routeDirector === 2;
        if (coupled && (!f.managed || this.transfer || this.committedEpoch))
            throw Error('Unexpected autopilot authority.');
        if (coupled ? !!(flags & 8) || !(flags & 16) : !(flags & 8) || !!(flags & 16))
            throw Error('Simulator input ownership mismatch.');
        if (o) {
            const features = t.routeFeatures ?? 0;
            if ((o.count && !(features & 1)) || (this.surface?.outbound && !(features & 4)) || (f.managed && !(features & 2)))
                throw Error('Required native capabilities lost.');
            if (t.routeDirector === 4)
                throw Error('Simulator rejected the flight plan.');
            if (this.transfer) {
                if (this.transfer.step(t, this.elapsed, o, this.fms)) {
                    this.committedEpoch = this.transfer.attempt;
                    this.fmsTransfers.at(-1).confirmed = this.elapsed;
                    this.fmsTransfers.at(-1).leg = t.routeLeg;
                    this.previousAck = o.count;
                    this.originalFmsOnly = false;
                    this.transfer = undefined;
                    this.released = '';
                }
            }
            else if (this.committedEpoch && (t.routeFmsEpoch !== this.committedEpoch || t.routeFmsStaging !== 0 || t.routeFmsReceived !== 0)) {
                throw Error('Recovery FMS identity lost.');
            }
            if (o.count && !this.transfer) {
                const loaded = t.routeLoaded;
                if (loaded == null ||
                    loaded < this.previousAck ||
                    loaded > o.count ||
                    (!this.loading && loaded !== o.count))
                    throw Error('FMS acknowledgement lost.');
                this.previousAck = loaded;
                if (loaded === o.count && !(flags & 2))
                    throw Error('FMS readback verification lost.');
                if (loaded < o.count) {
                    if (this.elapsed > 35 || t.onGround !== 1 || (t.groundSpeedKnots ?? 9) > 4)
                        throw Error('FMS transfer interrupted.');
                    o.index = loaded;
                    o.fix = this.fms[loaded];
                    return this.onGround((0, route_1.measured)(t, 0), 'Loading FMS', this.start, this.start.course);
                }
            }
            this.loading = false;
            o.tow = o.moment = 0;
            if (this.driver?.done) {
                if (this.inbound)
                    throw Error('Surface run already complete.');
                Object.assign(f.inputs, this.driver.input, { throttle: 0, brakes: 1, reverse: 0 });
                this.driver = undefined;
            }
            const d = this.driver;
            if (d) {
                const actual = (0, route_1.measured)(t, 0);
                if (t.engineRunningLeft !== 1 || t.engineRunningRight !== 1) {
                    if (this.propulsion || (this.engineWait += dt) > 65)
                        throw Error('Ground engine confirmation lost.');
                    return this.onGround(actual, 'Waiting for engines', this.start, this.start.course);
                }
                this.propulsion = true;
                this.engineWait = 0;
                const goal = d.step(t, actual, dt);
                this.inputs = { ...d.input };
                o.tow = d.tow;
                o.moment = d.moment;
                o.park = d.park;
                this.finished = d.done && this.inbound;
                if (this.finished && this.exitOnly && (!this.exitPlan || (0, surface_1.runwayExitClearance)(this.exitPlan.runways, actual) < 0)) {
                    this.finished = false;
                    throw Error('Aircraft has not cleared the local runway footprint buffer.');
                }
                return this.onGround(actual, this.exitOnly ? (d.done ? 'Runway vacated' : d.stage === 'Parked' || d.stage === 'Verifying parking brake' ? 'Exit hold' : 'Runway exit') : d.stage, goal, (0, route_1.delta)(d.leg.nodes[d.index - 1], goal).course);
            }
        }
        const target = f.update(t, dt);
        const p = f.progress;
        this.inputs = { ...f.inputs };
        this.progress = { ...p, elapsed: this.elapsed, guidance: 'Feedback control', fmsCount: this.fms.length, fmsOriginalOnly: this.originalFmsOnly, ...(this.originalFmsOnly ? { releaseReason: this.released } : {}) };
        if (o?.mcp) {
            const heading = p.targetCourseTrue ?? target.track;
            o.headingTrue = ((heading % 360) + 360) % 360;
            o.knots = clip(Math.round(p.targetKt), 100, 350);
            o.selected = clip(Math.round((p.targetAltitudeFt ?? target.mslM / 0.3048) / 100) * 100, -1000, 45000);
            o.verticalFpm = clip(Math.round((p.targetVerticalFpm ?? 0) / 50) * 50, -6000, 6000);
            if (o.count && !coupled && !this.originalFmsOnly) {
                // Sequence the verified plan from measured route progress, not elapsed replay time.
                const next = this.fms.findIndex(fix => fix.distance > p.distanceM + 450);
                o.index = Math.max(1, next < 1 ? o.count - 1 : next);
                o.fix = this.fms[o.index];
            }
        }
        // A managed departure may already have handed control back. During
        // replacement the transfer owns the fix index, not the old AP sequencer.
        if (o && f.managed && !this.transfer) {
            if (p.propulsion && p.propulsion !== 'Normal')
                this.released = 'Propulsion degraded';
            if (p.aircraftHealth?.flags.length)
                this.released ||= 'Measured aircraft systems degraded';
            if (p.airData?.armed && p.airData.state !== 'consistent')
                this.released ||= 'Instrument airspeed consensus degraded';
            if (p.faultControl?.releaseAP)
                this.released ||= 'Simulator fault-control reconfiguration';
            if ((0, recovery_fms_1.verticalConflict)(t))
                this.released ||= 'FMS vertical profile diverged; direct feedback retained';
            const confirmed = t.routeDirector === 2 &&
                t.autopilotServosOn === 1 &&
                t.autothrottleOn === 1 &&
                t.routeNavBits === 7 &&
                (t.routeVertical === 1 || t.routeVertical === 2);
            if (t.routeDirector == null)
                throw Error('Native guidance feedback missing.');
            if (t.routeDirector === 3)
                this.released ||= [
                    'Native guidance unavailable',
                    'Capture timed out',
                    'Mode capture lost',
                    'Active FMS fix changed',
                    'Native guidance window closed',
                ][t.routeRelease ?? 0];
            if (t.routeDirector === 2 && !confirmed)
                this.released ||= 'Conflicting guidance readback';
            if (coupled && this.hadAP && t.routeLeg != null && t.routeLeg < this.lastLeg)
                this.released ||= 'Active leg reversed';
            if (coupled)
                this.lastLeg = t.routeLeg ?? 0;
            this.waiting = o.engage && !confirmed ? this.waiting + dt : 0;
            if (this.waiting > 5)
                this.released ||= 'No native capture acknowledgement';
            if (this.hadAP && !coupled && o.engage)
                this.released ||= 'Director released by simulator';
            this.releasing = coupled && !o.engage ? this.releasing + dt : 0;
            if (this.releasing > 0.65)
                throw Error('Native autopilot did not release. Check simulator controls.');
            if (coupled && !o.engage && !this.hadAP)
                throw Error('Unexpected autopilot authority.');
            if (coupled)
                this.hadAP = true;
            if (coupled && (t.routeLeg == null || t.routeLeg < 2 || t.routeLeg > o.count))
                this.released ||= 'Invalid active FMS leg';
            if (coupled &&
                t.routeLeg &&
                this.fms[t.routeLeg - 1] &&
                (this.fms[t.routeLeg - 1].distance < p.distanceM - 1500 ||
                    (this.fms[t.routeLeg - 2]?.distance ?? 0) > p.distanceM + 4500))
                this.released ||= 'Active leg outside the route corridor';
            const outside = Math.abs(p.lateralM) > 900 ||
                Math.abs(p.verticalM) > 450 ||
                Math.abs(p.targetKt - t.indicatedAirspeedKnots) > 38 ||
                Math.abs(p.actual.roll) > 35;
            this.deviationSeconds = coupled && outside ? this.deviationSeconds + dt : 0;
            const window = !p.actual.ground &&
                p.distanceM > 6500 &&
                t.aglFeet > 1700 &&
                p.remainingM > 42000 &&
                !p.attempts &&
                p.stage !== 'Route rejoin' && p.energyPriority !== 'low' && p.energyPriority !== 'high';
            if (this.deviationSeconds > 2)
                this.released ||= 'Sustained tracking deviation';
            if (this.hadAP && !window)
                this.released ||= 'End of native guidance window';
            o.engage = !this.released && window && (!outside || coupled);
            o.index = this.fms.findIndex((fix) => fix.distance > p.distanceM + 450);
            if (o.index < 1)
                o.index = o.count - 1;
            o.fix = this.fms[o.index];
            if (!o.mcp || o.engage || coupled)
                o.knots = clip(p.targetKt, 120, 340);
            const next = f.path.sample(p.distanceM + Math.max(10000, p.actual.speedMps * 100));
            if (!o.mcp || o.engage || coupled)
                o.selected = clip(Math.round(next.mslM / 0.3048 / 100) * 100, 0, 45000);
            this.progress.apRequested = o.engage;
            this.progress.releaseReason = this.released || undefined;
            this.progress.guidance =
                coupled && this.released
                    ? 'Releasing native autopilot'
                    : confirmed
                        ? 'Native autopilot'
                        : t.routeDirector === 1
                            ? 'Awaiting capture'
                            : this.released
                                ? 'Feedback control · AP released'
                                : o.engage
                                    ? 'Requesting native AP'
                                    : 'Feedback control';
        }
        if (p.stage === 'Landing bounce') {
            this.handoverCoast = false;
            this.handoverDwell = 0;
            this.exitTravel = undefined;
            f.rolloutExitTravel = false;
            this.exitBestGap = Infinity;
            this.exitNoProgress = 0;
            this.exitControlState = { decel: 0, brake: 0, throttle: 0 };
            this.exitTaxiAuthority = false;
            this.finished = false;
            return target;
        }
        if (this.manualHandover && p.stage === 'Rollout' && (p.propulsion ?? 'Normal') === 'Normal') {
            const a = f.plan.arrival, loc = (0, route_1.offset)(a, p.actual, a.course), speed = p.actual.speedMps, q = p.rolloutControl;
            const w = (0, gear_evidence_1.gearContact)(t), stable = !!w?.nose && w.left && w.right && q?.noseStable === true && Math.abs(t.pitchRateDegreesPerSecond ?? Infinity) < 2 && Math.abs(t.yawRateDegreesPerSecond ?? Infinity) < 3;
            const remaining = a.length - loc.along;
            const stowed = t.routeReverseReady === 1 && t.routeReverseStowed === 1 && t.routeReverseDemand === 0 && (0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true });
            const reserve = remaining > Math.max(180, speed * speed / 4 + 180) && Math.abs(loc.lateral) < a.width * .35;
            this.handoverSeconds += dt;
            if (this.handoverSeconds > 150)
                throw Error('Manual runway exit handover timed out.');
            if (!stable || !stowed || !reserve || q?.urgent || (!this.handoverCoast && speed > 12)) {
                this.handoverCoast = false;
                this.handoverDwell = 0;
                f.rolloutExitTravel = false;
                if (f.finished)
                    throw Error('Aircraft stopped before verified low-speed pilot handover.');
                return target;
            }
            if (!this.handoverCoast) {
                this.handoverBrake = this.inputs.brakes;
                this.handoverSpoiler = this.inputs.spoiler;
                this.handoverCoast = true;
            }
            f.rolloutExitTravel = true;
            this.handoverSpoiler = Math.max(0, this.handoverSpoiler - 1.2 * dt);
            const goal = clip((speed - 6.3) * .10, 0, .35);
            this.handoverBrake = clip(goal, this.handoverBrake - .55 * dt, this.handoverBrake + .55 * dt);
            this.inputs.throttle = 0;
            this.inputs.reverse = 0;
            this.inputs.spoiler = this.handoverSpoiler;
            this.inputs.brakes = this.handoverBrake;
            this.progress.stage = 'Rollout · pilot handover';
            this.progress.targetGroundKt = 12.25;
            const ready = stable && speed <= 15 / 1.94384449 && this.inputs.brakes <= .12 && this.inputs.spoiler <= .05 && (0, manual_handover_1.manualHandoverReady)(a, t);
            this.handoverDwell = ready ? this.handoverDwell + dt : 0;
            this.progress.handoverDwellSeconds = this.handoverDwell;
            this.finished = this.handoverDwell >= .5;
            return target;
        }
        if (this.exitOnly && this.surface?.inbound && p.stage === 'Rollout' && (p.propulsion ?? 'Normal') === 'Normal') {
            const a = f.plan.arrival, speed = p.actual.speedMps, at = (0, route_1.offset)(a, p.actual, a.course), remaining = a.length - at.along, q = p.rolloutControl;
            const candidates = this.surface.alternatives ?? [this.surface.inbound];
            const choice = (0, exit_guidance_1.chooseRunwayExit)(a, candidates, p.actual, speed, q?.decelMps2 ?? null, this.chosenExit);
            if (choice && choice.leg !== this.chosenExit) {
                this.chosenExit = choice.leg;
                this.exitChange = 'Selected exit · ' + choice.leg.via[0];
                this.exitBestGap = Infinity;
                this.exitNoProgress = 0;
            }
            this.exitTime += dt;
            if (this.exitTime > 360)
                throw Error('Runway exit tracking timed out.');
            if (!p.actual.ground)
                throw Error('Runway contact lost during exit approach.');
            const wheels = (0, gear_evidence_1.gearContact)(t), native = t.routeActive === 1 || t.routeReverseHandle !== undefined;
            const full = !native || !!wheels?.nose && !!wheels.left && !!wheels.right;
            const stable = full && (!native || q?.noseStable === true) && Math.abs(t.pitchRateDegreesPerSecond ?? Infinity) < 2;
            const stowed = !native || t.routeReverseReady === 1 && t.routeReverseStowed === 1 && t.routeReverseDemand === 0 && (0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true });
            const spoilerClear = !native || t.speedbrakeRatio != null && t.speedbrakeRatio >= 0 && t.speedbrakeRatio <= .05;
            const brakeClear = !native || t.leftBrakeRatio != null && t.rightBrakeRatio != null && t.leftBrakeRatio >= 0 && t.rightBrakeRatio >= 0 && t.leftBrakeRatio <= .05 && t.rightBrakeRatio <= .05 && ((t.routeChecks ?? 0) & 4) === 0;
            // Null instantaneous deceleration while coasting is not itself an overrun.
            // At transfer speed retain all geometric/negative measured-margin guards.
            const emergency = remaining < Math.max(180, speed * speed / 4 + 180) || q?.urgent === true && (speed > 15 || q.stopMarginM !== null && q.stopMarginM < 0);
            if (!choice || this.exitUnavailable) {
                this.exitUnavailable = true;
                f.rolloutExitTravel = false;
                this.exitTravel = undefined;
                this.inputs.throttle = 0;
                this.inputs.reverse = 0;
                if (stable || emergency && full) {
                    this.inputs.brakes = 1;
                    this.inputs.spoiler = speed > 5 ? 1 : 0;
                }
                this.progress.stage = 'Rollout · stopping (no verified exit)';
                if (speed < .35 && full)
                    throw Error('No reachable verified runway exit. Aircraft stopped on runway; pilot handover incomplete.');
                return target;
            }
            const { gap, turnSpeed, margin } = choice;
            const setEvidence = (phase) => {
                this.progress.exitGuidance = { revision: 'exit-profile-1', phase, name: choice.leg.via[0] || choice.leg.gate, entry: choice.leg.nodes[0], gapM: gap, stationM: choice.station, remainingM: remaining, targetMps: (0, exit_guidance_1.exitApproachTarget)(gap, turnSpeed), turnMps: turnSpeed, brakingMarginM: margin, measuredDecelMps2: choice.decel, candidates: choice.candidateCount };
                this.progress.brakingMargin = margin;
                this.progress.targetGroundKt = (0, exit_guidance_1.exitApproachTarget)(gap, turnSpeed) * 1.94384449;
            };
            setEvidence('decelerating');
            // No second braking floor during derotation. The measured rollout
            // controller retains reverse and emergency authority until stable.
            if (!stable || !stowed || (!this.exitTravel && speed > 15)) {
                f.rolloutExitTravel = false;
                this.exitTravel = undefined;
                if (stable && margin < 0 && gap > 0 && speed > turnSpeed + 1 && q?.urgent !== true) {
                    const demand = clip((speed * speed - turnSpeed * turnSpeed) / (2 * Math.max(1, gap - 15)) / 4.5, 0, 1);
                    this.inputs.brakes = Math.max(this.inputs.brakes, Math.min(demand, this.lastExitBrake + .7 * dt));
                }
                this.lastExitBrake = this.inputs.brakes;
                return target;
            }
            if (!this.exitTravel)
                this.exitTravel = (0, exit_guidance_1.newExitTravel)({ ...this.inputs, brakes: this.lastExitBrake });
            f.rolloutExitTravel = true;
            const command = (0, exit_guidance_1.travelToExit)(this.exitTravel, { speed, gap, turnSpeed, dt, powerAllowed: stowed && spoilerClear && brakeClear, remaining, emergency });
            this.inputs.reverse = 0;
            this.inputs.brakes = command.brake;
            this.inputs.throttle = command.throttle;
            this.inputs.spoiler = command.spoiler;
            this.lastExitBrake = command.brake;
            if (command.stop) {
                this.exitUnavailable = true;
                f.rolloutExitTravel = false;
                setEvidence('protection');
                this.progress.stage = 'Rollout · stopping (exit protection)';
                return target;
            }
            if (gap < this.exitBestGap - 1) {
                this.exitBestGap = gap;
                this.exitNoProgress = 0;
            }
            else
                this.exitNoProgress += dt;
            if (this.exitNoProgress > 35) {
                this.exitUnavailable = true;
                f.rolloutExitTravel = false;
                this.inputs.throttle = 0;
                this.inputs.brakes = 1;
                setEvidence('protection');
                return target;
            }
            this.progress.stage = 'Rollout · taxi exit';
            setEvidence('approach');
            if (gap >= -5 && gap <= 8 && speed <= Math.min(5, turnSpeed + .35) && stowed && spoilerClear && command.spoiler <= .05 && full && Math.abs(at.lateral) <= a.width * .35) {
                this.inbound = true;
                this.propulsion = false;
                this.driver = new surface_1.SurfaceDriver(choice.leg, false, this.inputs);
                f.rolloutExitTravel = false;
                setEvidence('turn-in');
            }
            return target;
        }
        if (this.surface?.inbound && p.stage === 'Rollout' && (p.propulsion ?? 'Normal') === 'Normal') {
            const a = f.plan.arrival, speed = p.actual.speedMps;
            const station = (0, route_1.offset)(a, p.actual, a.course).along;
            const distanceTo = (leg) => (0, route_1.offset)(a, leg.nodes[0], a.course).along - station;
            this.chosenExit ??= this.exitOnly ? (this.surface.alternatives ?? [this.surface.inbound]).find(x => distanceTo(x) > Math.max(35, speed * speed / 7 + 40)) ?? this.surface.inbound : this.surface.inbound;
            let gap = distanceTo(this.chosenExit);
            // Reserve wheel braking distance and a turn-in margin before committing.
            const measured = p.rolloutControl?.decelMps2;
            const effective = measured != null && Number.isFinite(measured) && measured > .4 ? clip(measured * .8, .5, 4) : (this.exitOnly ? 2 : 4);
            const braking = Math.max(0, (speed * speed - 16) / (2 * effective)) + (speed > 8 ? 20 : 0);
            if ((gap < -10 || (speed > 8 && gap < braking)) && this.surface.alternatives) {
                const later = this.surface.alternatives.filter((leg) => distanceTo(leg) > Math.max(gap + 20, braking + 30)).sort((a, b) => distanceTo(a) - distanceTo(b))[0];
                if (later) {
                    this.chosenExit = later;
                    gap = distanceTo(later);
                    this.exitChange = 'Later exit · ' + (later.via[0] || 'unnamed');
                }
            }
            this.progress.brakingMargin = gap - braking;
            this.exitTime += dt;
            if (this.exitTime > 360)
                throw Error('Runway exit tracking timed out.');
            if (!p.actual.ground)
                throw Error('Runway contact lost during deceleration.');
            if (gap < -10 || (gap < 22 && speed > 8))
                this.exitUnavailable = true;
            if (this.exitUnavailable) {
                this.inputs.throttle = 0;
                this.inputs.brakes = 1;
                this.inputs.spoiler = 1;
                this.inputs.reverse = 0;
                this.progress.inputs = { ...this.inputs };
                this.progress.stage = 'Rollout · stopping (no verified exit)';
                if (speed < 0.35)
                    throw Error(this.exitOnly ? 'No reachable verified runway exit. Aircraft stopped on runway; pilot handover incomplete.' : 'No reachable verified runway exit. Aircraft stopped; arrival taxi incomplete.');
                return target;
            }
            // The taxi driver must never inherit a reverse request. Hold idle
            // until the native deployment readback confirms both doors stowed.
            const native = t.routeActive === 1 || t.routeReverseHandle !== undefined;
            const reverseStowed = native ? t.routeReverseReady === 1 && t.routeReverseStowed === 1 && t.routeReverseDemand === 0 && (0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true }) : t.routeReverseReady !== 1 || t.routeReverseStowed === 1;
            const wheels = native ? (0, gear_evidence_1.gearContact)(t) : undefined;
            const fullSupport = !native || !!wheels?.nose && !!wheels.left && !!wheels.right;
            if (p.rolloutControl || native) {
                if (!fullSupport) {
                    this.exitTaxiAuthority = false;
                    return target;
                }
                if (speed > 7) { // preserve reverse, with an independent exit-distance braking floor
                    const exit = (0, guidance_shaping_1.exitControl)(this.exitControlState, speed, gap, a.length - station, dt, true);
                    this.inputs.brakes = Math.max(this.inputs.brakes, exit.brake);
                    this.inputs.throttle = 0;
                    this.exitTaxiAuthority = false;
                    this.progress.inputs = { ...this.inputs };
                    this.progress.stage = 'Rollout · taxi exit';
                    return target;
                }
                this.inputs.reverse = 0;
                this.inputs.throttle = 0;
                if (!reverseStowed) {
                    this.inputs.brakes = Math.max(this.inputs.brakes, this.exitControlState.brake);
                    this.exitTaxiAuthority = false;
                    this.progress.inputs = { ...this.inputs };
                    return target;
                }
            }
            if (!this.exitTaxiAuthority) {
                this.exitControlState.brake = this.inputs.brakes;
                this.exitControlState.throttle = 0;
                this.exitControlState.speed = speed;
                this.exitControlState.spoiler = this.inputs.spoiler;
                this.exitTaxiAuthority = true;
            }
            const command = (0, guidance_shaping_1.exitControl)(this.exitControlState, speed, gap, a.length - station, dt, p.actual.ground);
            this.inputs.brakes = command.brake;
            this.inputs.throttle = command.throttle;
            this.inputs.spoiler = command.spoiler;
            const spoilersStowed = !native || (t.speedbrakeRatio != null && Number.isFinite(t.speedbrakeRatio) && t.speedbrakeRatio >= 0 && t.speedbrakeRatio <= .05);
            if (native && (!(t.leftBrakeRatio != null && t.rightBrakeRatio != null && t.leftBrakeRatio >= 0 && t.rightBrakeRatio >= 0 && t.leftBrakeRatio <= .05 && t.rightBrakeRatio <= .05) || !reverseStowed || !spoilersStowed || ((t.routeChecks ?? 0) & 4) !== 0))
                this.inputs.throttle = 0;
            if (this.inputs.brakes > 1e-6)
                this.inputs.throttle = 0;
            this.progress.inputs = { ...this.inputs };
            this.progress.stage = 'Rollout · taxi exit';
            if (gap >= -5 && gap < 8 && speed <= 5 && reverseStowed && fullSupport && spoilersStowed && this.inputs.spoiler <= .05) {
                this.inbound = true;
                this.propulsion = false;
                this.driver = new surface_1.SurfaceDriver(this.chosenExit, false, this.inputs);
            }
        }
        else {
            this.finished = f.finished;
            if (this.exitOnly && f.finished) {
                this.finished = false;
                throw Error('No verified runway exit available. Aircraft stopped; handover incomplete.');
            }
        }
        return target;
    }
    get selectedRunwayExit() { return this.chosenExit?.via[0] || this.chosenExit?.gate; }
    get selectedExitPath() { return this.chosenExit?.nodes; }
    get gate() {
        return this.chosenExit?.gate ?? this.surface?.inbound?.gate;
    }
    update(t, dt) {
        const target = this.next(t, (0, feedback_1.requireControlDt)(dt));
        if (this.flight.reverseAttempt > 0)
            this.inputs.reverseAttempt = this.flight.reverseAttempt;
        if (this.manualHandover && this.progress)
            this.inputs.lights = normalLightMask(this.progress.stage, this.progress.actual.ground === true, t.aglFeet ?? Infinity, t.groundSpeedKnots ?? Infinity);
        if (this.progress) {
            this.progress.inputs = { ...this.inputs };
            const q = this.progress.rolloutControl;
            if (q)
                this.progress.rolloutControl = { ...q, reverse: this.inputs.reverse ?? 0, brake: this.inputs.brakes, spoiler: this.inputs.spoiler, stopped: q.stopped && this.inputs.throttle === 0 && this.inputs.brakes >= .95 };
        }
        this.progress.clearanceM = t.routeClearance ?? undefined;
        this.progress.exitChange = this.exitChange;
        if (this.driver) {
            this.progress.targetGroundKt = this.driver.speed * 1.94384449;
            this.progress.nextTaxi = 'Node ' + (this.driver.index + 1) + ' / ' + this.driver.leg.nodes.length;
        }
        if (typeof t.fuelWeightKg === 'number' && Number.isFinite(t.fuelWeightKg) && t.fuelWeightKg >= 0 && t.fuelWeightKg <= 30000) {
            this.fuel ??= t.fuelWeightKg;
            if (t.fuelWeightKg <= this.fuel)
                this.progress.fuelUsed = this.fuel - t.fuelWeightKg;
        }
        this.progress.fuelPlan = this.fuelPlanner.update(t, this.progress, dt, this.flight.path.total, (0, fuel_mission_1.remainingFuelDistances)(this.flight.path, this.progress.remainingM));
        if (this.flight.plan.missionEvidence && this.progress.actual.ground && this.progress.stage === 'Preparing' && this.progress.fuelPlan.status === 'below-plan')
            throw Error('Independent simulator mission: measured fuel is below the planned trip and reserve budget.');
        return target;
    }
}
exports.RouteExecution = RouteExecution;
// Simulator exterior lighting schedule, retaining the five established bits.
function normalLightMask(stage, ground, aglFt, speedKt) {
    const navigation = 1, beacon = 2, strobe = 4, landing = 8, taxi = 16;
    const base = navigation | beacon;
    if (stage === 'Loading FMS' || stage === 'Preparing')
        return base | taxi;
    if (stage.startsWith('Rollout'))
        return base | strobe | (speedKt > 30 ? landing : taxi);
    if (ground && stage !== 'Takeoff roll' && stage !== 'Rotation')
        return base | taxi;
    return base | strobe | ((Number.isFinite(aglFt) && aglFt < 10000) || ['Final approach', 'Flare', 'Go-around', 'Initial climb'].includes(stage) ? landing : 0);
}
//# sourceMappingURL=execution.js.map