"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RecoveryMonitor = void 0;
exports.diversionTrack = diversionTrack;
exports.chooseRecovery = chooseRecovery;
const route_1 = require("./route");
const review_1 = require("./review");
const trajectory_1 = require("./trajectory");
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
function chooseRecovery(t, p, departure, arrival, glide, runways = (0, review_1.nearbyRunways)(p.actual, glide ? 160 : 260)) {
    const pos = p.actual, wind = t.windSpeedKnots, from = t.windFromTrueDegrees;
    const candidates = [];
    const minLength = (glide ? 1800 : 2100) + Math.max(0, (t.grossWeightKg ?? 65000) - 65000) * 0.018;
    // Bound planning work on the control loop even in dense airport clusters.
    const nearest = runways
        .filter((r) => r.length >= minLength && r.width >= 29)
        .map((r) => ({ r, d: (0, route_1.delta)(pos, r).distance }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 48);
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
    return candidates.slice(0, 5);
}
class RecoveryMonitor {
    since;
    lastReason = '';
    handled = '';
    lowBus;
    lowHyd;
    highCabin;
    baselineHyd;
    baselineBus;
    nextCheck = 0;
    update(t, p, r, flight) {
        const now = r.elapsed;
        if (!p.incident)
            return;
        const air = !p.actual.ground;
        const glide = p.propulsion === 'Unpowered glide';
        const powerLoss = glide || p.propulsion?.endsWith('engine out');
        const bus = t.electricalBusVolts, h1 = t.hydraulicPressure1Raw, h2 = t.hydraulicPressure2Raw;
        const hyd = h1 != null && h2 != null ? Math.max(h1, h2) : undefined;
        if (bus != null && bus > 0)
            this.baselineBus ??= bus;
        if (hyd != null && hyd > 0)
            this.baselineHyd ??= hyd;
        this.lowBus =
            air && bus != null && this.baselineBus && bus < this.baselineBus * 0.65
                ? (this.lowBus ?? now)
                : undefined;
        this.lowHyd =
            air && hyd != null && this.baselineHyd && hyd < this.baselineHyd * 0.45
                ? (this.lowHyd ?? now)
                : undefined;
        this.highCabin =
            air && t.cabinAltitudeFeet != null && t.cabinAltitudeFeet > 11000 && p.actual.mslM > 4000
                ? (this.highCabin ?? now)
                : undefined;
        const sustained = (from) => from != null && now - from >= 4;
        const reason = glide
            ? 'No engine running'
            : powerLoss
                ? 'Single engine operation'
                : sustained(this.lowHyd)
                    ? 'Both hydraulic indications low'
                    : sustained(this.lowBus)
                        ? 'Low bus voltage'
                        : sustained(this.highCabin)
                            ? 'High cabin altitude'
                            : '';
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
        item('Electrical supply', bus == null || !this.baselineBus ? undefined : !sustained(this.lowBus), bus == null ? 'Unknown' : bus.toFixed(1) + ' V');
        item('Hydraulics', hyd == null || !this.baselineHyd ? undefined : !sustained(this.lowHyd), 'Pressure channels vs baseline');
        item('Pressurization', t.cabinAltitudeFeet == null ? undefined : !sustained(this.highCabin), 'Cabin altitude trend');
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
//# sourceMappingURL=recovery.js.map