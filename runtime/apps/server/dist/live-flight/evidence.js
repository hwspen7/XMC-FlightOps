"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FlightAudit = void 0;
exports.stopped = stopped;
exports.saveEvidence = saveEvidence;
const promises_1 = require("node:fs/promises");
const settings_1 = require("../configuration/settings");
const node_path_1 = require("node:path");
const route_1 = require("./route");
class FlightAudit {
    pilot;
    report;
    previous;
    lastStage = '';
    constructor(pilot, callsign, started) {
        this.pilot = pilot;
        const { departure, arrival } = pilot.flight.plan;
        this.report = {
            session: started,
            callsign,
            departure: departure.name,
            arrival: arrival.name,
            started,
            ended: 0,
            message: '',
            completed: false,
            ground: !!pilot.surface,
            surfaceMode: pilot.surface?.outbound ? (pilot.surface.inbound ? 'gate-to-gate' : 'gate-to-runway') : (pilot.surface?.inbound ? 'runway-to-gate' : 'runway-to-runway'),
            parking: false,
            fmsExpected: pilot.fms.length,
            verified: false,
            nativeRequested: pilot.flight.managed,
            nativeSeconds: 0,
            approachCount: 0,
            samples: 0,
            maxAckMs: 0,
            terrainSamples: 0,
            stages: [],
            gaps: [],
            stopConfirmed: false,
        };
    }
    flag(reason) {
        if (!this.report.gaps.includes(reason))
            this.report.gaps.push(reason);
    }
    record(t, p, now, issued) {
        const r = this.report, prev = this.previous;
        const native = p.guidance === 'Native autopilot' &&
            t.routeDirector === 2 &&
            t.routeNavBits === 7 &&
            t.autopilotServosOn === 1 &&
            t.autothrottleOn === 1;
        r.samples++;
        r.maxAckMs = Math.max(r.maxAckMs, now - issued);
        if (p.stage !== this.lastStage) {
            if (r.stages.length < 256)
                r.stages.push({ name: p.stage, time: now - r.started });
            else
                this.flag('Stage timeline truncated');
            if (p.stage === 'Final approach')
                r.approachCount++;
            this.lastStage = p.stage;
        }
        if (t.routeLoaded === r.fmsExpected && r.fmsExpected > 0 && (t.routeChecks ?? 0) & 2)
            r.verified = true;
        if (p.releaseReason)
            r.nativeRelease = p.releaseReason;
        if (['Taxi in','Docking','Verifying parking brake','Parked'].includes(p.stage)) {
            r.taxiSamples = (r.taxiSamples ?? 0) + 1;
            r.maxTaxiSpeedKt = Math.max(r.maxTaxiSpeedKt ?? 0, t.groundSpeedKnots ?? 0);
            r.arrivalGate = p.gate ?? r.arrivalGate;
        }
        if (p.stage === 'Parked' && t.onGround === 1 && (t.routeChecks ?? 0) & 4)
            r.parking = true;
        if (!p.actual.ground && p.clearanceM != null) {
            r.terrainSamples++;
            if ((t.aglFeet ?? 0) > 200)
                r.minProjectedM = Math.min(r.minProjectedM ?? Infinity, p.clearanceM);
        }
        if (prev) {
            const intervalMs = now - prev.at;
            if (intervalMs > 300 || intervalMs <= 0)
                this.flag('Telemetry continuity break');
            else {
                if (native && prev.native)
                    r.nativeSeconds += intervalMs / 1000;
                if (prev.air && p.actual.ground && !r.touchdown && p.stage.startsWith('Rollout')) {
                    const a = this.pilot.flight.plan.arrival, d = (0, route_1.offset)(a, p.actual, a.course);
                    r.touchdown = { ...d, intervalMs, sinkFpm: prev.sink };
                }
            }
        }
        this.previous = { at: now, air: !p.actual.ground, sink: t.verticalSpeedFpm, native };
    }
    end(now, message) {
        const r = this.report;
        r.message = message;
        r.ended = now;
        r.completed = this.pilot.finished;
        r.nativeSeconds = Math.round(r.nativeSeconds * 100) / 100;
        if (!r.completed)
            this.flag('Flight interrupted');
        if (!r.touchdown)
            this.flag('Touchdown bracket unavailable');
        if (this.pilot.surface?.inbound && !r.parking)
            this.flag('Parking unconfirmed');
        if (r.nativeRequested && r.nativeSeconds === 0)
            this.flag('No sustained native capture');
        if (r.fmsExpected && !r.verified)
            this.flag('FMS unverified');
        if (!r.terrainSamples)
            this.flag('No airborne scenery probes');
        if (!r.approachCount)
            this.flag('No observed final approach');
        if (!r.stages.some((s) => s.name === 'Takeoff roll'))
            this.flag('No observed takeoff roll');
        return r;
    }
}
exports.FlightAudit = FlightAudit;
function stopped(r, sim) {
    const t = sim.telemetry;
    return (sim.telemetryFresh &&
        sim.livePlugin?.session === r.session &&
        ['stopped', 'failed'].includes(sim.livePlugin.state) &&
        sim.simPaused === true &&
        t.routeActive === 0 &&
        ((t.routeChecks ?? 0) & 25) === 17 &&
        t.autopilotServosOn === 0 &&
        t.autothrottleOn === 0);
}
async function saveEvidence(r) {
    const dir = (0, node_path_1.resolve)(settings_1.settings.projectRoot, process.env.XMC_FLIGHT_ARCHIVE_DIR || 'flight-archives', 'route-reports');
    await (0, promises_1.mkdir)(dir, { recursive: true });
    await (0, promises_1.writeFile)((0, node_path_1.resolve)(dir, 'flight-' + r.session + '.json'), JSON.stringify(r, null, 2) + '\n', {
        flag: 'wx',
    });
}
//# sourceMappingURL=evidence.js.map