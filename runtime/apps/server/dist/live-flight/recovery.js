"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NormalRecoveryMonitor = exports.RecoveryMonitor = void 0;
exports.diversionTrack = diversionTrack;
exports.chooseRecovery = chooseRecovery;
exports.normalRecoveryChoice = normalRecoveryChoice;
const route_1 = require("./route");
const review_1 = require("./review");
const trajectory_1 = require("./trajectory");
const terrain_corridor_1 = require("./terrain-corridor");
const landing_planning_1 = require("./landing-planning");
const guidance_shaping_1 = require("./guidance-shaping");
const rad = Math.PI / 180;
// Simulation reference in a local east/north frame. Construct a tangent
// between two turn circles, then a straight aligned final. No pose override.
function diversionTrack(p, r, glide) {
    const R = Math.max(3600, p.speedMps ** 2 / (9.81 * Math.tan(15 * rad)));
    const inbound = glide ? 13000 : 22000;
    const axis = (0, route_1.delta)(p, (0, route_1.station)(r, -inbound));
    const end = { x: axis.east, y: axis.north };
    const move = (c, d, h) => ({
        x: c.x + d * Math.sin(h * rad),
        y: c.y + d * Math.cos(h * rad),
    });
    let best;
    for (const a of [-1, 1])
        for (const b of [-1, 1]) {
            const one = move({ x: 0, y: 0 }, a * R, p.track + 90), two = move(end, b * R, r.course + 90);
            const dx = two.x - one.x, dy = two.y - one.y, D = Math.hypot(dx, dy);
            if (D <= Math.abs(b - a) * R + 10)
                continue;
            const bearing = (Math.atan2(dx, dy) - Math.asin(((b - a) * R) / D)) / rad;
            const first = (0, trajectory_1.wrap)(a * (bearing - p.track)), last = (0, trajectory_1.wrap)(b * (r.course - bearing));
            if (first > 310 || last > 310)
                continue;
            const length = (first + last) * rad * R + Math.sqrt(D * D - ((b - a) * R) ** 2) + inbound;
            if (best && length >= best.length)
                continue;
            const fixes = [{ x: 0, y: 0 }];
            function arc(center, sign, heading, sweep) {
                const n = Math.ceil(sweep / 5);
                for (let i = 1; i <= n; i++)
                    fixes.push(move(center, -sign * R, heading + 90 + (sign * sweep * i) / n));
            }
            arc(one, a, p.track, first);
            const line = move(two, -b * R, bearing + 90);
            const start = fixes.at(-1);
            const steps = Math.ceil(Math.hypot(line.x - start.x, line.y - start.y) / 2000);
            for (let i = 1; i <= steps; i++)
                fixes.push({
                    x: start.x + ((line.x - start.x) * i) / steps,
                    y: start.y + ((line.y - start.y) * i) / steps,
                });
            arc(two, b, bearing, last);
            best = { length, fixes };
        }
    if (!best)
        return;
    const geo = best.fixes.map((v) => ({
        lat: p.lat + v.y / 111195,
        lon: (0, trajectory_1.shortest)(p.lon + v.x / (111195 * Math.cos(p.lat * rad))),
    }));
    for (let s = -inbound + 1000; s <= 0; s += 1000)
        geo.push((0, route_1.station)(r, s));
    geo.push((0, route_1.station)(r, 300));
    if (geo.some((v) => Math.abs(v.lat) > 85))
        return;
    const along = [0];
    for (let i = 1; i < geo.length; i++)
        along.push(along[i - 1] + (0, route_1.delta)(geo[i - 1], geo[i]).distance);
    const total = along.at(-1);
    const fixes = geo.map((v, i) => {
        const d = along[i], remaining = total - d;
        const profile = r.elevation + Math.max(0, (remaining - 300) * 0.0524 + 15);
        const desired = glide
            ? p.mslM - d / 14
            : Math.min(p.mslM + d * 0.026, Math.max(p.mslM, Math.min(r.elevation + 2400, r.elevation + total * 0.02)));
        return {
            ...v,
            at: p.at + Math.round((d * 1000) / Math.max(90, p.speedMps)),
            mslM: i === 0
                ? p.mslM
                : i === geo.length - 1
                    ? r.elevation
                    : glide
                        ? Math.max(profile, desired)
                        : Math.min(profile, desired),
            track: i + 1 < geo.length ? (0, route_1.delta)(v, geo[i + 1]).course : r.course,
            speedMps: Math.min(120, 75 + remaining * 0.0017),
            climbMps: 0,
            ground: i === geo.length - 1,
        };
    });
    return { fixes, length: total };
}
function chooseRecovery(t, p, departure, arrival, glide, runways = (0, review_1.nearbyRunways)(p.actual, glide ? 160 : 260), candidateLimit = 5) {
    const pos = p.actual, wind = t.windSpeedKnots, from = t.windFromTrueDegrees;
    const candidates = [];
    const minLength = (glide ? 1800 : 2100) + Math.max(0, (t.grossWeightKg ?? 65000) - 65000) * 0.018;
    // Bound planning work on the control loop even in dense airport clusters.
    const nearest = runways
        .filter((r) => r.length >= minLength && r.width >= 29)
        .map((r) => ({ r, d: (0, route_1.delta)(pos, r).distance }))
        .sort((a, b) => a.d - b.d)
        .slice(0, Math.max(48, Math.min(64, candidateLimit)));
    for (const { r } of nearest) {
        if (r.length < minLength || r.width < 29 || !Number.isFinite(r.length + r.width + r.elevation + r.course))
            continue;
        const angle = from != null ? (from - r.course) * rad : undefined;
        const crosswindKt = wind != null && angle != null ? Math.abs(Math.sin(angle) * wind) : undefined;
        const tailwindKt = wind != null && angle != null ? Math.max(0, -Math.cos(angle) * wind) : undefined;
        if ((crosswindKt ?? 0) > 28 || (tailwindKt ?? 0) > 10)
            continue;
        const path = diversionTrack(pos, r, glide);
        if (!path)
            continue;
        const height = pos.mslM - r.elevation;
        if (height > path.length * (glide ? 0.11 : 0.051) ||
            height < -path.length * 0.015 ||
            (glide && height * 12 < path.length))
            continue;
        const distanceKm = path.length / 1000;
        const score = distanceKm +
            (crosswindKt ?? 8) * 0.45 +
            (tailwindKt ?? 2) * 2 -
            Math.min(4, r.length / 1000) * 3 -
            (r.name === arrival ? 8 : r.name.split(' ')[0] === departure.split(' ')[0] ? 5 : 0);
        candidates.push({
            summary: { runway: r.name, lengthM: r.length, distanceKm, crosswindKt, tailwindKt, score },
            runway: r,
            points: path.fixes,
        });
    }
    candidates.sort((a, b) => a.summary.score - b.summary.score || a.runway.name.localeCompare(b.runway.name));
    return candidates.slice(0, Math.max(1, Math.min(64, candidateLimit)));
}
class RecoveryMonitor {
    since;
    lastReason = '';
    handled = '';
    nextCheck = 0;
    update(t, p, r, flight) {
        const now = r.elapsed;
        if (!p.incident)
            return;
        const air = !p.actual.ground;
        const glide = p.propulsion === 'Unpowered glide';
        const powerLoss = glide || p.propulsion?.endsWith('engine out');
        const health = p.aircraftHealth;
        const reason = glide ? 'No engine running' : powerLoss ? 'Single engine operation' :
            health?.flags.includes('Both hydraulic indications low') ? 'Both hydraulic indications low' :
                health?.flags.includes('Low measured electrical bus') ? 'Low bus voltage' :
                    health?.flags.includes('High cabin altitude') ? 'High cabin altitude' : '';
        if (reason !== this.lastReason) {
            this.nextCheck = 0;
            this.handled = '';
            this.since = now;
            this.lastReason = reason;
        }
        const log = (d) => {
            r.decisions ??= [];
            if (r.decisions.length >= 12)
                r.decisions.splice(1, 1);
            r.decisions.push(d);
        };
        const eligible = air && !p.attempts && !['Final approach', 'Flare', 'Landing bounce'].includes(p.stage);
        if (reason &&
            this.handled !== reason &&
            eligible &&
            now - (this.since ?? now) >= (glide ? 0 : 3) &&
            now >= this.nextCheck &&
            (glide || ((t.aglFeet ?? 0) > 1200 && p.distanceM > 6500))) {
            this.handled = reason;
            const { departure, arrival } = flight.plan;
            const ranked = chooseRecovery(t, p, departure.name, arrival.name, glide);
            const best = ranked[0];
            const keep = best &&
                !glide &&
                (best.runway.name === arrival.name ||
                    (p.remainingM < best.summary.distanceKm * 1000 &&
                        arrival.length >= 2200 &&
                        ranked.some((c) => c.runway.name === arrival.name)));
            const apply = r.automaticDiversion && best && !keep;
            const action = !best
                ? glide
                    ? 'Glide'
                    : 'Hold route'
                : keep
                    ? 'Continue'
                    : best.runway.name.split(' ')[0] === departure.name.split(' ')[0]
                        ? 'Return'
                        : 'Divert';
            const decision = {
                at: now,
                action,
                reason,
                selected: keep ? arrival.name : best?.runway.name,
                candidates: ranked.map((c) => c.summary),
            };
            if (apply) {
                flight.redirect(best.runway, best.points);
                decision.track = best.points
                    .filter((_, i) => i % Math.ceil(best.points.length / 60) === 0 || i === best.points.length - 1)
                    .map(({ lat, lon }) => ({ lat, lon }));
            }
            else if (!best) {
                this.nextCheck = now + (glide ? 10 : 60);
                this.handled = '';
            }
            log(decision);
        }
        const list = [];
        const item = (name, ok, detail, wait = false) => list.push({
            name,
            status: ok == null ? 'unavailable' : ok ? 'verified' : wait ? 'pending' : 'warning',
            detail,
        });
        const requested = r.events.filter((e) => e.requested);
        item('Selector confirmation', requested.length === r.events.length && requested.every((e) => !!e.confirmed), r.events.filter((e) => e.confirmed).length + ' / ' + r.events.length, true);
        item('Control authority', t.autopilotServosOn === 0 && t.autothrottleOn === 0 && ((t.routeChecks ?? 0) & 25) === 9, 'Feedback and simulator input ownership');
        item('Propulsion', !powerLoss && p.stage !== 'Rejected takeoff', p.propulsion ?? p.stage);
        item('Aircraft response', p.actual.roll == null || t.sideslipDegrees == null
            ? undefined
            : Math.abs(p.actual.roll) < 30 && Math.abs(t.sideslipDegrees) < 10, 'Bank and available slip indication');
        const ok = (status) => status == null || status === 'unknown' ? undefined : status === 'normal';
        item('Electrical supply', ok(health?.electrical), health?.electrical ?? 'Unknown');
        const h1 = ok(health?.hydraulic1), h2 = ok(health?.hydraulic2);
        item('Hydraulics', h1 === false || h2 === false ? false : h1 === true && h2 === true ? true : undefined, 'Channel 1: ' + (health?.hydraulic1 ?? 'unknown') + ' · Channel 2: ' + (health?.hydraulic2 ?? 'unknown'));
        item('Pressurization', ok(health?.pressurization), health?.pressurization ?? 'Unknown');
        if (reason)
            item('Recovery route', r.decisions?.at(-1)?.reason === reason && !!r.decisions.at(-1)?.selected, r.decisions?.at(-1)?.reason === reason ? r.decisions.at(-1).action : 'Monitoring flight state', true);
        if (['Approach', 'Final approach', 'Flare', 'Rollout'].includes(p.stage)) {
            item('Landing configuration', [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].every((v) => v != null && v > 0.95) &&
                (t.flapDeployRatio ?? 0) > 0.6, 'Gear and flap readback', p.stage === 'Approach');
            if (p.approachChecks)
                item('Approach checks', !p.approachChecks.length, p.approachChecks.join(', ') || 'No active approach flags');
        }
        if (p.stage === 'Rejected takeoff' || p.stage === 'Rollout')
            item('Deceleration', p.inputs.throttle === 0 && (p.inputs.brakes > 0 || p.actual.speedMps < 1), 'Thrust and braking demand');
        r.checklist = list;
        p.incident = { ...r, reference: undefined, trace: [] };
    }
}
exports.RecoveryMonitor = RecoveryMonitor;
function normalRecoveryChoice(t, p, departure, arrival, runways, visited, preferred) {
    const v = p.aircraftHealth?.performance, wind = t.windSpeedKnots, from = t.windFromTrueDegrees;
    if (!v || v.massSource !== 'measured' || v.fuelKg == null || v.fuelFlowKgS == null || ![v.fuelKg, v.fuelFlowKgS, wind, from].every(x => typeof x === 'number' && Number.isFinite(x)) || v.fuelKg < 0 || v.fuelFlowKgS < 0 || wind < 0)
        return [];
    const a = p.actual;
    const finite = (x) => typeof x === 'number' && Number.isFinite(x);
    const range = (x, min, max) => finite(x) && x >= min && x <= max;
    if (!finite(v.massKg) || v.massKg <= 0 || !a || !range(a.lat, -85, 85) || !range(a.lon, -180, 180) || !finite(a.mslM) || !finite(a.track) || !finite(a.at) || !finite(a.speedMps) || a.speedMps <= 0 || !range(from, 0, 360))
        return [];
    const valid = (r) => r && typeof r.name === 'string' && r.name.trim().length > 0 && range(r.lat, -85, 85) && range(r.lon, -180, 180) && range(r.course, 0, 360) && finite(r.length) && r.length > 0 && finite(r.width) && r.width > 0 && finite(r.elevation);
    const byName = new Map(), conflicts = new Set();
    for (const r of runways) {
        if (!valid(r))
            continue;
        const prior = byName.get(r.name);
        if (prior && ['lat', 'lon', 'course', 'length', 'width', 'elevation'].some(k => prior[k] !== r[k]))
            conflicts.add(r.name);
        else
            byName.set(r.name, r);
    }
    const available = [...byName.values()].filter(r => !conflicts.has(r.name) && r.name !== arrival.name && !visited.has(r.name));
    const airport = arrival.name.split(' ')[0];
    const tier = (r) => r.name.split(' ')[0] === airport ? 0 : r.name === preferred ? 1 : 2;
    // Filter all geometry-compatible candidates before truncating the result.
    // A nearby runway can have a worse simulated stopping budget than a longer
    // alternative. Unknown runway condition uses the same conservative
    // simulator performance fallback as the arrival controller.
    const vs0 = t.speedVsoKnots;
    const ref = Math.max(127, Math.min(158, (vs0 && vs0 > 85 && vs0 < 140 ? 1.29 * vs0 : 143) * Math.sqrt(v.massKg / 65000)));
    const suitable = (c) => {
        if (!finite(t.trueAirspeedKnots) || t.trueAirspeedKnots <= 70 || !finite(t.indicatedAirspeedKnots))
            return false;
        const ratio = t.indicatedAirspeedKnots / t.trueAirspeedKnots;
        if (!range(ratio, .35, 1.15))
            return false;
        const gs = ((ref + 5) / Math.min(1, ratio) + (c.summary.tailwindKt ?? 0)) / 1.94384449;
        const plan = (0, landing_planning_1.landingPlan)(c.runway.length, v.massKg, gs, undefined, 0);
        const reserve = (0, landing_planning_1.plannedReserve)(Math.min(350, c.runway.length * .18), c.runway.length, gs, plan);
        const fuel = (0, landing_planning_1.recoveryFuel)(v.fuelKg, v.fuelFlowKgS, c.summary.distanceKm * 1000);
        if (reserve <= 0 || fuel.status !== 'sufficient')
            return false;
        c.summary.score += Math.max(0, 750 - reserve) / 50 + Math.max(0, 1000 - fuel.marginKg) / 100;
        return true;
    };
    if (!Number.isFinite(v.massKg) || v.massKg <= 0)
        return [];
    return [0, 1, 2].flatMap(k => chooseRecovery({ ...t, grossWeightKg: v.massKg }, p, departure.name, arrival.name, false, available.filter(r => tier(r) === k), 64).filter(c => Number.isFinite(c.summary.distanceKm) && c.summary.distanceKm > 0 && c.points.length >= 4 && c.points.every(x => [x.lat, x.lon, x.mslM, x.at, x.track, x.speedMps].every(Number.isFinite)) && suitable(c)).sort((a, b) => a.summary.score - b.summary.score || a.runway.name.localeCompare(b.runway.name))).slice(0, 10);
}
class NormalRecoveryMonitor {
    runways;
    preferred;
    provider;
    requireFms;
    handled = 0;
    evaluatedAttempt = 0;
    nextEvaluation = 0;
    evaluations = 0;
    visited = new Set();
    excluded = new Set();
    pending;
    screening;
    waitForScreening() { return this.screening; }
    decisions = [];
    constructor(runways, preferred, provider, requireFms = false) {
        this.runways = runways;
        this.preferred = preferred;
        this.provider = provider;
        this.requireFms = requireFms;
    }
    update(t, p, flight) {
        const attempt = flight.recoveryAttempts;
        if (!attempt || attempt === this.handled || flight.recoveryCircuit !== 2)
            return;
        const { departure, arrival } = flight.plan, at = p.elapsed;
        if (!Number.isFinite(at) || at < 0)
            return;
        if (this.evaluatedAttempt !== attempt) {
            this.evaluatedAttempt = attempt;
            this.nextEvaluation = this.evaluations = 0;
            this.pending = undefined;
            this.excluded.clear();
        }
        if ((flight.managed && (!this.requireFms || !flight.recoveryDirect || p.apRequested !== false)) || p.actual.ground || p.propulsion !== 'Normal' || !p.aircraftHealth || p.aircraftHealth.flags.length ||
            t.autopilotServosOn !== 0 || t.autothrottleOn !== 0 || !Number.isFinite(t.routeClearance) || t.routeClearance < 12 ||
            !Number.isFinite(t.aglFeet) || t.aglFeet < 1400 || t.onGround !== 0 || t.routeActive !== 1 || !t.routeCapability || t.routeHold !== 0 ||
            t.routeFault !== 0 || t.routeControlFault !== 0 || !Number.isInteger(t.routeChecks) || ((t.routeChecks ?? 0) & 25) !== 9 ||
            t.routeDirector !== 0 && t.routeDirector !== 3 || t.routeReverseReady !== 1 || t.routeReverseAttempt !== flight.reverseAttempt ||
            t.routeReverseState !== 0 || t.routeReverseStowed !== 1 || t.routeReverseDemand !== 0 ||
            !(0, guidance_shaping_1.nativeReverseFeedbackValid)({ state: t.routeReverseState, demand: t.routeReverseDemand, handle: t.routeReverseHandle, left: t.routeReverseLeft, right: t.routeReverseRight, stowed: true })) {
            this.pending = undefined;
            return;
        }
        const perf = p.aircraftHealth.performance;
        const fuel = (0, landing_planning_1.recoveryFuel)(perf.fuelKg, perf.fuelFlowKgS, p.remainingM);
        const publish = (reason, ranked = [], selected = arrival.name, terrain) => {
            const action = selected === arrival.name ? 'Retry' : selected.split(' ')[0] === arrival.name.split(' ')[0] ? 'Runway change' : 'Divert';
            const d = { attempt, at, action, reason, from: arrival.name, selected, candidates: ranked.map(c => c.summary), fuel,
                terrain: terrain ? { minMarginM: terrain.minMarginM, tiles: terrain.tiles.map(x => x.sha256), segments: terrain.segments.length } : undefined };
            const index = this.decisions.findIndex(x => x.attempt === attempt);
            if (index < 0)
                this.decisions.push(d);
            else
                this.decisions[index] = d;
        };
        if (!this.pending && (at < this.nextEvaluation || this.evaluations >= 12))
            return;
        const incompatible = p.recovery?.includes('Landing runway budget infeasible at modeled threshold');
        if (attempt === 1 && !incompatible && fuel.status === 'sufficient') {
            this.handled = attempt;
            publish('First recovery: retry original runway with failure-adapted approach');
            return;
        }
        if (!this.provider) {
            this.handled = attempt;
            publish('Local HGT terrain unavailable; no runway change authorized');
            return;
        }
        if (this.requireFms && (!Number.isInteger(t.routeFmsEpoch) || t.routeFmsEpoch < 0 || t.routeFmsEpoch >= attempt || t.routeFmsStaging !== 0 || t.routeFmsReceived !== 0 || !((t.routeChecks ?? 0) & 2))) {
            this.pending = undefined;
            publish('Native FMS replacement capability or readback unavailable');
            return;
        }
        this.visited.add(arrival.name);
        const rank = () => normalRecoveryChoice(t, p, departure, arrival, this.runways, new Set([...this.visited, ...this.excluded]), this.preferred);
        const check = this.pending;
        if (check) {
            if (!check.error && !check.terrain && at - check.at <= 2)
                return;
            this.pending = undefined;
            const { candidate, terrain } = check, origin = candidate.points[0];
            if (check.error) {
                this.excluded.add(candidate.runway.name);
                publish('Terrain screening rejected ' + candidate.runway.name + ': ' + check.error);
                this.nextEvaluation = at + .25;
                return;
            }
            // Apply only the immutable geometry screened asynchronously. Reassess live
            // fuel, wind, aircraft state and current position before committing it.
            const ranked = rank();
            if (![origin.lat, origin.lon, origin.track, origin.mslM, p.actual.lat, p.actual.lon, p.actual.track, p.actual.mslM].every(Number.isFinite) ||
                !terrain || !terrain.tiles.length || !terrain.segments.length ||
                ![terrain.segments[0].plannedMinM, terrain.segments[0].terrainMaxM].every(Number.isFinite) || !Number.isFinite(terrain.minMarginM) || terrain.minMarginM < 0 ||
                attempt !== check.attempt || arrival.name !== check.from || at < check.at || at - check.at > 2 ||
                (0, route_1.delta)(origin, p.actual).distance > 200 || Math.abs((0, trajectory_1.shortest)(origin.track - p.actual.track)) > 8 ||
                p.actual.mslM < origin.mslM - Math.min(20, terrain.segments[0].plannedMinM - terrain.segments[0].terrainMaxM - 150) ||
                ranked[0]?.runway.name !== candidate.runway.name || (0, landing_planning_1.recoveryFuel)(perf.fuelKg, perf.fuelFlowKgS, candidate.summary.distanceKm * 1000).status !== 'sufficient') {
                publish('Terrain result stale or candidate no longer eligible', ranked);
                this.nextEvaluation = at + .25;
                return;
            }
            flight.redirectAfterRecovery(candidate.runway, candidate.points, terrain);
            this.handled = attempt;
            publish('Verified local HGT corridor, measured wind, fuel and runway margin', ranked, candidate.runway.name, terrain);
            return candidate.runway;
        }
        this.nextEvaluation = at + 5;
        this.evaluations++;
        const ranked = rank(), candidate = ranked[0];
        if (!candidate) {
            publish('No untried runway within measured wind, stopping and fuel budgets');
            return;
        }
        const request = { attempt, at, from: arrival.name, candidate };
        this.pending = request;
        publish('Screening local HGT corridor to ' + candidate.runway.name, ranked);
        const provider = this.provider;
        this.screening = Promise.resolve().then(() => (0, terrain_corridor_1.screenTerrain)(candidate.points, departure, candidate.runway, provider(), true))
            .then(result => { request.terrain = result; }).catch((e) => { request.error = e instanceof Error ? e.message : 'Local DEM unavailable'; });
    }
}
exports.NormalRecoveryMonitor = NormalRecoveryMonitor;
//# sourceMappingURL=recovery.js.map