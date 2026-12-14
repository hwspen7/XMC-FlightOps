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
var XPlaneService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.XPlaneService = void 0;
const common_1 = require("@nestjs/common");
const node_dgram_1 = require("node:dgram");
const node_net_1 = require("node:net");
const settings_1 = require("../configuration/settings");
const native_bridge_service_1 = require("../native/native-bridge.service");
const commands_1 = require("./commands");
const packets_1 = require("./packets");
const telemetry_1 = require("./telemetry");
const HEARTBEAT_INDEX = 2843;
const HEARTBEAT_DATAREF = 'sim/time/total_running_time_sec';
const OVERRIDE_DATAREF = 'sim/operation/override/override_joystick';
const ROLL_DATAREF = 'sim/joystick/yoke_roll_ratio';
const PITCH_DATAREF = 'sim/joystick/yoke_pitch_ratio';
const THROTTLE_DATAREF = 'sim/cockpit2/engine/actuators/throttle_ratio_all';
let XPlaneService = XPlaneService_1 = class XPlaneService {
    native;
    logger = new common_1.Logger(XPlaneService_1.name);
    socket = (0, node_dgram_1.createSocket)('udp4');
    lastHeartbeat = 0;
    telemetry = (0, telemetry_1.emptyTelemetry)();
    fieldReceivedAt = {};
    probeTimer;
    active = false;
    legacyStarted = false;
    constructor(native) {
        this.native = native;
    }
    onModuleInit() {
        if (settings_1.settings.transport === 'native') {
            this.logger.log('Using native X-Plane plugin transport; legacy UDP injection disabled');
            return;
        }
        this.legacyStarted = true;
        this.socket.on('error', (error) => this.logger.warn(`UDP socket error: ${error.message}`));
        this.socket.on('message', (packet, source) => {
            if (source.port !== settings_1.settings.xplanePort)
                return;
            if ((0, node_net_1.isIP)(settings_1.settings.xplaneHost) && source.address !== settings_1.settings.xplaneHost)
                return;
            for (const response of (0, packets_1.decodeSubscriptions)(packet)) {
                if (!Number.isFinite(response.value))
                    continue;
                if (response.index === HEARTBEAT_INDEX)
                    this.lastHeartbeat = Date.now();
                else {
                    const definition = (0, telemetry_1.definitionForIndex)(response.index);
                    if (!definition)
                        continue;
                    const receivedAt = Date.now();
                    this.telemetry = (0, telemetry_1.applyTelemetryValue)(this.telemetry, response.index, response.value, receivedAt);
                    this.fieldReceivedAt[definition.key] = receivedAt;
                }
            }
        });
        this.socket.bind(0);
        if (settings_1.settings.probeEnabled) {
            this.probeTimer = setInterval(() => this.probe(), 2500);
            this.probe();
        }
        if (!settings_1.settings.outputEnabled)
            this.logger.warn('X-Plane control output is disabled');
    }
    onNativeSnapshot(listener) { return this.native.onSnapshot(listener); }
    status() {
        if (settings_1.settings.transport === 'native')
            return this.native.status();
        const now = Date.now();
        const reachable = this.lastHeartbeat !== 0 && now - this.lastHeartbeat < 5500;
        const recentTelemetry = this.telemetry.receivedAt !== null && now - this.telemetry.receivedAt < 2000;
        const telemetry = reachable && recentTelemetry ? { ...this.telemetry } : (0, telemetry_1.emptyTelemetry)();
        let receivedFields = 0;
        if (reachable && recentTelemetry) {
            for (const definition of telemetry_1.TELEMETRY_DEFINITIONS) {
                if (now - (this.fieldReceivedAt[definition.key] ?? 0) > 2000)
                    telemetry[definition.key] = null;
                else
                    receivedFields++;
            }
        }
        return {
            reachable, transport: 'udp', outputEnabled: settings_1.settings.outputEnabled, host: settings_1.settings.xplaneHost, port: settings_1.settings.xplanePort,
            telemetry, telemetryFresh: reachable && recentTelemetry, lastHeartbeatAgeMs: this.lastHeartbeat ? now - this.lastHeartbeat : null,
            receivedFields, subscribedFields: telemetry_1.TELEMETRY_DEFINITIONS.length,
        };
    }
    liveFrame(session, at, target, route, handover = false) {
        if (settings_1.settings.transport === 'native')
            this.native.liveFrame(session, at, target, route, handover);
    }
    activate() {
        if (this.active || !settings_1.settings.outputEnabled)
            return;
        if (settings_1.settings.transport === 'native') {
            this.active = true;
            this.native.activate();
            return;
        }
        this.active = true;
        this.send(OVERRIDE_DATAREF, 1);
        this.send(ROLL_DATAREF, 0);
        this.send(PITCH_DATAREF, 0);
    }
    update(roll, pitch) {
        if (!this.active || !settings_1.settings.outputEnabled)
            return;
        if (settings_1.settings.transport === 'native') {
            this.native.update(roll, pitch);
            return;
        }
        this.send(OVERRIDE_DATAREF, 1);
        this.send(ROLL_DATAREF, roll);
        this.send(PITCH_DATAREF, pitch);
    }
    throttle(ratio) {
        if (settings_1.settings.transport === 'native')
            return this.active && this.native.throttle(ratio);
        if (!this.active || !settings_1.settings.outputEnabled || !this.status().reachable)
            return false;
        this.send(THROTTLE_DATAREF, ratio);
        return true;
    }
    pedal(action, value) {
        // New operations are native-only; legacy transport must not silently emulate them.
        return this.active && settings_1.settings.transport === 'native' && this.native.pedal(action, value);
    }
    action(action) {
        if (settings_1.settings.transport === 'native')
            return this.active && this.native.action(action);
        if (!this.active || !settings_1.settings.outputEnabled || !this.status().reachable)
            return false;
        this.socket.send((0, commands_1.encodeCommand)(commands_1.COMMAND_PATHS[action]), settings_1.settings.xplanePort, settings_1.settings.xplaneHost);
        return true;
    }
    deactivate() {
        if (!this.active)
            return;
        if (settings_1.settings.transport === 'native') {
            this.native.deactivate();
            this.active = false;
            return;
        }
        this.send(ROLL_DATAREF, 0);
        this.send(PITCH_DATAREF, 0);
        this.send(OVERRIDE_DATAREF, 0);
        this.active = false;
    }
    suspend() {
        if (!this.active)
            return;
        if (settings_1.settings.transport === 'native') {
            this.native.suspend();
            this.active = false;
            return;
        }
        // Legacy UDP has no authenticated acknowledgement of pause ownership;
        // fail closed by releasing the joystick override, never blindly toggling pause.
        this.deactivate();
    }
    resume() {
        return this.active && settings_1.settings.transport === 'native' && this.native.resume();
    }
    probe() {
        this.socket.send((0, packets_1.encodeSubscription)(HEARTBEAT_DATAREF, 2, HEARTBEAT_INDEX), settings_1.settings.xplanePort, settings_1.settings.xplaneHost);
        for (const item of telemetry_1.TELEMETRY_DEFINITIONS) {
            this.socket.send((0, packets_1.encodeSubscription)(item.path, item.frequency, item.index), settings_1.settings.xplanePort, settings_1.settings.xplaneHost);
        }
    }
    send(path, value) {
        this.socket.send((0, packets_1.encodeDataref)(path, value), settings_1.settings.xplanePort, settings_1.settings.xplaneHost);
    }
    onModuleDestroy() {
        if (!this.legacyStarted)
            return;
        if (this.probeTimer)
            clearInterval(this.probeTimer);
        this.deactivate();
        if (settings_1.settings.probeEnabled) {
            const subscriptions = [{ path: HEARTBEAT_DATAREF, index: HEARTBEAT_INDEX }, ...telemetry_1.TELEMETRY_DEFINITIONS];
            for (const item of subscriptions)
                this.socket.send((0, packets_1.encodeSubscription)(item.path, 0, item.index), settings_1.settings.xplanePort, settings_1.settings.xplaneHost);
        }
        this.socket.close();
    }
};
exports.XPlaneService = XPlaneService;
exports.XPlaneService = XPlaneService = XPlaneService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [native_bridge_service_1.NativeBridgeService])
], XPlaneService);
//# sourceMappingURL=xplane.service.js.map