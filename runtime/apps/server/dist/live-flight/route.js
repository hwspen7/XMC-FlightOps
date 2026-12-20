"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RoutePilot = exports.FlightRoute = exports.initialInputs = exports.scheduledFlap = exports.flareBlend = exports.controlGains = exports.smoothTarget = void 0;
exports.delta = delta;
exports.offset = offset;
exports.station = station;
exports.recoveryPath = recoveryPath;
exports.recoveryDistance = recoveryDistance;
exports.planRoute = planRoute;
exports.onRunway = onRunway;
exports.measured = measured;
const climb_profile_1 = require("./climb-profile");
const published_profile_1 = require("./published-profile");
const terminal_motion_1 = require("./terminal-motion");
const landing_precision_1 = require("./landing-precision");
const feedback_1 = require("./feedback");
const approach_guard_1 = require("./approach-guard");
const landing_planning_1 = require("./landing-planning");
const guidance_shaping_1 = require("./guidance-shaping");
const aircraft_health_1 = require("./aircraft-health");
const air_data_1 = require("./air-data");
const control_authority_1 = require("./control-authority");
const fault_control_1 = require("./fault-control");
const gear_evidence_1 = require("./gear-evidence");
const guidance_shaping_2 = require("./guidance-shaping");
var guidance_shaping_3 = require("./guidance-shaping");
Object.defineProperty(exports, "smoothTarget", { enumerable: true, get: function () { return guidance_shaping_3.smoothTarget; } });
Object.defineProperty(exports, "controlGains", { enumerable: true, get: function () { return guidance_shaping_3.controlGains; } });
Object.defineProperty(exports, "flareBlend", { enumerable: true, get: function () { return guidance_shaping_3.flareBlend; } });
Object.defineProperty(exports, "scheduledFlap", { enumerable: true, get: function () { return guidance_shaping_3.scheduledFlap; } });
const review_1 = require("./review");
const trajectory_1 = require("./trajectory");
const rad = Math.PI / 180, kt = 1.94384449, ft = 0.3048;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function delta(a, b) {
    const east = (0, trajectory_1.shortest)(b.lon - a.lon) * 111195 * Math.cos(a.lat * rad);
    const north = (b.lat - a.lat) * 111195;
    return { east, north, course: (0, trajectory_1.wrap)(Math.atan2(east, north) / rad), distance: Math.hypot(east, north) };
}
function offset(a, b, course) {
    const { east, north } = delta(a, b);
    const x = Math.sin(course * rad), y = Math.cos(course * rad);
    return { along: east * x + north * y, lateral: east * y - north * x };
}
function station(r, m) {
    return {
        lat: r.lat + (m * Math.cos(r.course * rad)) / 111195,
        lon: (0, trajectory_1.shortest)(r.lon + (m * Math.sin(r.course * rad)) / 111195 / Math.cos(r.lat * rad)),
    };
}
// One runway-relative path for steering, reporting and fuel checks.
function recoveryPath(arrival, side) {
    return [[8500, 0], [8000, 11500], [-22000, 11000], [-20700, 0], [-11500, 0]].map(([along, cross]) => station({ ...arrival, ...station(arrival, along), course: arrival.course + 90 }, cross * side));
}
function recoveryDistance(p, points, leg) {
    if (!Number.isInteger(leg) || leg < 1 || leg > points.length)
        throw Error('Invalid simulator recovery leg.');
    let remaining = delta(p, points[leg - 1]).distance + 11500 + 350;
    for (let i = leg; i < points.length; i++)
        remaining += delta(points[i - 1], points[i]).distance;
    return remaining;
}
function planRoute(points) {
    const { begin: first, end: last, before, after, duration } = (0, review_1.airborne)(points);
    if (before == null || after == null || duration < 60000 || before > 30 || after > 30)
        return { planError: 'Choose a flight with both ground transitions, each within 30 seconds.' };
    const departure = (0, review_1.runwayAt)(points[first - 1], points[first - 1].speedMps > 27 ? points[first - 1].track : points[first].track);
    const arrival = (0, review_1.runwayAt)(points[last + 1], points[last].track);
    if (!departure || !arrival)
        return { planError: 'Runway geometry is missing or ambiguous. Choose another segment.' };
    if (departure.length < 1800 || arrival.length < 1650)
        return { planError: 'Short runway outside the simulation model.' };
    let distanceM = 0;
    for (let i = first; i <= last + 1; i++)
        distanceM += (0, trajectory_1.separationM)(points[i - 1], points[i]);
    if (distanceM < 18000)
        return { planError: 'Insufficient route length for climb and approach.' };
    return { plan: { departure, arrival, first, last, distanceM } };
}
const initialInputs = () => ({
    roll: 0,
    pitch: 0,
    yaw: 0,
    throttle: 0,
    brakes: 1,
    gear: 1,
    flap: 3 / 8,
    spoiler: 0,
    lights: 15,
});
exports.initialInputs = initialInputs;
function onRunway(r, t) {
    if (t.latitudeDegrees == null || t.longitudeDegrees == null || t.headingDegrees == null || t.onGround !== 1)
        return false;
    const d = offset(r, { lat: t.latitudeDegrees, lon: t.longitudeDegrees }, r.course);
    return (d.along >= -120 &&
        d.along <= 350 &&
        Math.abs(d.lateral) < r.width * 0.32 &&
        Math.abs((0, trajectory_1.shortest)(r.course - t.headingDegrees)) < 8 &&
        (t.groundSpeedKnots ?? Infinity) < 4);
}
// Monotone arc-length projection. Restrict the search to a reachable corridor
// so a loop or crossing cannot jump the aircraft to a later leg of the route.
class FlightRoute {
    plan;
    points;
    distances = [0];
    total;
    publishedSpeedStations;
    index = 0;
    distance = 0;
    constructor(path, plan, airborneStart = false, independentProfile = false) {
        this.plan = plan;
        const { first, last, departure, arrival } = plan;
        const a = path[first - 1], b = path[last + 1];
        // Late ground flags can put an early airborne report behind a
        // displaced threshold. Delayed/out-of-order positions can also create
        // a short backtrack even when both reported tracks agree. Retain genuine
        // turns, including holds, and discard contradictory progress only.
        const fixes = [];
        for (const p of path.slice(first, last + 1)) {
            const prev = fixes.at(-1);
            if (!prev && offset(departure, p, departure.course).along < 40)
                continue;
            if (prev &&
                Math.abs((0, trajectory_1.shortest)(prev.track - p.track)) < 20 &&
                p.at - prev.at < 30000 &&
                offset(prev, p, prev.track).along < 0 &&
                offset(prev, p, p.track).along < 0)
                continue;
            fixes.push(p);
        }
        this.points = airborneStart ? path : [
            {
                ...a,
                ...station(departure, 0),
                at: Math.max(path[0].at, a.at - 45000),
                mslM: departure.elevation,
                speedMps: 0,
                track: departure.course,
            },
            ...fixes,
            {
                ...b,
                ...station(arrival, independentProfile ? 300 : clamp(offset(arrival, b, arrival.course).along, 300, arrival.length)),
                mslM: arrival.elevation,
                track: arrival.course,
            },
        ];
        for (let i = 1; i < this.points.length; i++)
            this.distances.push(this.distances[i - 1] + Math.max(0.01, (0, trajectory_1.separationM)(this.points[i - 1], this.points[i])));
        this.total = this.distances.at(-1);
        this.publishedSpeedStations = !airborneStart && plan.navigation?.procedures ? (0, published_profile_1.publishedSpeedStations)(plan.navigation, this.points, this.distances) : [];
        // Experimental mission profile derived from geometry, not archive kinematics.
        if (independentProfile && !airborneStart && plan.navigation?.procedures) {
            (0, published_profile_1.applyPublishedProfile)(this.points, this.distances, departure, arrival, plan.navigation);
        }
        else if (independentProfile && !airborneStart) {
            const ceiling = plan.navigation ? plan.navigation.cruiseAltitudeFt * .3048 : Math.max(departure.elevation, arrival.elevation) + clamp(this.total * .034, 1100, 10500);
            this.points.forEach((fix, i) => {
                const s = this.distances[i], remaining = this.total - s;
                const height = i === 0 ? departure.elevation : i === this.points.length - 1 ? arrival.elevation :
                    Math.min(ceiling, (0, climb_profile_1.climbLimit)(departure.elevation, s - 1400), arrival.elevation + Math.max(0, remaining - 300) * .0524 + 15);
                this.points[i] = { ...fix, mslM: height, speedMps: i === 0 || i === this.points.length - 1 ? 0 : 230 / kt, climbMps: 0, systems: undefined };
            });
        }
    }
    advance(p, speed, dt) {
        const max = Math.min(this.total, this.distance + Math.max(25, speed * dt * 3 + 10));
        let nearest = Infinity, next = this.distance;
        for (let i = this.index; i < this.points.length - 1 && this.distances[i] <= max; i++) {
            const a = this.points[i], b = this.points[i + 1], base = this.distances[i];
            const d = offset(a, p, delta(a, b).course);
            const s = clamp(base + d.along, this.distance, Math.min(max, this.distances[i + 1]));
            const error = Math.hypot(d.along + base - s, d.lateral);
            if (error < nearest) {
                nearest = error;
                next = s;
            }
        }
        this.distance = next;
        while (this.index < this.points.length - 2 && this.distances[this.index + 1] <= next)
            this.index++;
        return nearest;
    }
    sample(m) {
        m = clamp(m, 0, this.total);
        let i = this.index;
        while (i > 0 && this.distances[i] > m)
            i--;
        while (i < this.points.length - 2 && this.distances[i + 1] < m)
            i++;
        const a = this.points[i], b = this.points[i + 1];
        const f = (m - this.distances[i]) / (this.distances[i + 1] - this.distances[i]);
        const mix = (x, y) => x + f * (y - x);
        return {
            at: Math.round(mix(a.at, b.at)),
            lat: mix(a.lat, b.lat),
            lon: (0, trajectory_1.shortest)(a.lon + (0, trajectory_1.shortest)(b.lon - a.lon) * f),
            track: delta(a, b).course,
            speedMps: mix(a.speedMps, b.speedMps),
            climbMps: mix(a.climbMps, b.climbMps),
            mslM: mix(a.mslM, b.mslM),
            ground: f < 0.5 ? a.ground : b.ground,
        };
    }
}
exports.FlightRoute = FlightRoute;
function measured(t, at, managed = false) {
    const required = [
        t.latitudeDegrees,
        t.longitudeDegrees,
        t.altitudeFeet,
        t.aglFeet,
        t.groundSpeedKnots,
        t.indicatedAirspeedKnots,
        t.verticalSpeedFpm,
        t.pitchDegrees,
        t.rollDegrees,
        t.headingDegrees,
        t.pitchRateDegreesPerSecond,
        t.rollRateDegreesPerSecond,
        t.yawRateDegreesPerSecond,
        t.groundTrackTrue,
        t.onGround,
        t.flapDeployRatio,
        t.gearDeploy0Ratio,
        t.gearDeploy1Ratio,
        t.gearDeploy2Ratio,
    ];
    if (!required.every(Number.isFinite) ||
        ![0, 1].includes(t.onGround) ||
        Math.abs(t.latitudeDegrees) > 85 ||
        Math.abs(t.longitudeDegrees) > 180 ||
        t.groundSpeedKnots < 0 ||
        t.groundSpeedKnots > 800 ||
        t.indicatedAirspeedKnots < 0 ||
        t.indicatedAirspeedKnots > 500)
        throw Error('Required flight telemetry is missing or invalid.');
    if (!(managed && (t.routeDirector === 1 || t.routeDirector === 2)) &&
        (t.autopilotServosOn !== 0 || t.autothrottleOn !== 0))
        throw Error('Disengage the simulator autopilot and autothrottle.');
    if ((t.routeSimRateSet != null && t.routeSimRateSet !== 1) || (t.routeGroundRateSet != null && t.routeGroundRateSet !== 1))
        throw Error('Simulator speed lock lost: expected 1x.');
    return {
        lat: t.latitudeDegrees,
        lon: t.longitudeDegrees,
        mslM: t.altitudeFeet * ft,
        speedMps: t.groundSpeedKnots / kt,
        climbMps: (t.verticalSpeedFpm * ft) / 60,
        heading: t.headingDegrees,
        roll: t.rollDegrees,
        pitch: t.pitchDegrees,
        track: t.groundSpeedKnots < 8 ? t.headingDegrees : t.groundTrackTrue,
        ground: t.onGround === 1,
        at,
    };
}
// Simulator-only feedback controller. The archived flight defines a spatial
// corridor. X-Plane supplies motion, engine response, energy and ground contact.
class RoutePilot {
    plan;
    managed;
    independentProfile;
    gainTrial;
    path;
    redirected = false;
    inputs = (0, exports.initialInputs)();
    progress;
    elapsed = 0;
    readyTime = 0;
    rolling = false;
    rejecting = false;
    committed = false;
    loss = 0;
    asymmetricTrim = 0;
    restoredSeconds = 0;
    airborne = false;
    climbGatePassed = false;
    touchdown = false;
    stopped = 0;
    pitchBias = 0;
    speedBias = 0;
    lastSpeed;
    acceleration = 0;
    aircraftMonitor = new aircraft_health_1.AircraftMonitor();
    airDataVoter = new air_data_1.AirDataVoter();
    authorityIdentifier = new control_authority_1.AuthorityIdentifier();
    faultController = new fault_control_1.FaultController();
    latestAirData;
    latestFaultClock;
    latestAuthority;
    noProgress = 0;
    lastDistance = 0;
    final = false;
    flare = false;
    reason = '';
    circuit = 0;
    circuitTime = 0;
    attemptCount = 0;
    reverseEpoch = 0;
    retryFuelKg = null;
    retryFlowKgS = null;
    requested = false;
    rejoin = 0;
    availableThrust = 0;
    response = 1;
    bleedSeconds = 0;
    approachGuard = (0, approach_guard_1.newApproachGuard)();
    approachConstraint = false;
    side = 1;
    missedFrom;
    terrainTime = 0;
    bounceTime = 0;
    reboundCount = 0;
    reboundActive = false;
    reboundDwell = 0;
    verticalDisturbance = { seconds: 0 };
    windGuard = { iasRate: 0, windRate: 0, seconds: 0 };
    rolloutState = { decel: 0 };
    coordinatedState = (0, guidance_shaping_2.newRolloutState)();
    rolloutExitTravel = false;
    manualHandover = false;
    bankDemand = { value: 0, rate: 0 };
    pitchDemand = { value: 0, rate: 0 };
    speedDemand = { value: 0, rate: 0 };
    verticalDemand = { value: 0, rate: 0 };
    enroutePhase = { seconds: 0 };
    flareHeight = 15;
    flareEntrySink = -3.8;
    flareConstrained;
    flareReference;
    noseContactLatched = false;
    noseStableSeconds = 0;
    noseRecoverySeconds = 0;
    noseRecovery = false;
    nosePreviousVerified = false;
    mainUnstableSeconds = 0;
    mainStableSeconds = 0;
    bothMainContactSeen = false;
    previousBilateralMain = false;
    landingWheelLayout;
    flareThrust = 0;
    flareElapsed = 0;
    adaptiveLanding = false;
    fallbackSeconds = 0;
    verticalCheck = {};
    finalTrim = { course: 0, descent: 0 };
    flareResponse = (0, guidance_shaping_2.newFlareResponse)();
    contactTrend = (0, landing_planning_1.newContactTrend)();
    approachFailureLevel = 0;
    lastFailureKey = '';
    repetitions = 0;
    recoveryAirWait = 0;
    arrestSeconds = 0;
    closure = (0, landing_planning_1.newClosureCheck)();
    get repeatedFailure() { return this.repetitions >= 2; }
    retryStation;
    rearmWait = 0;
    reentryBest;
    reentryWait = 0;
    recoveryAdaptation;
    contactCommand = 0;
    recoveryContactStart;
    recoveryGroundSeconds = 0;
    recoveryGroundSeen = false;
    recoverySingleSeconds = 0;
    recoveryClimbSeconds = 0;
    recoveryClimbPrevious = false;
    recoveryEntryCommand = 0;
    recoveryWheelLayout;
    latestLandingDecision;
    contactPitch = 0;
    contactElapsed = 0;
    flapDetent = 3;
    flapDwell = 0;
    lastFlapDemand = 3;
    gearLatched = true;
    managedWasActive = false;
    directSeconds = 0;
    get recoveryDirect() { return !this.managed || this.directSeconds >= .65 - 1e-9; }
    // An isolated packet cannot prove continuous main or nose support.
    get canRebaseMainRelease() {
        return this.manualHandover && this.adaptiveLanding && this.touchdown && this.bothMainContactSeen &&
            !this.noseContactLatched && !this.reboundCount && !this.circuit && !this.loss && this.contactElapsed >= .12 &&
            this.faultController.latest.mode === 'normal' && this.coordinatedState.reversePhase === 'waiting';
    }
    interruptContactDwell(skippedSeconds = 0) {
        if (skippedSeconds !== 0) {
            if (!this.canRebaseMainRelease || !(skippedSeconds > 0 && skippedSeconds <= .24))
                throw Error('Invalid main release rebase.');
            // All unobserved time counts against the existing rebound ceiling,
            // but earns no dwell or actuator movement.
            this.bounceTime += skippedSeconds;
        }
        this.reboundDwell = 0;
        this.previousBilateralMain = this.nosePreviousVerified = false;
        this.mainStableSeconds = this.noseStableSeconds = 0;
        this.coordinatedState.contact = this.coordinatedState.stopSeconds = 0;
        this.coordinatedState.heldPrevious = false;
        this.coordinatedState.contactGap = true;
    }
    resetPreparation() {
        if (!this.rolling)
            this.readyTime = 0;
    }
    // Establish derivative/monitor baselines from an actual observation only.
    // Do not run guidance, advance phase timers, or change control requests.
    rebaseShortFeedbackGap(t) {
        if (!this.airborne || this.final || this.flare || this.touchdown || this.circuit !== 0 || this.loss !== 0 || this.faultController.latest.mode !== 'normal' || this.gainTrial)
            throw Error('Short enroute clock recovery requires normal airborne guidance.');
        const air = this.airDataVoter.observe(t, 0);
        const health = this.aircraftMonitor.observe(t, 0, this.inputs);
        const authority = this.authorityIdentifier.observe(t, false);
        if (air.state !== 'consistent' || air.selectedKt === null || air.altitude?.state === 'ambiguous' || air.attitude?.state === 'ambiguous' ||
            health.flags.length || health.performance.massSource !== 'measured' || Object.values(authority.axes).some(a => a.status === 'lost' || a.status === 'reduced'))
            throw Error('Short enroute clock recovery requires consistent measured aircraft state.');
        this.lastSpeed = air.selectedKt;
        this.acceleration = 0;
        this.enroutePhase = { phase: this.enroutePhase.phase, seconds: 0 };
        this.flapDwell = 0;
    }
    get reverseAttempt() { return this.manualHandover ? this.reverseEpoch : this.circuit >= 2 ? 1 : 0; }
    get recoveryAttempts() { return this.attemptCount; }
    get recoveryCircuit() { return this.circuit; }
    goAround() {
        if (this.loss === 3 || !this.final || this.touchdown || (this.circuit && !(this.manualHandover && this.circuit === 6)) || this.requested)
            return false;
        this.requested = true;
        return true;
    }
    retry(reason, p, ias, reference) {
        if (this.loss === 3)
            throw Error('No powered recovery available during glide. ' + reason);
        if ((this.circuit && !(this.manualHandover && this.circuit === 6)) || this.touchdown || p.ground)
            throw Error('Approach retry unavailable in current state. ' + reason);
        if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon))
            throw Error('Invalid simulator recovery origin.');
        const side = offset(this.plan.arrival, p, this.plan.arrival.course).lateral < 0 ? -1 : 1;
        // Normal missions can fly more than one recovery circuit, with bounded
        // attempts and measured fuel. The first necessary recovery is preserved.
        if (this.manualHandover && this.attemptCount > 0) {
            if (this.attemptCount >= 4)
                throw Error('Simulator recovery attempt budget exhausted. ' + reason);
            const distance = recoveryDistance(p, recoveryPath(this.plan.arrival, side), 1);
            if ((0, landing_planning_1.recoveryFuel)(this.retryFuelKg, this.retryFlowKgS, distance).status !== 'sufficient')
                throw Error('Measured fuel insufficient or unavailable for another simulator recovery. ' + reason);
        }
        this.rearmWait = this.reentryWait = 0;
        this.reentryBest = undefined;
        this.attemptCount++;
        this.circuitTime = 0;
        this.recoveryAirWait = this.arrestSeconds = 0;
        this.closure = (0, landing_planning_1.newClosureCheck)();
        if (this.manualHandover) {
            this.recoveryAdaptation = (0, landing_planning_1.recoveryAdaptation)(reason, ias, reference);
            const categories = this.recoveryAdaptation.categories;
            const automatic = categories.filter(c => c !== 'manual');
            const key = this.plan.arrival.name + '|' + automatic.sort().join('/');
            this.repetitions = !automatic.length ? 0 : key === this.lastFailureKey ? this.repetitions + 1 : 1;
            const d = this.latestLandingDecision;
            this.retryStation = undefined;
            if (this.recoveryAdaptation.action === 'constrain' && categories.includes('runway') && d?.outcome === 'go-around' && d.attempt === this.attemptCount - 1) {
                const trend = d.performance;
                const valid = (time, m) => time != null && time >= 0 && time <= 8 && m != null && Number.isFinite(m) ? m : 0;
                this.retryStation = Math.max(valid(d.contactSeconds, d.projectedContactM), trend?.trendObserved ? valid(trend.trendSeconds, trend.trendContactM) : 0);
            }
            this.lastFailureKey = key;
            // Do not carry a previous high-energy speed trim into a low-energy retry.
            if (categories.some(x => x === 'low-speed' || x === 'disturbance' || x === 'unknown-speed') ||
                ias != null && reference != null && ias < reference)
                this.approachFailureLevel = 0;
            if (this.recoveryAdaptation.action === 'constrain')
                this.approachFailureLevel = Math.min(4, this.approachFailureLevel + 1);
        }
        this.contactTrend = (0, landing_planning_1.newContactTrend)();
        this.recoveryContactStart = this.final && this.flare && this.adaptiveLanding ? this.elapsed : undefined;
        this.recoveryGroundSeconds = 0;
        this.recoveryGroundSeen = false;
        this.recoverySingleSeconds = 0;
        this.recoveryClimbSeconds = 0;
        this.recoveryClimbPrevious = false;
        this.recoveryEntryCommand = this.inputs.pitch;
        this.recoveryWheelLayout = this.landingWheelLayout;
        this.reason = reason;
        this.requested = false;
        this.side = side;
        this.circuit = 1;
        this.missedFrom = { lat: p.lat, lon: p.lon };
        this.terrainTime = 0;
        this.fallbackSeconds = 0;
        this.verticalCheck = {};
        this.finalTrim = { course: 0, descent: 0 };
        this.final = this.flare = false;
        this.adaptiveLanding = false;
        this.flareResponse = (0, guidance_shaping_2.newFlareResponse)();
        this.flareReference = undefined;
        this.flareConstrained = undefined;
        this.bleedSeconds = 0;
        this.flareElapsed = 0;
        this.approachGuard = (0, approach_guard_1.newApproachGuard)();
        this.approachConstraint = false;
        this.noseContactLatched = false;
        this.noseStableSeconds = this.noseRecoverySeconds = 0;
        this.noseRecovery = false;
        this.nosePreviousVerified = false;
        this.mainUnstableSeconds = this.mainStableSeconds = 0;
        this.bothMainContactSeen = false;
        this.previousBilateralMain = false;
        this.landingWheelLayout = undefined;
        this.contactElapsed = 0;
        this.bounceTime = 0;
        this.reboundCount = this.reboundDwell = 0;
        this.reboundActive = false;
        this.windGuard = { iasRate: 0, windRate: 0, seconds: 0 };
        this.verticalDisturbance = { seconds: 0 };
        this.pitchBias = this.speedBias = this.noProgress = 0;
        this.lastSpeed = undefined;
        this.acceleration = 0;
    }
    constructor(path, plan, managed = false, independentProfile = false, gainTrial) {
        this.plan = plan;
        this.managed = managed;
        this.independentProfile = independentProfile;
        this.gainTrial = gainTrial;
        this.path = new FlightRoute(path, plan, false, independentProfile);
    }
    redirect(arrival, points) {
        if (!this.airborne || this.final || this.circuit || this.touchdown || this.managed || points.length < 4)
            throw Error('Recovery route unavailable in the current control state.');
        this.installRecoveryRoute(arrival, points);
    }
    redirectAfterRecovery(arrival, points, terrain) {
        if (!terrain?.tiles?.length || !terrain.segments?.length || !Number.isFinite(terrain.minMarginM) || terrain.minMarginM < 0)
            throw Error('Recovery terrain evidence unavailable.');
        if (!this.manualHandover || !this.airborne || this.final || this.circuit !== 2 || this.touchdown || !this.recoveryDirect || !this.progress || this.progress.actual.ground || points.length < 4)
            throw Error('Normal simulator diversion unavailable in current state.');
        this.installRecoveryRoute(arrival, points);
        this.plan.terrain = terrain;
        this.plan.navigation = undefined;
        this.plan.missionEvidence = undefined;
        this.retryStation = undefined;
        this.approachFailureLevel = this.repetitions = 0;
        this.lastFailureKey = '';
        this.circuit = 0;
        this.circuitTime = 0;
        this.recoveryContactStart = undefined;
        this.recoveryGroundSeen = false;
        this.reason = 'Replanned arrival · ' + arrival.name;
    }
    installRecoveryRoute(arrival, points) {
        const plan = { ...this.plan, arrival, first: 1, last: points.length - 2, navigation: undefined, missionEvidence: undefined, terrain: undefined };
        const next = new FlightRoute(points, plan, true);
        if (!Number.isFinite(next.total) || next.total < 12000)
            throw Error('Invalid recovery geometry.');
        plan.distanceM = next.total;
        this.plan = plan;
        this.path = next;
        this.redirected = true;
        this.lastDistance = this.noProgress = this.rejoin = 0;
    }
    get finished() {
        return this.stopped >= 2;
    }
    update(t, dt) {
        const { departure, arrival } = this.plan;
        const route = this.path;
        dt = (0, feedback_1.requireControlDt)(dt);
        this.latestLandingDecision = undefined;
        if (typeof t.routeSimTimeSec === 'number' && Number.isFinite(t.routeSimTimeSec))
            this.latestFaultClock = t.routeSimTimeSec;
        const airData = this.airDataVoter.observe(t, dt);
        this.latestAirData = airData;
        if ((airData.armed || airData.instrumented) && t.onGround === 0) {
            if (airData.selectedKt === null) {
                this.faultController.stop('Simulator instrument airspeed consensus lost');
                throw Error('Simulator instrument airspeed consensus lost.');
            }
            t = { ...t, indicatedAirspeedKnots: airData.selectedKt };
        }
        const p = measured(t, 0, this.managed);
        this.elapsed += dt;
        if (this.manualHandover && t.routeActive === 1 && this.airborne && !p.ground && this.managedWasActive &&
            t.routeDirector !== 1 && t.routeDirector !== 2 &&
            (t.routeDirector !== 0 && t.routeDirector !== 3 || ((t.routeChecks ?? 0) & 25) !== 9 ||
                ![t.throttleRatio, t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio].every(Number.isFinite)))
            throw Error('Unverified native autopilot release or control readback.');
        const nativeActive = this.managed && (t.routeDirector === 1 || t.routeDirector === 2);
        if (this.managedWasActive && !nativeActive && !p.ground) {
            // Re-seed the feedback states from measured motion at the authority boundary.
            // Do not copy total control deflections (they may include trim and servo).
            this.pitchDemand = { value: clamp(p.pitch, -12, 18), rate: 0 };
            this.bankDemand = { value: clamp(p.roll, -27, 27), rate: 0 };
            this.speedDemand = { value: t.indicatedAirspeedKnots, rate: 0 };
            this.verticalDemand = { value: clamp(p.climbMps, -17, 18), rate: 0 };
            this.pitchBias = this.speedBias = 0;
            this.lastSpeed = t.indicatedAirspeedKnots;
            this.acceleration = 0;
            if (t.throttleRatio != null && Number.isFinite(t.throttleRatio))
                this.inputs.throttle = clamp(t.throttleRatio, 0, 1);
            if (t.simJoystickPitchRatio != null && Number.isFinite(t.simJoystickPitchRatio))
                this.inputs.pitch = clamp(t.simJoystickPitchRatio, -.75, .8);
            if (t.simJoystickRollRatio != null && Number.isFinite(t.simJoystickRollRatio))
                this.inputs.roll = clamp(t.simJoystickRollRatio, -.78, .78);
            if (t.rudderRatio != null && Number.isFinite(t.rudderRatio))
                this.inputs.yaw = clamp(t.rudderRatio, -.72, .72);
        }
        this.managedWasActive = nativeActive;
        const directRecovery = this.manualHandover && this.managed && this.circuit > 0 && this.circuit <= 2 && !p.ground &&
            t.routeActive === 1 && t.routeHold === 0 && t.routeFault === 0 && t.routeControlFault === 0 &&
            (t.routeDirector === 0 || t.routeDirector === 3) && ((t.routeChecks ?? 0) & 27) === 11 &&
            t.autopilotServosOn === 0 && t.autothrottleOn === 0 &&
            [t.throttleRatio, t.simJoystickPitchRatio, t.simJoystickRollRatio, t.rudderRatio].every(Number.isFinite);
        this.directSeconds = directRecovery ? this.directSeconds + dt : 0;
        const agl = t.aglFeet * ft, ias = t.indicatedAirspeedKnots, gs = p.speedMps;
        const dep = offset(departure, p, departure.course), arr = offset(arrival, p, arrival.course);
        if (Math.abs(p.roll) > 48 || p.pitch < -18 || p.pitch > 28)
            throw Error('Attitude outside the route envelope.');
        const aircraftHealth = this.aircraftMonitor.observe(t, dt, this.inputs);
        const controlAuthority = this.authorityIdentifier.observe(t, aircraftHealth.flags.length === 0 && (!airData.armed || airData.state === 'consistent'));
        this.latestAuthority = controlAuthority;
        const faultControl = this.faultController.update(airData, controlAuthority, aircraftHealth, dt, p.ground === true);
        if (faultControl.mode === 'stop-required')
            throw Error('Simulator fault-control stop: ' + faultControl.reasons.join('; '));
        if (faultControl.freezeIntegrators) {
            this.pitchBias *= Math.max(0, 1 - dt);
            this.speedBias *= Math.max(0, 1 - dt);
        }
        const mass = aircraftHealth.performance.massKg;
        this.retryFuelKg = aircraftHealth.performance.fuelKg;
        this.retryFlowKgS = aircraftHealth.performance.fuelFlowKgS;
        // Simulator airframe speeds are reference values. Scale for the
        // current mass and learn net propulsion response from both engines.
        const vs0 = t.speedVsoKnots, clean = t.speedVsKnots;
        const refSpeed = vs0 && vs0 > 85 && vs0 < 140 ? 1.29 * vs0 : 143;
        const rotateSpeed = clean && clean > 100 && clean < 165 ? 1.1 * clean : 144;
        const scheduledReference = clamp(refSpeed * Math.sqrt(mass / 65000), 127, 158);
        // Use the same captured reference for the measured flare and its outer
        // speed/energy checks. Do not let an isolated mass sample reschedule one
        // side of the controller while the other side remains fixed.
        const reference = this.flare && !this.touchdown && this.flareReference !== undefined ? (0, guidance_shaping_2.flareAttemptReference)(scheduledReference, this.flareReference) : scheduledReference;
        const rotation = clamp(rotateSpeed * Math.sqrt(mass / 65000), 128, 161);
        const engines = t.engineRunningLeft === 1 && t.engineRunningRight === 1;
        const gearDown = [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].every((v) => v > 0.95);
        if (!this.rolling) {
            if (!onRunway(departure, t))
                throw Error('Aircraft is not aligned with the departure runway.');
            if (this.elapsed > 70)
                throw Error('Runway preparation timed out. Check engines, flaps and gear.');
            const ready = engines && !aircraftHealth.flags.length && (t.routeSystemsMismatch ?? 0) === 0 && gearDown && Math.abs(t.flapDeployRatio - 3 / 8) < 0.075;
            this.readyTime = ready ? this.readyTime + dt : 0;
            this.rolling = this.readyTime >= 2;
        }
        else {
            // Use observed simulator flags, never the requested failure, for control.
            const left = t.engineRunningLeft, right = t.engineRunningRight;
            if ((left !== 0 && left !== 1) || (right !== 0 && right !== 1))
                throw Error('Engine telemetry unavailable.');
            const observed = (1 - left) + 2 * (1 - right);
            // Simulation-only commitment heuristic. No certified V1 is available.
            this.committed ||= ias >= rotation;
            if (observed && (!this.committed || observed === 3) && !this.airborne && p.ground && !this.rejecting) {
                this.rejecting = true;
            }
            if (this.rejecting) {
                if (!p.ground || Math.abs(dep.lateral) > departure.width * .45 || dep.along > departure.length - 20)
                    throw Error('Rejected takeoff outside runway limits.');
                Object.assign(this.inputs, { ...(0, exports.initialInputs)(), gear: 1, throttle: 0, brakes: 1, spoiler: gs > 10 ? 1 : 0,
                    yaw: clamp(.04 * (0, trajectory_1.shortest)(departure.course - p.heading) - .02 * dep.lateral - .03 * t.yawRateDegreesPerSecond, -.6, .6) });
                this.stopped = gs < 1 ? this.stopped + dt : 0;
                if (this.stopped >= 2)
                    throw Error('Rejected takeoff · aircraft stopped after engine loss.');
                this.progress = { stage: 'Rejected takeoff', propulsion: 'Stopping', elapsed: this.elapsed, inputs: this.inputs,
                    actual: p, distanceM: 0, remainingM: route.total, lateralM: dep.lateral, verticalM: 0, targetKt: 0, targetBank: 0, targetPitch: 0 };
                return route.sample(0);
            }
            this.restoredSeconds = observed ? 0 : this.restoredSeconds + dt;
            if (observed !== this.loss && (observed || this.restoredSeconds >= 2)) {
                this.loss = observed;
                this.asymmetricTrim = this.speedBias = this.pitchBias = 0;
                this.response = 1;
                this.availableThrust = 0;
            }
        }
        const degraded = this.loss !== 0, glide = this.loss === 3;
        const direction = this.loss === 1 ? 1 : this.loss === 2 ? -1 : 0;
        if (!this.airborne && !p.ground && this.rolling && agl > 1)
            this.airborne = true;
        const landingGeometry = { height: agl, sink: p.climbMps, speed: gs, along: arr.along, length: arrival.length };
        const performance = (0, landing_planning_1.landingPlan)(arrival.length, mass, Math.max(0, gs), t.regionRunwayFrictionCode, this.approachFailureLevel);
        const actualReserveM = this.manualHandover ? (0, landing_planning_1.plannedReserve)(arr.along, arrival.length, gs, performance) : (0, guidance_shaping_2.landingReserve)(arr.along, arrival.length, gs);
        if (this.manualHandover && this.final && !this.touchdown)
            (0, landing_planning_1.updateContactTrend)(this.contactTrend, p.climbMps, gs, dt);
        const dynamic = this.manualHandover ? (0, landing_planning_1.dynamicContact)(landingGeometry, this.contactTrend, performance) : undefined;
        // Keep the original constant projection as a diagnostic and independent guard.
        const window = dynamic ?? (0, guidance_shaping_2.flareContactWindow)(landingGeometry);
        const watchdogWindow = dynamic ? { ...window, seconds: dynamic.watchdogSeconds } : window;
        const forecast = dynamic ? (0, landing_planning_1.assessContactForecast)(dynamic, arrival.length, agl) : undefined;
        const room = this.manualHandover && dynamic && forecast?.mode === 'within' && !degraded && faultControl.mode === 'normal'
            ? (0, landing_planning_1.flareRoomSeconds)(dynamic, arrival.length, gs) : null;
        const allowance = room != null && dynamic ? (0, landing_precision_1.precisionAllowance)(arrival.length, dynamic.stationM, dynamic.trendStationM) : 1;
        let closure;
        const decisionState = { recoveryInitiated: false };
        const observeLandingDecision = (outcome, reasons, approachGuard) => {
            if (outcome === 'go-around')
                decisionState.recoveryInitiated = true;
            this.latestLandingDecision = { clock: this.latestFaultClock ?? null, alongM: arr.along, lateralM: arr.lateral, runwayLengthM: arrival.length, aglM: agl, sinkMps: p.climbMps, speedMps: gs, flareSeconds: this.flareElapsed, projectedContactM: window.stationM, projectedReserveM: window.reserveM, contactSeconds: window.seconds, window: window.status, outcome, reasons: [...reasons], approachGuard, attempt: this.attemptCount, performance: this.manualHandover ? { ...performance, actualReserveM, budgetAssessment: decisionState.budget, trendContactM: dynamic?.trendStationM ?? null, trendReserveM: dynamic?.trendReserveM ?? null, trendSeconds: dynamic?.trendSeconds ?? null, trendSpeedMps: dynamic?.trendSpeedMps ?? null, watchdogSeconds: dynamic?.watchdogSeconds ?? null, limitingReserveM: dynamic?.limitingReserveM ?? null, limitingBasis: dynamic?.limitingBasis ?? 'unverified', trendObserved: dynamic?.trendObserved ?? false, forecastAssessment: forecast, closure, sinkAcceleration: dynamic?.accel ?? null } : undefined };
        };
        // Native measured landing: never promote an absent or contradictory wheel
        // observation into ground authority. Legacy SDK-free plants retain their
        // explicitly unverified global-ground fallback.
        const nativeContact = this.adaptiveLanding || this.landingWheelLayout !== undefined || t.routeActive === 1 || t.routeReverseReady != null;
        const landingContact = this.airborne && nativeContact && (this.final || this.touchdown) ? (0, gear_evidence_1.landingContactObservation)(t) : undefined;
        if (landingContact && (landingContact.status === 'contradictory' || ((p.ground || this.touchdown || this.flare) && landingContact.status === 'unavailable'))) {
            observeLandingDecision('rejected-contact', ['Independent simulator wheel contact unavailable or contradictory']);
            throw Error('Measured simulator touchdown outside contact conditions.');
        }
        if (landingContact?.status === 'verified' && landingContact.wheels) {
            const l = landingContact.wheels.layout, key = [l.nose, l.left, l.right].join('/');
            if (this.landingWheelLayout !== undefined && this.landingWheelLayout !== key) {
                observeLandingDecision('rejected-contact', ['Independent wheel layout changed during simulator landing']);
                throw Error('Measured simulator wheel identity changed.');
            }
            this.landingWheelLayout = key;
        }
        let recoveryContact = false;
        if (!this.recoveryGroundSeen && this.recoveryContactStart != null && (!p.ground && (agl > 25 || this.elapsed - this.recoveryContactStart > 4)))
            this.recoveryContactStart = undefined;
        if (this.airborne && p.ground) {
            if (arr.along < -50 || arr.along > arrival.length || Math.abs(arr.lateral) > arrival.width / 2) {
                observeLandingDecision('rejected-contact', ['Measured runway boundary exceeded']);
                throw Error('Unexpected ground contact outside arrival runway.');
            }
            if (!this.final) {
                const wheels = (0, gear_evidence_1.gearContact)(t);
                const quiet = (v, limit) => v != null && Number.isFinite(v) && v >= 0 && v <= limit;
                // Only a just-commanded, observed near-ground recovery may remain
                // in the recovery state through transient main-wheel contact.
                // Never classify that contact as a successful landing or enable
                // landing deceleration devices during the recovery.
                const both = !!wheels?.left && !!wheels.right, single = !!wheels && (wheels.left !== wheels.right);
                const layout = wheels ? [wheels.layout.nose, wheels.layout.left, wheels.layout.right].join('/') : undefined;
                const reject = [];
                if (this.circuit !== 1 || this.recoveryContactStart == null || this.elapsed - this.recoveryContactStart > 4)
                    reject.push('Recovery contact time window expired');
                if (this.recoveryGroundSeconds + dt > 2.5)
                    reject.push('Recovery ground dwell exceeded');
                if (arr.along < 0 || actualReserveM <= 0)
                    reject.push('Recovery runway reserve unavailable');
                if (degraded || faultControl.mode !== 'normal' || !gearDown)
                    reject.push('Recovery configuration or control degraded');
                if (!wheels || wheels.nose || !both && !(this.manualHandover && single && this.recoverySingleSeconds + dt <= .30 + 1e-9))
                    reject.push('Recovery main-wheel support not verified');
                if (this.recoveryWheelLayout !== undefined && layout !== this.recoveryWheelLayout)
                    reject.push('Recovery wheel identity changed');
                if (t.routeReverseStowed !== 1 || !quiet(t.routeReverseLeft, .02) || !quiet(t.routeReverseRight, .02) || t.routeReverseDemand != null && t.routeReverseDemand !== 0)
                    reject.push('Recovery reversers not stowed');
                if (!quiet(t.speedbrakeRatio, .05) || !quiet(t.leftBrakeRatio, .025) || !quiet(t.rightBrakeRatio, .025))
                    reject.push('Recovery spoilers or wheel brakes active');
                if (Math.abs((0, trajectory_1.shortest)(arrival.course - p.heading)) >= 12 || Math.abs(p.roll) >= 8 || ias < reference - 16)
                    reject.push('Recovery alignment or energy outside envelope');
                if (this.manualHandover && t.routeActive === 1 && (t.routeReverseReady !== 1 || t.routeReverseState !== 0 || t.routeReverseAttempt !== this.reverseEpoch ||
                    !(0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true })))
                    reject.push('Recovery reverse feedback or attempt contradicted');
                if (this.manualHandover && (agl > 3 || p.pitch < 0 || p.pitch > 10 || p.climbMps < -4 || p.climbMps > 3))
                    reject.push('Recovery contact attitude, height or sink outside envelope');
                recoveryContact = reject.length === 0;
                if (!recoveryContact) {
                    observeLandingDecision('rejected-contact', ['In-runway contact during recovery; measured transition conditions not satisfied', ...reject, this.reason]);
                    throw Error('Unexpected ground contact during ' + (this.circuit ? 'go-around' : 'non-final flight') + '; recovery conditions unverified.');
                }
                this.recoveryAirWait = 0;
                this.recoveryGroundSeconds += dt;
                this.recoveryGroundSeen = true;
                this.recoveryClimbSeconds = 0;
                this.recoveryClimbPrevious = false;
                if (single)
                    this.recoverySingleSeconds += dt;
                this.recoveryWheelLayout ??= layout;
                observeLandingDecision('recovery-contact', [this.reason, ...(single ? ['Transient unilateral main contact during recovery'] : [])]);
            }
            else {
                if (!this.touchdown && nativeContact) {
                    const wheels = (0, gear_evidence_1.gearContact)(t);
                    if (!wheels || !wheels.left && !wheels.right || wheels.nose || arr.along > arrival.length * .45) {
                        observeLandingDecision('rejected-contact', ['Measured main-wheel or touchdown-window evidence invalid']);
                        throw Error('Measured simulator touchdown outside contact conditions.');
                    }
                }
                if (!this.touchdown) {
                    this.noseContactLatched = false;
                    this.noseStableSeconds = this.noseRecoverySeconds = 0;
                    this.noseRecovery = false;
                    this.nosePreviousVerified = false;
                    this.mainUnstableSeconds = this.mainStableSeconds = 0;
                    this.bothMainContactSeen = false;
                    this.previousBilateralMain = false;
                    this.contactPitch = clamp(p.pitch, 0, 8);
                    this.contactElapsed = 0;
                    this.contactCommand = this.inputs.pitch;
                    // Preserve the last shaped pitch target across the authority handoff;
                    // the existing bounded target and actuator slew handle the transition.
                    this.pitchDemand = { value: this.contactPitch, rate: 0 };
                    observeLandingDecision('touchdown', this.manualHandover && actualReserveM < 0 ? ['Measured stopping reserve exhausted at touchdown'] : []);
                }
                this.touchdown = true;
            }
        }
        if (this.touchdown && !p.ground) {
            if (nativeContact && this.noseContactLatched) {
                const wheels = (0, gear_evidence_1.gearContact)(t);
                // An independently observed brief all-wheel rebound is not a new landing attempt.
                // Never command reverse, wheel braking or lift dumping while airborne.
                if (!wheels || wheels.nose || wheels.left || wheels.right || this.bounceTime + dt > .30 + 1e-9 || agl > 4 || Math.abs(p.roll) > 8 || Math.abs(p.pitch) > 10 || arr.along < 0 || arr.along >= arrival.length || Math.abs(arr.lateral) > arrival.width * .45) {
                    observeLandingDecision('rejected-contact', ['Sustained or unsafe all-wheel unloading after nose contact']);
                    throw Error('Measured simulator settled wheel support lost.');
                }
                this.nosePreviousVerified = false;
                this.noseStableSeconds = 0;
                this.noseRecovery = true;
                this.mainStableSeconds = 0;
                observeLandingDecision('continue', ['Brief all-wheel unloading; inhibit ground deceleration devices']);
            }
            this.previousBilateralMain = false;
            this.mainStableSeconds = 0;
            // Keep an upper bound including any contact ambiguity. Separately
            // measure time bracketed by consecutive verified airborne readings.
            if (!this.reboundActive)
                this.reboundCount++;
            else if (landingContact?.status === 'verified')
                this.reboundDwell += dt;
            this.reboundActive = true;
            this.bounceTime += dt;
        }
        else {
            this.reboundActive = false;
            this.reboundDwell = 0;
            if (!nativeContact || !this.touchdown)
                this.bounceTime = this.reboundCount = 0;
        }
        if (this.recoveryGroundSeen && !p.ground) {
            // An unloaded wheel sample is not by itself an established climb.
            // Keep the original bounded ground-contact budget across a brief bounce.
            const observation = (0, gear_evidence_1.landingContactObservation)(t);
            const w = observation.wheels, key = w ? [w.layout.nose, w.layout.left, w.layout.right].join('/') : undefined;
            const rising = observation.status === 'verified' && !!w && !w.nose && !w.left && !w.right && key === this.recoveryWheelLayout && p.climbMps > .5 && agl >= 1.5;
            this.recoveryAirWait += dt;
            if (this.manualHandover && (this.recoveryAirWait > 4 || agl > 45) && this.recoveryClimbSeconds < .30 - 1e-9) {
                observeLandingDecision('rejected-contact', ['Continuous wheel release and positive recovery climb unavailable', this.reason]);
                throw Error('Recovery liftoff verification timed out.');
            }
            if (this.manualHandover && observation.status === 'contradictory') {
                observeLandingDecision('rejected-contact', ['Recovery airborne flag contradicts wheel observation', this.reason]);
                throw Error('Contradictory wheel observation during go-around recovery.');
            }
            if (rising && this.recoveryClimbPrevious)
                this.recoveryClimbSeconds += dt;
            else if (!rising)
                this.recoveryClimbSeconds = 0;
            // A repeated simulator instant cannot seed a positive climb interval.
            if (dt > 0 || !rising)
                this.recoveryClimbPrevious = rising;
            if (!this.manualHandover || this.recoveryClimbSeconds >= .30 - 1e-9) {
                observeLandingDecision('recovery-airborne', [this.reason]);
                this.recoveryGroundSeen = false;
                this.recoveryContactStart = undefined;
            }
            else
                observeLandingDecision('recovering', [this.reason, 'Awaiting continuous measured recovery climb']);
        }
        const departureRoll = !this.airborne;
        if (departureRoll &&
            (dep.along > departure.length - 120 || Math.abs(dep.lateral) > departure.width * 0.45))
            throw Error('Departure runway margin exhausted.');
        const separation = this.circuit ? 0 : route.advance(p, gs, dt);
        let s = route.distance, remaining = route.total - s;
        if (this.rolling && !this.touchdown && !this.circuit) {
            if (s - this.lastDistance > 20) {
                this.lastDistance = s;
                this.noProgress = 0;
            }
            else
                this.noProgress += dt;
            if (this.airborne && !this.final && separation > 700 && agl > 350 && remaining > 22000)
                this.rejoin += dt;
            else
                this.rejoin = 0;
            if (this.noProgress > 45 || separation > 5500 || this.rejoin > 110)
                throw Error('Route tracking lost.');
        }
        let target = route.sample(s);
        p.at = target.at;
        if (!degraded && t.engThrust0 != null && t.engThrust1 != null && t.engThrust0 > 0 && t.engThrust1 > 0) {
            const thrust = t.engThrust0 + t.engThrust1;
            this.availableThrust = Math.max(this.availableThrust, thrust);
            if (this.inputs.throttle > 0.4 && !this.touchdown && t.routeDirector !== 2 && t.routeDirector !== 1) {
                const relative = clamp(thrust / (mass * 3.3 * this.inputs.throttle), 0.55, 1.45);
                this.response += (dt / (6 + dt)) * (relative - this.response);
            }
        }
        const dist = -arr.along;
        if (this.touchdown && !p.ground && (this.bounceTime > .45 || agl > 4)) {
            const wheels = (0, gear_evidence_1.gearContact)(t);
            const unloaded = !!wheels && !wheels.nose && !wheels.left && !wheels.right;
            const heading = (0, trajectory_1.shortest)(arrival.course - p.heading);
            const available = arrival.length - arr.along;
            const canRecover = unloaded && (0, guidance_shaping_2.bounceRecoverable)(ias, reference, agl, p.climbMps, available, gs, p.roll, p.pitch, t.speedbrakeRatio ?? NaN, this.noseContactLatched, this.circuit, gearDown, heading, arr.lateral, arrival.width);
            if (canRecover) {
                this.touchdown = false;
                this.contactElapsed = this.bounceTime = this.stopped = 0;
                this.rolloutState = { decel: 0 };
                this.coordinatedState = (0, guidance_shaping_2.newRolloutState)();
                observeLandingDecision('go-around', ['Sustained bounce · conditional recovery']);
                this.retry('Sustained bounce · conditional recovery', p);
            }
            else {
                // A low, settling first rebound cannot qualify for the elevated
                // bounce go-around. Require positive evidence on every new frame.
                const reasons = [];
                if (!this.manualHandover || !this.adaptiveLanding || this.noseContactLatched || this.circuit ||
                    !this.bothMainContactSeen || this.contactElapsed < .12 || this.reboundCount !== 1 ||
                    this.bounceTime > 1.35 || this.reboundDwell < .20 || dt <= 0 || dt > .15)
                    reasons.push('Rebound history or time limit');
                const forces = (0, gear_evidence_1.wheelForceObservation)(t);
                if (!wheels || !unloaded || landingContact?.status !== 'verified' || !gearDown ||
                    ![wheels.layout.left, wheels.layout.right, wheels.layout.nose].every(i => forces[i] === 0))
                    reasons.push('Independent unloading unavailable');
                if (!(agl >= 0 && agl < 1.2 && p.climbMps >= -1.3 && p.climbMps <= .3 &&
                    t.mslVelocityMps != null && t.mslVelocityMps >= -1.3 && t.mslVelocityMps <= .10 &&
                    Math.abs(t.mslVelocityMps - p.climbMps) < .8 && t.normalLoadG != null && t.normalLoadG >= .8 && t.normalLoadG <= 1.15))
                    reasons.push('Low settling motion unverified');
                if (!(ias >= reference - 5 && ias <= reference + 25 && Math.abs(p.roll) <= 4 && p.pitch >= 1 && p.pitch <= 7 &&
                    Math.abs(t.pitchRateDegreesPerSecond) <= 2 && Math.abs(heading) <= 6 && Math.abs(arr.lateral) < arrival.width * .25 &&
                    arr.along >= 0 && available > Math.max(1200, gs * 12) && actualReserveM > 0))
                    reasons.push('Alignment, energy or stopping margin');
                if (degraded || faultControl.mode !== 'normal' || this.coordinatedState.reversePhase !== 'waiting' ||
                    t.routeActive !== 1 || ((t.routeChecks ?? 0) & 27) !== 11 || ((t.routeControlMatched ?? 0) & 304) !== 304 ||
                    t.routeReverseReady !== 1 || t.routeReverseAttempt !== this.reverseEpoch ||
                    t.routeReverseState !== 0 || t.routeReverseDemand !== 0 || t.routeReverseStowed !== 1 ||
                    !(0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true }) ||
                    ![t.throttleRatio, t.leftBrakeRatio, t.rightBrakeRatio, t.speedbrakeRatio].every(v => v != null && Math.abs(v) <= .025))
                    reasons.push('Control or deceleration device feedback');
                const detail = 'Airborne budget ' + this.bounceTime.toFixed(3) + ' s, confirmed ' + this.reboundDwell.toFixed(3) + ' s, AGL ' + agl.toFixed(2) + ' m';
                if (reasons.length) {
                    observeLandingDecision('rejected-contact', [detail, ...reasons]);
                    throw Error('Sustained bounce after touchdown: recovery conditions unverified. ' + detail + '. ' + reasons.join(', '));
                }
                observeLandingDecision('continue', ['Low rebound settling under observation', detail]);
            }
        }
        if (this.airborne && !this.touchdown && ias < reference * 0.72)
            throw Error('Airspeed outside the flight envelope.');
        if (this.airborne &&
            !this.final &&
            !this.circuit &&
            remaining < 20000 &&
            dist > 0 &&
            dist < (route.plan.navigation?.procedures?.finalCaptureM ?? 17000) &&
            (!route.plan.navigation?.procedures || remaining < (route.plan.navigation.procedures.finalCaptureM ?? 17000) + 500) &&
            Math.abs(arr.lateral) < Math.max(600, dist * 0.305) &&
            Math.abs((0, trajectory_1.shortest)(arrival.course - p.track)) < 42)
            this.final = true;
        if (!this.final && this.airborne && !this.circuit && remaining < 1000) {
            observeLandingDecision('go-around', ['No aligned final approach.']);
            this.retry('No aligned final approach.', p);
        }
        const checks = [];
        if (this.manualHandover && this.final && !this.touchdown && !degraded) {
            const context = (0, landing_planning_1.arrivalBudgetContext)(ias, t.trueAirspeedKnots, t.windSpeedKnots, t.windFromTrueDegrees, arrival.course);
            const ceiling = (0, guidance_shaping_2.speedEnvelope)(ias, t.machNumber, p.mslM, t.flapDeployRatio, Math.max(t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio), t.speedVfeKnots, t.speedVneKnots).ceiling;
            decisionState.budget = (0, landing_planning_1.assessLandingBudget)(performance, arrival.length, reference, context, aircraftHealth.performance.massSource === 'measured', ceiling, gearDown && t.flapDeployRatio >= .6);
        }
        const wind = t.windSpeedKnots, windFrom = t.windFromTrueDegrees;
        const observedHeadwind = wind != null && windFrom != null && Number.isFinite(wind + windFrom) ? wind * Math.cos((windFrom - arrival.course) * rad) : NaN;
        const loss = (0, guidance_shaping_2.disturbanceStep)(this.windGuard, dt, ias, observedHeadwind, reference, p.climbMps, this.final && !this.touchdown && agl < 300);
        const verticalLoss = (0, guidance_shaping_2.verticalDisturbanceStep)(this.verticalDisturbance, dt, p.climbMps, -gs * Math.tan(3 * rad), this.final && !this.touchdown && agl < 300 && agl > 25);
        // The projected path is intentionally allowed to meet the arrival
        // runway. Treat early contact projections separately from that flare.
        const projected = t.routeClearance;
        const protectedFinal = this.final && dist < Math.max(400, gs * 12 + 180);
        this.terrainTime =
            this.airborne && !this.touchdown && !protectedFinal && agl > 35 && projected != null && projected < 12
                ? this.terrainTime + dt
                : 0;
        if (this.terrainTime >= 0.4 && !this.final)
            throw Error('Projected terrain conflict. Check scenery before resuming.');
        // Enhanced near-ground feedback requires measured AoA, normal load and
        // direct actuator readback. Do not infer those from geometry or a simple
        // kinematic plant. Without them retain the validated nominal law.
        const enhanced = this.independentProfile && !degraded && !nativeActive &&
            t.angleOfAttackDegrees != null && Number.isFinite(t.angleOfAttackDegrees) && Math.abs(t.angleOfAttackDegrees) <= 15 &&
            t.normalLoadG != null && Number.isFinite(t.normalLoadG) && t.normalLoadG > 0 && t.normalLoadG < 2 &&
            t.simJoystickPitchRatio != null && Number.isFinite(t.simJoystickPitchRatio) && Math.abs(t.simJoystickPitchRatio) <= 1;
        const adaptive = enhanced ? (0, guidance_shaping_2.adaptiveFlareEntry)(p.climbMps, gs, agl) : null;
        const eligibleBeforeGuard = this.manualHandover && enhanced && this.final && !(this.circuit > 0 && this.circuit < 6) && !this.touchdown &&
            !p.ground && gearDown && t.flapDeployRatio >= .6 && faultControl.mode === 'normal' && !loss && !verticalLoss &&
            Math.abs(p.roll) < 8 && this.terrainTime === 0 && performance.surfaceObserved && !performance.degradedSurface &&
            !performance.short && !this.approachConstraint && arrival.length >= 2700 && aircraftHealth.performance.massSource === 'measured';
        const verticalSample = (0, terminal_motion_1.verifiedVertical)(this.verticalCheck, p.mslM, eligibleBeforeGuard ? t.localVy : null, p.climbMps, dt, t.mslVelocityMps);
        if (this.final && !this.touchdown) {
            const corridor = Math.max(arrival.width * 0.48, dist * 0.32);
            if (dist < 600) {
                if (!gearDown)
                    checks.push('Gear');
                if (t.flapDeployRatio < 0.6)
                    checks.push('Flaps');
                if (Math.abs(arr.lateral) > Math.max(18, dist * 0.09))
                    checks.push('Alignment');
                if (Math.abs(p.roll) > 14)
                    checks.push('Bank');
            }
            if (this.terrainTime >= 0.4)
                checks.push('Projected terrain conflict');
            if (loss)
                checks.push('Observed rapid wind / airspeed loss');
            if (verticalLoss)
                checks.push('Observed abnormal approach descent');
            // A single noisy acceleration sample can make the trend root disappear.
            // Only debounce this unverified signal. Hard forecast and reserve guards
            // below still act on their first observation.
            const arrested = this.manualHandover && this.adaptiveLanding && this.flare && dynamic?.trendSeconds === null && this.contactTrend.observed >= .35 && agl < 8;
            if (dt > 0)
                this.arrestSeconds = arrested ? this.arrestSeconds + dt : 0;
            closure = (0, landing_planning_1.observeClosure)(this.closure, {
                time: this.elapsed, dt, agl, msl: p.mslM, sdk: this.verticalCheck.source === 'sdk' ? verticalSample : null, load: t.normalLoadG, sink: p.climbMps, speed: gs,
                along: arr.along, length: arrival.length, plan: performance,
                eligible: this.manualHandover && this.adaptiveLanding && this.flare && this.flareElapsed <= 12 &&
                    !degraded && faultControl.mode === 'normal' && !this.approachConstraint && gearDown && t.flapDeployRatio >= .6 &&
                    landingContact?.status === 'verified' && !p.ground && aircraftHealth.performance.massSource === 'measured' &&
                    Math.abs(p.roll) < 5 && Math.abs(arr.lateral) < arrival.width * .25 && ias >= reference - 4 && ias <= reference + 10,
                missingTrend: arrested && forecast?.mode === 'unverified' && forecast.uncertain.length === 1 &&
                    forecast.uncertain[0] === 'trend' && dynamic?.seconds != null && dynamic.seconds <= 3
            });
            if (arr.along > 0 && this.flare) {
                if (actualReserveM < 0)
                    checks.push('Landing stopping reserve exhausted');
                else if (this.adaptiveLanding && (this.manualHandover ? forecast?.mode === 'outside' : window.status === 'outside-window' && window.seconds != null && window.seconds <= 8))
                    checks.push('Projected touchdown outside landing window');
                else if (arrested && !closure && this.arrestSeconds >= .3 - 1e-9 && this.flareElapsed > 8)
                    checks.push('Measured descent arrest; contact projection unverified');
                else if (this.adaptiveLanding ? (this.manualHandover ? (0, guidance_shaping_2.normalFlareTimeExceeded)(this.flareElapsed, watchdogWindow, agl, p.climbMps) : (0, guidance_shaping_2.flareTimeExceeded)(this.flareElapsed, window)) : this.flareElapsed > 12)
                    checks.push('Flare watchdog: imminent valid contact unverified');
            }
            if (this.flare && (ias < reference - 24 || ias > reference + 40 || p.climbMps < -10))
                checks.push('Flare energy / sink margin');
            const unsafe = !!checks.length;
            const hard = [...checks], moderate = [];
            if (dist > 350 && dist < 1800) {
                const verticalError = Math.abs(p.mslM - arrival.elevation - 15 - dist * .0524);
                if (ias < reference - 16 || ias > reference + 30) {
                    checks.push('Speed');
                    (ias < reference - 24 || ias > reference + 40 ? hard : moderate).push('Speed');
                }
                if (p.climbMps < -9) {
                    checks.push('Sink rate');
                    (p.climbMps < -10 ? hard : moderate).push('Sink rate');
                }
                if (verticalError > 80) {
                    checks.push('Vertical path');
                    (verticalError > 100 ? hard : moderate).push('Vertical path');
                }
            }
            if (this.manualHandover) {
                // The original near-ground guards remain authoritative. A nominal
                // touchdown-budget miss or missing observation cannot trigger this
                // early incompatibility check on its own.
                if (!this.flare && decisionState.budget?.status === 'infeasible') {
                    const reason = decisionState.budget.ceilingConflict ? 'Landing reference and configured speed ceiling incompatible' : 'Landing runway budget infeasible at modeled threshold';
                    moderate.push(reason);
                    checks.push(reason);
                }
                if (Math.abs(arr.lateral) > corridor || arr.along > arrival.length * .45)
                    hard.push('Final approach corridor');
                if (this.requested)
                    hard.push('Console request');
                // Treat severe configuration, terrain, wind-loss and flare checks
                // as hard guards. Moderate tracking deviations can correct themselves
                // only in the explicitly bounded, higher approach region.
                const guard = (0, approach_guard_1.assessApproach)(this.approachGuard, { hard, moderate, height: agl, distance: dist, flaring: this.flare, dt });
                if (this.flare || guard.mode !== 'stable') {
                    observeLandingDecision(guard.mode === 'go-around' ? 'go-around' : 'continue', guard.reasons, guard);
                }
                if (guard.mode === 'go-around')
                    this.retry(guard.reasons.join(', '), p, ias, reference);
            }
            else {
                if (this.flare)
                    observeLandingDecision('continue', checks);
                this.bleedSeconds = checks.length ? this.bleedSeconds + dt : 0;
                if (this.requested || Math.abs(arr.lateral) > corridor || arr.along > arrival.length * .45 || unsafe || this.bleedSeconds > 2) {
                    const reason = this.requested ? 'Console request' : checks.length ? checks.join(', ') : 'Final approach corridor';
                    observeLandingDecision('go-around', [reason]);
                    this.retry(reason, p);
                }
            }
        }
        // Each bounded simulated circuit uses runway-relative geometry. No position
        // reset or clock seek is performed. The aircraft must fly each leg.
        if (this.circuit) {
            if (this.circuit === 1 && (!this.missedFrom || !Number.isFinite(this.missedFrom.lat) || !Number.isFinite(this.missedFrom.lon)))
                throw Error('Missing or invalid simulator recovery origin.');
            // Circuit 6 retains the runway-relative final geometry, not the
            // active recovery timer. A completed circuit must not time out in rollout.
            if (this.circuit < 6) {
                this.circuitTime += dt;
                if (this.circuitTime > 1150 || Math.hypot(arr.along, arr.lateral) > 43000)
                    throw Error('Unable to rejoin final approach. Attempt ' + this.attemptCount + ', leg ' + this.circuit + ', elapsed ' + this.circuitTime.toFixed(1) + ' s. ' + this.reason);
            }
            if (this.circuit === 6 && this.final && !this.touchdown && !p.ground && dt > 0) {
                // Use runway station, since the original enroute cursor is frozen.
                if (this.reentryBest == null || arr.along > this.reentryBest + 20) {
                    this.reentryBest = arr.along;
                    this.reentryWait = 0;
                }
                else if ((this.reentryWait += dt) > 45) {
                    throw Error('Recovery final approach made no forward progress. Attempt ' + this.attemptCount + '. ' + this.reason);
                }
            }
            if (this.circuit === 1 && arr.along > 5500 && agl > 410 && !decisionState.recoveryInitiated && !this.recoveryGroundSeen) {
                // A missing reverse-capability observation is not permission to advance
                // the native epoch. Match the plugin's independent stow, airborne
                // wheel and attempt checks before requesting the next epoch.
                const native = t.routeActive === 1;
                const eligible = !this.manualHandover || (native ?
                    t.onGround === 0 && t.routeReverseReady === 1 && t.routeReverseAttempt === this.reverseEpoch && t.routeReverseState === 0 && t.routeReverseStowed === 1 && t.routeReverseDemand === 0 &&
                        (0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true }) && (0, gear_evidence_1.gearObservation)(t).raw.ground.every(v => v === 0) :
                    t.routeReverseReady !== 1 || t.routeReverseStowed === 1 && t.routeReverseDemand === 0 && (0, gear_evidence_1.gearObservation)(t).raw.ground.every(v => v === 0));
                if (eligible) {
                    if (dt > 0) {
                        if (this.manualHandover)
                            this.reverseEpoch++;
                        this.circuit++;
                        this.rearmWait = 0;
                    }
                }
                else if (native && (this.rearmWait += dt) > 4)
                    throw Error('Recovery reverse stow verification timed out. Attempt ' + this.attemptCount + '. ' + this.reason);
                else if (native && !this.latestLandingDecision)
                    observeLandingDecision('recovering', [this.reason, 'Awaiting verified native reverse stow and epoch before recovery rearm']);
            }
            else if (this.circuit === 2 && this.manualHandover && t.routeActive === 1 && t.routeReverseAttempt !== this.reverseEpoch) {
                if ((this.rearmWait += dt) > 4)
                    throw Error('Native recovery epoch acknowledgement timed out. Attempt ' + this.attemptCount + '. ' + this.reason);
            }
            else if (this.circuit === 2 && arr.lateral * this.side > 8000) {
                if (this.manualHandover && t.routeActive === 1) {
                    const distance = recoveryDistance(p, recoveryPath(arrival, this.side), 3);
                    const budget = (0, landing_planning_1.recoveryFuel)(this.retryFuelKg, this.retryFlowKgS, distance);
                    if (budget.status !== 'sufficient')
                        throw Error('Recovery circuit fuel ' + budget.status + ' at crosswind exit. Attempt ' + this.attemptCount + '. ' + this.reason);
                    if (this.repetitions >= 3)
                        throw Error('Repeated approach failure on ' + arrival.name + ' without a verified alternate. ' + this.reason);
                }
                this.circuit++;
            }
            else if (this.circuit === 3 && dist > 18600)
                this.circuit++;
            else if (this.circuit === 4 && arr.lateral * this.side < 2600)
                this.circuit++;
            else if (this.circuit === 5 &&
                Math.abs(arr.lateral) < 650 &&
                Math.abs((0, trajectory_1.shortest)(arrival.course - p.track)) < 25 &&
                dist > 11000) {
                this.circuit = 6;
                this.final = true;
                this.bleedSeconds = 0;
            }
            remaining = Math.max(0, dist + 350);
            s = Math.max(0, route.total - remaining);
            target = {
                ...route.sample(s),
                ...station(arrival, arr.along),
                track: arrival.course,
                ground: this.touchdown,
            };
            p.at = target.at;
        }
        const missed = this.circuit > 0 && this.circuit < 6;
        if (missed && this.circuit === 1 && !this.latestLandingDecision)
            observeLandingDecision('recovering', [this.reason]);
        if (this.touchdown && (arr.along > arrival.length || Math.abs(arr.lateral) > arrival.width * 0.5))
            throw Error('Rollout left runway limits.');
        const motionEligible = eligibleBeforeGuard && !missed;
        const vy = motionEligible ? verticalSample : null;
        const pitchRoom = room ?? closure?.motionRoomSec ?? null;
        const entry = adaptive && vy != null && !this.flare && ias >= reference + 1
            ? (0, terminal_motion_1.entryWindow)({ distance: dist, gs, vy, vertical: arrival.elevation + 15.24 + dist * Math.tan(3 * rad) - p.mslM, nominal: adaptive.height }) : undefined;
        const flareEntry = entry && room != null && room > 6 ? entry.height : adaptive?.height ?? (0, guidance_shaping_2.flareEntryHeight)(p.climbMps, agl);
        if (this.final && !this.touchdown && !this.flare && flareEntry !== null && agl < flareEntry && dist < (adaptive?.lookAhead ?? 350)) {
            // A native independent attempt must not silently select the SDK-free
            // fallback when the measured flare observations are missing.
            if (t.routeActive === 1 && this.independentProfile && !degraded && !nativeActive && !enhanced)
                throw Error('Measured simulator flare entry feedback unavailable.');
            if (nativeContact && landingContact?.status !== 'verified')
                throw Error('Independent simulator flare entry wheel evidence unavailable.');
            this.adaptiveLanding = enhanced;
            this.flare = true;
            this.flareResponse = (0, guidance_shaping_2.newFlareResponse)();
            this.flareHeight = Math.max(agl, 1);
            this.flareThrust = this.inputs.throttle;
            this.flareElapsed = 0;
            this.flareEntrySink = clamp(this.adaptiveLanding ? p.climbMps : this.verticalDemand.value, -7, -1.2);
            this.flareReference = this.adaptiveLanding ? (0, guidance_shaping_2.flareAttemptReference)(reference) : undefined;
        }
        if (this.flare && !this.touchdown) {
            this.flareElapsed += dt;
            if (!this.latestLandingDecision)
                observeLandingDecision('continue', []);
        }
        if (this.touchdown && p.ground) {
            const wheels = (0, gear_evidence_1.gearContact)(t);
            if (nativeContact) {
                const both = !!wheels?.left && !!wheels?.right;
                // Nose-wheel unloading alone is not loss of runway support.
                // Retain independently verified bilateral mains, runway and ownership guards.
                if (!both)
                    this.mainStableSeconds = 0;
                if (this.noseContactLatched && !both) {
                    this.mainStableSeconds = 0;
                    this.mainUnstableSeconds += dt;
                    if (!wheels || (!wheels.left && !wheels.right) || this.mainUnstableSeconds > .30 + 1e-9) {
                        observeLandingDecision('rejected-contact', ['Sustained or complete loss of main-wheel support']);
                        throw Error('Measured simulator settled wheel support lost.');
                    }
                    observeLandingDecision('continue', ['Transient unilateral main unloading; inhibit reverse, spoilers and wheel braking']);
                }
                else if (both && dt > 0) {
                    if (this.previousBilateralMain)
                        this.mainStableSeconds += dt;
                    if (this.mainStableSeconds >= .3)
                        this.mainUnstableSeconds = 0;
                }
                const noseVerified = !!wheels?.nose && both;
                if (this.noseContactLatched && !noseVerified) {
                    this.noseStableSeconds = 0;
                    this.noseRecovery = true;
                    this.noseRecoverySeconds += dt;
                    if (both)
                        observeLandingDecision('continue', ['Nose-wheel unloading with verified bilateral main support']);
                }
                else if (noseVerified) {
                    if (this.nosePreviousVerified)
                        this.noseStableSeconds += dt;
                    if (this.noseStableSeconds >= .4) {
                        this.noseRecovery = false;
                        this.noseRecoverySeconds = 0;
                    }
                }
                else
                    this.noseStableSeconds = 0;
                if (dt > 0 || !noseVerified)
                    this.nosePreviousVerified = noseVerified;
                if (this.noseRecovery && this.noseRecoverySeconds >= 1)
                    observeLandingDecision('continue', ['Sustained nose-wheel unloading; controlled runway deceleration']);
                if (wheels?.nose && !this.noseContactLatched && (!this.bothMainContactSeen || !this.previousBilateralMain || !both)) {
                    observeLandingDecision('rejected-contact', ['Nose contact without preceding verified bilateral main support']);
                    throw Error('Measured simulator nose contact outside contact conditions.');
                }
                if (both && dt > 0) {
                    if (this.previousBilateralMain)
                        this.contactElapsed += dt;
                    this.bothMainContactSeen = true;
                }
                // Count only intervals bracketed by verified bilateral support, not
                // the interval ending at first contact or recontact after a bounce.
                if (dt > 0)
                    this.previousBilateralMain = both;
                else if (!both)
                    this.previousBilateralMain = false;
                if (wheels?.nose && both && dt > 0)
                    this.noseContactLatched = true;
            }
            else {
                this.contactElapsed += dt;
                if (wheels?.nose && (wheels.left || wheels.right))
                    this.noseContactLatched = true;
            }
        }
        const sid = route.plan.navigation?.procedures?.departure;
        const gateIndex = sid?.findIndex(f => !!f.climbGate) ?? -1;
        const gate = sid?.[gateIndex]?.climbGate;
        const followGate = gate !== undefined && !this.redirected && this.airborne && !this.circuit && !this.final && !this.touchdown;
        const hold = followGate && !this.climbGatePassed ? (0, published_profile_1.climbCommand)(gate, departure, dep.along, p.mslM, p.heading, t.magneticHeadingDegrees) : null;
        if (followGate && !hold)
            this.climbGatePassed = true;
        const initial = !this.redirected && this.airborne && !this.final && s < 6000 && agl < 460;
        const look = clamp(gs * (this.final ? 6 : 12), 300, 4000);
        const ahead = route.sample(s + look), behind = route.sample(s - look * 0.45);
        const pathCourse = delta(behind, ahead).course;
        let lateral = offset(target, p, pathCourse).lateral;
        let course = delta(p, ahead).course;
        if (this.rejoin > 0)
            course = delta(p, route.sample(s + Math.max(look, separation * 1.4))).course;
        let aimAltitude = target.mslM;
        if (this.airborne && !this.final && !this.circuit && s > look && remaining > look) {
            const radius = Math.min(look * .45, 600);
            aimAltitude = .5 * target.mslM + .25 * (route.sample(s - radius).mslM + route.sample(s + radius).mslM);
        }
        let slope = (ahead.mslM - behind.mslM) / Math.max(100, Math.min(look, remaining) + Math.min(s, look * 0.45));
        if (departureRoll || (initial && agl < 90)) {
            course = departure.course;
            lateral = dep.lateral;
            aimAltitude = departure.elevation + Math.max(0, dep.along - 1300) * 0.09;
        }
        if (hold) {
            course = hold.course;
            lateral = dep.lateral;
        }
        else if (followGate && s < gate.nominalDistanceM + look && sid?.[gateIndex + 1]) {
            course = delta(p, sid[gateIndex + 1]).course;
        }
        if (this.final) {
            lateral = arr.lateral;
            course = arrival.course - clamp(Math.atan2(lateral, Math.max(180, gs * 12)) / rad, -21, 21);
            slope = -Math.tan(3 * rad);
            aimAltitude = arrival.elevation + Math.max(2.5, 15.24 - dist * slope);
        }
        if (missed) {
            const points = recoveryPath(arrival, this.side);
            const fix = (i) => points[i];
            const aim = fix(this.circuit - 1);
            const from = this.circuit === 1 ? this.missedFrom : fix(this.circuit - 2);
            const axis = delta(from, aim), projection = offset(from, p, axis.course);
            course = delta(p, aim).course;
            lateral = projection.lateral;
            aimAltitude = arrival.elevation + 985;
            slope = 0;
            // Measure against the active leg, never the distant turn waypoint.
            target = {
                ...target,
                ...station({ ...arrival, ...from, course: axis.course }, clamp(projection.along, 0, axis.distance)),
                mslM: aimAltitude,
                track: axis.course,
                ground: false,
            };
            if (this.circuit === 1 && arr.along >= 8500)
                course = arrival.course;
            remaining = recoveryDistance(p, points, this.circuit);
        }
        else if (this.circuit)
            target.mslM = aimAltitude;
        if (recoveryContact) {
            course = arrival.course;
            lateral = arr.lateral;
        }
        // Simulation heuristic only. Drift down instead of chasing a cruise
        // reference that may no longer be sustainable on one engine.
        if (degraded && !this.final && !missed && !initial && !this.touchdown) {
            const ceiling = Math.max(arrival.elevation + 1000, 6000);
            aimAltitude = Math.min(aimAltitude, ceiling);
            if (target.mslM > ceiling)
                slope = Math.min(0, slope);
        }
        const vertical = aimAltitude - p.mslM;
        const precision = this.manualHandover && enhanced && this.final && !missed && !this.flare && !this.touchdown &&
            gearDown && t.flapDeployRatio >= .6 && faultControl.mode === 'normal' && !loss && !verticalLoss &&
            Math.abs(p.roll) < 8 && Math.abs(arr.lateral) < Math.max(12, dist * .04) && this.terrainTime === 0
            ? (0, landing_precision_1.precisionApproach)({ length: arrival.length, distance: dist, gs, agl, vertical, sink: p.climbMps, ias, reference }) : undefined;
        const trim = !motionEligible ? undefined : vy == null ? { course: (0, terminal_motion_1.trackTrim)(this.finalTrim, dt, arr.lateral, dist, this.flare), descent: 0 } : (0, terminal_motion_1.finalTrim)(this.finalTrim, { dt, lateral: arr.lateral, distance: dist, vertical,
            gs, vy, speedMargin: ias - reference, flare: this.flare, entry });
        if (trim) {
            course += trim.course;
            if (precision) {
                precision.correctionMps = Math.min(.95, precision.correctionMps + trim.descent);
            }
        }
        const approach = !missed && (this.final || remaining < 33000);
        // Estimate the IAS demanded by the recorded ground speed using the current
        // wind and simulator TAS/IAS ratio. Never copy archived throttle or N1.
        const headwind = t.windSpeedKnots != null && Number.isFinite(t.windSpeedKnots) && t.windSpeedKnots >= 0 && t.windFromTrueDegrees != null && Number.isFinite(t.windFromTrueDegrees) ? t.windSpeedKnots * Math.cos((t.windFromTrueDegrees - course) * rad) : 0;
        const ratio = t.trueAirspeedKnots && t.trueAirspeedKnots > 70 ? clamp(ias / t.trueAirspeedKnots, 0.35, 1.15) : 1;
        const desired = (ahead.speedMps * kt + headwind) * ratio;
        let targetKt = this.independentProfile ? (0, guidance_shaping_2.independentSpeedTarget)(p.mslM, mass) : clamp(desired, 205, p.mslM < 3050 ? 250 : 315);
        if ((t.machNumber ?? 0) > 0.01)
            targetKt = Math.min(targetKt, (ias * 0.79) / t.machNumber);
        const budgetContext = this.manualHandover && !degraded && approach && !this.touchdown ? (0, landing_planning_1.arrivalBudgetContext)(ias, t.trueAirspeedKnots, t.windSpeedKnots, t.windFromTrueDegrees, arrival.course) : null;
        const planningDistance = this.final ? Math.max(0, dist) : remaining;
        if (this.manualHandover && this.final && !missed && !this.touchdown && performance.short)
            this.approachConstraint = true;
        const schedulePlan = this.manualHandover ? (0, landing_planning_1.terminalSchedule)((0, landing_planning_1.retrySchedule)((0, landing_planning_1.retainApproachConstraint)(performance, this.approachConstraint), arrival.length, this.retryStation), arrival.length, reference, budgetContext) : performance;
        // Give a repeated tracking/configuration problem more settling distance.
        // Retain the reference and all independent wind / stopping constraints.
        const earlySetup = this.manualHandover && this.repeatedFailure && this.recoveryAdaptation?.categories.some(x => ['alignment', 'configuration', 'high-speed', 'vertical', 'runway'].includes(x));
        const approachSchedule = (0, landing_planning_1.approachAdaptation)(schedulePlan, reference, Math.max(0, planningDistance - (earlySetup ? 2500 : 0)), budgetContext?.headwind ?? (Number.isFinite(observedHeadwind) ? observedHeadwind : headwind), budgetContext?.ratio);
        if (earlySetup)
            approachSchedule.gearDistanceM += 2500;
        if (approach)
            targetKt = this.manualHandover && !degraded ? approachSchedule.targetKt : clamp(reference + 5 + (remaining - 6000) * 0.0035, reference + 5, 220);
        if (departureRoll || initial)
            targetKt = rotation + 18 + clamp((agl - 120) / 4, 0, 48);
        if (missed)
            targetKt = this.circuit === 1 ? reference + 30 : 205;
        if (this.manualHandover && !degraded && approach && !this.touchdown) {
            const windWeight = this.final ? 1 : clamp((18000 - planningDistance) / 9000, 0, 1);
            if (precision && budgetContext && performance.surfaceObserved)
                targetKt -= Math.min(precision.trimKt, Math.max(0, targetKt - reference - 2));
            targetKt += windWeight * approachSchedule.windAddition;
        }
        else if (this.final)
            targetKt += clamp((headwind - 10) * .35, 0, 10);
        if (degraded && !approach && !initial && !missed && !departureRoll)
            targetKt = clamp(targetKt, reference + 35, 230);
        if (route.plan.navigation?.procedures && !this.touchdown && !missed && !initial && !departureRoll) {
            const publishedCap = (0, published_profile_1.publishedSpeedLimit)(route.publishedSpeedStations, s);
            targetKt = Math.min(targetKt, Math.max(reference + 5, publishedCap));
        }
        if (this.touchdown)
            targetKt = 0;
        const envelope = (0, guidance_shaping_2.speedEnvelope)(ias, t.machNumber, p.mslM, t.flapDeployRatio, Math.max(t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio), t.speedVfeKnots, t.speedVneKnots);
        targetKt = (0, guidance_shaping_2.limitSpeedTarget)(this.speedDemand, targetKt, dt, envelope.ceiling, departureRoll || this.touchdown || missed);
        const energy = (0, guidance_shaping_2.energyGuard)(ias, targetKt, reference, this.final);
        const speedError = targetKt - ias;
        const a = (ias - (this.lastSpeed ?? ias)) / Math.max(0.02, dt);
        if (dt > 0) {
            this.lastSpeed = ias;
            this.acceleration += (dt / (1.8 + dt)) * (clamp(a, -12, 12) - this.acceleration);
        }
        const courseError = clamp((0, trajectory_1.shortest)(course - (hold?.headingHold ? p.heading : p.track)), -85, 85);
        const bankLimit = (this.final ? clamp(agl * 0.16, 3, 20) : initial || (missed && agl < 150) ? 15 : degraded ? 17 : 27) * faultControl.bankScale;
        // Lead the turn by the measured bank while the wings level. This
        // damps overshoot when a curved approach joins a short final.
        const turnLead = this.final ? Math.atan2(2 * 9.81 * Math.tan(p.roll * rad), Math.max(50, gs)) / rad : 0;
        let bank = departureRoll || this.touchdown || recoveryContact
            ? 0
            : clamp(Math.atan2(2 * gs * gs * Math.sin((courseError - turnLead) * rad), 9.81 * look) / rad, -bankLimit, bankLimit);
        if (this.flare && !this.touchdown && t.windSpeedKnots != null && t.windFromTrueDegrees != null)
            bank = clamp(bank + (0, guidance_shaping_2.crosswindBlend)(t.windSpeedKnots, t.windFromTrueDegrees, arrival.course, (0, guidance_shaping_2.flareBlend)(agl, this.flareHeight)), -bankLimit, bankLimit);
        if (departureRoll || this.touchdown || recoveryContact)
            this.bankDemand = { value: 0, rate: 0 };
        else {
            (0, guidance_shaping_2.smoothTarget)(this.bankDemand, bank, dt, this.final ? 7 : 12, 24, .5);
            bank = (0, guidance_shaping_2.boundTarget)(this.bankDemand, -bankLimit, bankLimit);
        }
        const gains = (0, guidance_shaping_2.controlGains)(ias, mass, clamp(t.flapDeployRatio ?? 0, 0, 1));
        const trial = this.gainTrial?.step(t, {
            allowed: faultControl.mode === 'normal' && !this.managed && this.airborne && !this.touchdown && !this.final && !approach && !initial && !missed && !degraded && !aircraftHealth.flags.length && aircraftHealth.performance.massSource === 'measured' && (!airData.armed || airData.state === 'consistent') && agl >= 1500,
            hazard: faultControl.mode !== 'normal' || energy.low > 0 || envelope.high > 0 || !!aircraftHealth.flags.length || degraded || Math.abs(p.roll) > 30 || Math.abs(p.pitch) > 18,
            massKg: mass, pitchError: this.pitchDemand.value - p.pitch, bankError: bank - p.roll, iasError: speedError
        }, dt) ?? { pitchP: 1, pitchD: 1, rollP: 1, rollD: 1 };
        const roll = clamp(faultControl.rollGain * (.033 * gains.p * trial.rollP * (bank - p.roll) - .042 * gains.d * trial.rollD * t.rollRateDegreesPerSecond), -.78, .78);
        let vs = missed
            ? clamp(vertical / 20, -8, 14)
            : clamp(slope * gs + vertical / (this.final ? 9 : 26) - (precision?.correctionMps ?? 0), -17, 18);
        if (this.airborne && !this.touchdown && !this.flare && !initial && !missed)
            vs = (0, guidance_shaping_2.energyAllocation)(energy.low, envelope.high, vs, 0, !this.final).vertical;
        if (departureRoll || this.touchdown || missed || this.flare)
            this.verticalDemand = { value: vs, rate: 0 };
        else
            vs = (0, guidance_shaping_2.smoothTarget)(this.verticalDemand, vs, dt, this.final ? 4 : 5, 10, .35);
        if (this.airborne && !this.touchdown && !this.flare && !initial && !missed) {
            const protectedVs = (0, guidance_shaping_2.energyAllocation)(energy.low, envelope.high, vs, 0, !this.final).vertical;
            if (protectedVs < vs)
                vs = (0, guidance_shaping_2.boundTarget)(this.verticalDemand, -17, protectedVs);
            else if (protectedVs > vs)
                vs = (0, guidance_shaping_2.boundTarget)(this.verticalDemand, protectedVs, 18);
        }
        if (degraded && !this.touchdown && !this.flare) {
            const cap = glide ? clamp(-gs / 16 + (ias - targetKt) * .16, -14, -1) : clamp(3 + (ias - targetKt) * .22, -6, 5);
            vs = Math.min(vs, cap);
            if (this.verticalDemand.value > cap)
                (0, guidance_shaping_2.boundTarget)(this.verticalDemand, -17, cap);
        }
        if (!departureRoll && !this.touchdown && !this.flare && faultControl.climbScale < 1) {
            vs = Math.min(vs, 18 * faultControl.climbScale);
            if (this.verticalDemand.value > vs)
                (0, guidance_shaping_2.boundTarget)(this.verticalDemand, -17, vs);
        }
        const managed = !faultControl.releaseAP && !degraded && !aircraftHealth.flags.length && !(airData.armed && airData.state !== 'consistent') && this.managed && (t.routeDirector === 1 || t.routeDirector === 2);
        const pitchBase = Math.atan2(vs, Math.max(gs, 55)) / rad + clamp(t.angleOfAttackDegrees ?? 3, 0, 7);
        let pitch = clamp(pitchBase + (vs - p.climbMps) * 0.38, -6, 15);
        if (initial) {
            const blend = clamp(Math.max((agl - 180) / 280, (s - 4200) / 1800), 0, 1);
            pitch = blend * pitch + (1 - blend) * clamp(12 + (ias - targetKt) * 0.16, 4, 16);
        }
        if (this.airborne && ias < targetKt - 12 && !this.final)
            pitch = Math.min(pitch, clamp(9 + (ias - targetKt) * 0.2, 0, 9));
        if (missed && this.circuit === 1 && agl < 350)
            pitch = clamp(10 + (ias - reference - 10) * 0.1, 6, 14);
        if (departureRoll)
            pitch = ias >= rotation ? 10 : 0;
        let stationAdjustmentMps = 0;
        let flareFeedback;
        if (this.flare && !this.touchdown) {
            // Shape the sink target once; do not attenuate the corrective pitch a second time.
            // Capture once, and remove the constrained profile on lost energy.
            // A fluctuating wind sample cannot repeatedly switch the sink target.
            if (this.manualHandover && this.adaptiveLanding && dt > 0) {
                this.flareConstrained ??= schedulePlan.short && performance.surfaceObserved && aircraftHealth.performance.massSource === 'measured' &&
                    approachSchedule.budgetFeasible === false && ias >= reference;
                if (ias < reference - 2 || p.climbMps < -1.83 && agl < 4)
                    this.flareConstrained = false;
            }
            const nominalSink = !this.adaptiveLanding ? (0, guidance_shaping_2.flareSinkTarget)(agl, this.flareHeight, this.flareEntrySink, p.climbMps)
                : this.manualHandover ? (0, landing_planning_1.normalFlareSink)(agl, this.flareHeight, this.flareEntrySink, this.flareConstrained)
                    : (0, guidance_shaping_2.adaptiveFlareSink)(agl, this.flareHeight, this.flareEntrySink);
            const scheduledSink = this.manualHandover && this.adaptiveLanding ? (0, landing_planning_1.plannedFlareSink)(nominalSink, this.flareEntrySink, agl, this.flareHeight, approachSchedule.flareSinkBlend) : nominalSink;
            const sink = this.manualHandover && this.adaptiveLanding && !schedulePlan.short && performance.surfaceObserved && !performance.degradedSurface && room != null && room > 6 && dynamic?.stationM != null && dynamic.trendStationM != null && t.normalLoadG != null
                ? (0, landing_precision_1.stationFlareSink)(scheduledSink, { room, speedMargin: ias - (this.flareReference ?? reference), length: arrival.length, along: arr.along, gs, height: agl, start: this.flareHeight, down: -p.climbMps,
                    rate: t.pitchRateDegreesPerSecond, accel: dynamic.accel, load: t.normalLoadG, constant: dynamic.stationM, trend: dynamic.trendStationM }) : scheduledSink;
            stationAdjustmentMps = scheduledSink - sink;
            vs = sink; // Keep the controller state and reported target identical.
            this.verticalDemand = { value: sink, rate: 0 };
            const gamma = Math.atan2(p.climbMps, Math.max(50, gs)) / rad;
            const aoa = clamp(t.angleOfAttackDegrees ?? p.pitch - gamma, 1, 8);
            const flarePitch = clamp(aoa + Math.atan2(sink, Math.max(50, gs)) / rad + 1.4 * (sink - p.climbMps), .5, 8);
            if (this.adaptiveLanding) {
                // A measured-feedback attempt must not silently switch to the legacy
                // memoryless law on a missing load observation. Reject this simulator
                // update explicitly; no new actuator command is produced by it.
                if (t.normalLoadG == null || !Number.isFinite(t.normalLoadG))
                    throw Error('Measured simulator flare load feedback unavailable.');
                const attemptReference = (0, guidance_shaping_2.flareAttemptReference)(reference, this.flareReference);
                this.flareReference = attemptReference;
                flareFeedback = (0, guidance_shaping_2.measuredFlare)(this.flareResponse, { dt, height: agl, start: this.flareHeight, sink: p.climbMps, target: sink, pitch: p.pitch, rate: t.pitchRateDegreesPerSecond, g: t.normalLoadG, ias, reference: attemptReference, power: this.flareThrust, command: this.inputs.pitch, tasKt: t.trueAirspeedKnots, normalLanding: this.manualHandover ? true : undefined,
                    // Keep the first fallback frame continuous even when the terrain
                    // channel has not yet corroborated the SDK descent. This controls
                    // pitch only and grants no extra time to the approach guard.
                    closingWithoutTrend: this.verticalCheck.source === 'sdk' && agl <= 1.8 && arr.along > 0 &&
                        dynamic?.trendObserved && dynamic.trendSeconds === null && forecast?.mode === 'unverified' &&
                        dynamic.seconds != null && dynamic.seconds <= 3 && dynamic.reserveM != null && dynamic.reserveM > 300,
                    motion: vy != null && !schedulePlan.short ? { vy, along: arr.along, gs, aimM: (0, landing_precision_1.precisionZone)(arrival.length).aimM } : undefined,
                    runwayRoomSec: room, motionRoomSec: pitchRoom, precisionAllowance: allowance, previousRequest: this.manualHandover ? { pitch: this.inputs.pitch, power: this.inputs.throttle } : undefined,
                    thrustN: t.engineRunningLeft === 1 && t.engineRunningRight === 1 && t.engThrust0 != null && t.engThrust1 != null && Number.isFinite(t.engThrust0) && Number.isFinite(t.engThrust1) && t.engThrust0 >= 0 && t.engThrust1 >= 0 ? t.engThrust0 + t.engThrust1 : null });
            }
            pitch = flareFeedback?.pitch ?? (this.adaptiveLanding ? (0, guidance_shaping_2.adaptiveFlarePitch)(sink, p.climbMps, gs, aoa) : flarePitch);
        }
        if (this.touchdown)
            pitch = !p.ground ? this.contactPitch : this.adaptiveLanding ? (this.manualHandover ? guidance_shaping_2.normalDerotationTarget : guidance_shaping_2.derotationTarget)(this.contactPitch, this.contactElapsed, this.noseContactLatched) : this.noseContactLatched ? 0 : this.contactPitch * (1 - (0, guidance_shaping_2.flareBlend)(Math.max(0, 4 - this.contactElapsed), 4));
        // Do not retain the airborne pitch target after observed nose contact.
        if (this.touchdown && p.ground && nativeContact && this.noseContactLatched) {
            const cap = Math.max(0, p.pitch) + .35;
            if (this.pitchDemand.value > cap) {
                this.pitchDemand.value = cap;
                this.pitchDemand.rate = Math.min(0, this.pitchDemand.rate);
            }
            if (this.noseRecovery)
                pitch = 0;
        }
        if (degraded && !departureRoll && !this.touchdown && !this.flare)
            pitch = Math.min(pitch, glide ? pitchBase : clamp(7 + (ias - targetKt) * .18, -4, 11));
        if (departureRoll && ias < rotation)
            this.pitchDemand = { value: 0, rate: 0 };
        else if (flareFeedback) {
            // The measured law already slews its own target and uses it for the
            // actuator request. Report that exact target instead of filtering a
            // second copy which never participates in the actual pitch feedback.
            this.pitchDemand = { value: flareFeedback.pitch, rate: 0 };
            pitch = flareFeedback.pitch;
        }
        else
            pitch = (0, guidance_shaping_2.smoothTarget)(this.pitchDemand, pitch, dt, this.touchdown ? (this.adaptiveLanding ? 1.6 : 2.5) : this.flare ? 5 : 7, 20, .25);
        const controllerState = !motionEligible ? 'constrained' :
            this.flareResponse.motion?.active ? 'active' :
                !flareFeedback || agl > this.flareHeight - .35 * Math.max(0, -(this.flareResponse.entrySink ?? p.climbMps)) ? 'acquiring' :
                    vy == null ? 'unverified' : pitchRoom == null || pitchRoom <= 3 ? 'reserve' : 'envelope';
        this.fallbackSeconds = flareFeedback && controllerState === 'unverified' ? this.fallbackSeconds + dt : 0;
        const pitchError = pitch - p.pitch;
        if (!faultControl.freezeIntegrators && !managed && this.airborne && !this.touchdown && !this.flare && envelope.high === 0 && energy.low === 0)
            this.pitchBias = (0, guidance_shaping_1.boundedBias)(this.pitchBias, pitchError, dt, .007, .38, this.inputs.pitch, -.70, .70);
        if (!faultControl.freezeIntegrators && !managed && this.airborne && !initial && !this.flare && !this.touchdown && envelope.high === 0 && energy.low === 0)
            this.speedBias = (0, guidance_shaping_1.boundedBias)(this.speedBias, clamp(speedError, -12, 12), dt, .0012, .28, this.inputs.throttle, .025, .975);
        const power = clamp(0.52 +
            (vs * 0.025 + speedError * 0.022) / Math.sqrt(this.response) -
            0.065 * this.acceleration +
            this.speedBias, 0.01, 1);
        let throttle = !this.rolling || this.touchdown ? 0 : this.flare ? (this.adaptiveLanding ? (flareFeedback?.power ?? (0, guidance_shaping_2.adaptiveFlarePower)(this.flareThrust, this.flareElapsed, vs, p.climbMps, ias, reference)) : (0, guidance_shaping_2.flarePower)(this.flareThrust, this.flareElapsed, vs, p.climbMps, ias, reference)) : departureRoll || initial || (missed && agl < 300) ? clamp(.96 / Math.sqrt(this.response), .88, 1) : (0, guidance_shaping_2.energyAllocation)(energy.low, envelope.high, vs, power, !this.final).throttle;
        if (glide)
            throttle = 0;
        else if (degraded && !this.flare && !this.touchdown)
            throttle = clamp(throttle * 1.65, 0, 1);
        const yawReference = Math.sin(p.roll * rad) * 9.81 / Math.max(50, (t.trueAirspeedKnots ?? gs * kt) / kt) / rad;
        const yawDamping = clamp(-.018 * (t.yawRateDegreesPerSecond - yawReference), -.05, .05);
        let rudder = departureRoll || this.touchdown || recoveryContact
            ? clamp(0.045 * (0, trajectory_1.shortest)((this.touchdown || recoveryContact ? arrival : departure).course - p.heading) -
                0.025 * lateral -
                0.036 * t.yawRateDegreesPerSecond, -0.72, 0.72)
            : this.flare
                ? clamp((0, guidance_shaping_2.flareBlend)(agl, this.flareHeight) * .04 * (0, trajectory_1.shortest)(arrival.course - p.heading) - .025 * t.yawRateDegreesPerSecond, -.5, .5)
                : clamp(-0.04 * (t.sideslipDegrees ?? 0) + yawDamping, -0.15, 0.15);
        if (direction && !this.touchdown) {
            const slip = clamp(t.sideslipDegrees ?? 0, -15, 15);
            const damping = clamp(yawReference - t.yawRateDegreesPerSecond, -8, 8);
            const thrust = t.engThrust0 != null && t.engThrust1 != null && Math.abs(t.engThrust1 - t.engThrust0) > 1000 ? (t.engThrust1 - t.engThrust0) / 100000 : direction * this.inputs.throttle;
            const bias = clamp(thrust * .18 * (180 / Math.max(110, ias)) ** 2, -.35, .35);
            this.asymmetricTrim = clamp(this.asymmetricTrim + dt * (.009 * damping - .004 * slip), -.18, .18);
            rudder = clamp(rudder + bias + this.asymmetricTrim + .02 * damping, -.65, .65);
        }
        const gear = departureRoll ||
            (missed && (agl < 45 || (p.climbMps < 0.5 && this.circuit === 1))) ||
            (initial && agl < 40) ||
            (approach && remaining < (this.manualHandover ? approachSchedule.gearDistanceM : 15000) && ias < 245) ||
            this.touchdown;
        const flap = departureRoll || (initial && ias < 190) || (missed && ias < 190)
            ? 3
            : approach
                ? ias > 235
                    ? 0
                    : ias > 210
                        ? 1
                        : ias > 185
                            ? 3
                            : ias > 165
                                ? 5
                                : 7
                : 0;
        const previousFlap = this.flapDetent;
        if (flap !== this.lastFlapDemand) {
            this.flapDwell = 0;
            this.lastFlapDemand = flap;
        }
        else
            this.flapDwell += dt;
        if (!this.touchdown && (departureRoll || missed || !approach || this.flapDwell >= .7 || flap < this.flapDetent))
            this.flapDetent = departureRoll ? flap : missed ? (0, guidance_shaping_2.goAroundFlap)(this.flapDetent, flap, t.flapDeployRatio, p.climbMps, agl, ias) : (0, guidance_shaping_2.scheduledFlap)(this.flapDetent, flap, ias, approach, missed);
        if (recoveryContact)
            this.flapDetent = previousFlap;
        if (!departureRoll && !this.touchdown)
            this.flapDetent = (0, guidance_shaping_2.flapExtensionAllowed)(previousFlap, this.flapDetent, t.flapDeployRatio, ias, envelope.flapLimit);
        if (departureRoll || missed || this.touchdown)
            this.gearLatched = gear;
        else if (approach)
            this.gearLatched = this.gearLatched || gear;
        else
            this.gearLatched = gear;
        const input = this.inputs;
        const slew = (old, next, rate) => clamp(next, old - rate * dt, old + rate * dt);
        input.roll = slew(input.roll, roll, this.final ? .85 : 1.2);
        const mainsOnly = this.manualHandover && this.adaptiveLanding && this.touchdown && p.ground &&
            this.previousBilateralMain && !this.noseContactLatched && !this.noseRecovery && !degraded &&
            faultControl.mode === 'normal' && t.normalLoadG != null && Number.isFinite(t.normalLoadG) && t.normalLoadG > 0;
        const support = landingContact?.wheels;
        let relief = 0;
        let damping;
        if (this.manualHandover && this.adaptiveLanding && this.touchdown && p.ground && this.bothMainContactSeen &&
            !this.noseContactLatched && !this.noseRecovery && !degraded && faultControl.mode === 'normal' && support &&
            !support.nose && (support.left || support.right) && aircraftHealth.performance.massSource === 'measured') {
            const forces = (0, gear_evidence_1.wheelForceObservation)(t);
            const contact = { left: forces[support.layout.left], right: forces[support.layout.right],
                pitch: p.pitch, rate: t.pitchRateDegreesPerSecond, load: t.normalLoadG ?? NaN, mass, elapsed: this.contactElapsed };
            relief = (0, landing_precision_1.mainUnloadRelief)(contact);
            const readback = t.simJoystickPitchRatio;
            if (mainsOnly && support.left && support.right && this.mainStableSeconds >= .3 && relief === 0 &&
                this.coordinatedState.reversePhase === 'waiting' && t.routeReverseStowed === 1 && t.routeReverseDemand === 0 &&
                readback != null && Math.abs(readback - input.pitch) <= .15 && Math.abs(p.roll) < 5 && gs > 35)
                damping = (0, landing_precision_1.derotationSupport)({ ...contact, readback });
        }
        let pitchRequest = (mainsOnly
            ? clamp(faultControl.pitchGain * ((0, landing_precision_1.mainGearPitch)(pitch, p.pitch, t.pitchRateDegreesPerSecond, this.contactCommand, this.contactElapsed, t.normalLoadG) +
                (damping?.add ?? 0)), -.30, .95 + (damping?.extra ?? 0))
            : departureRoll && ias < rotation
                ? 0
                : this.adaptiveLanding && (this.flare || this.touchdown)
                    ? clamp(faultControl.pitchGain * (this.touchdown ? (this.manualHandover ? guidance_shaping_2.normalContactPitch : guidance_shaping_2.contactPitchCommand)(pitch, p.pitch, t.pitchRateDegreesPerSecond, this.contactCommand, this.contactElapsed, this.noseContactLatched, this.noseRecovery) : flareFeedback?.command ?? (0, guidance_shaping_2.landingPitchCommand)(pitch, p.pitch, t.pitchRateDegreesPerSecond, this.pitchBias, this.flare, false)), -.75, this.manualHandover && this.touchdown ? .95 : .8)
                    : this.manualHandover && missed && this.circuit === 1 && this.recoveryContactStart != null && agl < 25
                        ? (0, guidance_shaping_2.recoveryPitchDemand)(faultControl.pitchGain * (.065 * gains.p * trial.pitchP * pitchError - .08 * gains.d * trial.pitchD * t.pitchRateDegreesPerSecond) + this.pitchBias, this.recoveryEntryCommand, pitch, p.pitch, t.pitchRateDegreesPerSecond, this.elapsed - this.recoveryContactStart)
                        : clamp(faultControl.pitchGain * (.065 * gains.p * trial.pitchP * pitchError - .08 * gains.d * trial.pitchD * t.pitchRateDegreesPerSecond) + (this.touchdown ? 0 : this.pitchBias), -0.75, 0.8));
        if (mainsOnly && support && faultControl.mode === 'normal' && aircraftHealth.performance.massSource === 'measured') {
            const forces = (0, gear_evidence_1.wheelForceObservation)(t);
            pitchRequest = (0, landing_precision_1.compressionPitch)(pitchRequest, input.pitch, this.contactCommand, {
                left: forces[support.layout.left], right: forces[support.layout.right], mass, pitch: p.pitch,
                rate: t.pitchRateDegreesPerSecond, elapsed: this.contactElapsed, load: t.normalLoadG
            });
        }
        // A single main after bilateral support must not cause a fresh
        // pull-up pulse. Release only toward the captured command or neutral.
        if (relief > 0) {
            const cap = Math.max(0, Math.min(input.pitch, this.contactCommand - .13 * relief));
            pitchRequest -= relief * Math.max(0, pitchRequest - cap);
        }
        if (this.manualHandover && this.adaptiveLanding && this.touchdown && this.bothMainContactSeen &&
            !this.noseContactLatched && !this.noseRecovery && support && !support.nose &&
            (!p.ground || !support.left || !support.right || this.reboundCount > 0 && this.mainStableSeconds < .3)) {
            pitchRequest = (0, landing_precision_1.settlingPitch)(pitchRequest, input.pitch, this.contactCommand, p.pitch, t.pitchRateDegreesPerSecond, this.bounceTime);
        }
        input.pitch = this.adaptiveLanding && this.touchdown && this.manualHandover
            ? (0, guidance_shaping_2.rolloutPitchStep)(input.pitch, pitchRequest, t.pitchRateDegreesPerSecond, dt, this.noseContactLatched, !!p.ground && nativeContact && this.previousBilateralMain)
            : slew(input.pitch, pitchRequest, this.adaptiveLanding && this.flare && !this.touchdown ? .85 : .6);
        // Reduce low-speed ground steering sensitivity without changing the
        // existing airborne/yaw envelope or runway-boundary rejection.
        if (this.touchdown && p.ground) {
            const limit = clamp(.22 + gs * .012, .22, .72);
            rudder = clamp(rudder, -limit, limit);
        }
        input.yaw = slew(input.yaw, clamp(rudder * faultControl.yawGain, -.72, .72), this.touchdown && p.ground ? .65 : 1.6);
        input.throttle = glide ? 0 : slew(input.throttle, throttle, this.touchdown ? 1 : this.flare ? .45 : missed && this.circuit === 1 ? .55 : .25);
        input.brakes = !this.rolling
            ? 1
            : this.touchdown && p.ground
                ? (0, guidance_shaping_2.rolloutBrake)(this.rolloutState, gs, arrival.length - arr.along, input.brakes, dt, true)
                : 0;
        if (!p.ground) {
            this.rolloutState = { decel: 0 };
        }
        input.gear = Number(this.gearLatched);
        input.flap = this.flapDetent / 8;
        input.spoiler = this.touchdown && p.ground ? 1 : !degraded && !this.touchdown && !missed && !this.final && energy.low === 0 && vs < -5 && ias > targetKt + 12 ? 0.32 : 0;
        if (managed && t.throttleRatio != null)
            input.throttle = clamp(t.throttleRatio, 0, 1);
        input.lights = agl < 3050 ? 15 : 7;
        let rolloutControl;
        // Once native landing feedback is selected, a missing reverse field must
        // not reopen the legacy rollout path or retain a previous reverse request.
        if (this.touchdown && (nativeContact || t.routeActive === 1)) {
            const wheels = (0, gear_evidence_1.gearContact)(t), mask = t.routeControlMatched ?? 0;
            const forward = t.throttleRatio;
            rolloutControl = (0, guidance_shaping_2.coordinatedRollout)(this.coordinatedState, { ground: p.ground === true, main: !!wheels?.left && !!wheels?.right, nose: !!wheels?.nose, derotationEase: damping?.ease, unloadRelief: relief, mainImpact: !!mainsOnly && (t.normalLoadG > 1.12 || t.pitchRateDegreesPerSecond < -1), noseStable: !!wheels?.nose && this.noseStableSeconds >= .4 && !this.noseRecovery, pitchRate: t.pitchRateDegreesPerSecond, speed: gs, remaining: arrival.length - arr.along, dt,
                forward: forward != null && Number.isFinite(forward) ? forward : null, reverseDemand: t.routeReverseDemand, reverseReady: t.routeReverseReady === 1, reverseStowed: t.routeReverseStowed === 1 && t.routeReverseLeft != null && t.routeReverseRight != null && t.routeReverseLeft <= .02 && t.routeReverseRight <= .02,
                reverseState: t.routeReverseState ?? undefined, reverseLeft: t.routeReverseLeft, reverseRight: t.routeReverseRight, reverseHandle: t.routeReverseHandle, strictReverse: t.routeActive === 1 || t.routeReverseHandle !== undefined, brakesVerified: (mask & 48) === 48 && t.leftBrakeRatio != null && t.rightBrakeRatio != null && t.leftBrakeRatio >= .95 && t.rightBrakeRatio >= .95,
                spoilerVerified: (mask & 256) !== 0 && t.speedbrakeRatio != null && t.speedbrakeRatio >= .95, normal: !degraded, exitTravel: this.rolloutExitTravel, manualHandover: this.manualHandover });
            if (damping && damping.ease > 0)
                rolloutControl.derotation = { ...damping, brakeRelief: rolloutControl.brakeRelief ?? 0 };
            input.throttle = 0;
            input.reverse = rolloutControl.reverse;
            input.brakes = rolloutControl.brake;
            input.spoiler = rolloutControl.spoiler;
            this.stopped = rolloutControl.stopped ? 2 : 0;
        }
        else if (this.touchdown) {
            this.stopped = p.ground && gs < 1 ? this.stopped + dt : 0;
        }
        if (!this.touchdown || !p.ground) {
            delete input.reverse;
            if (!this.touchdown)
                this.coordinatedState = (0, guidance_shaping_2.newRolloutState)();
        }
        const stage = missed
            ? ['', 'Go-around', 'Crosswind', 'Downwind', 'Base', 'Final intercept'][this.circuit]
            : this.rejoin > 0
                ? 'Route rejoin'
                : !this.rolling
                    ? 'Preparing'
                    : departureRoll
                        ? ias < rotation
                            ? 'Takeoff roll'
                            : 'Rotation'
                        : this.touchdown
                            ? (p.ground ? 'Rollout' : 'Landing bounce')
                            : this.flare
                                ? 'Flare'
                                : this.final
                                    ? 'Final approach'
                                    : initial
                                        ? 'Initial climb'
                                        : approach
                                            ? 'Approach'
                                            : this.independentProfile && !degraded
                                                ? (0, guidance_shaping_2.enrouteStage)(this.enroutePhase, vs, slope, dt)
                                                : vs > 1.5 ? 'Climb' : vs < -1.5 ? 'Descent' : 'Cruise';
        this.progress = {
            stage,
            missionProfile: this.plan.navigation?.procedures ? 'published-procedures' : this.independentProfile ? 'geometry-based' : 'historical-reference',
            aircraftHealth,
            controlAuthority,
            faultControl,
            gainTrial: this.gainTrial?.report,
            airData,
            propulsion: glide ? 'Unpowered glide' : direction > 0 ? 'Left engine out' : direction < 0 ? 'Right engine out' : 'Normal',
            attempts: this.manualHandover ? this.attemptCount : this.circuit ? 1 : 0,
            circuitLeg: this.circuit || undefined,
            approachChecks: this.final && !this.touchdown ? checks : undefined,
            recovery: this.reason || undefined,
            recoveryAdaptation: this.manualHandover ? this.recoveryAdaptation : undefined,
            landingDecision: this.latestLandingDecision,
            maxThrust: this.availableThrust ? this.availableThrust / 1000 : undefined,
            response: this.response,
            distanceM: s,
            remainingM: remaining,
            lateralM: lateral,
            verticalM: vertical,
            targetKt,
            approachPrecision: precision ? { ...precision, entry, courseTrimDeg: trim?.course, verifiedVy: vy } : undefined,
            flareReferenceKt: this.flare && !this.touchdown ? this.flareReference : undefined,
            flareController: flareFeedback && this.manualHandover && !this.touchdown ? {
                revision: 'terminal-response-13', controllerState, fallbackSeconds: this.fallbackSeconds,
                mslVelocityMps: t.mslVelocityMps ?? null, verticalSource: this.verticalCheck.source,
                verticalReason: this.verticalCheck.reason, verticalCorrectionMps: this.verticalCheck.residual,
                localVy: Number.isFinite(t.localVy) ? t.localVy : null, verifiedVy: vy,
                motion: this.flareResponse.motion ? { ...this.flareResponse.motion } : undefined, courseTrimDeg: trim?.course,
                stationAdjustmentMps, precisionAllowance: allowance, unloadAssist: this.flareResponse.unloadAssist ?? 0, runwayRoomSec: pitchRoom, landingDemand: this.flareResponse.landingDemand ?? 0,
                requiredAccelMps2: this.flareResponse.requiredAccel ?? null, observedAccelMps2: this.flareResponse.observedAccel ?? null,
                requestSynchronized: this.flareResponse.requestSync === true,
                targetRateMps2: this.flareResponse.targetRate ?? null, projectedErrorMps: this.flareResponse.projectedError ?? null,
                verticalAccelMps2: flareFeedback.accel, sinkBias: flareFeedback.sinkBias, terminalSupport: this.flareResponse.terminalSupport ?? 0, reserve: this.flareResponse.reserve ?? 0,
                desiredPitchCommand: this.flareResponse.desiredCommand ?? null, limitedPitchCommand: flareFeedback.command,
                desiredPower: this.flareResponse.powerGoal ?? null, limitedPower: flareFeedback.power,
                entryThrustN: this.flareResponse.entryThrustN ?? null,
                measuredThrustN: t.engineRunningLeft === 1 && t.engineRunningRight === 1 && t.engThrust0 != null && t.engThrust1 != null && Number.isFinite(t.engThrust0) && Number.isFinite(t.engThrust1) && t.engThrust0 >= 0 && t.engThrust1 >= 0 ? t.engThrust0 + t.engThrust1 : null
            } : undefined,
            rolloutControl,
            speedCeilingKt: envelope.ceiling,
            energyPriority: departureRoll || this.touchdown ? 'normal' : energy.low > 0 ? 'low' : envelope.high > 0 ? 'high' : 'normal',
            landingSpeedBudgetKt: this.manualHandover && this.final ? approachSchedule.budgetIasKt ?? undefined : undefined,
            landingSpeedBudgetFeasible: this.manualHandover && this.final ? approachSchedule.budgetFeasible ?? undefined : undefined,
            landingReserveM: this.final ? actualReserveM : undefined,
            targetCourseTrue: ((course % 360) + 360) % 360,
            targetAltitudeFt: aimAltitude / 0.3048,
            // The airborne path slope stops being a sink target at wheel contact.
            targetVerticalFpm: this.touchdown && p.ground ? 0 : vs * 60 / 0.3048,
            targetBank: bank,
            targetPitch: pitch,
            actual: p,
            inputs: { ...input },
            elapsed: this.elapsed,
            fuelUsed: aircraftHealth.performance.fuelUsedKg ?? undefined,
        };
        return target;
    }
}
exports.RoutePilot = RoutePilot;
//# sourceMappingURL=route.js.map