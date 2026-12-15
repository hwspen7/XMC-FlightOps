"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RecoveryFms = void 0;
// The original plan remains active during staging. Even for a replacement
// of identical length, the previous loaded count cannot acknowledge it.
class RecoveryFms {
    attempt;
    previous;
    started;
    count;
    oldCount;
    received = 0;
    constructor(attempt, previous, started, count, oldCount) {
        this.attempt = attempt;
        this.previous = previous;
        this.started = started;
        this.count = count;
        this.oldCount = oldCount;
        if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > 4 || !Number.isSafeInteger(previous) || previous < 0 || previous >= attempt ||
            !Number.isFinite(started) || ![oldCount, count].every(n => Number.isInteger(n) && n >= 2 && n <= 96))
            throw Error('Invalid recovery FMS identity.');
    }
    step(t, elapsed, ops, fixes) {
        if (!Number.isFinite(elapsed) || elapsed < this.started || elapsed - this.started > 20)
            throw Error('Recovery FMS transfer timed out.');
        if (ops.engage || ops.count !== this.count || fixes.length !== this.count || t.onGround !== 0 || t.routeActive !== 1 ||
            t.routeDirector !== 0 && t.routeDirector !== 3 || t.autopilotServosOn !== 0 || t.autothrottleOn !== 0 ||
            ((t.routeChecks ?? 0) & 27) !== 11 || t.routeReverseAttempt !== this.attempt)
            throw Error('Recovery FMS authority lost.');
        const n = t.routeFmsReceived;
        if (t.routeFmsEpoch === this.attempt) {
            if (this.received !== this.count - 1 || t.routeLoaded !== this.count || t.routeFmsStaging !== 0 || n !== 0 || t.routeLeg !== 2)
                throw Error('Recovery FMS destination or commit acknowledgement contradicted.');
            delete ops.replan;
            return true;
        }
        if (t.routeFmsEpoch !== this.previous || t.routeLoaded !== this.oldCount || n == null || !Number.isInteger(n) || n < this.received || n > this.received + 1 || n >= this.count ||
            t.routeFmsStaging !== (n === 0 ? 0 : this.attempt))
            throw Error('Recovery FMS transfer acknowledgement contradicted.');
        this.received = n;
        ops.replan = this.attempt;
        ops.index = n;
        ops.fix = fixes[n];
        return false;
    }
}
exports.RecoveryFms = RecoveryFms;
//# sourceMappingURL=recovery-fms.js.map