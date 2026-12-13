"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ControllerSession = exports.CONTROLLER_SESSION_TTL_MS = void 0;
const node_crypto_1 = require("node:crypto");
// The ticket authorizes rejoining a paired controller, not flying the aircraft.
// Flight control always requires a new explicit ARM and fresh sensor samples.
exports.CONTROLLER_SESSION_TTL_MS = 30 * 60 * 1000;
class ControllerSession {
    ticket = null;
    expiresAt = 0;
    issue(now = Date.now()) {
        this.ticket = (0, node_crypto_1.randomBytes)(32).toString('base64url');
        this.expiresAt = now + exports.CONTROLLER_SESSION_TTL_MS;
        return this.ticket;
    }
    rejoin(candidate, now = Date.now()) {
        if (typeof candidate !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(candidate))
            return null;
        if (!this.ticket || now >= this.expiresAt) {
            this.ticket = null;
            return null;
        }
        const actual = Buffer.from(this.ticket);
        const supplied = Buffer.from(candidate);
        if (actual.length !== supplied.length || !(0, node_crypto_1.timingSafeEqual)(actual, supplied))
            return null;
        // Retain the same ticket: reconnection must survive a lost server reply.
        // Refresh the inactivity expiry, but never grant aircraft authority here.
        this.expiresAt = now + exports.CONTROLLER_SESSION_TTL_MS;
        return this.ticket;
    }
}
exports.ControllerSession = ControllerSession;
//# sourceMappingURL=controller-session.js.map