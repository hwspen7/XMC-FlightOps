"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdsbSource = exports.ConnectionError = exports.FRESH_MS = exports.POLL_MS = void 0;
exports.aircraftFromFeed = aircraftFromFeed;
const egm96_universal_1 = require("egm96-universal");
exports.POLL_MS = 5000;
exports.FRESH_MS = 12000;
const number = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
function aircraftFromFeed(payload, now) {
    const feed = payload;
    if (!Array.isArray(feed?.ac) || !number(feed.now, now - exports.FRESH_MS, now + 2000)) {
        throw new Error('Invalid or expired feed. Check the computer clock and ADS-B service.');
    }
    const aircraft = [];
    for (const row of feed.ac) {
        if (row?.t !== 'B738' || typeof row.hex !== 'string' || !/^[a-f0-9]{6}$/i.test(row.hex))
            continue;
        const callsign = typeof row.flight === 'string' ? row.flight.trim().toUpperCase() : '';
        const rate = row.geom_rate ?? row.baro_rate;
        if (!/^[A-Z0-9]{2,8}$/.test(callsign) || row.alt_baro === 'ground' ||
            !number(row.lat, -85, 85) || !number(row.lon, -180, 180) ||
            !number(row.alt_geom, -1000, 50000) || !number(row.gs, 80, 750) ||
            !number(row.track, 0, 360) || !number(rate, -12000, 12000) ||
            !number(row.seen_pos, 0, exports.FRESH_MS / 1000))
            continue;
        const at = Math.round(feed.now - row.seen_pos * 1000);
        if (now - at > exports.FRESH_MS)
            continue;
        const mslM = (0, egm96_universal_1.ellipsoidToEgm96)(row.lat, row.lon, row.alt_geom * 0.3048);
        if (!number(mslM, 0, 15500))
            continue;
        aircraft.push({ hex: row.hex.toLowerCase(), callsign,
            heading: number(row.true_heading, 0, 360) ? row.true_heading : undefined,
            roll: number(row.roll, -60, 60) ? row.roll : undefined,
            registration: typeof row.r === 'string' ? row.r.slice(0, 12) : '',
            at, lat: row.lat, lon: row.lon, mslM, speedMps: row.gs * 1852 / 3600,
            climbMps: rate * 0.3048 / 60, track: row.track % 360 });
    }
    return aircraft.sort((a, b) => b.at - a.at);
}
class ConnectionError extends Error {
}
exports.ConnectionError = ConnectionError;
class AdsbSource {
    retryAt = 0;
    directory;
    list() {
        if (!this.directory || Date.now() >= this.directory.until) {
            this.directory = { until: Date.now() + 10000, request: this.fetchRows('type/B738') };
        }
        return this.directory.request;
    }
    async read(hex) {
        if (!/^[0-9a-f]{6}$/.test(hex))
            throw new Error('Invalid ICAO address.');
        return (await this.fetchRows('hex/' + hex)).find(row => row.hex === hex);
    }
    async fetchRows(path) {
        if (Date.now() < this.retryAt)
            throw new Error('ADS-B rate limit. Retry after ' + new Date(this.retryAt).toISOString());
        const key = process.env.ADSB_LOL_API_KEY?.trim();
        const response = await fetch('https://api.adsb.lol/v2/' + path, {
            headers: key ? { 'x-api-key': key } : {}, signal: AbortSignal.timeout(path === 'type/B738' ? 20000 : 7500), redirect: 'error',
        }).catch(() => { throw new ConnectionError('ADS-B connection failed or timed out.'); });
        if (response.status === 429) {
            const value = response.headers.get('retry-after') ?? '';
            const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
            this.retryAt = Date.now() + (number(seconds, 1, 86400) ? seconds : 60) * 1000;
            throw new Error('ADS-B quota reached. Retry after ' + new Date(this.retryAt).toISOString());
        }
        if (!response.ok)
            throw new Error('ADS-B service returned HTTP ' + response.status + '.');
        return aircraftFromFeed(await response.json().catch(() => null), Date.now());
    }
}
exports.AdsbSource = AdsbSource;
//# sourceMappingURL=source.js.map