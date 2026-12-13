"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.incidentCases = exports.triggerRanges = exports.triggerStages = exports.failureNames = void 0;
exports.parseCase = parseCase;
exports.resolvePlan = resolvePlan;
/** Order is shared with the native six-bit failure selector. Append only. */
exports.failureNames = [
    'Left engine',
    'Right engine',
    'Generator 1',
    'Generator 2',
    'Hydraulic pump 1',
    'Hydraulic pump 2',
];
exports.triggerStages = [
    'Takeoff roll',
    'Rotation',
    'Initial climb',
    'Climb',
    'Cruise',
    'Descent',
    'Approach',
    'Final approach',
    'Flare',
    'Rollout',
    'Go-around',
];
exports.triggerRanges = {
    roll: ['Seconds from roll', 0, 86400],
    airborne: ['Seconds from liftoff', 0, 86400],
    above: ['Climb through MSL · ft', -1500, 50000],
    below: ['Descend through MSL · ft', -1500, 50000],
    progress: ['Route progress · %', 0, 100],
    wind: ['Wind at least · kt', 1, 200],
    ias: ['IAS at least · kt', 1, 400],
};
exports.incidentCases = [
    {
        id: 'AO-2024-057',
        date: '2024-11-08',
        registration: 'VH-VYH',
        origin: 'YSSY',
        destination: 'YSSY',
        source: 'https://www.atsb.gov.au/investigations/ao-2024-057',
        notes: 'Sydney to Brisbane, returned to Sydney. Local clock from 12:34:35. Simulation uses rotation as a proxy for the recorded decision-speed event. The selected leg determines the landing runway.',
        points: [
            { second: 0, text: 'Takeoff roll on Sydney 34R' },
            { second: 45, text: 'Right engine failure at the decision speed call', channel: 1 },
            { second: 48, text: 'Rotation. The crew continued the takeoff and subsequently declared PAN PAN.' },
            {
                second: 985,
                text: 'Holding south of Sydney. Crew briefing and passenger announcement.',
                approximate: true,
            },
            { second: 1585, text: 'Crew ready for approach to the longer runway', approximate: true },
            { second: 1875, text: 'Single-engine landing on Sydney 34L' },
        ],
    },
    {
        id: 'AO-2023-007',
        date: '2023-01-18',
        registration: 'VH-XZB',
        origin: 'NZAA',
        destination: 'YSSY',
        source: 'https://www.atsb.gov.au/investigations/ao-2023-007',
        notes: 'Auckland to Sydney. Departure and landing clocks are local to different airports. Simulation uses liftoff as the departure clock. Reported flight levels are pressure levels.',
        points: [
            { second: 0, text: 'Departure from Auckland at 14:30 local', approximate: true },
            { second: 1200, text: 'Cruise at FL360', approximate: true },
            {
                second: 5040,
                text: 'Left engine shutdown. MAYDAY and request for descent to FL240.',
                approximate: true,
                channel: 0,
            },
            {
                second: 5100,
                text: 'Descent clearance. Restart was unsuccessful. Urgency was later downgraded to PAN PAN.',
                approximate: true,
            },
            { second: 10560, text: 'Single-engine landing at Sydney at 15:26 local', approximate: true },
        ],
    },
];
const bounded = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
function check(ok) {
    if (!ok)
        throw Error('Invalid incident plan or evidence. Check channels, limits, source URL and time order.');
}
function parseCase(data) {
    const c = data;
    check(c &&
        typeof c.id === 'string' &&
        /^[a-z0-9 -]{1,48}$/i.test(c.id) &&
        !exports.incidentCases.some((v) => v.id === c.id));
    check(typeof c.date === 'string' &&
        /^\d{4}-\d\d-\d\d$/.test(c.date) &&
        Number.isFinite(Date.parse(c.date)) &&
        new Date(c.date).toISOString().slice(0, 10) === c.date);
    check([c.origin, c.destination].every((v) => typeof v === 'string' && /^[A-Z0-9]{4}$/.test(v)) &&
        typeof c.registration === 'string' &&
        /^[A-Z0-9-]{2,16}$/.test(c.registration));
    check(typeof c.source === 'string' &&
        c.source.length <= 500 &&
        /^https:\/\//.test(c.source) &&
        !new URL(c.source).username &&
        typeof c.notes === 'string' &&
        c.notes.length <= 600);
    check(Array.isArray(c.points) && c.points.length >= 2 && c.points.length <= 512 && c.points[0]?.second === 0);
    const points = c.points.map((p, i) => {
        check(p &&
            bounded(p.second, 0, 86400) &&
            (!i || p.second > c.points[i - 1].second) &&
            typeof p.text === 'string' &&
            p.text.length > 0 &&
            p.text.length <= 240);
        check((p.lat === undefined && p.lon === undefined) || (bounded(p.lat, -90, 90) && bounded(p.lon, -180, 180)));
        check((p.altitudeFt === undefined || bounded(p.altitudeFt, -1500, 50000)) &&
            (p.iasKt === undefined || bounded(p.iasKt, 0, 500)));
        check(p.channel === undefined || (Number.isInteger(p.channel) && bounded(p.channel, 0, 5)));
        const { second, text, lat, lon, altitudeFt, iasKt, channel } = p;
        return { second, text, lat, lon, altitudeFt, iasKt, channel, approximate: p.approximate === true };
    });
    const { id, date, origin, destination, registration, source, notes } = c;
    return { id, date, origin, destination, registration, source, notes, points };
}
function resolvePlan(plan) {
    check(plan && ['historical', 'scheduled', 'imported'].includes(plan.mode));
    const reference = plan.mode === 'imported'
        ? parseCase(plan.record)
        : plan.mode === 'historical'
            ? exports.incidentCases.find((c) => c.id === plan.caseId)
            : undefined;
    const events = plan.mode === 'scheduled'
        ? plan.events
        : (reference?.points.flatMap((p) => p.channel === undefined
            ? []
            : [
                {
                    channel: p.channel,
                    referenceSecond: p.second,
                    trigger: plan.mode === 'imported'
                        ? { kind: 'roll', value: p.second }
                        : p.channel === 1
                            ? { kind: 'stage', stage: 'Rotation' }
                            : { kind: 'airborne', value: p.second },
                },
            ]) ?? []);
    check(Array.isArray(events) && events.length > 0 && events.length <= 6);
    let allowed = 0;
    const entries = events.map((e) => {
        check(e && Number.isInteger(e.channel) && bounded(e.channel, 0, 5) && !(allowed & (1 << e.channel)));
        allowed |= 1 << e.channel;
        const t = e.trigger;
        check(t && typeof t.kind === 'string');
        let trigger;
        if (t.kind === 'stage') {
            check(exports.triggerStages.some((s) => t.stage === s));
            trigger = { kind: t.kind, stage: t.stage };
        }
        else if (t.kind === 'area') {
            check(bounded(t.lat, -85, 85) && bounded(t.lon, -180, 180) && bounded(t.radiusKm, 0.1, 500));
            trigger = { kind: t.kind, lat: t.lat, lon: t.lon, radiusKm: t.radiusKm };
        }
        else {
            check(Object.prototype.hasOwnProperty.call(exports.triggerRanges, t.kind));
            const [, min, max] = exports.triggerRanges[t.kind];
            check(bounded(t.value, min, max));
            trigger = { kind: t.kind, value: t.value };
        }
        return { channel: e.channel, trigger, referenceSecond: reference ? e.referenceSecond : undefined };
    });
    return { reference, entries, allowed };
}
