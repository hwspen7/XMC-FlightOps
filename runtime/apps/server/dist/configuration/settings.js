"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.settings = void 0;
const node_crypto_1 = require("node:crypto");
const node_path_1 = require("node:path");
const dotenv_1 = require("dotenv");
const projectRoot = (0, node_path_1.resolve)(process.cwd(), '../..');
(0, dotenv_1.config)({ path: (0, node_path_1.resolve)(projectRoot, '.env'), quiet: true });
function boundedPort(value, fallback) {
    const port = Number(value);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : fallback;
}
exports.settings = {
    projectRoot,
    host: process.env.HOST || '127.0.0.1',
    port: boundedPort(process.env.PORT, 3000),
    tlsCertFile: process.env.TLS_CERT_FILE || '',
    tlsKeyFile: process.env.TLS_KEY_FILE || '',
    pairingCode: process.env.PAIRING_CODE?.trim() || String((0, node_crypto_1.randomInt)(100000, 1000000)),
    outputEnabled: process.env.XPLANE_OUTPUT_ENABLED === 'true',
    transport: process.env.XPLANE_TRANSPORT === 'native' ? 'native' : 'udp',
    nativeToken: process.env.NATIVE_SHARED_TOKEN || '',
    nativePluginPort: boundedPort(process.env.NATIVE_PLUGIN_PORT, 49051),
    nativeListenPort: boundedPort(process.env.NATIVE_LISTEN_PORT, 49052),
    nativeListenHost: process.env.NATIVE_LISTEN_HOST || '127.0.0.1',
    xplaneHost: process.env.XPLANE_HOST || '127.0.0.1',
    xplanePort: boundedPort(process.env.XPLANE_PORT, 49000),
    probeEnabled: process.env.XPLANE_PROBE_ENABLED !== 'false',
};
//# sourceMappingURL=settings.js.map