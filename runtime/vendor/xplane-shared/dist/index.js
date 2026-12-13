"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.archiveCrcUpdate = archiveCrcUpdate;
exports.archiveCrcHex = archiveCrcHex;
exports.playerProfile = playerProfile;
// Incremental IEEE CRC-32 over canonical UTF-8 JSONL bytes. Corruption check,
// not a cryptographic authenticity signature.
const archiveCrcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    let c = i;
    for (let j = 0; j < 8; j++)
        c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
function archiveCrcUpdate(state, text) {
    let c = state >>> 0;
    for (const b of new TextEncoder().encode(text))
        c = archiveCrcTable[(c ^ b) & 255] ^ (c >>> 8);
    return c >>> 0;
}
function archiveCrcHex(state) { return ((state ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0'); }
function playerProfile(sim) {
    const plugin = sim.livePlugin;
    const status = plugin?.ziboAutomation;
    const zibo = status != null;
    if (sim.telemetry.aircraftIcao !== 'B738' || !plugin || plugin.stockB738 === zibo)
        return {
            name: 'Laminar or Zibo 737-800', zibo: false,
            issue: 'Load a Laminar Research or Zibo 737-800 (B738) and check the installed plugin.',
        };
    if (!zibo)
        return { name: 'Laminar Research 737-800', zibo: false, issue: '' };
    const active = ['CMD A', 'CMD B', 'A/T ARM'].filter((_, i) => status & (1 << i));
    const issue = !Number.isInteger(status) || status < 0 || status > 7
        ? 'Waiting for Zibo control data. Check aircraft plugin loading and version.'
        : active.length ? 'Disengage Zibo ' + active.join(' and ') + ' before starting.' : '';
    return { name: 'Zibo 737-800', zibo: true, issue };
}
