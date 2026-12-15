"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MissionExecutionAudit = void 0;
exports.qualifyIndependentMission = qualifyIndependentMission;
exports.qualifyMissionMatrix = qualifyMissionMatrix;
const route_1 = require("./route");
const valid = (x, a, b) => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b;
const required = ['Takeoff roll', 'Rotation', 'Initial climb', 'Final approach', 'Flare'];
class MissionExecutionAudit {
    plan;
    samples = 0;
    air = 0;
    max = 0;
    covered = 0;
    breaks = 0;
    missing = 0;
    off = 0;
    low = 0;
    replan = false;
    stages = new Set();
    clock;
    previousDistance;
    segment = 0;
    constructor(plan) {
        this.plan = plan;
    }
    observe(t, p, actualPlan) {
        const clock = t.routeSimTimeSec, d = p.distanceM;
        if (!valid(clock, 0, 1e9) || !valid(d, 0, 1e7)) {
            this.breaks++;
            this.previousDistance = undefined;
            return;
        }
        if (this.clock === clock)
            return;
        const dt = this.clock === undefined ? 0 : clock - this.clock;
        if (this.clock !== undefined && (dt <= 0 || dt > .3)) {
            this.breaks++;
            this.previousDistance = undefined;
        }
        this.clock = clock;
        this.samples++;
        this.stages.add(p.stage);
        if (actualPlan.missionEvidence?.digest !== this.plan.digest || Math.abs(actualPlan.distanceM - this.plan.routeDistanceM) > 1)
            this.replan = true;
        if (this.previousDistance !== undefined) {
            const diff = d - this.previousDistance;
            if (diff < -.5 || diff > Math.max(25, p.actual.speedMps * Math.max(0, dt) * 4 + 10))
                this.breaks++;
            else if (diff > 0)
                this.covered += diff;
        }
        this.previousDistance = d;
        this.max = Math.max(this.max, d);
        if (p.actual.ground)
            return;
        this.air++;
        if (!valid(t.routeClearance, -1e5, 1e5) || t.routeSceneryStatus !== 1 && t.routeSceneryStatus !== 2)
            this.missing++;
        const segments = this.plan.terrain?.segments;
        if (!segments?.length)
            return;
        while (this.segment + 1 < segments.length && d > segments[this.segment].toM)
            this.segment++;
        while (this.segment > 0 && d < segments[this.segment].fromM)
            this.segment--;
        const s = segments[this.segment], a = { lat: s.lat, lon: s.lon }, b = { lat: s.endLat, lon: s.endLon };
        const line = (0, route_1.delta)(a, b), q = (0, route_1.delta)(a, p.actual), len2 = line.east ** 2 + line.north ** 2;
        const u = len2 > 0 ? Math.max(0, Math.min(1, (q.east * line.east + q.north * line.north) / len2)) : 0;
        const lateral = Math.hypot(q.east - u * line.east, q.north - u * line.north);
        if (!Number.isFinite(lateral) || lateral > s.halfWidthM)
            this.off++;
        if (!valid(p.actual.mslM, -1000, 30000) || p.actual.mslM - s.terrainMaxM < s.requiredClearanceM - 1)
            this.low++;
    }
    finish(completed, needsParking = false, parked = false) {
        const missing = [], failures = [];
        if (!completed || needsParking && !parked)
            missing.push('Complete selected mission and parking evidence required');
        if (this.samples < 100 || this.air < 20 || this.breaks || this.max < this.plan.routeDistanceM * .95 || this.covered < this.plan.routeDistanceM * .9)
            missing.push('Continuous independent route execution coverage insufficient');
        if (required.some(x => !this.stages.has(x)) || ![...this.stages].some(x => x.startsWith('Rollout')))
            missing.push('Required measured flight stages absent');
        if (this.missing)
            missing.push('Native terrain probe unavailable during flight');
        if (this.replan)
            missing.push('Mission changed after independent plan verification');
        if (this.off || this.low)
            failures.push('Actual flight outside screened terrain corridor or below planned terrain margin');
        if (!this.plan.terrain)
            missing.push('Local terrain corridor not independently screened');
        return { plan: this.plan, samples: this.samples, airborneSamples: this.air, coveredM: this.covered, maxDistanceM: this.max, continuityBreaks: this.breaks, missingProbeSamples: this.missing, offCorridorSamples: this.off, lowTerrainSamples: this.low, replanDetected: this.replan, stages: [...this.stages], verdict: { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', missing, failures, scope: 'Independent simulator mission geometry and measured corridor execution; synthetic terminal terrain only, not obstacle or procedural clearance' } };
    }
}
exports.MissionExecutionAudit = MissionExecutionAudit;
function qualifyIndependentMission(r) {
    const missing = [], failures = [];
    const e = r?.missionExecution, terrain = e?.plan.terrain;
    if (!r || r.plannedMission !== true || r.missionProfile !== 'geometry-based' || r.weatherSource !== 'simulator' || r.historicalClock || r.incident || r.gainTrial || r.playerModel !== 'Laminar Research 737-800' || typeof r.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(r.sourceCommit))
        missing.push('Independent same-build native simulation mission required');
    if (!r?.completed || !r?.stopConfirmed || !Array.isArray(r.gaps) || r.gaps.length)
        missing.push('Completed continuous simulator outcome required');
    if (!e || e.plan.version !== 'independent-mission-1' || !(/^[a-f0-9]{64}$/.test(e.plan.digest)) || e.plan.source !== 'local-scenery' || !valid(e.plan.routeDistanceM, 70000, 2700000) || !valid(e.plan.fixCount, 5, 1000))
        missing.push('Independent plan evidence missing');
    if (e?.verdict.status === 'fail')
        failures.push('Measured corridor violation');
    else if (e?.verdict.status !== 'pass')
        missing.push('Measured independent mission execution not qualified');
    if (e && (!valid(e.samples, 100, 1e8) || !valid(e.airborneSamples, 20, e.samples) || !valid(e.coveredM, e.plan.routeDistanceM * .9, e.plan.routeDistanceM * 1.01) || !valid(e.maxDistanceM, e.plan.routeDistanceM * .95, e.plan.routeDistanceM * 1.01) || e.continuityBreaks !== 0 || e.missingProbeSamples !== 0 || e.replanDetected || !Array.isArray(e.stages) || required.some(x => !e.stages.includes(x)) || !e.stages.some(x => x.startsWith('Rollout'))))
        missing.push('Measured route, clock or stage coverage invalid');
    if (e && (e.offCorridorSamples !== 0 || e.lowTerrainSamples !== 0))
        failures.push('Measured corridor or terrain-margin violations');
    const airway = (n) => !!n && /^\d{4}$/.test(n.cycle) && ['default', 'custom'].includes(n.source) && valid(n.cruiseAltitudeFt, 8000, 34000) && valid(n.minAltitudeFt, 0, n.cruiseAltitudeFt) && valid(n.maxAltitudeFt, n.cruiseAltitudeFt, 60000) && valid(n.moraMaxFt, 0, n.cruiseAltitudeFt) && n.terminalClearance === 'terrain-screened-synthetic' && Array.isArray(n.fixes) && n.fixes.length >= 2 && n.fixes.length <= 60 && n.fixes.every(f => typeof f.id === 'string' && !!f.id && valid(f.lat, -90, 90) && valid(f.lon, -180, 180)) && Array.isArray(n.airways) && n.airways.length === n.fixes.length - 1 && n.airways.every(x => typeof x === 'string' && !!x);
    if (e?.plan.navigation === 'airway' && !airway(e.plan.airwayPlan))
        missing.push('Qualified airway chain, cycle or altitude constraints unavailable');
    if (e?.plan.navigation === 'airway' && e.plan.alternateRouteDistanceM !== null && (!airway(e.plan.alternateAirwayPlan) || e.plan.alternateAirwayPlan.cycle !== e.plan.airwayPlan?.cycle || e.plan.alternateAirwayPlan.source !== e.plan.airwayPlan?.source))
        missing.push('Same-cycle alternate airway route unavailable');
    const complete = (t, distance) => {
        if (!t || t.version !== 'hgt-corridor-1' || t.source !== 'local-hgt' || !Array.isArray(t.tiles) || !t.tiles.length || !Array.isArray(t.segments) || !t.segments.length || t.segments.length > 6000 || !valid(t.minMarginM, 0, 30000))
            return false;
        if (t.tiles.some(v => !/^([NS]\d{2}[EW]\d{3})\.hgt$/.test(v.name) || !(/^[a-f0-9]{64}$/.test(v.sha256)) || ![1201, 3601].includes(v.resolution)) || new Set(t.tiles.map(v => v.name)).size !== t.tiles.length)
            return false;
        if (t.terminalScope !== 'synthetic-runway-aligned' || t.obstacleClearance !== 'unverified')
            return false;
        let end = 0, minimum = Infinity;
        let previous;
        for (const s of t.segments) {
            if (!s || ![s.fromM, s.toM, s.terrainMaxM, s.plannedMinM, s.requiredClearanceM, s.halfWidthM, s.lat, s.lon, s.endLat, s.endLon].every(Number.isFinite) || Math.abs(s.fromM - end) > 1e-5 || s.toM <= s.fromM || s.toM - s.fromM > 501 || s.halfWidthM <= 0 || s.plannedMinM - s.terrainMaxM - s.requiredClearanceM < -1e-6)
                return false;
            if (!valid(s.lat, -70, 70) || !valid(s.endLat, -70, 70) || !valid(s.lon, -180, 180) || !valid(s.endLon, -180, 180) || !valid(s.terrainMaxM, -500, 9000) || !valid(s.requiredClearanceM, -15, 150))
                return false;
            const start = { lat: s.lat, lon: s.lon }, finish = { lat: s.endLat, lon: s.endLon };
            const actual = (0, route_1.delta)(start, finish).distance, claimed = s.toM - s.fromM;
            // Arc versus local chord approximation is small over the bounded cells.
            // Do not let a disconnected or stationary segment claim distance coverage.
            if (!Number.isFinite(actual) || actual <= 0 || Math.abs(actual - claimed) > Math.max(1, claimed * .01))
                return false;
            if (previous && (0, route_1.delta)({ lat: previous.endLat, lon: previous.endLon }, start).distance > 1)
                return false;
            minimum = Math.min(minimum, s.plannedMinM - s.terrainMaxM - s.requiredClearanceM);
            end = s.toM;
            previous = s;
        }
        return Math.abs(end - distance) <= Math.max(1, distance * .0001) && Math.abs(minimum - t.minMarginM) <= 1e-5;
    };
    if (!e || !complete(terrain, e.plan.routeDistanceM))
        missing.push('Terrain corridor coverage missing');
    if (e?.plan.alternateRouteDistanceM !== null && e?.plan.alternateRouteDistanceM !== undefined) {
        const p = e.plan;
        if (!complete(p.alternateTerrain, p.alternateRouteDistanceM))
            missing.push('Alternate route terrain screening unavailable');
        if (!p.alternateDigest || !(/^[a-f0-9]{64}$/.test(p.alternateDigest)) || !p.alternateRunway || !p.alternatePhaseDistances || Object.values(p.alternatePhaseDistances).some(v => !valid(v, 0, 1e7)) || Math.abs(Object.values(p.alternatePhaseDistances).reduce((a, b) => a + b, 0) - p.alternateRouteDistanceM) > 1)
            missing.push('Complete alternate route identity and fuel profile unavailable');
    }
    if (r?.flightQuality?.landingQualification?.status === 'fail')
        failures.push('Landing qualification failed');
    else if (r?.flightQuality?.landingQualification?.status !== 'pass')
        missing.push('Independent landing qualification unavailable');
    return { status: failures.length ? 'fail' : missing.length ? 'unverified' : 'pass', missing, failures, scope: 'Offline simulator mission evidence; no report authentication or actual aviation use' };
}
function qualifyMissionMatrix(reports) {
    const missing = [], seen = new Set(), revision = reports[0]?.sourceCommit;
    if (typeof revision !== 'string' || !(/^[a-f0-9]{40}$/.test(revision)) || reports.some(r => r?.sourceCommit !== revision))
        missing.push('One recorded simulator source revision required');
    for (const r of reports) {
        if (!valid(r?.session, 1, 1e15) || seen.has(r.session))
            missing.push('Distinct simulator sessions required');
        else
            seen.add(r.session);
    }
    const results = reports.map(r => ({ session: r?.session, ...qualifyIndependentMission(r) }));
    const qualified = reports.filter((_, i) => results[i].status === 'pass');
    if (!qualified.some(r => r.missionExecution?.plan.navigation === 'geometry'))
        missing.push('Independent geometry mission required');
    if (!qualified.some(r => r.missionExecution?.plan.navigation === 'airway'))
        missing.push('Independent airway/MORA/DEM mission required');
    if (!qualified.some(r => r.missionExecution?.plan.alternateTerrain && r.missionExecution.plan.alternateDigest))
        missing.push('Terrain-screened alternate mission required');
    if (qualified.length !== reports.length)
        missing.push('All supplied missions must qualify');
    return { sourceCommit: revision ?? null, status: results.some(r => r.status === 'fail') ? 'fail' : missing.length ? 'unverified' : 'pass', missing, results, scope: 'Representative independent native simulator missions; synthetic terminals only' };
}
//# sourceMappingURL=mission-execution.js.map