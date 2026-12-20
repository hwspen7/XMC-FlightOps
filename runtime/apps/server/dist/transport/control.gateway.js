"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var ControlGateway_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ControlGateway = void 0;
const session_1 = require("../live-flight/session");
const common_1 = require("@nestjs/common");
const controller_session_1 = require("./controller-session");
const flight_package_1 = require("../flight-recording/flight-package");
const flight_recorder_1 = require("../flight-recording/flight-recorder");
const websockets_1 = require("@nestjs/websockets");
const ws_1 = require("ws");
const control_service_1 = require("../control/control.service");
const settings_1 = require("../configuration/settings");
const xplane_service_1 = require("../xplane/xplane.service");
const control_phase_1 = require("./control-phase");
let ControlGateway = ControlGateway_1 = class ControlGateway {
    control;
    simulator;
    live;
    lastPing = 0;
    pong = new WeakMap();
    logger = new common_1.Logger(ControlGateway_1.name);
    clock = setInterval(() => this.tick(), 50);
    lastStatusAt = 0;
    sentReport = new WeakMap();
    lastFlightReport(client, data) {
        if (!this.live.isPaired(client) && !this.validPairing(client, data)) {
            this.notice(client, 'Check the server pairing code.', 'error');
            return;
        }
        this.live.pairReportViewer(client);
        this.sentReport.delete(client);
        if (!this.live.status(client).evidence)
            this.notice(client, 'No stopped physics report available on this server.', 'error');
        this.sendStatus(client);
    }
    attempts = new WeakMap();
    session = new controller_session_1.ControllerSession();
    sessionClient = null;
    recording = new flight_recorder_1.FlightRecorder();
    flightPackage = new flight_package_1.FlightPackageRecorder(undefined, message => this.logger.log(message));
    detachSnapshot;
    server;
    constructor(control, simulator) {
        this.control = control;
        this.simulator = simulator;
        this.live = new session_1.LiveSession(this.simulator);
        // Capture every accepted native packet; polling is only for legacy UDP and link maintenance.
        this.detachSnapshot = this.simulator.onNativeSnapshot?.(status => {
            this.live.onCallbackSnapshot(status);
            this.flightPackage.capture(status, this.control.metrics(), Date.now(), this.live.reference(status));
        });
    }
    handleConnection(client) {
        this.pong.set(client, Date.now());
        client.on?.('pong', () => this.pong.set(client, Date.now()));
        this.sendStatus(client);
    }
    handleDisconnect(client) {
        if (this.live.isOwner(client))
            this.live.stop('Live Flight console disconnected.');
        if (this.sessionClient === client)
            this.sessionClient = null;
        if (this.control.suspend(client)) {
            this.logger.warn('Controller connection lost; requested simulator pause');
            this.broadcastStatus();
        }
    }
    onRejoin(client, data) {
        const ticket = data && typeof data === 'object' ? data.ticket : null;
        const replacement = this.session.rejoin(ticket);
        if (!replacement) {
            this.send(client, 'session', { restored: false });
            return;
        }
        // If Safari left a stale WebSocket on the server, do not transfer an
        // active aircraft override to an uncalibrated page. Pause it first.
        if (this.control.isArmed())
            this.control.suspend();
        this.sessionClient = client;
        this.send(client, 'session', { restored: true, ticket: replacement });
        this.sendStatus(client);
        this.broadcastStatus();
    }
    async liveDirectory(client, data) {
        if (!this.live.isPaired(client) && !this.validPairing(client, data)) {
            this.send(client, 'live-directory', { aircraft: [], error: 'Invalid pairing code or too many attempts. Check the server console.' });
            return;
        }
        try {
            const aircraft = await this.live.directory(client);
            this.send(client, 'live-directory', { aircraft });
        }
        catch (error) {
            this.send(client, 'live-directory', { aircraft: [], error: error instanceof Error ? error.message : 'Search failed.' });
        }
    }
    async catalog(client, data) {
        try {
            if (!this.live.isPaired(client) && !this.validPairing(client, data))
                throw new Error('Check the server pairing code.');
            this.send(client, 'flight-catalog', await this.live.search(client, (data ?? {})));
        }
        catch (e) {
            this.send(client, 'flight-catalog', { rows: [], days: [], count: 0, offset: 0, error: e instanceof Error ? e.message : 'Search failed.' });
        }
    }
    async history(client, data) {
        const token = data?.planRequestId;
        const correlation = typeof token === 'string' && /^[a-f0-9-]{36}$/i.test(token) ? { planRequestId: token } : {};
        try {
            if (!this.live.isPaired(client) && !this.validPairing(client, data))
                throw new Error('Check the server pairing code.');
            const legs = await this.live.history(client, (data ?? {}));
            this.send(client, 'flight-history', { legs, ...correlation });
        }
        catch (e) {
            this.send(client, 'flight-history', { legs: [], ...correlation, error: e instanceof Error ? e.message : 'Trace unavailable.' });
        }
    }
    async weather(client, id) {
        if (typeof id !== 'string' || id.length > 64)
            return;
        try {
            const samples = await this.live.conditions(client, id);
            this.send(client, 'flight-weather', { id, samples });
        }
        catch (e) {
            this.send(client, 'flight-weather', { id, error: e instanceof Error ? e.message : 'Weather unavailable.' });
        }
    }
    goAround(client) {
        const error = this.live.goAround(client);
        if (error)
            this.notice(client, error, 'error');
        this.broadcastStatus();
    }
    routeStart(client, data) {
        const error = this.control.isArmed() ? 'Disarm the mobile controller first.' :
            this.live.fly(client, (data ?? {}));
        if (error)
            this.notice(client, error, 'error');
        this.broadcastStatus();
    }
    replayStart(client, data) {
        const error = this.control.isArmed() ? 'Disarm the mobile controller first.' :
            this.live.replay(client, (data ?? {}));
        if (error)
            this.notice(client, error, 'error');
        this.broadcastStatus();
    }
    replayControl(client, data) {
        const error = this.live.adjust(client, (data ?? {}));
        if (error)
            this.notice(client, error, 'error');
        this.broadcastStatus();
    }
    liveStart(client, data) {
        const error = this.control.isArmed() ? 'Disarm the mobile controller first.' : this.live.start(client, data);
        if (error)
            this.notice(client, error, 'error');
        this.broadcastStatus();
    }
    liveStop(client) {
        if (this.live.isOwner(client))
            this.live.stop('Synchronization stopped by the operator.');
        this.broadcastStatus();
    }
    validPairing(client, data) {
        const now = Date.now(), previous = this.attempts.get(client);
        const attempts = previous && now - previous.windowStart < 60_000 ? previous : { count: 0, windowStart: now };
        attempts.count++;
        this.attempts.set(client, attempts);
        if (attempts.count > 5 || !data || typeof data !== 'object' ||
            !('pairingCode' in data) || data.pairingCode !== settings_1.settings.pairingCode)
            return false;
        this.attempts.delete(client);
        return true;
    }
    onArm(client, data) {
        if (this.live.active || ['placing', 'tracking'].includes(this.simulator.status().livePlugin?.state ?? '')) {
            this.notice(client, 'Live Flight owns the player aircraft.', 'error');
            return;
        }
        const alreadyPaired = this.sessionClient === client;
        if (!alreadyPaired && !this.validPairing(client, data)) {
            this.notice(client, 'Invalid pairing code or too many attempts. Try again shortly.', 'error');
            return;
        }
        if (settings_1.settings.outputEnabled && !this.simulator.status().reachable) {
            this.notice(client, 'X-Plane has not responded to the simulator probe', 'error');
            return;
        }
        if (!this.control.arm(client)) {
            this.notice(client, 'Another controller is already armed', 'error');
            return;
        }
        if (!alreadyPaired) {
            this.sessionClient = client;
            this.send(client, 'session', { restored: true, ticket: this.session.issue() });
        }
        this.logger.log('Controller armed');
        this.broadcastStatus();
    }
    onFrame(client, data) {
        this.control.accept(client, data);
    }
    onThrottle(client, value) {
        if (!this.control.throttle(client, value))
            this.notice(client, 'Throttle command not accepted. Check arm and simulator output.', 'error');
    }
    onAuxiliary(client, action) {
        if (!this.control.auxiliary(client, action))
            this.notice(client, 'Flight control command not accepted.', 'error');
    }
    onPedal(client, data) {
        if (!this.control.pedal(client, data)) {
            // Silent on rate-limited inputs: no modal notices during flight.
        }
    }
    onRecordingStart(client) {
        if (!this.control.isOwner(client))
            return;
        this.recording.start();
        this.broadcastStatus();
    }
    onRecordingStop(client) {
        if (this.sessionClient !== client)
            return;
        this.recording.stop();
        this.broadcastStatus();
    }
    onRecordingExport(client) {
        if (this.sessionClient !== client || this.control.isArmed() || this.recording.status().active)
            return;
        this.send(client, 'recording-csv', { filename: 'xplane-flight-recording.csv', csv: this.recording.csv() });
    }
    onSuspend(client) {
        if (this.control.suspend(client)) {
            this.logger.warn('Controller interrupted; requested simulator pause');
            this.broadcastStatus();
        }
    }
    onResume(client) {
        if (!this.control.resume(client)) {
            this.notice(client, 'Resume requires a recent motion sample, confirmed native control and a plugin-owned pause.', 'error');
        }
    }
    onDisarm(client) {
        if (this.control.disarm(client)) {
            this.logger.log('Controller disarmed');
            this.broadcastStatus();
        }
    }
    tick() {
        if (Date.now() - this.lastPing >= 3000 && this.server) {
            this.lastPing = Date.now();
            for (const client of this.server.clients) {
                if (Date.now() - (this.pong.get(client) ?? 0) > 10000)
                    client.terminate();
                else if (client.readyState === ws_1.WebSocket.OPEN)
                    client.ping();
            }
        }
        this.live.tick();
        const snapshot = this.simulator.status();
        if (snapshot.transport !== 'native' || !snapshot.telemetryFresh || !this.detachSnapshot)
            this.flightPackage.capture(snapshot, this.control.metrics());
        if (this.recording.status().active) {
            this.recording.capture(this.simulator.status(), this.control.metrics());
            if (!this.control.isArmed())
                this.recording.stop();
        }
        if (this.control.checkTimeout()) {
            this.logger.warn('Controller timed out; requested simulator pause and released override');
            this.broadcastStatus();
        }
        const owner = this.control.currentOwner();
        const authorityFailure = this.control.checkNativeAuthority();
        if (authorityFailure) {
            const nativeError = this.simulator.status().nativeArmError;
            const reason = nativeError && nativeError !== 'none' ? nativeError : null;
            this.logger.warn(authorityFailure === 'lost'
                ? 'Native control authority was lost; controller disarmed'
                : `Native plugin did not confirm ARM; controller disarmed${reason ? ` (${reason})` : ' (no C++ rejection reason reported)'}`);
            if (owner instanceof ws_1.WebSocket) {
                const detail = reason ? ` C++ reason: ${reason}.` : ' Check X-Plane Log.txt for native ARM diagnostics.';
                this.notice(owner, authorityFailure === 'lost'
                    ? 'X-Plane released control authority. Recenter and arm again.'
                    : `X-Plane did not accept control.${detail}`, 'error');
            }
            this.broadcastStatus();
        }
        if (Date.now() - this.lastStatusAt > (this.simulator.status().reachable ? 80 : 1000)) {
            this.lastStatusAt = Date.now();
            this.broadcastStatus();
        }
    }
    sendStatus(client) {
        const simulator = this.simulator.status();
        const liveFlight = this.live.status(client);
        const report = liveFlight.evidence;
        // Final reports may be many megabytes. Do not enqueue a full audit at
        // telemetry frequency. Retransmit on reconnect, request or save error.
        if (!report || this.live.reportPending) {
            this.sentReport.delete(client);
            delete liveFlight.evidence;
        }
        else {
            const previous = this.sentReport.get(client);
            liveFlight.evidenceSession = report.session;
            if (previous?.session === report.session && previous.gaps === report.gaps.length)
                delete liveFlight.evidence;
        }
        this.send(client, 'status', {
            liveFlight,
            armed: this.control.isArmed(),
            ownedByYou: this.control.isOwner(client),
            simulator,
            controlPhase: (0, control_phase_1.controlPhase)(this.control.isArmed(), simulator),
            control: this.control.metrics(),
            recording: this.recording.status(),
        });
        if (liveFlight.evidence && client.readyState === ws_1.WebSocket.OPEN)
            this.sentReport.set(client, { session: liveFlight.evidence.session, gaps: liveFlight.evidence.gaps.length });
    }
    broadcastStatus() {
        if (!this.server)
            return;
        for (const client of this.server.clients)
            this.sendStatus(client);
    }
    notice(client, message, severity) {
        this.send(client, 'notice', { message, severity });
    }
    send(client, event, data) {
        if (client.readyState !== ws_1.WebSocket.OPEN)
            return;
        const message = { event, data };
        client.send(JSON.stringify(message));
    }
    onModuleDestroy() {
        clearInterval(this.clock);
        this.live.stop('Server stopped.');
        this.detachSnapshot?.();
        this.flightPackage.finish();
        this.control.suspend();
        this.recording.stop();
    }
};
exports.ControlGateway = ControlGateway;
__decorate([
    (0, websockets_1.SubscribeMessage)('last-flight-report'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "lastFlightReport", null);
__decorate([
    (0, websockets_1.WebSocketServer)(),
    __metadata("design:type", ws_1.Server)
], ControlGateway.prototype, "server", void 0);
__decorate([
    (0, websockets_1.SubscribeMessage)('rejoin'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onRejoin", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('live-directory'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", Promise)
], ControlGateway.prototype, "liveDirectory", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('flight-catalog'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", Promise)
], ControlGateway.prototype, "catalog", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('flight-history'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", Promise)
], ControlGateway.prototype, "history", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('flight-weather'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", Promise)
], ControlGateway.prototype, "weather", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('route-go-around'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "goAround", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('route-start'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "routeStart", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('replay-start'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "replayStart", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('replay-control'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "replayControl", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('live-start'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "liveStart", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('live-stop'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "liveStop", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('arm'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onArm", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('control'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onFrame", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('throttle'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onThrottle", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('auxiliary'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onAuxiliary", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('pedal'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket, Object]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onPedal", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('recording-start'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onRecordingStart", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('recording-stop'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onRecordingStop", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('recording-export'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onRecordingExport", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('suspend'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onSuspend", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('resume'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onResume", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('disarm'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ws_1.WebSocket]),
    __metadata("design:returntype", void 0)
], ControlGateway.prototype, "onDisarm", null);
exports.ControlGateway = ControlGateway = ControlGateway_1 = __decorate([
    (0, websockets_1.WebSocketGateway)({ path: '/control', maxPayload: 12 * 1024 * 1024 }),
    __metadata("design:paramtypes", [control_service_1.ControlService,
        xplane_service_1.XPlaneService])
], ControlGateway);
//# sourceMappingURL=control.gateway.js.map