"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Catalog = void 0;
exports.validDay = validDay;
const node_sqlite_1 = require("node:sqlite");
const node_path_1 = require("node:path");
const node_fs_1 = require("node:fs");
const node_crypto_1 = require("node:crypto");
const node_zlib_1 = require("node:zlib");
const node_worker_threads_1 = require("node:worker_threads");
const history_1 = require("./history");
const today = () => new Date().toISOString().slice(0, 10);
function validDay(d) {
    return (typeof d === 'string' &&
        /^20\d\d-\d\d-\d\d$/.test(d) &&
        Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().slice(0, 10) === d &&
        d <= today());
}
const normalize = (s) => s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const filters = ['flight', 'registration', 'airline', 'origin', 'destination', 'aircraft'];
class Catalog {
    folder;
    db;
    trace;
    segment;
    worker;
    job;
    constructor(folder = process.env.XMC_HISTORY_DIR || (0, node_path_1.resolve)(__dirname, '../../../../flight-history')) {
        this.folder = folder;
        (0, node_fs_1.mkdirSync)(folder, { recursive: true });
        this.db = new node_sqlite_1.DatabaseSync((0, node_path_1.resolve)(folder, 'catalog.sqlite'));
        this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
   CREATE TABLE IF NOT EXISTS traces (hash TEXT PRIMARY KEY, day TEXT, data BLOB);
   CREATE TABLE IF NOT EXISTS legs (key TEXT PRIMARY KEY, hash TEXT, day TEXT, start INTEGER,
    flight TEXT, registration TEXT, airline TEXT, origin TEXT, destination TEXT, aircraft TEXT,
    complete INTEGER, item TEXT);
   CREATE INDEX IF NOT EXISTS dates ON legs(day,aircraft,complete,start);
   CREATE INDEX IF NOT EXISTS flight_time ON legs(start);`);
        this.trace = this.db.prepare('INSERT OR IGNORE INTO traces VALUES (?,?,?)');
        this.segment = this.db.prepare('INSERT OR REPLACE INTO legs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    }
    close() {
        this.db.close();
    }
    save(raw, legs, day, bytes) {
        const data = bytes ?? (0, node_zlib_1.gzipSync)(JSON.stringify(raw));
        const hash = (0, node_crypto_1.createHash)('sha256')
            .update(day ?? '')
            .update(data)
            .digest('hex');
        this.db.exec('BEGIN IMMEDIATE');
        try {
            this.trace.run(hash, day ?? null, data);
            for (const { info: l } of legs) {
                const key = l.hex + '-' + l.start + '-' + l.end;
                const { start, end, registration, callsign } = l;
                const r = l.route;
                const item = { key, start, end, registration, callsign, ...r };
                this.segment.run(key, hash, new Date(start).toISOString().slice(0, 10), start, normalize(callsign) + ' ' + normalize(r.number), normalize(registration), normalize(r.airline), normalize(r.origin), normalize(r.destination), r.aircraft, Number(r.departure && r.arrival), JSON.stringify(item));
            }
            this.db.exec('COMMIT');
        }
        catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
    }
    open(id) {
        if (typeof id !== 'string' || id.length > 60)
            throw Error('Invalid selection.');
        const row = this.db
            .prepare('SELECT t.data,t.day,l.start FROM legs l JOIN traces t ON t.hash=l.hash WHERE key=?')
            .get(id);
        if (!row)
            throw Error('Search again to select a saved flight.');
        const leg = (0, history_1.parseTrace)((0, history_1.decode)(Buffer.from(row.data)), row.day || undefined, 'review').find((l) => l.info.start === row.start);
        if (!leg)
            throw Error('Segment is no longer available.');
        return [leg];
    }
    query(q) {
        if (q.day && !validDay(q.day))
            throw Error('Choose a valid UTC day.');
        if (q.action === 'index') {
            if (this.worker)
                throw Error('A download is already running.');
            if (!validDay(q.day) || q.day >= today())
                throw Error('Choose a completed UTC day.');
            const day = q.day;
            const job = {
                day,
                state: 'running',
                bytes: 0,
                total: 0,
                segments: 0,
                traces: 0,
                skipped: 0,
            };
            const w = new node_worker_threads_1.Worker((0, node_path_1.resolve)(__dirname, 'daily.js'), { workerData: { day, folder: this.folder } });
            this.job = job;
            this.worker = w;
            w.on('message', (data) => Object.assign(job, data));
            w.on('error', () => Object.assign(job, {
                state: 'failed',
                error: 'Index worker failed. Check disk space and server build.',
            }));
            w.on('exit', () => {
                if (job.state === 'running')
                    job.state = 'failed';
                this.worker = undefined;
            });
        }
        if (q.action === 'cancel')
            this.worker?.postMessage('cancel');
        const conditions = [], params = [];
        if (q.day) {
            conditions.push('day=?');
            params.push(String(q.day));
        }
        if (q.complete === true)
            conditions.push('complete=1');
        for (const k of filters) {
            if (!q[k])
                continue;
            if (typeof q[k] !== 'string' || q[k].length > 64)
                throw Error('Invalid search field.');
            const value = normalize(q[k]);
            if (!value)
                throw Error('Use letters or numbers in search fields.');
            if (k === 'aircraft') {
                conditions.push('aircraft=?');
                params.push(['737800', 'B737800', '738'].includes(value) ? 'B738' : value);
            }
            else {
                conditions.push('instr(' + k + ',?)>0');
                params.push(value);
            }
        }
        const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
        const offset = typeof q.offset === 'number' && Number.isSafeInteger(q.offset) && q.offset > 0 ? q.offset : 0;
        const count = Number(this.db.prepare('SELECT count(*) AS n FROM legs' + where).get(...params).n);
        const rows = this.db
            .prepare('SELECT item FROM legs' + where + ' ORDER BY complete DESC,start DESC,key LIMIT 30 OFFSET ?')
            .all(...params, offset)
            .map((r) => JSON.parse(String(r.item)));
        const days = this.db
            .prepare('SELECT DISTINCT day FROM legs ORDER BY day DESC LIMIT 366')
            .all()
            .map((r) => String(r.day));
        return { rows, days, offset, count, job: this.job };
    }
}
exports.Catalog = Catalog;
//# sourceMappingURL=catalog.js.map