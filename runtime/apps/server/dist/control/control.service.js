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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ControlService = exports.TIMEOUT_MS = void 0;
exports.validateFrame = validateFrame;
/* XMC_CONTROL_INSTRUMENT_RELIABILITY_20261029 */
const common_1 = require("@nestjs/common");
const commands_1 = require("../xplane/commands");
const xplane_service_1 = require("../xplane/xplane.service");
const latestThrottleQueue_1 = require("./latestThrottleQueue");
exports.TIMEOUT_MS = 350;
function validateFrame(value) {
    if (!value || typeof value !== 'object')
        return false;
    const frame = value;
    return Number.isSafeInteger(frame.sequence) && frame.sequence >= 0 &&
        typeof frame.roll === 'number' && Number.isFinite(frame.roll) && Math.abs(frame.roll) <= 1 &&
        typeof frame.pitch === 'number' && Number.isFinite(frame.pitch) && Math.abs(frame.pitch) <= 1 &&
        (frame.sensorRateHz === undefined || (Number.isFinite(frame.sensorRateHz) && frame.sensorRateHz >= 0 && frame.sensorRateHz <= 240)) &&
        (frame.tiltRollDegrees === undefined || (Number.isFinite(frame.tiltRollDegrees) && Math.abs(frame.tiltRollDegrees) <= 360)) &&
        (frame.tiltPitchDegrees === undefined || (Number.isFinite(frame.tiltPitchDegrees) && Math.abs(frame.tiltPitchDegrees) <= 360));
}
let ControlService = class ControlService {
    simulator;
    owner = null;
    armIssuedAt = 0;
    nativeConfirmed = false;
    lastFrameAt = 0;
    lastAcceptedAt = 0;
    sequence = -1;
    framesAccepted = 0;
    lastInput = null;
    rateWindowStart = Date.now();
    rateCount = 0;
    inputRateHz = 0;
    lastAction = null;
    lastActionAt = null;
    throttleCommand = null;
    throttleQueue = new latestThrottleQueue_1.LatestThrottleQueue(95);
    lastAuxAt = 0;
    lastPedalAt = new Map();
    rudderCommand = null;
    brakeCommand = null;
    reverseCommand = null;
    constructor(simulator) {
        this.simulator = simulator;
    }
    metrics() {
        return {
            framesAccepted: this.framesAccepted,
            lastFrameAgeMs: this.lastAcceptedAt ? Math.max(0, Date.now() - this.lastAcceptedAt) : null,
            timeoutMs: exports.TIMEOUT_MS,
            inputRoll: this.owner ? this.lastInput?.roll ?? null : null,
            inputPitch: this.owner ? this.lastInput?.pitch ?? null : null,
            tiltRollDegrees: this.owner ? this.lastInput?.tiltRollDegrees ?? null : null,
            tiltPitchDegrees: this.owner ? this.lastInput?.tiltPitchDegrees ?? null : null,
            sensorRateHz: this.owner ? this.lastInput?.sensorRateHz ?? null : null,
            inputRateHz: this.owner && Date.now() - this.lastFrameAt < 1000 ? this.inputRateHz : 0,
            lastAction: this.lastAction,
            lastActionAt: this.lastActionAt,
            throttleCommand: this.throttleCommand,
            rudderCommand: this.owner ? this.rudderCommand : null,
            brakeCommand: this.owner ? this.brakeCommand : null,
            reverseCommand: this.owner ? this.reverseCommand : null,
        };
    }
    isArmed() { return this.owner !== null; }
    currentOwner() { return this.owner; }
    isOwner(client) { return this.owner === client; }
    arm(client) {
        if (this.owner)
            return this.owner === client;
        this.owner = client;
        this.armIssuedAt = Date.now();
        this.nativeConfirmed = false;
        this.sequence = -1;
        this.throttleQueue.reset();
        this.lastAcceptedAt = 0;
        this.lastInput = null;
        this.rateWindowStart = Date.now();
        this.rateCount = 0;
        this.inputRateHz = 0;
        this.lastFrameAt = Date.now();
        this.simulator.activate();
        return true;
    }
    accept(client, value) {
        if (!this.isOwner(client) || !validateFrame(value))
            return false;
        if (value.sequence <= this.sequence)
            return false;
        this.sequence = value.sequence;
        this.lastFrameAt = Date.now();
        this.framesAccepted++;
        this.rateCount++;
        if (this.lastFrameAt - this.rateWindowStart >= 1000) {
            this.inputRateHz = Math.round(this.rateCount * 1000 / (this.lastFrameAt - this.rateWindowStart));
            this.rateCount = 0;
            this.rateWindowStart = this.lastFrameAt;
        }
        this.lastInput = value;
        this.lastAcceptedAt = this.lastFrameAt;
        this.simulator.update(value.roll, value.pitch);
        return true;
    }
    throttle(client, value) {
        if (!this.isOwner(client) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
            return false;
        if (this.simulator.status().telemetry.autothrottleOn === 1)
            return false;
        // Subsequent slider updates supersede pending inputs instead of being
        // silently lost. Idle is immediate. Every delayed write rechecks authority.
        return this.throttleQueue.offer(value, () => {
            if (!this.isOwner(client))
                return false;
            const status = this.simulator.status();
            if (!status.reachable || status.telemetry.autothrottleOn === 1)
                return false;
            if (!this.simulator.throttle(value))
                return false;
            this.throttleCommand = value;
            this.lastAction = 'throttle';
            this.lastActionAt = Date.now();
            return true;
        });
    }
    auxiliary(client, action) {
        if (!this.isOwner(client) || !(0, commands_1.isAuxiliaryAction)(action))
            return false;
        if (Date.now() - this.lastAuxAt < 200)
            return false;
        this.lastAuxAt = Date.now();
        if (!this.simulator.action(action))
            return false;
        this.lastAction = action;
        this.lastActionAt = Date.now();
        return true;
    }
    pedal(client, data) {
        if (!this.isOwner(client) || !data || typeof data !== 'object')
            return false;
        const { action, value } = data;
        if (action !== 'rudder' && action !== 'brakes' && action !== 'reverse')
            return false;
        if (typeof value !== 'number' || !Number.isFinite(value) ||
            (action === 'rudder' ? Math.abs(value) > 1 : value < 0 || value > 1))
            return false;
        const status = this.simulator.status();
        if (!status.reachable || status.nativeArmed !== true || status.transport !== 'native')
            return false;
        if (action === 'reverse' && value > 0 && (status.telemetry.onGround !== 1 ||
            status.telemetry.throttleRatio === null || status.telemetry.throttleRatio > 0.06))
            return false;
        if (action === 'rudder' && status.telemetry.autopilotServosOn === 1)
            return false;
        const now = Date.now();
        // Brake releases and reverse-to-idle always bypass the normal rate limit.
        if (value !== 0 && now - (this.lastPedalAt.get(action) ?? 0) < 35)
            return false;
        if (!this.simulator.pedal(action, value))
            return false;
        this.lastPedalAt.set(action, now);
        if (action === 'rudder')
            this.rudderCommand = value;
        if (action === 'brakes')
            this.brakeCommand = value;
        if (action === 'reverse')
            this.reverseCommand = value;
        return true;
    }
    clearOwner() {
        this.throttleQueue.reset();
        this.owner = null;
        this.armIssuedAt = 0;
        this.nativeConfirmed = false;
        this.sequence = -1;
        this.lastFrameAt = 0;
        this.lastAcceptedAt = 0;
        this.lastInput = null;
        this.inputRateHz = 0;
        this.throttleCommand = null;
        this.rudderCommand = null;
        this.brakeCommand = null;
        this.reverseCommand = null;
        this.lastPedalAt.clear();
    }
    disarm(client) {
        if (!this.owner || (client && this.owner !== client))
            return false;
        this.clearOwner();
        this.simulator.deactivate();
        return true;
    }
    /** An unexpected interruption pauses the aircraft and drops ownership. */
    suspend(client) {
        if (!this.owner || (client && this.owner !== client))
            return false;
        this.clearOwner();
        this.simulator.suspend();
        return true;
    }
    /** Resuming is an explicit pilot action requiring recent physical input. */
    resume(client, now = Date.now()) {
        if (!this.isOwner(client) || !this.lastAcceptedAt || now - this.lastAcceptedAt > 250)
            return false;
        const status = this.simulator.status();
        if (!status.outputEnabled || !status.reachable || status.transport !== 'native' ||
            status.nativeArmed !== true || status.simPaused !== true ||
            status.nativeInterrupted !== true || status.pauseOwned !== true)
            return false;
        return this.simulator.resume();
    }
    /**
     * WebSocket pairing is not proof that the native plugin owns the flight axes.
     * Fail closed if ARM is not acknowledged or if an acknowledged override is lost.
     */
    checkNativeAuthority(now = Date.now()) {
        if (!this.owner)
            return null;
        const state = this.simulator.status();
        if (!state.outputEnabled || state.transport !== 'native')
            return null;
        if (state.reachable && state.nativeArmed === true) {
            this.nativeConfirmed = true;
            return null;
        }
        if (this.nativeConfirmed) {
            this.suspend();
            return 'lost';
        }
        if (now - this.armIssuedAt >= 900) {
            this.disarm();
            return 'unconfirmed';
        }
        return null;
    }
    checkTimeout(now = Date.now()) {
        if (!this.owner || now - this.lastFrameAt < exports.TIMEOUT_MS)
            return false;
        this.suspend();
        return true;
    }
};
exports.ControlService = ControlService;
exports.ControlService = ControlService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [xplane_service_1.XPlaneService])
], ControlService);
//# sourceMappingURL=control.service.js.map