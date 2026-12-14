"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FlightPackageRecorder = void 0;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:stream/promises");
const node_zlib_1 = require("node:zlib");
const node_path_1 = require("node:path");
const settings_1 = require("../configuration/settings");
const node_crypto_1 = require("node:crypto");
const shared_1 = require("@xplane/shared");
// A flight package is a streaming NDJSON archive. It contains every distinct
// telemetry snapshot seen by the gateway, not every internal simulator frame.
class FlightPackageRecorder {
    directory;
    log;
    gzip;
    stream = null;
    path = '';
    lastAt = -1;
    count = 0;
    airborne = false;
    stoppedAt = null;
    lastFresh = 0;
    blocked = false;
    failed = false;
    retryAt = 0;
    preflight = [];
    preflightChars = 0;
    previousAircraft = null;
    lastSequence = null;
    lastSourceUs = null;
    crc = 0xffffffff;
    lostPackets = 0;
    pausedPackets = 0;
    wasPaused = false;
    pathSession = null;
    terminal;
    constructor(directory = (0, node_path_1.resolve)(settings_1.settings.projectRoot, process.env.XMC_FLIGHT_ARCHIVE_DIR || 'flight-archives'), log = console.warn, gzip = process.env.XMC_FLIGHT_ARCHIVE_GZIP !== 'false') {
        this.directory = directory;
        this.log = log;
        this.gzip = gzip;
    }
    capture(sim, control, now = Date.now(), reference) {
        const t = sim.telemetry;
        const plugin = sim.livePlugin;
        const driven = plugin?.state === 'tracking' || plugin?.state === 'placing' || plugin?.state === 'busy';
        const session = driven ? plugin.session : null;
        if (sim.telemetryFresh && sim.reachable && session !== this.pathSession) {
            // A native terminal acknowledgement can arrive paused. Preserve it in
            // the closing archive footer, not as a moving physics sample. Require
            // the old session identity to prevent attaching another flight's fault.
            if (this.stream && this.pathSession !== null && plugin?.session === this.pathSession && t.receivedAt !== null && (!driven || sim.simPaused === true)) {
                this.terminal = { session: this.pathSession, at: t.receivedAt, paused: sim.simPaused === true, state: plugin.state, telemetry: { ...t } };
            }
            this.finish(this.pathSession === null ? 'external-path-start' : 'external-path-end');
            this.preflight = [];
            this.preflightChars = 0;
            this.pathSession = session;
        }
        if (plugin?.state === 'placing')
            return;
        if (!driven || reference?.session !== session || reference?.issued !== t.nativePathIssuedMs)
            reference = undefined;
        const physics = plugin?.state === 'tracking' && t.routeActive === 1;
        if (reference && (reference.mode === 'physics') !== physics)
            reference = undefined;
        const mode = physics ? 'physics' : driven ? reference?.mode ?? 'external' : 'simulator';
        if (sim.reachable && sim.telemetryFresh && sim.simPaused === true && t) {
            this.lastFresh = now;
            this.wasPaused = true;
            if (this.stream && this.pathSession !== null && plugin?.session === this.pathSession && t.receivedAt !== null && ((t.routeFault ?? 0) > 0 || t.routeActive === 0))
                this.terminal = { session: this.pathSession, at: t.receivedAt, paused: true, state: plugin.state, telemetry: { ...t } };
            const seq = t.nativeSampleSequence ?? null, src = t.nativeSampleTimeUs ?? null;
            if (this.stream && seq !== null && seq !== this.lastSequence)
                this.pausedPackets++;
            this.lastSequence = seq;
            this.lastSourceUs = src;
            return;
        }
        if (!sim.reachable || !sim.telemetryFresh || !t || t.receivedAt === null) {
            if (this.stream && sim.simPaused !== true && now - this.lastFresh > 120_000)
                this.finish('telemetry-lost');
            return;
        }
        this.lastFresh = now;
        const sequence = t.nativeSampleSequence ?? null, sourceUs = t.nativeSampleTimeUs ?? null;
        if (sequence !== null && sourceUs !== null && this.lastSequence !== null && this.lastSourceUs !== null) {
            if (sequence === this.lastSequence && sourceUs === this.lastSourceUs)
                return;
            if (sequence <= this.lastSequence || sourceUs <= this.lastSourceUs) {
                this.finish('native-clock-reset');
                this.preflight = [];
                this.preflightChars = 0;
            }
            else if (this.stream && !this.wasPaused)
                this.lostPackets += Math.max(0, sequence - this.lastSequence - 1);
        }
        else if (t.receivedAt === this.lastAt)
            return;
        this.wasPaused = false;
        this.lastSequence = sequence;
        this.lastSourceUs = sourceUs;
        if (t.receivedAt < this.lastAt - 1000) {
            this.finish('clock-reset');
            this.preflight = [];
            this.preflightChars = 0;
            this.lastAt = -1;
        }
        const playerModel = t.aircraftIcao === 'B738' && plugin?.stockB738
            ? (0, shared_1.playerProfile)(sim).name : undefined;
        const aircraft = playerModel ?? t.aircraftIcao;
        if (this.previousAircraft && aircraft && aircraft !== this.previousAircraft) {
            this.finish('aircraft-changed');
            this.preflight = [];
            this.preflightChars = 0;
        }
        this.previousAircraft = aircraft ?? this.previousAircraft;
        // Archive cursor uses monotonically ordered receive-time milliseconds;
        // original receive and source clocks remain in telemetry.
        this.lastAt = Math.max(t.receivedAt, this.lastAt + 1);
        const row = { type: 'sample', mode, reference, at: this.lastAt, telemetry: t, control,
            diagnostics: sim.nativeDiagnostics ?? null, advisories: sim.advisoryEvents ?? [],
            transport: sim.transport ?? 'udp', receivedFields: sim.receivedFields, subscribedFields: sim.subscribedFields };
        if (!this.stream) {
            if (now < this.retryAt)
                return;
            if (!driven && !(t.onGround === 0 || (t.groundSpeedKnots ?? 0) >= 2)) {
                // Bounded pre-roll retains recent cockpit preparation without endless idle files.
                const encoded = JSON.stringify(row);
                this.preflight.push({ at: this.lastAt, row: encoded });
                this.preflightChars += encoded.length;
                while (this.preflight.length > 12000 || this.preflightChars > 8 * 1024 * 1024 || (this.preflight[0] && t.receivedAt - this.preflight[0].at > 300_000)) {
                    const old = this.preflight.shift();
                    if (old)
                        this.preflightChars -= old.row.length;
                }
                return;
            }
            try {
                (0, node_fs_1.mkdirSync)(this.directory, { recursive: true });
                this.path = (0, node_path_1.resolve)(this.directory, new Date(now).toISOString().replace(/[:.]/g, '-') + '-' + (0, node_crypto_1.randomUUID)() + '.xmc.jsonl.partial');
                const stream = (0, node_fs_1.createWriteStream)(this.path, { flags: 'wx', highWaterMark: 32 * 1024 * 1024 });
                this.stream = stream;
                this.terminal = undefined;
                this.failed = false;
                this.blocked = false;
                this.count = 0;
                this.crc = 0xffffffff;
                this.lostPackets = 0;
                this.pausedPackets = 0;
                this.airborne = false;
                this.stoppedAt = null;
                stream.on('error', err => {
                    this.log('Flight archive write error: ' + err.message);
                    if (this.stream === stream) {
                        this.failed = true;
                        this.stream = null;
                        this.retryAt = Date.now() + 30_000;
                    }
                });
                stream.on('drain', () => { if (this.stream === stream)
                    this.blocked = false; });
                this.write({ type: 'manifest', schema: 'xmc.flight-package.v1', startedAt: this.preflight[0]?.at ?? t.receivedAt,
                    source: sim.transport ?? 'udp', aircraftIcao: t.aircraftIcao, playerModel, clock: 'ordered receive epoch ms; native monotonic us retained', integrity: 'crc32-jsonl',
                    startReason: physics ? 'physics-flight' : driven ? 'external-path' : t.onGround === 0 ? 'airborne-observed' : 'ground-movement', preflightSamples: this.preflight.length });
                for (const prior of this.preflight) {
                    this.writeLine(prior.row);
                    this.count++;
                }
                this.preflight = [];
                this.preflightChars = 0;
            }
            catch (err) {
                this.log('Cannot create flight archive: ' + String(err));
                this.retryAt = now + 30_000;
                return;
            }
        }
        if (this.blocked) {
            this.finish('write-backpressure');
            this.retryAt = now + 30_000;
            return;
        }
        if (t.onGround === 0)
            this.airborne = true;
        // Preserve missing channels and input provenance; do not fabricate physical data.
        this.write(row);
        this.count++;
        if (!driven && t.onGround === 1 && t.groundSpeedKnots !== null && t.groundSpeedKnots < 1) {
            this.stoppedAt ??= now;
            const running = t.engineRunningLeft === 1 || t.engineRunningRight === 1;
            const threshold = this.airborne ? (running ? 300_000 : 120_000) : 600_000;
            if (now - this.stoppedAt >= threshold)
                this.finish(this.airborne ? 'ground-stop' : 'ground-session-stop');
        }
        else
            this.stoppedAt = null;
    }
    write(row) {
        this.writeLine(JSON.stringify(row));
    }
    writeLine(line) {
        const bytes = line + '\n';
        this.crc = (0, shared_1.archiveCrcUpdate)(this.crc, bytes);
        if (this.stream && !this.stream.write(bytes))
            this.blocked = true;
    }
    // Retain the original until the compressed stream has closed successfully.
    // No recording data is discarded if compression or final rename fails.
    async compress(path) {
        const pending = path + '.gz.partial', final = path + '.gz';
        try {
            await (0, promises_1.pipeline)((0, node_fs_1.createReadStream)(path), (0, node_zlib_1.createGzip)({ level: 3 }), (0, node_fs_1.createWriteStream)(pending, { flags: 'wx' }));
            (0, node_fs_1.renameSync)(pending, final);
            (0, node_fs_1.unlinkSync)(path);
            this.log('Compressed flight package saved: ' + final);
        }
        catch (err) {
            this.log('Flight compression failed; raw archive retained: ' + String(err));
            try {
                (0, node_fs_1.unlinkSync)(pending);
            }
            catch { /* Preserve original. */ }
        }
    }
    finish(reason = 'server-shutdown') {
        const stream = this.stream;
        if (!stream)
            return;
        const path = this.path, failed = this.failed;
        this.stream = null;
        const terminal = this.terminal;
        this.terminal = undefined;
        stream.once('close', () => {
            if (failed || stream.errored)
                return;
            try {
                const final = path.slice(0, -'.partial'.length);
                (0, node_fs_1.renameSync)(path, final);
                this.log('Flight package saved: ' + final);
                if (this.gzip)
                    void this.compress(final);
            }
            catch (err) {
                this.log('Flight archive finalization failed: ' + String(err));
            }
        });
        stream.end(JSON.stringify({ type: 'end', endedAt: Date.now(), samples: this.count, reason, nativeMissingPackets: this.lostPackets, intentionallySkippedPausedPackets: this.pausedPackets, ...(terminal ? { terminal } : {}), crc32: (0, shared_1.archiveCrcHex)(this.crc) }) + '\n');
    }
}
exports.FlightPackageRecorder = FlightPackageRecorder;
//# sourceMappingURL=flight-package.js.map