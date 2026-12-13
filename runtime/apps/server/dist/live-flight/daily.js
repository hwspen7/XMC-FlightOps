"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.unpack = unpack;
exports.indexDay = indexDay;
const node_worker_threads_1 = require("node:worker_threads");
const catalog_1 = require("./catalog");
const history_1 = require("./history");
// Treat split TAR files as one continuous stream. Never extract paths.
async function unpack(chunks, onTrace) {
    let pending = Buffer.alloc(0), remaining = 0, padding = 0, zeros = 0;
    let parts;
    for await (const chunk of chunks) {
        let buf = Buffer.concat([pending, chunk]);
        pending = Buffer.alloc(0);
        while (buf.length) {
            if (remaining) {
                const n = Math.min(remaining, buf.length);
                if (parts)
                    parts.push(buf.subarray(0, n));
                buf = buf.subarray(n);
                remaining -= n;
                if (!remaining && parts) {
                    onTrace(Buffer.concat(parts));
                    parts = undefined;
                }
            }
            else if (padding) {
                const n = Math.min(padding, buf.length);
                buf = buf.subarray(n);
                padding -= n;
            }
            else {
                if (buf.length < 512) {
                    pending = buf;
                    break;
                }
                const h = buf.subarray(0, 512);
                buf = buf.subarray(512);
                if (h.every((x) => !x)) {
                    zeros++;
                    continue;
                }
                const octal = (a, b) => parseInt(h.toString('ascii', a, b).trim(), 8);
                const sum = h.reduce((s, v, i) => s + (i >= 148 && i < 156 ? 32 : v), 0);
                if (zeros || sum !== octal(148, 156))
                    throw Error('Invalid daily archive header.');
                remaining = octal(124, 136);
                if (!Number.isSafeInteger(remaining) || remaining < 0)
                    throw Error('Invalid entry length.');
                padding = (512 - (remaining % 512)) % 512;
                const name = h.toString('ascii', 0, 100).split('\0')[0];
                if (remaining &&
                    remaining <= 8388608 &&
                    (h[156] === 48 || !h[156]) &&
                    /(^|\/)trace_full_[a-f0-9]{6}\.json(\.gz)?$/i.test(name))
                    parts = [];
            }
        }
    }
    if (remaining || padding || pending.length || zeros < 2)
        throw Error('Truncated daily archive. Partial results retained.');
}
async function indexDay(day, folder, signal, report) {
    if (!(0, catalog_1.validDay)(day))
        throw Error('Invalid archive day.');
    const job = {
        day,
        state: 'running',
        bytes: 0,
        total: 0,
        traces: 0,
        skipped: 0,
        segments: 0,
    };
    const repo = 'adsblol/globe_history_' + day.slice(0, 4);
    const tag = 'v' + day.replaceAll('-', '.') + '-planes-readsb-prod-0';
    const manifest = await fetch('https://api.github.com/repos/' + repo + '/releases/tags/' + tag, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    });
    if (!manifest.ok)
        throw Error('Daily release unavailable (HTTP ' + manifest.status + '). Try another day.');
    const { assets } = (await manifest.json());
    const files = assets
        .filter((a) => a.name.startsWith(tag + '.tar'))
        .sort((a, b) => a.name.localeCompare(b.name));
    if (!files.length ||
        files.length > 12 ||
        files.some((a, i) => (a.name !== tag + '.tar.a' + String.fromCharCode(97 + i) &&
            !(files.length === 1 && a.name === tag + '.tar')) ||
            !Number.isSafeInteger(a.size) ||
            a.size <= 0))
        throw Error('Unsupported daily release layout.');
    job.total = files.reduce((n, a) => n + a.size, 0);
    if (job.total > 12000000000)
        throw Error('Daily release exceeds 12 GB.');
    report(job);
    let last = 0;
    async function* download() {
        for (const file of files) {
            const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + file.name;
            let received = 0;
            for (let attempt = 0; received < file.size; attempt++) {
                try {
                    const response = await fetch(url, {
                        signal: AbortSignal.any([signal, AbortSignal.timeout(1800000)]),
                        headers: received ? { Range: 'bytes=' + received + '-' } : {},
                    });
                    if (!response.body ||
                        (!received
                            ? response.status !== 200
                            : response.status !== 206 ||
                                !response.headers.get('content-range')?.startsWith('bytes ' + received + '-')))
                        throw Error('Release download unavailable (HTTP ' + response.status + ').');
                    const reader = response.body.getReader();
                    for (;;) {
                        const { value, done } = await reader.read();
                        if (done)
                            break;
                        received += value.length;
                        job.bytes += value.length;
                        if (received > file.size)
                            throw Error('Unexpected archive size.');
                        yield value;
                        if (Date.now() - last > 750) {
                            last = Date.now();
                            report(job);
                        }
                    }
                    if (received !== file.size)
                        throw Error('Incomplete download.');
                }
                catch (e) {
                    if (signal.aborted || attempt >= 2 || received >= file.size)
                        throw e;
                }
            }
        }
    }
    const db = new catalog_1.Catalog(folder);
    try {
        await unpack(download(), (data) => {
            job.traces++;
            let raw, legs;
            try {
                raw = (0, history_1.decode)(data);
                legs = (0, history_1.parseTrace)(raw, day, 'index');
            }
            catch {
                job.skipped++;
                return;
            }
            db.save(raw, legs, day, data);
            job.segments += legs.length;
        });
        if (!job.segments)
            throw Error('No supported segments in this release.');
        job.state = 'finished';
        report(job);
    }
    finally {
        db.close();
    }
}
if (node_worker_threads_1.parentPort && node_worker_threads_1.workerData?.day) {
    const controller = new AbortController();
    const port = node_worker_threads_1.parentPort;
    port.on('message', () => controller.abort());
    indexDay(node_worker_threads_1.workerData.day, node_worker_threads_1.workerData.folder, controller.signal, (x) => port.postMessage(x))
        .catch((e) => port.postMessage(controller.signal.aborted ? { state: 'stopped' } : { state: 'failed', error: e.message }))
        .finally(() => port.close());
}
//# sourceMappingURL=daily.js.map