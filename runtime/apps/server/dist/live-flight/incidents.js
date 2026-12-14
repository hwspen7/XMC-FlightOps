"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IncidentRun = void 0;
const shared_1 = require("@xplane/shared");
const route_1 = require("./route");
class IncidentRun {
    report;
    command;
    start;
    altitude;
    confirmed = 0;
    spacing = 1;
    pendingSince;
    constructor(plan, t, route) {
        const { reference, entries, allowed, slots } = (0, shared_1.resolvePlan)(plan);
        if (t.incidentDirty !== 0 ||
            t.incidentApplied !== 0 ||
            t.incidentAvailable == null ||
            entries.some((e) => !(0, shared_1.canSchedule)(t, e.channel)))
            throw Error('Failure channels unavailable or already set. Check the plugin and simulator failures.');
        this.command = { allowed, mask: 0, slots };
        this.report = {
            reference,
            catalog: shared_1.failureDigest,
            automaticDiversion: plan.mode === 'scheduled' &&
                plan.automaticDiversion === true,
            mode: plan.mode,
            route,
            events: entries,
            elapsed: 0,
            trace: [],
            maxBank: 0,
            peakLateralM: 0,
        };
    }
    due(trigger, p, t) {
        const r = this.report;
        switch (trigger.kind) {
            case 'after': {
                const parent = r.events.find((e) => e.channel === trigger.channel)?.[trigger.when];
                return !!parent && r.elapsed - parent.seconds >= trigger.delay;
            }
            case 'stage':
                return p.stage === trigger.stage;
            case 'area':
                return (0, route_1.delta)(p.actual, trigger).distance <= 1000 * trigger.radiusKm;
            case 'roll':
                return r.elapsed >= trigger.value;
            case 'airborne':
                return r.liftoff !== undefined && !p.actual.ground && r.elapsed - r.liftoff >= trigger.value;
            case 'above':
                return this.altitude != null && this.altitude < trigger.value && t.altitudeFeet >= trigger.value;
            case 'below':
                return this.altitude != null && this.altitude > trigger.value && t.altitudeFeet <= trigger.value;
            case 'progress':
                return p.distanceM * 100 >= trigger.value * Math.max(1, p.distanceM + p.remainingM);
            case 'wind':
                return t.windSpeedKnots != null && t.windSpeedKnots >= trigger.value;
            case 'ias':
                return t.indicatedAirspeedKnots >= trigger.value;
        }
    }
    step(t, p, clock) {
        const r = this.report, applied = t.incidentApplied;
        if (this.command.slots && !t.incidentCatalog?.startsWith(shared_1.failureDigest))
            throw Error('Failure catalog changed.');
        if (t.incidentDirty !== 0 || applied == null || applied & ~this.command.mask || this.confirmed & ~applied)
            throw Error('Failure readback lost or changed externally.');
        if (!Number.isFinite(clock) || (this.start != null && clock < this.start + r.elapsed - 1e-6))
            throw Error('Incident clock reset.');
        this.confirmed = applied;
        if (p.stage === 'Takeoff roll')
            this.start ??= clock;
        if (this.start !== undefined)
            r.startClock = this.start;
        // Keep large historical attachments and the evidence trace off live telemetry.
        p.incident = { ...r, reference: undefined, trace: [] };
        if (this.start == null)
            return;
        r.elapsed = clock - this.start;
        if (!p.actual.ground)
            r.liftoff ??= r.elapsed;
        const sample = {
            seconds: r.elapsed,
            stage: p.stage,
            lat: p.actual.lat,
            lon: p.actual.lon,
            altitudeFt: t.altitudeFeet,
            iasKt: t.indicatedAirspeedKnots,
            bank: t.rollDegrees,
            slip: t.sideslipDegrees,
            propulsion: p.propulsion,
        };
        for (const e of r.events) {
            const bit = 1 << (this.command.slots?.indexOf(e.channel) ?? e.channel);
            const selector = shared_1.failures[e.channel][0];
            const axis = /^rel_(elv_|fcon_elev)/.test(selector) ? 'pitch' : /^rel_(ail_|fcon_ailn)/.test(selector) ? 'roll' : /^rel_(rud_|fcon_rudd)/.test(selector) ? 'yaw' : undefined;
            const response = axis ? p.controlAuthority?.axes[axis] : undefined;
            const observation = axis ? { label: axis + ' observed local authority ratio', value: response?.confidence === 'observed' ? response.ratio : null, changed: (a, b) => a >= .65 && b < .65 } : (0, shared_1.observeFailure)(selector, t);
            const signal = observation?.value;
            e.signalLabel = observation?.label;
            if (!e.requested &&
                !['Rejected takeoff', 'Landing bounce'].includes(p.stage) &&
                this.due(e.trigger, p, t)) {
                e.requested = { ...sample, signal };
                this.command.mask |= bit;
            }
            if (!e.requested)
                continue;
            e.latestSignal = signal;
            if (applied & bit) {
                e.confirmed ??= { ...sample, signal };
                const initial = e.requested.signal;
                // A switch change or a pressure drop is evidence, not a diagnosis.
                if (initial != null && signal != null && observation?.changed(initial, signal))
                    e.response ??= { ...sample, signal };
            }
        }
        if (applied === this.command.mask)
            this.pendingSince = undefined;
        else if (clock - (this.pendingSince ??= clock) > 2)
            throw Error('Failure command not confirmed by the simulator.');
        this.altitude = t.altitudeFeet;
        if (this.command.mask) {
            r.maxBank = Math.max(r.maxBank, Math.abs(sample.bank));
            r.peakLateralM = Math.max(r.peakLateralM, Math.abs(p.lateralM));
            if (sample.slip != null)
                r.maxSlip = Math.max(r.maxSlip ?? 0, Math.abs(sample.slip));
            if (!p.actual.ground)
                r.minIas = Math.min(r.minIas ?? Infinity, sample.iasKt);
        }
        if (!r.trace.length || sample.seconds - r.trace[r.trace.length - 1].seconds >= this.spacing) {
            r.trace.push(sample);
            if (r.trace.length >= 1024) {
                r.trace = r.trace.filter((_, i) => i % 2 === 0);
                this.spacing *= 2;
            }
        }
        p.incident = { ...r, reference: undefined, trace: [] };
    }
    // A fault can stop route control before the normal post-control incident
    // tick. Capture only already-requested native acknowledgements on that
    // fresh terminal sample; never schedule another failure from this path.
    observeTerminal(t, p, clock) {
        const r = this.report, applied = t.incidentApplied;
        if (this.start === undefined || !Number.isFinite(clock) || clock < this.start + r.elapsed - 1e-6 || t.incidentDirty !== 0 || applied == null || (applied & ~this.command.mask) !== 0 || (this.confirmed & ~applied) !== 0 || (this.command.slots && !t.incidentCatalog?.startsWith(shared_1.failureDigest)))
            return;
        if (![t.altitudeFeet, t.indicatedAirspeedKnots, t.rollDegrees, p.actual.lat, p.actual.lon].every(v => typeof v === 'number' && Number.isFinite(v)))
            return;
        this.confirmed = applied;
        r.elapsed = clock - this.start;
        r.startClock = this.start;
        const sample = { seconds: r.elapsed, stage: p.stage, lat: p.actual.lat, lon: p.actual.lon, altitudeFt: t.altitudeFeet, iasKt: t.indicatedAirspeedKnots, bank: t.rollDegrees, slip: t.sideslipDegrees, propulsion: p.propulsion };
        for (const e of r.events) {
            const bit = 1 << (this.command.slots?.indexOf(e.channel) ?? e.channel);
            if (!e.requested || !(applied & bit))
                continue;
            const observation = (0, shared_1.observeFailure)(shared_1.failures[e.channel][0], t), signal = observation?.value;
            e.confirmed ??= { ...sample, signal };
            if (observation) {
                e.signalLabel = observation.label;
                e.latestSignal = signal;
                if (e.requested.signal != null && signal != null && observation.changed(e.requested.signal, signal))
                    e.response ??= { ...sample, signal };
            }
        }
    }
    finish(gaps) {
        for (const e of this.report.events) {
            const reason = !e.requested
                ? 'trigger not reached'
                : !e.confirmed
                    ? 'native failure unconfirmed'
                    : !e.signalLabel
                        ? 'selector only, no independent response channel'
                        : !e.response
                            ? 'independent response unobserved'
                            : '';
            if (reason)
                gaps.push(shared_1.failureNames[e.channel] + ' · ' + reason);
        }
    }
}
exports.IncidentRun = IncidentRun;
//# sourceMappingURL=incidents.js.map