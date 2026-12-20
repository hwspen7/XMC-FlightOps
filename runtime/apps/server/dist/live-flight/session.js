"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LiveSession = void 0;
const recovery_fms_1 = require("./recovery-fms");
const gear_evidence_1 = require("./gear-evidence");
const terrain_corridor_1 = require("./terrain-corridor");
const mission_preparation_1 = require("./mission-preparation");
const surface_1 = require("./surface");
const gain_trial_1 = require("./gain-trial");
const runtime_file_identity_1 = require("./runtime-file-identity");
const settings_1 = require("../configuration/settings");
const nav_data_1 = require("./nav-data");
const recovery_1 = require("./recovery");
const case_route_1 = require("./case-route");
const incidents_1 = require("./incidents");
const evidence_1 = require("./evidence");
const landing_qualification_1 = require("./landing-qualification");
const landing_rollout_evidence_1 = require("./landing-rollout-evidence");
const feedback_1 = require("./feedback");
const shared_1 = require("@xplane/shared");
const flight_provider_1 = require("./flight-provider");
const route_1 = require("./route");
const execution_1 = require("./execution");
const surface_2 = require("./surface");
const manual_handover_1 = require("./manual-handover");
const catalog_1 = require("./catalog");
const systems_1 = require("./systems");
const history_1 = require("./history");
const weather_1 = require("./weather");
const source_1 = require("./source");
const trajectory_1 = require("./trajectory");
async function missionNavigationData(request) {
    const q = request;
    if (q.navigationMode !== 'airway' && q.navigationMode !== 'procedure')
        return undefined;
    return (0, nav_data_1.loadNavData)(process.env.XMC_SIM_ROOT, q.navigationMode === 'procedure' ? [q.origin, q.destination, ...(q.alternate ? [q.alternate] : [])] : []);
}
function blocked(sim) {
    if (sim.transport !== 'native' || !sim.outputEnabled)
        return 'Enable native transport and simulator output.';
    if (!sim.telemetryFresh || !sim.livePlugin)
        return 'Waiting for the Live Flight plugin.';
    const profile = (0, shared_1.playerProfile)(sim);
    if (profile.issue)
        return profile.issue;
    if (sim.nativeArmed !== false || sim.simPaused !== false)
        return 'Disarm motion control and unpause X-Plane.';
    if (['busy', 'unsupported'].includes(sim.livePlugin.state))
        return 'Player override is busy or required DataRefs are unavailable.';
    return '';
}
class LiveSession {
    bridge;
    source;
    run = null;
    message = '';
    last;
    pendingStop;
    get reportPending() { return !!this.pendingStop; }
    // Gateway verifies the pairing code first. This never acquires ownership.
    pairReportViewer(client) { this.paired.add(client); }
    checkStop() {
        const r = this.pendingStop;
        if (!r)
            return;
        const sim = this.bridge.status();
        r.pauseReleaseConfirmed = (0, evidence_1.pauseAndReleaseObserved)(r, sim);
        r.reverseStowConfirmed = sim.livePlugin?.session === r.session ? (0, evidence_1.reverseStowObserved)(sim) : undefined;
        if ((0, evidence_1.stopped)(r, sim)) {
            if (r.surfaceMode === 'runway-to-pilot' && r.manualHandover?.handoverRequested) {
                r.completed = true;
                r.pilotHandoverConfirmed = true;
                r.message = 'Pilot control restored · Manual runway exit (simulator running).';
            }
            if (r.surfaceMode === 'runway-to-exit' && r.runwayExit?.handoverRequested) {
                r.completed = true;
                r.pilotHandoverConfirmed = true;
                r.message = 'Runway vacated · Pilot control restored (simulator running).';
            }
            r.stopConfirmed = true;
            if (r.feedbackDiagnostics) {
                r.feedbackDiagnostics.nativeLinkEnd = sim.nativeLinkDiagnostics;
                r.feedbackDiagnostics.finalNativeFault = (0, feedback_1.nativeFaultName)(sim.telemetry.routeFault);
                r.feedbackDiagnostics.finalNativeControlFault = (0, feedback_1.nativeControlFaultName)(sim.telemetry.routeControlFault);
                r.feedbackDiagnostics.terminalNativeDetail = { nativeSampleSequence: sim.telemetry.nativeSampleSequence,
                    nativeSampleTimeUs: sim.telemetry.nativeSampleTimeUs, receivedAt: sim.telemetry.receivedAt,
                    routeSimTimeSec: sim.telemetry.routeSimTimeSec, routeLoopWorkUs: sim.telemetry.routeLoopWorkUs,
                    routeSceneryLoadAgeMs: sim.telemetry.routeSceneryLoadAgeMs, routeWatchdogDetail: sim.telemetry.routeWatchdogDetail, routeStallWaitMs: sim.telemetry.routeStallWaitMs, routeStallAgeMs: sim.telemetry.routeStallAgeMs, routeFault: sim.telemetry.routeFault, routeControlFault: sim.telemetry.routeControlFault, routeFmsRequestedLeg: sim.telemetry.routeFmsRequestedLeg, routeFmsFaultDetail: sim.telemetry.routeFmsFaultDetail, routeFmsFaultIndex: sim.telemetry.routeFmsFaultIndex, routeFmsFaultCount: sim.telemetry.routeFmsFaultCount, routeFmsFaultDestination: sim.telemetry.routeFmsFaultDestination, routeFmsFaultFields: sim.telemetry.routeFmsFaultFields, routeOwnershipFault: sim.telemetry.routeOwnershipFault, routeFmsAltitudeEvents: sim.telemetry.routeFmsAltitudeEvents, routeFmsAltitudeMismatchCount: sim.telemetry.routeFmsAltitudeMismatchCount, routeFmsVerticalBlocked: sim.telemetry.routeFmsVerticalBlocked, routeFmsAltitudeIndex: sim.telemetry.routeFmsAltitudeIndex, routeFmsAltitudeExpected: sim.telemetry.routeFmsAltitudeExpected, routeFmsAltitudeActual: sim.telemetry.routeFmsAltitudeActual, routeFmsAltitudeDelta: sim.telemetry.routeFmsAltitudeDelta };
                r.feedbackDiagnostics.nativeHoldCount = Math.max(r.feedbackDiagnostics.nativeHoldCount ?? 0, sim.telemetry.routeHoldCount ?? 0);
                r.feedbackDiagnostics.nativeStaleCommands = Math.max(r.feedbackDiagnostics.nativeStaleCommands ?? 0, sim.telemetry.routeStaleCommands ?? 0);
                r.feedbackDiagnostics.clockCorrections = Math.max(r.feedbackDiagnostics.clockCorrections ?? 0, sim.telemetry.routeClockCorrections ?? 0);
                r.feedbackDiagnostics.blockedCommands = Math.max(r.feedbackDiagnostics.blockedCommands ?? 0, sim.telemetry.routeBlockedCommands ?? 0);
                (0, recovery_fms_1.recordVerticalProfile)(r.feedbackDiagnostics, sim.telemetry, Date.now() - r.started, 'terminal');
            }
        }
        else if (Date.now() - r.ended < 3500) {
            const q = r.manualHandover ?? r.runwayExit, now = Date.now();
            if (q?.handoverRequested && (q.handoverAttempts ?? 0) < 6 && now - r.ended < 1500 && now - (q.handoverLastIssuedMs ?? r.ended) >= 180 && (0, evidence_1.handoverRetryAllowed)(r, sim)) {
                q.handoverAttempts = (q.handoverAttempts ?? 0) + 1;
                q.handoverLastIssuedMs = now;
                try {
                    this.bridge.liveFrame(r.session, now, null, undefined, true);
                }
                catch (e) {
                    q.handoverDispatchErrors = (q.handoverDispatchErrors ?? 0) + 1;
                    console.error('Native handover retry failed', e);
                }
            }
            return;
        }
        else {
            if ((r.manualHandover ?? r.runwayExit)?.handoverRequested) {
                r.completed = false;
                r.pilotHandoverConfirmed = false;
                r.message = 'Pilot handover unconfirmed.';
                r.gaps.push('Independent unpaused pilot handover unavailable');
                if (r.missionExecution) {
                    const v = r.missionExecution.verdict;
                    if (v.status === 'pass')
                        v.status = 'unverified';
                    if (!v.missing.includes('Verified pilot handover unavailable'))
                        v.missing.push('Verified pilot handover unavailable');
                }
            }
            r.gaps.push(r.pauseReleaseConfirmed ? (r.reverseStowConfirmed === false ? 'Pause and input release verified; reverser stow unconfirmed' : 'Pause and input release verified; full terminal stop unconfirmed') : 'Pause or input release unconfirmed');
        }
        if (r.incident) {
            r.incident.release = !!r.stopConfirmed && sim.telemetry.incidentDirty === 0 && sim.telemetry.incidentApplied === 0;
            if (!r.incident.release)
                r.gaps.push('Failure cleanup unconfirmed. Inspect simulator failures before reuse.');
        }
        if (r.runtimeIdentity)
            r.runtimeIdentity.end = (0, runtime_file_identity_1.runtimeFileIdentity)(settings_1.settings.projectRoot, process.env.XMC_SIM_ROOT);
        if (r.runwayExit && sim.telemetryFresh && sim.livePlugin?.session === r.session && Number.isFinite(sim.telemetry.latitudeDegrees) && Number.isFinite(sim.telemetry.longitudeDegrees))
            r.runwayExit.terminalPosition = { lat: sim.telemetry.latitudeDegrees, lon: sim.telemetry.longitudeDegrees };
        if (r.manualHandover && sim.telemetryFresh && sim.livePlugin?.session === r.session && Number.isFinite(sim.telemetry.latitudeDegrees) && Number.isFinite(sim.telemetry.longitudeDegrees))
            r.manualHandover.terminalPosition = { lat: sim.telemetry.latitudeDegrees, lon: sim.telemetry.longitudeDegrees };
        r.terminalMotion = (0, evidence_1.terminalMotionObserved)(r, sim);
        (0, landing_rollout_evidence_1.captureLandingTerminal)(r, sim);
        if (r.flightQuality) {
            r.flightQuality.landingQualification = (0, landing_rollout_evidence_1.qualifyLandingReport)(r);
            r.message = (0, landing_qualification_1.landingCompletionMessage)(r.message.replace(/ Landing quality: (PASS|FAIL|UNVERIFIED)\.$/, ''), r.completed, r.flightQuality.landingQualification);
            if (this.last === r && !this.run)
                this.message = r.message;
        }
        this.pendingStop = undefined;
        void (0, evidence_1.saveEvidence)(r).catch(() => {
            r.gaps.push('Automatic save failed. Download this report.');
        });
    }
    paired = new WeakSet();
    selected = new WeakMap();
    searching = new WeakSet();
    archives = new WeakMap();
    weather = new WeakMap();
    loading = new WeakSet();
    results = new WeakMap();
    db;
    catalog() {
        return (this.db ??= new catalog_1.Catalog());
    }
    async search(client, request) {
        this.paired.add(client);
        if (this.active && request.action !== 'cancel')
            throw Error('Stop synchronization before searching.');
        if (request.action === 'online') {
            if (this.loading.has(client))
                throw Error('Finish the current request first.');
            this.loading.add(client);
            try {
                const items = await (0, flight_provider_1.onlineSearch)(request);
                this.results.set(client, items);
                return { rows: items.map((x) => x.row), count: items.length, offset: 0, days: [], online: true };
            }
            finally {
                this.loading.delete(client);
            }
        }
        return this.catalog().query(request);
    }
    async history(client, request) {
        this.paired.add(client);
        if (this.loading.has(client) || this.active)
            throw new Error('Finish the current request or sync first.');
        this.loading.add(client);
        try {
            const online = this.results.get(client)?.find((x) => x.row.key === request.catalogId);
            const legs = request.mission != null ? [await (0, mission_preparation_1.prepareIndependentMission)(request.mission, await (0, surface_1.localMissionRunways)(process.env.XMC_SIM_ROOT, request.mission), await missionNavigationData(request.mission), process.env.XMC_TERRAIN_ROOT)] : request.scenarioId != null ? [(0, case_route_1.caseRoute)(request.scenarioId)] : online
                ? await (0, flight_provider_1.onlineTrack)(online)
                : request.catalogId != null
                    ? this.catalog().open(request.catalogId)
                    : await (0, history_1.loadHistory)(request, (...args) => this.catalog().save(...args));
            for (const { info, points } of legs) {
                if (!info.plan)
                    continue;
                info.fms = (0, execution_1.buildFms)(new route_1.FlightRoute(points, info.plan, false, !info.scenarioId));
                await (0, surface_2.addRunwaySceneryCoverage)(info, points);
                // Normal flights hand control back before the manual runway exit.
                if (!info.scenarioId && process.env.XMC_SIM_ROOT)
                    try {
                        info.recoveryRunways = await (0, surface_1.preloadRecoveryRunways)(info);
                    }
                    catch {
                        info.recoveryRunways = [];
                    }
            }
            this.archives.set(client, legs);
            return legs.map((l) => l.info);
        }
        finally {
            this.loading.delete(client);
        }
    }
    async conditions(client, id) {
        const leg = this.archives.get(client)?.find((l) => l.info.id === id);
        if (!leg || this.loading.has(client) || this.active)
            throw new Error('Select a flight and finish any active request.');
        this.loading.add(client);
        try {
            if (leg.info.plannedMission)
                throw Error('Planned missions use simulator weather.');
            const samples = this.weather.get(leg) ?? (await (0, weather_1.fetchWeather)(leg));
            this.weather.set(leg, samples);
            return samples;
        }
        finally {
            this.loading.delete(client);
        }
    }
    replay(client, request) {
        if (this.active)
            return 'Another sync is in progress.';
        const leg = this.archives.get(client)?.find((l) => l.info.id === request.id);
        if (!leg || !this.isPaired(client))
            return 'Find a historical flight first.';
        if (leg.info.scenarioId || leg.info.plannedMission)
            return 'Synthetic references are for physics flight only.';
        if (leg.info.route?.aircraft !== 'B738')
            return 'Player playback requires a B738 flight.';
        const { at, rate } = request, { start, end, hex, callsign, registration } = leg.info;
        if (typeof at !== 'number' ||
            !Number.isFinite(at) ||
            at < start ||
            at >= end ||
            typeof rate !== 'number' ||
            ![0.5, 1, 2, 4].includes(rate))
            return 'Invalid replay time or speed.';
        const weather = request.weather === true ? this.weather.get(leg) : undefined;
        if (request.weather === true && !weather)
            return 'Load historical weather first.';
        const sim = this.bridge.status(), error = blocked(sim);
        if (error)
            return error;
        if (!sim.livePlugin?.replay || (weather && !sim.livePlugin.weather))
            return 'Install the reconstruction plugin and check weather availability.';
        if (['tracking', 'placing'].includes(sim.livePlugin.state))
            return 'Waiting for the previous sync to stop.';
        this.message = '';
        const selected = { ...(0, trajectory_1.reconstruct)(leg.points, at), hex, callsign, registration };
        const run = newRun(client, selected, sim);
        const path = weather
            ? leg.points.map((p) => {
                if (p.ground || p.heading != null)
                    return p;
                return { ...p, heading: (0, weather_1.windHeading)(p.track, p.speedMps, p.mslM, (0, weather_1.weatherAt)(weather, p.at)) };
            })
            : leg.points;
        run.playback = { leg, at, rate, weather, paused: false, path };
        run.source = selected;
        this.run = run;
        this.tick();
        return '';
    }
    fly(client, request) {
        this.checkStop();
        if (this.pendingStop)
            return 'Waiting for plugin stop confirmation.';
        if (this.active || this.loading.has(client))
            return 'Another request or flight is in progress.';
        if ([request.ground, request.departureTaxi, request.arrivalTaxi, request.historicalTime, request.fms, request.native, request.initialize, request.weather].some((v) => v !== undefined && typeof v !== 'boolean'))
            return 'Invalid route options.';
        if (request.ground === true || request.departureTaxi === true || request.arrivalTaxi === true)
            return 'Only runway-to-runway physics flights are supported.';
        const leg = this.archives.get(client)?.find((l) => l.info.id === request.id);
        if (!leg || !this.isPaired(client) || leg.info.route?.aircraft !== 'B738')
            return 'Select a B738 flight first.';
        const { plan, callsign, registration, hex } = leg.info;
        if (!plan)
            return leg.info.planError ?? 'Flight has no runway-to-runway plan.';
        if (leg.info.plannedMission && (!plan.missionEvidence || plan.missionEvidence.digest !== (0, mission_preparation_1.missionDigest)(leg.points, plan)))
            return 'Independent mission geometry or terrain evidence changed; regenerate the mission.';
        const sim = this.bridge.status(), error = blocked(sim);
        if (error)
            return error;
        if (sim.livePlugin?.state === 'tracking' || sim.livePlugin?.state === 'placing')
            return 'Wait for the previous flight to stop.';
        const t = sim.telemetry;
        if (!t.routeCapability || !sim.livePlugin?.replay)
            return 'Install the physics flight plugin.';
        if (t.routeChecks == null || t.routeHold == null || t.routeClockReady !== 1 || t.routeSimTimeSec == null || t.routeSceneryStatus == null || t.routeTrimReady == null)
            return 'Install the matching physics feedback protocol 7 plugin (clock lock required).';
        if ((t.routeChecks & 25) !== 17)
            return 'Clear path and input overrides before starting.';
        const initialize = request.initialize === true;
        if (initialize && t.routeCapability !== 2)
            return 'Runway initialization unavailable. Line up at ' + plan.departure.name + '.';
        const native = request.native === true, fms = request.fms === true || (request.fms !== false && !!leg.info.fms?.length), features = t.routeFeatures ?? 0;
        const cockpitSync = t.routeMcpReady === 1;
        if (!cockpitSync)
            return 'Install the matching protocol 7 MCP interface for the Laminar 737-800.';
        if (native && (!fms || !(features & 2)))
            return 'Native guidance requires permission to load the FMS and available servos.';
        if (fms && (!(features & 1) || !leg.info.fms?.length))
            return 'Flight plan unavailable.';
        if (!initialize && !(0, route_1.onRunway)(plan.departure, t))
            return 'Line up stationary at ' + plan.departure.name + ' or select automatic runway setup.';
        if (t.rollOverrideState || t.pitchOverrideState || t.rudderOverrideState)
            return 'Another controller owns the flight controls.';
        try {
            (0, route_1.measured)(t, 0);
        }
        catch (e) {
            return e.message;
        }
        if (leg.info.plannedMission && (request.historicalTime === true || request.weather === true || request.incident?.mode === 'historical'))
            return 'Planned missions require simulator time/weather and no historical incident reference.';
        const historicalClock = request.historicalTime === true ? (() => { const date = new Date(leg.info.start); return { day: Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000), seconds: date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds() }; })() : undefined;
        if (historicalClock && (!cockpitSync || t.routeEnvironmentReady !== 1))
            return 'Historical date/time interface unavailable. Use simulator time.';
        const weather = request.weather === true ? this.weather.get(leg) : undefined;
        if (request.weather === true && (!weather || !sim.livePlugin.weather))
            return 'Load route weather or use simulator weather.';
        let scenario;
        if (leg.info.scenarioId && request.incident?.mode !== 'historical')
            return 'Load the matching historical scenario for this synthetic route.';
        if (request.incident !== undefined) {
            if (request.armedFailures !== true)
                return 'Explicitly arm simulator failures before starting.';
            if (native)
                return 'Incident flights require feedback guidance and a runway stop.';
            try {
                scenario = new incidents_1.IncidentRun(request.incident, t, leg.info.route.origin + ' → ' + leg.info.route.destination);
            }
            catch (e) {
                return e.message;
            }
            if (leg.info.scenarioId && scenario.report.reference?.id !== leg.info.scenarioId)
                return 'Selected case does not match the synthetic route.';
            if (leg.info.scenarioId)
                scenario.report.syntheticRoute = true;
            if (scenario.report.automaticDiversion && (fms || weather))
                return 'Automatic diversion requires simulator weather and an unloaded route FMS option.';
        }
        let trial;
        try {
            trial = (0, gain_trial_1.loadGainTrial)(settings_1.settings.projectRoot, process.env);
        }
        catch (e) {
            return e.message;
        }
        if (trial && (native || scenario || request.weather || request.historicalTime || !leg.info.plannedMission))
            return 'Gain trial requires a normal archive-free simulation mission, simulator weather/time, and direct feedback guidance.';
        const pilot = new route_1.RoutePilot(leg.points, plan, native, scenario?.report.mode !== 'historical', trial);
        if (pilot.path.points.length < 4)
            return 'Too few consistent airborne fixes for physics flight.';
        const selected = { ...pilot.path.sample(0), callsign, registration, hex };
        const run = newRun(client, selected, sim);
        run.source = selected;
        run.playback = { leg, path: leg.points, at: selected.at, rate: 1, paused: false, weather };
        const manualHandover = !scenario && !trial;
        const execution = new execution_1.RouteExecution(pilot, fms ? (0, execution_1.buildFms)(pilot.path) : [], undefined, cockpitSync, leg.info.missionAlternate?.distanceM ?? null, leg.info.missionAlternate?.phaseDistances, false, undefined, manualHandover);
        const { start, ops } = execution;
        run.route = {
            pilot: execution,
            audit: new evidence_1.FlightAudit(execution, callsign, run.started),
            scenario, recovery: scenario ? new recovery_1.RecoveryMonitor() : undefined,
            normalRecovery: manualHandover && !weather ? new recovery_1.NormalRecoveryMonitor(leg.info.recoveryRunways ?? [], leg.info.missionAlternate?.runway, process.env.XMC_TERRAIN_ROOT ? () => (0, terrain_corridor_1.localTerrain)(process.env.XMC_TERRAIN_ROOT) : undefined, fms) : undefined,
            command: { incident: scenario?.command, start, initialize, inputs: (0, route_1.initialInputs)(), ops, historicalClock },
        };
        if (scenario)
            run.route.audit.report.incident = scenario.report;
        run.route.audit.report.plannedMission = leg.info.plannedMission;
        run.route.audit.report.missionProfile = plan.navigation?.procedures ? 'published-procedures' : pilot.independentProfile ? 'geometry-based' : 'historical-reference';
        run.route.audit.report.sceneryCoverage = leg.info.sceneryCoverage;
        run.route.audit.report.weatherSource = weather ? 'historical' : 'simulator';
        run.route.audit.report.historicalClock = historicalClock;
        run.route.audit.report.playerModel = (0, shared_1.playerProfile)(sim).name;
        run.route.audit.report.sourceCommit = (0, gain_trial_1.runtimeSource)(settings_1.settings.projectRoot) ?? undefined;
        run.route.audit.report.runtimeIdentity = { start: (0, runtime_file_identity_1.runtimeFileIdentity)(settings_1.settings.projectRoot, process.env.XMC_SIM_ROOT) };
        this.message = '';
        this.run = run;
        this.tick();
        return '';
    }
    goAround(client) {
        if (!this.isOwner(client) || this.run?.phase !== 'tracking' || !this.run.route?.pilot.flight.goAround())
            return 'Go-around unavailable outside the first final approach.';
        return '';
    }
    adjust(client, data) {
        const run = this.run, p = run?.playback;
        if (!p || !run || run.route || !this.isOwner(client) || run.phase !== 'tracking')
            return 'Replay controls unavailable.';
        if (typeof data.paused === 'boolean')
            p.paused = data.paused;
        else if (typeof data.rate === 'number' && [0.5, 1, 2, 4].includes(data.rate))
            p.rate = data.rate;
        else if (typeof data.at === 'number' && data.at >= p.leg.info.start && data.at < p.leg.info.end) {
            if ((0, trajectory_1.separationM)((0, trajectory_1.reconstruct)(p.leg.points, data.at), run.target) > 30000)
                return 'Seek within 30 km during replay. Select distant positions before starting.';
            p.at = data.at;
        }
        else
            return 'Invalid replay control.';
        return '';
    }
    constructor(bridge, source = new source_1.AdsbSource()) {
        this.bridge = bridge;
        this.source = source;
    }
    get active() {
        return !!this.run;
    }
    isOwner(client) {
        return this.run?.owner === client;
    }
    isPaired(client) {
        return this.paired.has(client);
    }
    async directory(client) {
        if (this.searching.has(client))
            throw new Error('A search is already in progress.');
        this.paired.add(client);
        this.searching.add(client);
        try {
            const rows = await this.source.list();
            this.selected.set(client, rows);
            return rows;
        }
        finally {
            this.searching.delete(client);
        }
    }
    start(client, hex) {
        if (this.run)
            return 'Another sync is in progress.';
        const aircraft = this.selected.get(client)?.find((row) => row.hex === hex);
        if (!aircraft || !this.paired.has(client))
            return 'Refresh the directory and select a B738.';
        const sim = this.bridge.status();
        const error = blocked(sim);
        if (error)
            return error;
        if (['tracking', 'placing'].includes(sim.livePlugin.state))
            return 'Waiting for the previous sync to stop.';
        this.message = '';
        this.run = newRun(client, aircraft, sim);
        this.tick();
        return '';
    }
    reference(sim) {
        const run = this.run, issued = sim.telemetry.nativePathIssuedMs;
        if (!run ||
            issued == null ||
            sim.livePlugin?.state !== 'tracking' ||
            sim.livePlugin.session !== run.session)
            return;
        const target = run.sent.get(issued);
        if (!target)
            return;
        return {
            mode: run.route ? 'physics' : run.playback ? 'historical' : 'live',
            session: run.session,
            issued,
            callsign: run.selected.callsign,
            hex: run.selected.hex,
            target,
        };
    }
    status(client) {
        const run = this.run;
        const playback = run?.playback;
        return {
            evidence: this.isPaired(client) && !run && this.last?.message === this.message ? this.last : undefined,
            replay: playback
                ? {
                    physics: !!run?.route,
                    plannedMission: playback.leg.info.plannedMission,
                    progress: run?.route?.pilot.progress,
                    id: playback.leg.info.id,
                    start: playback.leg.info.start,
                    end: playback.leg.info.end,
                    paused: playback.paused,
                    rate: playback.rate,
                    weather: !!playback.weather,
                }
                : undefined,
            paired: this.isPaired(client),
            owner: this.isOwner(client),
            phase: run?.phase ?? (this.message ? 'stopped' : 'idle'),
            source: run?.source ?? null,
            target: run?.target ?? null,
            ageMs: run?.source && !playback ? Math.max(0, Date.now() - run.source.at) : null,
            delayMs: playback ? 0 : trajectory_1.DELAY_MS,
            message: run?.warning ?? this.message,
        };
    }
    stop(message, emergency = false, handover = false) {
        const run = this.run;
        if (!run)
            return;
        // Detach first and issue the independent native stop before report work.
        // An audit or disk error must not leave the live command producer active.
        this.run = null;
        this.message = message;
        let stopError;
        if (run.session) {
            for (let i = 0; i < 2; i++) {
                try {
                    if (handover)
                        this.bridge.liveFrame(run.session, Date.now(), null, undefined, true);
                    else
                        this.bridge.liveFrame(run.session, Date.now(), null);
                }
                catch (e) {
                    stopError = String(e);
                    console.error('Native stop dispatch failed', e);
                }
            }
        }
        if (run.route) {
            let report = run.route.audit.report;
            try {
                report = run.route.audit.end(Date.now(), message);
                message = (0, landing_qualification_1.landingCompletionMessage)(message, report.completed, report.flightQuality?.landingQualification);
                run.route.scenario?.finish(report.gaps);
            }
            catch (e) {
                emergency = true;
                report.ended = Date.now();
                report.completed = false;
                report.gaps.push('Report finalization failed: ' + String(e));
                console.error('Flight report finalization failed', e);
            }
            if (emergency) {
                report.completed = false;
                if (!report.gaps.includes('Flight interrupted'))
                    report.gaps.push('Flight interrupted');
            }
            if (handover) {
                report.completed = false; // actual native acknowledgement is the completion gate
                const q = report.manualHandover ?? report.runwayExit;
                if (q) {
                    q.handoverAttempts = 2;
                    q.handoverLastIssuedMs = report.ended;
                    if (stopError)
                        q.handoverDispatchErrors = 1;
                }
            }
            report.message = message;
            report.session = run.session || run.started;
            if (stopError) {
                report.gaps.push('Native stop dispatch error: ' + stopError);
                emergency = true;
            }
            try {
                const finalSim = this.bridge.status();
                run.feedbackDiagnostics.nativeLinkEnd = finalSim.nativeLinkDiagnostics;
                run.feedbackDiagnostics.finalNativeFault = (0, feedback_1.nativeFaultName)(finalSim.telemetry.routeFault);
                run.feedbackDiagnostics.finalNativeControlFault = (0, feedback_1.nativeControlFaultName)(finalSim.telemetry.routeControlFault);
            }
            catch (e) {
                report.gaps.push('Terminal feedback unavailable: ' + String(e));
                emergency = true;
            }
            if (run.feedbackDiagnostics.events.length < 64)
                run.feedbackDiagnostics.events.push({ atMs: report.ended - run.started, state: 'ended', detail: message });
            report.feedbackDiagnostics = run.feedbackDiagnostics;
            this.message = message;
            this.last = this.pendingStop = report;
            if (emergency) {
                try {
                    (0, evidence_1.saveInterruptedEvidence)(report);
                }
                catch (e) {
                    report.gaps.push('Emergency report save failed: ' + String(e));
                    console.error('Emergency report save failed', e);
                }
            }
        }
    }
    async poll(run) {
        run.pending = true;
        try {
            const row = await this.source.read(run.selected.hex);
            if (this.run !== run)
                return;
            if (!row)
                return this.stop('Airborne B738 signal unavailable or incomplete.');
            if (row.callsign !== run.selected.callsign || row.hex !== run.selected.hex)
                return this.stop('Flight identity changed.');
            if (run.path.add(row)) {
                run.source = row;
                run.warning = '';
            }
        }
        catch (e) {
            if (this.run !== run)
                return;
            const message = e instanceof Error ? e.message : 'ADS-B request failed.';
            if (run.source && e instanceof source_1.ConnectionError)
                run.warning = message;
            else
                this.stop(message);
        }
        finally {
            run.pending = false;
        }
    }
    // A timer poll may be further away than the remaining observation budget.
    // Markers and the first applied ACK get a wake-up. Use the same session checks
    // and dispatch path as the timer, including the pending-ACK interlock.
    onCallbackSnapshot(status) {
        const run = this.run;
        if (!run?.route || !run.playback || run.phase !== 'tracking' || status.livePlugin?.session !== run.session)
            return;
        // A later snapshot must not overwrite the first confirmation while the
        // scheduler is delayed. Pending marked packets cannot resend a command.
        const t = status.telemetry, stall = t.routeStallMs;
        if (run.callbackSent || stall) {
            if (run.callbackSent ? stall === 0 : !!stall)
                this.tick();
            return;
        }
        // The timer only sees the latest packet. During simulator catch-up,
        // consume intermediate observations before the next one replaces them.
        // Keep the regular cadence outside normal enroute flight.
        const { pilot, scenario } = run.route;
        // Commands are identified by their wall millisecond. A queued packet in
        // the same millisecond must never create an indistinguishable command.
        if (run.lastSent === Date.now())
            return;
        if (run.clockGap) {
            this.tick();
            return;
        }
        if (!pilot.manualHandover || scenario || pilot.flight.gainTrial || run.callbackAnchor || run.contactAnchor ||
            !['Climb', 'Cruise', 'Descent'].includes(pilot.progress?.stage ?? '') || (pilot.progress?.remainingM ?? 0) <= 18000 ||
            run.lastSimTime === null || t.routeSimTimeSec == null || t.nativeSampleSequence == null || t.nativeSampleSequence <= run.lastStamp)
            return;
        const advance = t.routeSimTimeSec - run.lastSimTime;
        if (advance >= .10 || (advance > 0 && (0, feedback_1.catchUpSignal)(t)))
            this.tick();
    }
    tick() {
        try {
            this.tickFrame();
        }
        catch (error) {
            const run = this.run, reason = 'Live Flight runtime error: ' + (error instanceof Error ? error.message : String(error));
            console.error(reason, error instanceof Error ? error.stack : '');
            if (run?.route) {
                const c = run.route.command;
                run.feedbackDiagnostics.dispatchFailure = { message: reason, stage: run.route.pilot.progress?.stage ?? null, initialize: c.initialize, inputs: { ...c.inputs }, ops: c.ops ? { engage: c.ops.engage, park: c.ops.park, tow: c.ops.tow, moment: c.ops.moment } : null };
                try {
                    run.route.audit.recordRejectedUpdate(this.bridge.status().telemetry, reason);
                }
                catch (e) {
                    console.error('Rejected frame capture failed', e);
                }
            }
            if (run)
                this.stop(reason, true);
            else if (this.pendingStop) {
                const report = this.pendingStop;
                report.gaps.push(reason);
                this.pendingStop = undefined;
                try {
                    (0, evidence_1.saveInterruptedEvidence)(report);
                }
                catch (e) {
                    console.error('Emergency report write failed', e);
                }
            }
        }
    }
    tickFrame() {
        this.checkStop();
        const run = this.run;
        if (!run)
            return;
        const now = Date.now(), sim = this.bridge.status(), plugin = sim.livePlugin;
        const placing = run.phase === 'positioning';
        // Simulator initialization can temporarily block the flight loop during scenery loading.
        if (placing && now - run.session > 180000)
            return this.stop('Scenery load timed out. Native terrain probe: ' + (sim.telemetry.routeSceneryStatus === 2 ? 'water' : sim.telemetry.routeSceneryStatus === 1 ? 'land' : 'no hit') + '. Check installed scenery.');
        if (now < run.lastTick || now - run.lastTick > 1500)
            return this.stop('Server clock or scheduler interrupted.');
        const elapsed = now - run.lastTick;
        run.lastTick = now;
        if (!placing || sim.telemetryFresh) {
            if (plugin &&
                run.session &&
                plugin.session === run.session &&
                ['failed', 'stopped'].includes(plugin.state))
                return this.stop('Plugin released the flight path (' + (0, feedback_1.nativeFaultName)(sim.telemetry.routeFault) + (sim.telemetry.routeFault === 9 ? ' / ' + (0, feedback_1.nativeControlFaultName)(sim.telemetry.routeControlFault) : '') + '). Check X-Plane and reload the flight.');
            if (sim.simPaused && run.session && !(placing && run.route?.command.initialize))
                return this.stop('X-Plane paused. Reload the flight before resuming.');
            const error = placing && run.route?.command.initialize && plugin?.state === 'placing' ? '' : blocked(sim);
            if (error)
                return this.stop(error);
            if (run.phase === 'tracking' || run.phase === 'predicting') {
                if (plugin?.session !== run.session || plugin.state !== 'tracking')
                    return this.stop('Native tracking confirmation lost.');
            }
        }
        let target;
        const playback = run.playback;
        if (run.route && playback) {
            const { pilot, command } = run.route;
            target = pilot.flight.path.sample(0);
            if (plugin?.session === run.session && plugin.state === 'tracking') {
                const issued = sim.telemetry.nativePathIssuedMs;
                const diag = run.feedbackDiagnostics;
                (0, recovery_fms_1.recordVerticalProfile)(diag, sim.telemetry, now - run.started, pilot.progress?.stage ?? 'unknown');
                const age = sim.lastHeartbeatAgeMs;
                const clock = sim.telemetry.routeSimTimeSec;
                if (sim.telemetry.routeClockReady !== 1 || sim.telemetry.routeSimRateSet !== 1 || sim.telemetry.routeGroundRateSet !== 1)
                    return this.stop('Simulator 1x clock lock lost.');
                if (sim.telemetry.simRate != null && Number.isFinite(sim.telemetry.simRate)) {
                    diag.minActualSimRate = Math.min(diag.minActualSimRate ?? sim.telemetry.simRate, sim.telemetry.simRate);
                    diag.maxActualSimRate = Math.max(diag.maxActualSimRate ?? sim.telemetry.simRate, sim.telemetry.simRate);
                }
                diag.finalSimRateSet = sim.telemetry.routeSimRateSet;
                diag.finalGroundRateSet = sim.telemetry.routeGroundRateSet;
                diag.clockCorrections = sim.telemetry.routeClockCorrections ?? 0;
                if (command.ops?.mcp) {
                    const status = sim.telemetry.routeMcpStatus ?? 0;
                    diag.mcpLastStatus = status;
                    diag.mcpLast = { speed: sim.telemetry.routeMcpSpeed ?? null, altitude: sim.telemetry.routeMcpAltitude ?? null, heading: sim.telemetry.routeMcpHeading ?? null, vertical: sim.telemetry.routeMcpVertical ?? null };
                }
                diag.blockedCommands = sim.telemetry.routeBlockedCommands ?? 0;
                const safeCommand = (!pilot.progress || ['Preparing', 'Loading FMS'].includes(pilot.progress.stage)) &&
                    command.inputs.throttle === 0 && command.inputs.brakes === 1 && command.inputs.gear === 1 &&
                    !command.ops?.engage && !command.ops?.tow && !command.ops?.moment && !command.ops?.park;
                const stationary = (0, feedback_1.stationaryLease)(sim.telemetry, safeCommand);
                diag.peakNativeLoopGapMs = Math.max(diag.peakNativeLoopGapMs ?? 0, sim.telemetry.routeLoopGapMs ?? 0);
                diag.peakNativeCommandGapMs = Math.max(diag.peakNativeCommandGapMs ?? 0, sim.telemetry.routeCommandGapMs ?? 0);
                diag.peakNativeLoopWorkUs = Math.max(diag.peakNativeLoopWorkUs ?? 0, sim.telemetry.routeLoopWorkUs ?? 0);
                diag.nativeHoldCount = Math.max(diag.nativeHoldCount ?? 0, sim.telemetry.routeHoldCount ?? 0);
                diag.nativeStaleCommands = Math.max(diag.nativeStaleCommands ?? 0, sim.telemetry.routeStaleCommands ?? 0);
                if (age != null)
                    diag.peakHeartbeatAgeMs = Math.max(diag.peakHeartbeatAgeMs, age);
                if (issued != null && issued <= now)
                    diag.peakAckAgeMs = Math.max(diag.peakAckAgeMs, now - issued);
                if (run.lastFeedback)
                    diag.maxFeedbackGapMs = Math.max(diag.maxFeedbackGapMs, now - run.lastFeedback);
                const reversePhase = pilot.progress?.rolloutControl?.reversePhase;
                const activeReverse = (command.inputs.reverse ?? 0) > 0 || (sim.telemetry.routeReverseDemand ?? 0) > 0 || reversePhase === 'deploying' || reversePhase === 'deployed' || reversePhase === 'stowing' || sim.telemetry.routeReverseState === 4;
                const stage = pilot.progress?.stage;
                const eligible = pilot.manualHandover && !run.route.scenario && !pilot.flight.gainTrial && !command.initialize && !command.ops?.engage && !activeReverse &&
                    pilot.flight.recoveryCircuit === 0 && pilot.flight.recoveryAttempts === 0 && pilot.flight.faultController.latest.mode === 'normal' &&
                    (pilot.progress?.remainingM ?? 0) > 18000;
                const t = sim.telemetry;
                const noteCallback = (action, reason) => {
                    const events = diag.callbackEvents ??= [];
                    const observation = run.callbackAnchor ?? run.clockGap;
                    if (events.length >= 64)
                        events.splice(0, 1);
                    events.push({ atMs: now - run.started, stage: stage ?? 'unknown', action, reason, heartbeatMs: age ?? null,
                        observationRemainingMs: observation ? observation.deadline - now : undefined,
                        simRate: t.simRate, previousClockSec: run.lastSimTime, previousSequence: run.lastStamp, anchorClockSec: run.clockGap?.clock,
                        ackAgeMs: issued == null ? null : now - issued, wallGapMs: now - run.lastFeedback,
                        sourceGapMs: t.nativeSampleTimeUs == null || run.lastNativeSource == null ? null : (t.nativeSampleTimeUs - run.lastNativeSource) / 1000,
                        simGapMs: clock == null || run.lastSimTime == null ? null : (clock - run.lastSimTime) * 1000,
                        nativeSourceUs: t.nativeSampleTimeUs, receivedAt: t.receivedAt, simClockSec: clock,
                        previousLoopWorkUs: t.routeLoopWorkUs, sceneryLoadAgeMs: t.routeSceneryLoadAgeMs, serverTickGapMs: elapsed,
                        nativeWindowMs: t.routeStallWindowMs, nativeWaitMs: t.routeStallWaitMs, nativeCommandAgeMs: t.routeStallAgeMs,
                        loopGapMs: t.routeStallMs ?? null, sequence: t.nativeSampleSequence ?? null });
                };
                // A resumed command has to be applied by this plugin before any
                // further control update. A repeated pending packet cannot renew it.
                if (run.callbackSent) {
                    // An ACK may already be in the bridge when the next scheduler
                    // tick runs. Use its receipt time, never extend silence or allow
                    // a late, stale or mismatched ACK to renew control.
                    const elapsed = now - run.callbackSent;
                    const timelyReceipt = age != null && Number.isFinite(age) && age >= 0 && age <= 150 && age <= elapsed + 1 && elapsed - age < 200;
                    const nativeAge = t.routeStallAgeMs;
                    const timelyApplication = nativeAge == null ? elapsed < 200 :
                        Number.isInteger(nativeAge) && nativeAge >= 0 && nativeAge < 200;
                    const identity = (0, feedback_1.nativeFrameIdentityIssue)(t, run.lastStamp, run.lastNativeSource);
                    const pending = !!t.routeStallMs;
                    if (elapsed < 0 || (pending ? elapsed >= 200 : !timelyReceipt || !timelyApplication) ||
                        t.routeFault !== 0 || t.routeControlFault !== 0 || t.routeActive !== 1 || identity) {
                        noteCallback('confirmation-failed', identity || (pending ? 'pending confirmation expired or faulted' :
                            !timelyReceipt ? 'late or stale receipt' : !timelyApplication ? 'invalid native delivery time' : 'native control unavailable'));
                        return this.stop('Enroute callback recovery lost native confirmation.');
                    }
                    if (pending)
                        return;
                    if (t.routeStallMs !== 0 || issued !== run.callbackSent || !run.sent.has(issued) || t.nativeSampleSequence <= run.lastStamp) {
                        noteCallback('confirmation-mismatch', 'applied command or observation identity mismatch');
                        return this.stop('Enroute callback command was not acknowledged.');
                    }
                    noteCallback('confirmed');
                    run.callbackSent = 0;
                    diag.callbackRecoveries = (diag.callbackRecoveries ?? 0) + 1;
                }
                let rejection;
                const callback = (0, feedback_1.callbackStep)(t, { stage, eligible: eligible && !run.clockGap && !run.contactAnchor && !run.recoverySince,
                    now, age, lastFeedback: run.lastFeedback, lastClock: run.lastSimTime, lastSequence: run.lastStamp, lastSource: run.lastNativeSource,
                    lastApplied: run.lastApplied, lastRecovery: run.lastClockGapRecovery, recoveries: diag.clockGapRecoveries ?? 0,
                    briefRecoveryAt: run.briefRecoveryAt, stableFrames: run.callbackStableFrames,
                    anchor: run.callbackAnchor, sent: run.sent }, reason => { rejection = reason; });
                if (callback === 'silent') {
                    if (!run.callbackSilent) {
                        noteCallback('heartbeat-silent');
                        run.callbackSilent = true;
                        run.warning = 'Enroute telemetry silent. Waiting for native clock evidence.';
                    }
                    diag.degradedTicks++;
                    return;
                }
                if (callback === 'stop' || (run.callbackSilent && callback === 'normal' && now - run.lastFeedback >= 450)) {
                    const reason = rejection ?? 'silence ended without a native stall marker';
                    noteCallback('rejected', reason);
                    return this.stop('Enroute callback recovery unavailable: ' + reason + '.');
                }
                run.callbackSilent = false;
                if (callback === 'anchor') {
                    const paired = run.lastClockGapRecovery > 0 && now - run.lastClockGapRecovery < 10000;
                    const window = (0, feedback_1.callbackWindow)(t, run.lastSimTime, paired);
                    run.callbackAnchor = { clock: clock, sequence: t.nativeSampleSequence, source: t.nativeSampleTimeUs, ack: issued,
                        deadline: Math.min(now - (age ?? 0) - (t.routeStallWaitMs ?? 0) + window, run.lastFeedback + 1250), telemetry: { ...t } };
                    noteCallback('callback-gap');
                    run.warning = 'Native callbacks resumed. Checking independent simulator observations.';
                    return;
                }
                if (callback === 'wait') {
                    const waiting = (age ?? 0) >= feedback_1.CALLBACK_OBSERVATION_MS ? 'continued-silence' : 'waiting';
                    if (diag.callbackEvents?.at(-1)?.action !== waiting)
                        noteCallback(waiting);
                    return;
                }
                // The stale pre-stall ACK identifies the last applied command only.
                // callbackStep already checked its origin and two fresh observations.
                const resumed = callback === 'resume' ? run.callbackAnchor : null;
                const rawProblem = resumed ? '' : (issued != null && issued < run.lastApplied ? 'Regressed command acknowledgement' :
                    (0, feedback_1.feedbackIssue)(sim.telemetry, now, age, run.sent, run.lastStamp)) ||
                    (0, feedback_1.nativeFrameIdentityIssue)(sim.telemetry, run.lastStamp, run.lastNativeSource, stationary && !!run.recoverySince) ||
                    (activeReverse ? (0, feedback_1.reverseFrameIssue)(sim.telemetry, run.lastStamp, run.lastNativeSource, issued == null ? undefined : run.sentReverse.get(issued)) : '');
                const contactContext = { stage: pilot.progress?.stage, now, lastFeedback: run.lastFeedback, age, activeReverse, brakeRequest: command.inputs.brakes, spoilerRequest: command.inputs.spoiler };
                const contactPending = !rawProblem && pilot.manualHandover && (sim.telemetry.nativeSampleSequence ?? -1) > run.lastStamp && (0, feedback_1.deferContactDisagreement)(sim.telemetry, contactContext);
                const problem = rawProblem || (contactPending ? 'Near-ground contact observations disagree' : '');
                if (!run.lastFeedback && !run.feedbackStarted)
                    run.feedbackStarted = now;
                const isolated = run.contactAnchor;
                const expired = !!run.recoveryDeadline && now >= run.recoveryDeadline;
                const inStep = expired && !problem && isolated && run.recoveryDeadline === run.lastFeedback + 180 &&
                    (0, feedback_1.resolvedRolloutFrame)(sim.telemetry, contactContext, isolated, run.lastSimTime, run.lastNativeSource, pilot.flight.reverseAttempt);
                const outsideStep = clock != null && run.lastSimTime !== null && clock - run.lastSimTime > .2005;
                const releaseIssue = isolated && !problem && !inStep && (expired || outsideStep) &&
                    run.recoveryDeadline === run.lastFeedback + 180 && !run.clockGap && pilot.flight.canRebaseMainRelease &&
                    !run.route.scenario && !pilot.flight.gainTrial && !command.initialize && !command.ops?.engage && command.inputs.throttle === 0
                    ? (0, feedback_1.releaseRebaseIssue)(sim.telemetry, contactContext, isolated, run.lastSimTime, run.lastNativeSource, pilot.flight.reverseAttempt)
                    : undefined;
                const rebaseRelease = releaseIssue === '';
                const resolved = inStep || rebaseRelease;
                if (contactPending || isolated) {
                    const t = sim.telemetry;
                    const events = diag.contactEvents ??= [];
                    if (events.length < 32 && (!contactPending || t.nativeSampleSequence !== run.lastIsolatedContactSequence)) {
                        events.push({ gapMs: now - run.lastFeedback, sourceUs: t.nativeSampleTimeUs ?? null,
                            issuedMs: issued ?? null, attempt: t.routeReverseAttempt ?? null, sequence: t.nativeSampleSequence ?? null, clock: clock ?? null,
                            ground: t.onGround ?? null, wheels: (0, gear_evidence_1.gearContact)(t) ?? null, forces: (0, gear_evidence_1.wheelForceObservation)(t),
                            simGapMs: clock != null && run.lastSimTime != null ? (clock - run.lastSimTime) * 1000 : undefined,
                            sourceGapMs: t.nativeSampleTimeUs != null && run.lastNativeSource != null ? (t.nativeSampleTimeUs - run.lastNativeSource) / 1000 : undefined,
                            controlStepSec: rebaseRelease ? 0 : undefined, reason: rebaseRelease ? 'Verified airborne release, zero integration' : problem || releaseIssue,
                            brakeRequest: contactContext.brakeRequest, spoilerRequest: contactContext.spoilerRequest,
                            brakes: [t.leftBrakeRatio ?? null, t.rightBrakeRatio ?? null], spoiler: t.speedbrakeRatio ?? null,
                            pitch: t.pitchDegrees ?? null, pitchRate: t.pitchRateDegreesPerSecond ?? null, aglFt: t.aglFeet ?? null, mslVelocityMps: t.mslVelocityMps ?? null,
                            status: expired && !resolved ? 'expired' : problem ? 'isolated' : 'candidate' });
                    }
                }
                if (expired && isolated && !resolved) {
                    const reason = 'Near-ground contact recovery expired after ' + (now - run.lastFeedback) + ' ms. ' + (problem || releaseIssue || 'No coherent wheel and clock observation within the controller interval.');
                    run.route.audit.recordRejectedUpdate(sim.telemetry, reason);
                    return this.stop(reason);
                }
                if (expired && !resolved)
                    return this.stop('Physics feedback lost: recovery deadline expired' + (problem ? ' (' + problem + ')' : ' before fresh feedback') + '.');
                if (run.clockGap && (now >= run.clockGap.deadline || problem)) {
                    const reason = 'Short enroute clock recovery failed: ' + (problem || 'fresh observation deadline expired');
                    noteCallback('clock-rejected', reason);
                    run.route.audit.recordRejectedUpdate(sim.telemetry, reason);
                    return this.stop(reason);
                }
                if (problem) {
                    if (contactPending && (!run.recoverySince || isolated)) {
                        const seq = sim.telemetry.nativeSampleSequence, source = sim.telemetry.nativeSampleTimeUs;
                        if (isolated && (seq < isolated.sequence || source < isolated.source || issued < isolated.ack || clock < isolated.clock ||
                            (seq === isolated.sequence) !== (source === isolated.source)))
                            return this.stop('Physics feedback lost: isolated contact identity regressed.');
                        const layout = (0, feedback_1.unloadedLayout)(sim.telemetry, contactContext, pilot.flight.reverseAttempt);
                        const prevClock = isolated?.clock ?? run.lastSimTime, prevSource = isolated?.source ?? run.lastNativeSource;
                        const continuous = prevClock != null && prevSource != null && (0, feedback_1.releaseClockStep)(prevClock, prevSource, clock, source) &&
                            (!isolated || isolated.unloadedLayout === layout);
                        if (!isolated || seq !== isolated.sequence)
                            run.contactAnchor = { sequence: seq, source, clock: clock, ack: issued, unloadedLayout: continuous ? layout : undefined };
                    }
                    else
                        run.contactAnchor = null;
                    const initial = !run.lastFeedback;
                    if (!run.recoverySince) {
                        run.recoverySince = now;
                        if (diag.events.length < 64)
                            diag.events.push({ atMs: now - run.started, state: 'degraded', detail: problem });
                    }
                    diag.degradedTicks++;
                    const discarded = !initial && pilot.manualHandover && (0, feedback_1.discardReorderedFrame)(sim.telemetry, { now, age, lastFeedback: run.lastFeedback, lastSequence: run.lastStamp, lastSource: run.lastNativeSource, lastApplied: run.lastApplied, sent: run.sent, activeReverse });
                    const mode = discarded || contactPending ? 'observe-only' : (0, feedback_1.recoveryMode)(sim.telemetry, age, now - (initial ? run.feedbackStarted : run.recoverySince), initial ? 0 : now - run.lastFeedback, problem, initial, safeCommand);
                    if (mode === 'stop')
                        return this.stop('Physics feedback lost: ' + problem + '.');
                    const deadline = initial ? run.feedbackStarted + 2500 : run.lastFeedback + (discarded || contactPending ? 180 : mode === 'brake-hold' ? 1800 : 450);
                    if (discarded)
                        diag.discardedReorderedFrames = (diag.discardedReorderedFrames ?? 0) + 1;
                    if (contactPending)
                        run.contactInterrupted = true;
                    if (contactPending && run.lastIsolatedContactSequence !== sim.telemetry.nativeSampleSequence) {
                        run.lastIsolatedContactSequence = sim.telemetry.nativeSampleSequence ?? -1;
                        diag.isolatedContactFrames = (diag.isolatedContactFrames ?? 0) + 1;
                    }
                    run.recoveryDeadline = run.recoveryDeadline ? Math.min(run.recoveryDeadline, deadline) : deadline;
                    run.warning = 'Physics feedback recovering (' + mode + '): ' + problem + '.';
                    // In motion, no stale command can refresh the independent native watchdog.
                    if (mode === 'observe-only')
                        return;
                    pilot.flight.resetPreparation();
                    if (now - run.lastSent < 100)
                        return;
                    target = run.target ?? target;
                }
                else {
                    try {
                        const stamp = sim.telemetry.nativeSampleSequence;
                        if (run.lastSent === now && !stationary)
                            return;
                        if (run.lastStamp === stamp) {
                            if (!stationary || run.recoverySince || now - run.lastSent < 100)
                                return;
                            diag.stationaryKeepalives = (diag.stationaryKeepalives ?? 0) + 1;
                            target = run.target ?? target;
                        }
                        else {
                            const recovering = !!run.recoverySince;
                            const gap = run.lastFeedback ? now - run.lastFeedback : 0;
                            if (stationary && (recovering || gap > 300))
                                pilot.flight.resetPreparation();
                            const resetClock = !run.lastFeedback || (stationary && (recovering || gap > 300));
                            // Resynchronize to the coherent measurement only, never integrate
                            // over a contradictory contact or manufacture intermediate frames.
                            const skippedRelease = rebaseRelease ? clock - run.lastSimTime : 0;
                            let previousClock = rebaseRelease ? clock : run.lastSimTime;
                            let recoveredClockGap = 0;
                            if (resumed) {
                                if (previousClock === null)
                                    throw Error('Missing pre-stall clock.');
                                recoveredClockGap = resumed.clock - previousClock;
                                previousClock = resumed.clock;
                                pilot.flight.rebaseShortFeedbackGap(resumed.telemetry);
                                noteCallback('fresh-command');
                                run.callbackAnchor = null;
                                const paired = run.lastClockGapRecovery > 0 && now - run.lastClockGapRecovery < 10000;
                                run.briefRecoveryAt = !paired && resumed.telemetry.routeStallMs <= 450 && recoveredClockGap <= .10025 ? now : 0;
                                run.callbackStableFrames = 0;
                                run.callbackSent = now;
                            }
                            else if (run.clockGap || (!resetClock && clock != null && previousClock !== null && clock - previousClock > .2005)) {
                                const mode = (0, feedback_1.enrouteGapStep)(sim.telemetry, { stage, eligible, now, age, lastFeedback: run.lastFeedback, lastClock: previousClock, lastSequence: run.lastStamp, lastSource: run.lastNativeSource, lastApplied: run.lastApplied, lastRecovery: run.lastClockGapRecovery, recoveries: diag.clockGapRecoveries ?? 0, anchor: run.clockGap });
                                if (mode === 'stop') {
                                    const reason = 'Simulator control interval exceeds observed controller limit (short enroute recovery unavailable).';
                                    noteCallback('clock-rejected', reason);
                                    throw Error(reason);
                                }
                                if (mode === 'anchor') {
                                    run.clockGap = { clock: clock, sequence: stamp, source: sim.telemetry.nativeSampleTimeUs, ack: issued, deadline: Math.min(run.lastFeedback + 450, run.recoveryDeadline || Infinity), telemetry: { ...sim.telemetry } };
                                    noteCallback('clock-anchor');
                                    diag.clockGapAttempts = (diag.clockGapAttempts ?? 0) + 1;
                                    if (diag.events.length < 64)
                                        diag.events.push({ atMs: now - run.started, state: 'clock-gap-hold', detail: 'Observe-only clock gap ' + ((clock - previousClock) * 1000).toFixed(3) + ' ms in ' + stage });
                                    run.warning = 'Short enroute clock gap: awaiting independent fresh feedback.';
                                    return;
                                }
                                if (mode === 'wait')
                                    return;
                                if ((mode === 'resume' || mode === 'rebase') && run.clockGap) {
                                    const useCurrent = mode === 'rebase';
                                    const baseline = useCurrent ? clock : run.clockGap.clock;
                                    recoveredClockGap = baseline - previousClock;
                                    previousClock = baseline;
                                    noteCallback(useCurrent ? 'clock-rebase' : 'clock-resume');
                                    pilot.flight.rebaseShortFeedbackGap(useCurrent ? t : run.clockGap.telemetry);
                                }
                            }
                            const dt = (0, feedback_1.controllerClockStep)(clock, previousClock, resetClock);
                            // A new UDP packet does not imply that simulator physics advanced.
                            // Never run a second phase transition on the same physics instant.
                            if (run.lastSimTime !== null && clock === run.lastSimTime)
                                return;
                            if (!resetClock && previousClock != null && clock - previousClock > 0.2)
                                diag.clockClampedSteps = (diag.clockClampedSteps ?? 0) + 1;
                            run.lastSimTime = clock;
                            diag.simulatedSeconds = (diag.simulatedSeconds ?? 0) + dt;
                            if (sim.telemetry.routeFmsLegSync === 2) {
                                diag.fmsLegPendingSamples = (diag.fmsLegPendingSamples ?? 0) + 1;
                                diag.fmsLegPendingSeconds = (diag.fmsLegPendingSeconds ?? 0) + dt;
                            }
                            else
                                diag.fmsLegPendingSeconds = 0;
                            diag.maxFmsLegPendingSeconds = Math.max(diag.maxFmsLegPendingSeconds ?? 0, diag.fmsLegPendingSeconds ?? 0);
                            // Setup is a one-way session phase. A fresh acknowledgement from
                            // the acquired native route ends the setup request permanently.
                            // The original start geometry and all other identity fields stay fixed.
                            if (command.initialize && sim.telemetry.routeActive === 1 && ((sim.telemetry.routeChecks ?? 0) & 1) === 1)
                                command.initialize = false;
                            if (isolated) {
                                if (stamp <= isolated.sequence || sim.telemetry.nativeSampleTimeUs <= isolated.source || clock <= isolated.clock || issued < isolated.ack)
                                    throw Error('Fresh post-isolation native feedback unavailable.');
                                run.contactAnchor = null;
                            }
                            if (run.contactInterrupted)
                                pilot.flight.interruptContactDwell(skippedRelease);
                            run.contactInterrupted = false;
                            target = pilot.update(sim.telemetry, dt);
                            if (rebaseRelease && (pilot.progress?.stage !== 'Landing bounce' || pilot.inputs.brakes !== 0 ||
                                pilot.inputs.spoiler !== 0 || pilot.inputs.throttle !== 0 || pilot.inputs.reverse !== undefined))
                                throw Error('Main release did not clear ground commands.');
                            if (resumed || recoveredClockGap > 0) {
                                diag.clockGapRecoveries = (diag.clockGapRecoveries ?? 0) + 1;
                                diag.clockGapSkippedSeconds = (diag.clockGapSkippedSeconds ?? 0) + recoveredClockGap;
                                diag.maxRecoveredClockGapMs = Math.max(diag.maxRecoveredClockGapMs ?? 0, recoveredClockGap * 1000);
                                run.lastClockGapRecovery = now;
                                run.clockGap = null;
                                if (diag.events.length < 64)
                                    diag.events.push({ atMs: now - run.started, state: 'clock-gap-recovered', detail: 'Fresh independently timed observation; skipped ' + (recoveredClockGap * 1000).toFixed(3) + ' ms of controller integration' });
                            }
                            if (run.route.scenario) {
                                const { scenario, recovery, audit } = run.route;
                                scenario.step(sim.telemetry, pilot.progress, clock);
                                recovery?.update(sim.telemetry, pilot.progress, scenario.report, pilot.flight);
                                audit.report.arrival = pilot.flight.plan.arrival.name;
                            }
                            run.lastStamp = stamp;
                            if (sim.telemetry.nativeSampleTimeUs != null)
                                run.lastNativeSource = sim.telemetry.nativeSampleTimeUs;
                            run.lastApplied = issued;
                            if (run.briefRecoveryAt && !resumed) {
                                if (recovering || gap > 150 || run.lastClockGapRecovery !== run.briefRecoveryAt)
                                    run.briefRecoveryAt = 0;
                                else
                                    run.callbackStableFrames++;
                            }
                            run.lastFeedback = now;
                            if (recovering) {
                                diag.recoveries++;
                                if (diag.events.length < 64)
                                    diag.events.push({ atMs: now - run.started, state: 'recovered', detail: 'Fresh authenticated feedback' });
                                run.recoverySince = 0;
                                run.recoveryDeadline = 0;
                            }
                            run.warning = '';
                            if (command.ops?.mcp && command.ops.knots >= 100) {
                                diag.mcpSamples = (diag.mcpSamples ?? 0) + 1;
                                if (sim.telemetry.routeMcpStatus === 15)
                                    diag.mcpVerifiedSamples = (diag.mcpVerifiedSamples ?? 0) + 1;
                            }
                            run.route.audit.record(sim.telemetry, pilot.progress, now, issued, run.sentReverse.get(issued));
                            const report = run.route.audit.report;
                            if (pilot.manualHandover && pilot.flight.recoveryAttempts > 0) {
                                report.normalRecovery ??= { revision: 'normal-recovery-1', attempts: 0, decisions: [], fmsOriginalOnly: false };
                                report.normalRecovery.attempts = pilot.flight.recoveryAttempts;
                            }
                            if (run.route.normalRecovery) {
                                const monitor = run.route.normalRecovery, old = pilot.flight.plan.arrival.name;
                                const alternate = monitor.update(sim.telemetry, pilot.progress, pilot.flight);
                                report.normalRecovery = { revision: 'normal-recovery-1', attempts: pilot.flight.recoveryAttempts, decisions: monitor.decisions.slice(), fmsOriginalOnly: report.normalRecovery?.fmsOriginalOnly ?? false };
                                if (alternate) {
                                    report.originalArrival ??= old;
                                    report.arrival = alternate.name;
                                    if (report.manualHandover)
                                        report.manualHandover.runway = alternate;
                                    if (pilot.fms.length) {
                                        report.normalRecovery.fmsOriginalOnly = true;
                                        report.verified = false;
                                        report.recoveryFms = pilot.fmsTransfers;
                                        pilot.recoveryRouteChanged(sim.telemetry);
                                        report.fmsExpected = pilot.fms.length;
                                    }
                                }
                                if (report.normalRecovery.fmsOriginalOnly && !pilot.fmsPending && pilot.fmsTransfers.at(-1)?.confirmed != null) {
                                    report.normalRecovery.fmsOriginalOnly = false;
                                    report.verified = true;
                                }
                            }
                            if (sim.telemetry.routeEnvironmentSet === 1)
                                report.environmentVerified = true;
                            if (sim.telemetry.routeSceneryStatus === 1)
                                report.sceneryDrySamples = (report.sceneryDrySamples ?? 0) + 1;
                            else if (sim.telemetry.routeSceneryStatus === 2)
                                report.sceneryWetSamples = (report.sceneryWetSamples ?? 0) + 1;
                            else if (sim.telemetry.routeSceneryStatus === 0)
                                report.sceneryMissingSamples = (report.sceneryMissingSamples ?? 0) + 1;
                        }
                    }
                    catch (e) {
                        run.route.audit.recordRejectedUpdate(sim.telemetry, e.message);
                        if (run.route.scenario && pilot.progress && pilot.flight.faultController.latest.mode === 'stop-required')
                            run.route.scenario.observeTerminal(sim.telemetry, pilot.progress, clock);
                        return this.stop(e.message);
                    }
                    command.inputs = { ...pilot.inputs };
                    if (pilot.finished) {
                        if (pilot.manualHandover) {
                            const r = run.route.audit.report, m = r.manualHandover;
                            if (!m || !pilot.progress || !(0, manual_handover_1.manualHandoverReady)(m.runway, sim.telemetry)) {
                                pilot.finished = false;
                                return this.stop('Manual pilot handover state not verified.');
                            }
                            m.position = { lat: pilot.progress.actual.lat, lon: pilot.progress.actual.lon };
                            m.speedKt = sim.telemetry.groundSpeedKnots;
                            m.handoverRequested = true;
                            return this.stop('Low-speed pilot handover requested.', false, true);
                        }
                        if (pilot.exitOnly) {
                            const r = run.route.audit.report;
                            if (!r.runwayExit || !pilot.progress || !pilot.exitPlan || (0, surface_2.runwayExitClearance)(pilot.exitPlan.runways, pilot.progress.actual) < 0) {
                                pilot.finished = false;
                                return this.stop('Runway clearance not verified.');
                            }
                            r.runwayExit.position = { lat: pilot.progress.actual.lat, lon: pilot.progress.actual.lon };
                            r.runwayExit.exit = pilot.selectedRunwayExit;
                            r.runwayExit.path = pilot.selectedExitPath;
                            r.runwayExit.handoverRequested = true;
                            return this.stop('Runway vacated. Pilot handover requested.', false, true);
                        }
                        return this.stop('Route complete. Aircraft stopped on runway. Reload before resuming.');
                    }
                }
            }
            playback.at = target.at;
            if (playback.weather)
                target.weather = (0, weather_1.weatherAt)(playback.weather, target.at);
            run.source = { ...run.selected, ...target };
        }
        else if (playback) {
            const { leg, weather, rate, paused } = playback;
            if (run.phase === 'tracking' && !paused) {
                if (playback.at >= leg.info.end) {
                    // Hold the final fix long enough for native and display updates.
                    if (now - run.endTime >= 400)
                        return this.stop('Replay complete. Reload the flight before resuming.');
                }
                else {
                    playback.at = Math.min(leg.info.end, playback.at + elapsed * rate);
                    if (playback.at === leg.info.end)
                        run.endTime = now;
                }
            }
            target = (0, trajectory_1.reconstruct)(playback.path, playback.at);
            run.source = { ...run.selected, ...target };
            target.rate = paused || playback.at === leg.info.end || run.phase !== 'tracking' ? 0 : rate;
            if (weather)
                target.weather = (0, weather_1.weatherAt)(weather, playback.at);
        }
        else {
            if (now >= run.nextPoll && !run.pending) {
                run.nextPoll = now + source_1.POLL_MS;
                void this.poll(run);
            }
            if (now - (run.source?.at ?? run.started) > source_1.FRESH_MS)
                return this.stop('ADS-B position expired.');
            const sample = run.path.sample(now);
            if (!sample) {
                if (run.session || now - run.started > 22000)
                    this.stop('Not enough timely ADS-B observations.');
                return;
            }
            if (sample.mslM < 0 || Math.abs(sample.lat) > 85)
                return this.stop('Outside the supported airborne range.');
            target = { ...sample, systems: (0, systems_1.estimate)(sample, run.target ?? undefined) };
        }
        if (!run.session)
            run.session = now;
        run.target = target;
        if (plugin?.session === run.session && plugin.state === 'tracking' && (!run.route || run.lastFeedback)) {
            run.phase = target.at > run.source.at ? 'predicting' : 'tracking';
        }
        else {
            run.phase = 'positioning';
            // Avoid filling the UDP receive queue while X-Plane loads scenery.
            if (!sim.telemetryFresh || (sim.lastHeartbeatAgeMs ?? 0) > (run.route && run.recoverySince && plugin?.state === 'tracking' ? 1800 : 500))
                return;
            if (now - run.session > 3000 && plugin?.session !== run.session)
                return this.stop('Plugin did not acknowledge positioning. Check the clocks and plugin version.');
        }
        // Let tick() archive rejected frames. Only successfully dispatched
        // requests may participate in subsequent acknowledgement matching.
        if (run.route)
            this.bridge.liveFrame(run.session, now, target, run.route.command);
        else
            this.bridge.liveFrame(run.session, now, target);
        run.lastSent = now;
        run.sent.set(now, target);
        if (run.sent.size > 100)
            run.sent.delete(run.sent.keys().next().value);
        if (run.route) {
            const inputs = run.route.command.inputs;
            run.sentReverse.set(now, { reverse: inputs.reverse ?? 0, attempt: inputs.reverseAttempt ?? 0 });
            if (run.sentReverse.size > 100)
                run.sentReverse.delete(run.sentReverse.keys().next().value);
        }
    }
}
exports.LiveSession = LiveSession;
function newRun(owner, selected, sim) {
    return {
        owner,
        selected,
        sent: new Map(),
        endTime: 0,
        lastStamp: -1,
        lastNativeSource: null,
        lastIsolatedContactSequence: -1,
        contactAnchor: null,
        contactInterrupted: false,
        sentReverse: new Map(),
        lastFeedback: 0,
        lastSimTime: null,
        briefRecoveryAt: 0,
        callbackStableFrames: 0,
        callbackSilent: false,
        callbackAnchor: null,
        callbackSent: 0,
        clockGap: null,
        lastClockGapRecovery: 0,
        feedbackStarted: 0,
        recoverySince: 0,
        recoveryDeadline: 0,
        lastApplied: 0,
        lastSent: 0,
        feedbackDiagnostics: { peakHeartbeatAgeMs: 0, peakAckAgeMs: 0, maxFeedbackGapMs: 0, degradedTicks: 0, recoveries: 0, events: [], nativeLinkStart: sim.nativeLinkDiagnostics },
        route: null,
        playback: null,
        phase: 'buffering',
        path: new trajectory_1.Trajectory(),
        started: Date.now(),
        lastTick: Date.now(),
        session: 0,
        nextPoll: 0,
        pending: false,
        warning: '',
        source: null,
        target: null,
    };
}
//# sourceMappingURL=session.js.map