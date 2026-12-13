"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.estimate = estimate;
exports.configure = configure;
exports.interpolateSystems = interpolateSystems;
const move = (before, after, limit) => before + Math.sign(after - before) * Math.min(limit, Math.abs(after - before));
// Symmetric twin-engine visualization. Integrate on source time so seeks
// and playback speed cannot consume extra fuel.
function estimate(p, previous, sinceLift = Infinity, untilLanding = Infinity, afterLanding = false, initialFuel = 9000) {
    const last = previous?.systems;
    const dt = previous ? Math.max(0, (p.at - previous.at) / 1000) : 0;
    const height = Math.max(0, p.mslM);
    const iasKt = p.speedMps * 1.943844 * Math.exp(-height / 19000);
    const ground = !!p.ground, up = p.climbMps > 1.5, down = p.climbMps < -1.5;
    const initial = !ground && sinceLift < 60;
    const final = !ground && !initial && (untilLanding < 180 || (down && iasKt < 185 && height < 3000));
    const stage = ground
        ? p.speedMps < 1
            ? 'Stationary'
            : p.speedMps < 25
                ? 'Taxi'
                : afterLanding
                    ? 'Rollout'
                    : 'Takeoff roll'
        : initial
            ? 'Initial climb'
            : final
                ? 'Approach'
                : up
                    ? 'Climb'
                    : down
                        ? 'Descent'
                        : 'Level flight';
    const guidance = ground
        ? 'Ground'
        : initial
            ? 'Departure'
            : final
                ? 'Approach path'
                : up
                    ? 'Climb path'
                    : down
                        ? 'Descent path'
                        : 'Altitude hold';
    const accel = previous && dt > 0 ? (p.speedMps - previous.speedMps) / dt : 0;
    const command = ground
        ? !afterLanding && (p.speedMps > 22 || accel > 1.5)
            ? 0.95
            : p.speedMps > 1
                ? 0.08
                : 0.02
        : initial
            ? 0.93
            : final
                ? 0.36
                : up
                    ? 0.84
                    : down
                        ? 0.12
                        : 0.63;
    const throttle = last ? move(last.throttle, command, dt / 5) : command;
    const n1 = 21 + 77 * throttle, n2 = 59 + 40 * Math.sqrt(throttle);
    const thrustKN = 121 * Math.exp(-height / 12000) * (n1 / 100) ** 2;
    const flowKgS = 2 * (0.097 + 1.09 * throttle ** 1.7) * Math.exp(-height / 18000);
    const burnedKg = (last?.burnedKg ?? 0) + (last ? ((flowKgS + last.flowKgS) * dt) / 2 : 0);
    const fuelKg = Math.max(0, initialFuel - burnedKg);
    const gear = Number(ground || sinceLift < 6 || untilLanding < 95 || (final && iasKt < 170));
    const detent = ground
        ? afterLanding
            ? p.speedMps > 15
                ? 7
                : 0
            : 3
        : initial && iasKt < 190
            ? 3
            : iasKt > 240
                ? 0
                : final
                    ? iasKt < 162
                        ? 7
                        : iasKt < 180
                            ? 5
                            : 3
                    : iasKt < 210 && (down || up)
                        ? 1
                        : 0;
    const brake = ground ? 0 : down && !final && p.climbMps < -10 ? 0.45 : 0;
    const spoiler = ground && afterLanding && p.speedMps > 20 ? 1 : brake;
    const lights = 1 | 2 | (!ground || p.speedMps > 20 ? 4 : 0);
    return {
        stage,
        guidance,
        n1,
        n2,
        thrustKN,
        throttle,
        iasKt,
        flowKgS,
        burnedKg,
        fuelKg,
        massKg: 57000 + fuelKg,
        gear: last ? move(last.gear, gear, dt / 7) : gear,
        flap: last ? move(last.flap, detent / 8, dt / 35) : detent / 8,
        brake,
        spoiler: last ? move(last.spoiler, spoiler, dt) : spoiler,
        lights: lights |
            ((ground ? p.speedMps > 20 : height < 3048 || final || initial) ? 8 : 0) |
            (ground && p.speedMps <= 20 ? 16 : 0),
    };
}
function configure(points) {
    let landing = Infinity, lift = -Infinity, landed = false;
    const next = [];
    for (let i = points.length - 1; i >= 0; i--) {
        if (points[i].ground)
            landing = points[i].at;
        next[i] = landing;
    }
    const fuel = Math.min(20500, Math.max(5000, 3000 + (0.88 * (points.at(-1).at - points[0].at)) / 1000));
    points.forEach((p, i) => {
        const prev = points[i - 1];
        if (prev?.ground && !p.ground) {
            lift = p.at;
            landed = false;
        }
        if (prev && !prev.ground && p.ground)
            landed = true;
        p.systems = estimate(p, prev, (p.at - lift) / 1000, (next[i] - p.at) / 1000, landed, fuel);
    });
}
function interpolateSystems(a, b, f) {
    const out = { ...(f < 0.5 ? a : b) };
    for (const key of [
        'n1',
        'n2',
        'thrustKN',
        'throttle',
        'gear',
        'flap',
        'brake',
        'spoiler',
        'flowKgS',
        'burnedKg',
        'fuelKg',
        'massKg',
        'iasKt',
    ])
        out[key] = a[key] + f * (b[key] - a[key]);
    return out;
}
//# sourceMappingURL=systems.js.map