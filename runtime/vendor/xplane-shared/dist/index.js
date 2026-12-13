"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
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
    const name = 'Laminar Research 737-800';
    return { name, issue: sim.telemetry.aircraftIcao === 'B738' && plugin?.stockB738 ? '' :
            'Load the Laminar Research 737-800 (B738) and check the installed plugin.' };
}
__exportStar(require("./incidents"), exports);
