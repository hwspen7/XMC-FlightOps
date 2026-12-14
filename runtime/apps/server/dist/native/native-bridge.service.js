"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var NativeBridgeService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.NativeBridgeService = void 0;
const common_1 = require("@nestjs/common");
const node_dgram_1 = require("node:dgram");
const settings_1 = require("../configuration/settings");
const telemetry_1 = require("../xplane/telemetry");
const native_protocol_1 = require("./native-protocol");
let NativeBridgeService = NativeBridgeService_1 = class NativeBridgeService {
    logger = new common_1.Logger(NativeBridgeService_1.name);
    socket = (0, node_dgram_1.createSocket)('udp4');
    livePlugin;
    started = false;
    lastTelemetryMono = 0;
    link = { received: 0, accepted: 0, rejected: 0, outOfOrder: 0, sequenceGaps: 0, foreign: 0, sendErrors: 0, maxArrivalGapMs: 0, maxSourceGapMs: 0, lastRejectReason: null, lastRejectAt: null };
    lastRejectLog = 0;
    lastReport = (0, telemetry_1.emptyTelemetry)();
    latestFields = 0;
    armedReported = false;
    armErrorReported = null;
    sequence = 0;
    lastMetrics = null;
    pendingControlFrames = new Map();
    feedbackRoundTripMs = null;
    feedbackMeasuredAt = 0;
    lastAckSequence = -1;
    lastPause = null;
    previousAlertFlags = null;
    advisoryEvents = [];
    advisorySequence = 0;
    snapshotListeners = new Set();
    onSnapshot(listener) {
        this.snapshotListeners.add(listener);
        return () => { this.snapshotListeners.delete(listener); };
    }
    onModuleInit() {
        if (settings_1.settings.transport !== 'native')
            return;
        if (!/^[A-Za-z0-9_-]{16,128}$/.test(settings_1.settings.nativeToken) ||
            settings_1.settings.nativeToken.startsWith('REPLACE_WITH')) {
            throw new Error('Native transport requires NATIVE_SHARED_TOKEN (16-128 letters, digits, _ or -)');
        }
        this.socket.on('error', (error) => this.logger.warn(`Native UDP socket: ${error.message}`));
        this.socket.on('message', (packet, source) => {
            if (source.address !== settings_1.settings.xplaneHost || source.port !== settings_1.settings.nativePluginPort) {
                this.link.foreign++;
                return;
            }
            this.link.received++;
            const decoded = (0, native_protocol_1.parseNativeTelemetry)(packet, settings_1.settings.nativeToken, reason => {
                this.link.rejected++;
                this.link.lastRejectReason = reason;
                this.link.lastRejectAt = Date.now();
                if (this.link.lastRejectAt - this.lastRejectLog >= 2000) {
                    this.lastRejectLog = this.link.lastRejectAt;
                    this.logger.warn('Rejected native telemetry: ' + reason + ' (total ' + this.link.rejected + ')');
                }
            });
            if (!decoded)
                return;
            const now = Date.now(), mono = Number(process.hrtime.bigint() / 1000000n);
            const seq = decoded.values.nativeSampleSequence, prevSeq = this.lastReport.nativeSampleSequence;
            const sourceAt = decoded.values.nativeSampleTimeUs, prevSource = this.lastReport.nativeSampleTimeUs;
            const arrivalGap = this.lastTelemetryMono ? mono - this.lastTelemetryMono : 0;
            const sameStream = this.lastTelemetryMono > 0 && arrivalGap < 2000;
            if (sameStream && ((seq != null && prevSeq != null && seq <= prevSeq) || (sourceAt != null && prevSource != null && sourceAt <= prevSource))) {
                this.link.outOfOrder++;
                return;
            }
            if (sameStream) {
                this.link.maxArrivalGapMs = Math.max(this.link.maxArrivalGapMs, arrivalGap);
                if (seq != null && prevSeq != null && seq > prevSeq)
                    this.link.sequenceGaps += Math.max(0, seq - prevSeq - 1);
                if (sourceAt != null && prevSource != null && sourceAt > prevSource)
                    this.link.maxSourceGapMs = Math.max(this.link.maxSourceGapMs, (sourceAt - prevSource) / 1000);
            }
            this.link.accepted++;
            this.lastTelemetryMono = mono;
            this.livePlugin = decoded.livePlugin;
            this.armedReported = decoded.armed;
            this.armErrorReported = decoded.armError;
            this.lastPause = decoded.pause ?? null;
            if (!decoded.armed) {
                this.pendingControlFrames.clear();
                this.lastAckSequence = -1;
                this.feedbackRoundTripMs = null;
                this.feedbackMeasuredAt = 0;
            }
            const mask = decoded.values.nativeAlertFlags;
            if (mask !== undefined && mask !== null && Number.isInteger(mask)) {
                const changed = this.previousAlertFlags === null ? mask : this.previousAlertFlags ^ mask;
                for (let i = 0; i < 11; ++i) {
                    if (changed & (1 << i)) {
                        this.advisoryEvents.unshift({ id: ++this.advisorySequence, at: now, flag: i,
                            event: mask & (1 << i) ? 'raised' : 'cleared' });
                    }
                }
                this.advisoryEvents.length = Math.min(this.advisoryEvents.length, 150);
                this.previousAlertFlags = mask;
            }
            else {
                this.previousAlertFlags = null;
            }
            this.latestFields = Object.keys(decoded.values).length;
            if (decoded.metrics) {
                const metrics = decoded.metrics;
                const ack = metrics.lastAckSequence;
                if (decoded.armed && ack !== undefined && ack > this.lastAckSequence) {
                    this.lastAckSequence = ack;
                    const sentAt = this.pendingControlFrames.get(ack);
                    if (sentAt !== undefined) {
                        // One monotonic Node.js clock measures send -> C++ telemetry feedback.
                        // The native plugin reports an acknowledgement in its next native
                        // telemetry sample, so this is NOT actual one-way input latency.
                        const elapsed = Number(process.hrtime.bigint() - sentAt) / 1_000_000;
                        this.feedbackRoundTripMs = Math.round(elapsed * 10) / 10;
                        this.feedbackMeasuredAt = now;
                    }
                    for (const sequence of this.pendingControlFrames.keys()) {
                        if (sequence <= ack)
                            this.pendingControlFrames.delete(sequence);
                    }
                }
                this.lastMetrics = {
                    loopHz: metrics.loopHz ?? null,
                    appliedFrames: metrics.appliedFrames ?? null,
                    skippedSequences: metrics.skippedSequences ?? null,
                    maximumInputGapMs: metrics.maximumInputGapMs ?? null,
                    maximumApplyUs: metrics.maximumApplyUs ?? null,
                    controlAgeMs: metrics.controlAgeMs ?? null,
                    lastAckSequence: metrics.lastAckSequence ?? null,
                    feedbackRoundTripMs: this.feedbackMeasuredAt && now - this.feedbackMeasuredAt < 2000
                        ? this.feedbackRoundTripMs : null,
                };
            }
            else {
                this.lastMetrics = null; // Compatible with older C++ plugin versions.
            }
            // Every native sample is a complete snapshot. Unsupported datarefs remain null.
            this.lastReport = { ...(0, telemetry_1.emptyTelemetry)(), ...decoded.values, receivedAt: now };
            for (const listener of this.snapshotListeners) {
                try {
                    listener(this.status());
                }
                catch (error) {
                    this.logger.error('Native snapshot observer failed: ' + String(error));
                }
            }
        });
        this.socket.bind(settings_1.settings.nativeListenPort, settings_1.settings.nativeListenHost);
        this.started = true;
        this.logger.log(`Native transport listening at ${settings_1.settings.nativeListenHost}:${settings_1.settings.nativeListenPort}`);
    }
    status() {
        const now = Date.now();
        const age = this.lastTelemetryMono ? Math.max(0, Number(process.hrtime.bigint() / 1000000n) - this.lastTelemetryMono) : null;
        const reachable = age !== null && age < 2000;
        return {
            reachable,
            transport: 'native',
            nativeLinkDiagnostics: { ...this.link },
            advisoryEvents: this.advisoryEvents,
            livePlugin: reachable ? this.livePlugin : null,
            nativeArmed: reachable ? this.armedReported : null,
            nativeArmError: reachable ? this.armErrorReported : null,
            simPaused: reachable ? this.lastPause?.simPaused ?? null : null,
            nativeInterrupted: reachable ? this.lastPause?.nativeInterrupted ?? null : null,
            pauseOwned: reachable ? this.lastPause?.pauseOwned ?? null : null,
            nativeDiagnostics: reachable && this.lastMetrics ? {
                ...this.lastMetrics,
                feedbackRoundTripMs: this.feedbackMeasuredAt && now - this.feedbackMeasuredAt < 2000
                    ? this.feedbackRoundTripMs : null,
            } : null,
            outputEnabled: settings_1.settings.outputEnabled,
            host: settings_1.settings.xplaneHost,
            port: settings_1.settings.nativePluginPort,
            telemetry: reachable ? this.lastReport : (0, telemetry_1.emptyTelemetry)(),
            telemetryFresh: reachable,
            lastHeartbeatAgeMs: age,
            receivedFields: reachable ? this.latestFields : 0,
            subscribedFields: native_protocol_1.NATIVE_FIELDS.length,
        };
    }
    liveFrame(session, at, target, route, handover = false) {
        if (!settings_1.settings.outputEnabled || !this.started)
            return;
        if (route && target) {
            if (this.lastReport.routeCapability)
                this.send((0, native_protocol_1.encodeRoute)(settings_1.settings.nativeToken, session, at, route, target.weather));
            return;
        }
        const fields = target ? ['LIVE', session, at, target.lat, target.lon, target.mslM,
            target.speedMps, target.climbMps, target.track] : [handover ? 'LRELEASE' : 'LSTOP', session];
        if (target && this.livePlugin?.replay && target.heading != null) {
            fields[0] = 'PATH';
            fields.push(target.heading, target.pitch ?? 0, target.roll ?? 0, target.rate ?? 1, target.terrain ?? 0);
            const w = target.weather;
            if (w)
                fields.push(w.qnh, w.seaC, w.cloud, w.rain, ...w.winds.flatMap(l => [l.speed, l.direction]));
            const s = target.systems;
            if (s && this.livePlugin.stockB738 && this.lastReport.systemsCapability === 1)
                fields.push(s.gear, s.flap, s.brake, s.spoiler, s.lights, s.throttle, s.n1, s.n2, s.thrustKN, s.flowKgS, s.iasKt);
            for (let i = 3; i < fields.length; i++)
                fields[i] = Number(fields[i]).toFixed(i <= 4 ? 8 : 5);
        }
        this.send(Buffer.from(['XMC1', settings_1.settings.nativeToken, ...fields].join('|'), 'ascii'));
    }
    activate() {
        if (!this.status().reachable || !settings_1.settings.outputEnabled)
            return;
        this.sequence = 0;
        this.lastAckSequence = -1;
        this.feedbackRoundTripMs = null;
        this.feedbackMeasuredAt = 0;
        this.lastMetrics = null;
        this.pendingControlFrames.clear();
        this.send((0, native_protocol_1.encodeNativeArm)(settings_1.settings.nativeToken));
    }
    update(roll, pitch) {
        if (!settings_1.settings.outputEnabled || !this.status().reachable)
            return;
        const sequence = this.sequence++;
        this.pendingControlFrames.set(sequence, process.hrtime.bigint());
        // Bounded memory even if the simulator stops returning acknowledgements.
        if (this.pendingControlFrames.size > 128) {
            const oldest = this.pendingControlFrames.keys().next().value;
            if (oldest !== undefined)
                this.pendingControlFrames.delete(oldest);
        }
        this.send((0, native_protocol_1.encodeNativeControl)(settings_1.settings.nativeToken, sequence, roll, pitch));
    }
    deactivate() {
        if (!settings_1.settings.outputEnabled)
            return;
        this.pendingControlFrames.clear();
        this.lastMetrics = null;
        this.feedbackRoundTripMs = null;
        this.feedbackMeasuredAt = 0;
        this.lastAckSequence = -1;
        // Redundant messages reduce the chance that a single lost datagram delays release.
        this.send((0, native_protocol_1.encodeNativeDisarm)(settings_1.settings.nativeToken));
        this.send((0, native_protocol_1.encodeNativeDisarm)(settings_1.settings.nativeToken));
    }
    suspend() {
        if (!settings_1.settings.outputEnabled)
            return;
        this.pendingControlFrames.clear();
        this.lastAckSequence = -1;
        // Background-page messages can be lost. The independent native watchdog
        // pauses when control frames stop even if both SUSPEND packets are lost.
        this.send((0, native_protocol_1.encodeNativeSuspend)(settings_1.settings.nativeToken));
        this.send((0, native_protocol_1.encodeNativeSuspend)(settings_1.settings.nativeToken));
    }
    resume() {
        const status = this.status();
        if (!settings_1.settings.outputEnabled || !status.reachable || status.nativeArmed !== true ||
            status.simPaused !== true || status.nativeInterrupted !== true || status.pauseOwned !== true)
            return false;
        this.send((0, native_protocol_1.encodeNativeResume)(settings_1.settings.nativeToken));
        return true;
    }
    throttle(ratio) {
        if (!settings_1.settings.outputEnabled || !this.status().reachable || !this.armedReported)
            return false;
        this.send((0, native_protocol_1.encodeNativeThrottle)(settings_1.settings.nativeToken, ratio));
        return true;
    }
    pedal(action, value) {
        if (!settings_1.settings.outputEnabled || !this.status().reachable || !this.armedReported)
            return false;
        this.send((0, native_protocol_1.encodeNativePedal)(settings_1.settings.nativeToken, action, value));
        return true;
    }
    action(action) {
        if (!settings_1.settings.outputEnabled || !this.status().reachable || !this.armedReported)
            return false;
        this.send((0, native_protocol_1.encodeNativeAction)(settings_1.settings.nativeToken, action));
        return true;
    }
    send(buffer) {
        if (!this.started)
            return;
        this.socket.send(buffer, settings_1.settings.nativePluginPort, settings_1.settings.xplaneHost, error => { if (error)
            this.link.sendErrors++; });
    }
    onModuleDestroy() {
        if (!this.started)
            return;
        this.deactivate();
        this.socket.close();
        this.started = false;
    }
};
exports.NativeBridgeService = NativeBridgeService;
exports.NativeBridgeService = NativeBridgeService = NativeBridgeService_1 = __decorate([
    (0, common_1.Injectable)()
], NativeBridgeService);
//# sourceMappingURL=native-bridge.service.js.map