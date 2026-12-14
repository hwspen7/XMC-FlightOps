"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runtimeFileIdentity = runtimeFileIdentity;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_crypto_1 = require("node:crypto");
const sha = (b) => (0, node_crypto_1.createHash)('sha256').update(b).digest('hex');
const read = (p, max) => { const s = (0, node_fs_1.statSync)(p); if (!s.isFile() || s.size > max)
    throw Error('Invalid runtime file'); return (0, node_fs_1.readFileSync)(p); };
// A disk observation at mission start/stop, not loaded-binary attestation.
function runtimeFileIdentity(root, simRoot) {
    try {
        if (!simRoot)
            return null;
        const b = Buffer.from(read((0, node_path_1.resolve)(root, 'BUILD-MANIFEST.json'), 4 * 1024 * 1024).toString('utf8').replace(/\r\n/g, '\n'));
        const m = JSON.parse(b.toString('utf8')), r = m.sourceCommit;
        if (typeof r !== 'string' || !/^[a-f0-9]{40}$/.test(r) || ['serverSourceCommit', 'webSourceCommit', 'nativeSourceCommit'].some(k => m[k] !== r) || m.feedbackProtocol !== 7 || m.requiredFeedbackProtocol !== 7)
            return null;
        const entries = m.files?.filter((e) => e.path === 'plugin/64/win.xpl');
        if (entries?.length !== 1)
            return null;
        const hash = sha(read((0, node_path_1.resolve)(simRoot, 'Resources/plugins/XPlaneMotionController/64/win.xpl'), 64 * 1024 * 1024));
        if (hash !== entries[0].sha256)
            return null;
        return { sourceCommit: r, manifestSha256: sha(b), installedPluginSha256: hash, protocol: 7 };
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=runtime-file-identity.js.map