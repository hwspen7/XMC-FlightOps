// Incremental IEEE CRC-32 over canonical UTF-8 JSONL bytes. Corruption check,
// not a cryptographic authenticity signature.
const archiveCrcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    let c = i;
    for (let j = 0; j < 8; j++)
        c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
export function archiveCrcUpdate(state, text) {
    let c = state >>> 0;
    for (const b of new TextEncoder().encode(text))
        c = archiveCrcTable[(c ^ b) & 255] ^ (c >>> 8);
    return c >>> 0;
}
export function archiveCrcHex(state) { return ((state ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0'); }
export function playerProfile(sim) {
    const plugin = sim.livePlugin;
    const name = 'Laminar Research 737-800';
    return { name, issue: sim.telemetry.aircraftIcao === 'B738' && plugin?.stockB738 ? '' :
            'Load the Laminar Research 737-800 (B738) and check the installed plugin.' };
}
export * from './incidents';
