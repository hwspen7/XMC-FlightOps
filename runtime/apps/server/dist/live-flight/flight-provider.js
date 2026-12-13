"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.onlineSearch = onlineSearch;
exports.onlineTrack = onlineTrack;
const node_crypto_1 = require("node:crypto");
const history_1 = require("./history");
const catalog_1 = require("./catalog");
const code = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
function utc(s) {
    if (typeof s !== 'string')
        return NaN;
    return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
}
async function request(path, params) {
    const token = process.env.FR24_API_TOKEN?.trim();
    if (!token)
        throw Error('Set FR24_API_TOKEN on the server for online flight-number lookup, or index a free public day.');
    const response = await fetch('https://fr24api.flightradar24.com/api/' + path + '?' + params, {
        headers: { Authorization: 'Bearer ' + token, 'Accept-Version': 'v1', Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
    }).catch(() => {
        throw Error('Flight provider unavailable.');
    });
    if (!response.ok)
        throw Error('Flight provider HTTP ' + response.status + '. Check subscription, date range and filters.');
    return (0, history_1.boundedJson)(response);
}
async function onlineSearch(q) {
    if (!(0, catalog_1.validDay)(q.day))
        throw Error('Choose a UTC date for online search.');
    const params = new URLSearchParams({
        flight_datetime_from: q.day + 'T00:00:00',
        flight_datetime_to: q.day + 'T23:59:59',
        limit: '30',
    });
    const flight = code(q.flight), registration = code(q.registration), airline = code(q.airline), aircraft = code(q.aircraft), origin = code(q.origin), destination = code(q.destination);
    if (!flight && !registration && !airline && !origin && !destination)
        throw Error('Enter a flight, registration, operator or airport for online search.');
    if ([flight, registration, aircraft].some((x) => x && !/^[A-Z0-9-]{2,12}$/.test(x)) ||
        (airline && !/^[A-Z]{3}$/.test(airline)) ||
        [origin, destination].some((x) => x && !/^[A-Z0-9]{3,4}$/.test(x)))
        throw Error('Use airport codes and three-letter operator codes for online search.');
    if (flight)
        params.set(/^[A-Z]{3}/.test(flight) ? 'callsigns' : 'flights', flight);
    if (registration)
        params.set('registrations', registration);
    if (airline)
        params.set('operating_as', airline);
    if (aircraft)
        params.set('aircraft', aircraft);
    if (origin && destination)
        params.set('routes', origin + '-' + destination);
    else if (origin || destination)
        params.set('airports', origin ? 'outbound:' + origin : 'inbound:' + destination);
    const raw = (await request('flight-summary/full', params));
    if (!Array.isArray(raw?.data))
        throw Error('Invalid flight summary response.');
    const results = [];
    for (const f of raw.data.slice(0, 30)) {
        const id = String(f.fr24_id), hex = code(f.hex);
        const start = utc(f.first_seen ?? f.datetime_takeoff), end = utc(f.last_seen ?? f.datetime_landed);
        if (!/^[a-f0-9]{6,16}$/i.test(id) || !/^[A-F0-9]{6}$/.test(hex) || !(end > start) || !code(f.type))
            continue;
        const row = {
            key: 'online-' + (0, node_crypto_1.randomUUID)(),
            start,
            end,
            registration: code(f.reg),
            callsign: code(f.callsign) || code(f.flight),
            number: code(f.flight),
            airline: code(f.operating_as),
            aircraft: code(f.type),
            origin: code(f.orig_icao ?? f.orig_iata),
            destination: code(f.dest_icao_actual ?? f.dest_icao ?? f.dest_iata),
            departure: false,
            arrival: false,
            maxGap: 0,
        };
        results.push({ row, id, hex });
    }
    return results;
}
async function onlineTrack({ row, id, hex }) {
    const data = await request('flight-tracks', new URLSearchParams({ flight_id: id }));
    const tracks = Array.isArray(data) ? data.find((x) => x?.fr24_id === id)?.tracks : null;
    if (!Array.isArray(tracks) || tracks.length > 60000)
        throw Error('No usable track returned for this flight.');
    const sorted = tracks
        .filter((x) => x && Number.isFinite(utc(x.timestamp)))
        .sort((a, b) => utc(a.timestamp) - utc(b.timestamp));
    // No reliable ground flag in these tracks. Keep ground contact unconfirmed.
    const trace = sorted.map((p) => [
        (utc(p.timestamp) - row.start) / 1000,
        p.lat,
        p.lon,
        p.alt,
        p.gspeed,
        p.track,
        0,
        p.vspeed,
        { flight: row.callsign },
    ]);
    const legs = (0, history_1.parseTrace)({ icao: hex, t: row.aircraft, r: row.registration, timestamp: row.start / 1000, trace }, undefined, 'review');
    for (const l of legs) {
        Object.assign(l.info.route, {
            number: row.number,
            origin: row.origin,
            destination: row.destination,
            airline: row.airline,
        });
    }
    return legs;
}
//# sourceMappingURL=flight-provider.js.map