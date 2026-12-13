"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const platform_ws_1 = require("@nestjs/platform-ws");
const app_module_1 = require("./app.module");
const settings_1 = require("./configuration/settings");
async function bootstrap() {
    const tlsEnabled = Boolean(settings_1.settings.tlsCertFile && settings_1.settings.tlsKeyFile);
    if (Boolean(settings_1.settings.tlsCertFile) !== Boolean(settings_1.settings.tlsKeyFile)) {
        throw new Error('Both TLS_CERT_FILE and TLS_KEY_FILE are required for HTTPS');
    }
    if (settings_1.settings.host === '0.0.0.0' && !tlsEnabled) {
        throw new Error('Refusing to expose an unencrypted control server on the LAN');
    }
    const httpsOptions = tlsEnabled ? {
        cert: (0, node_fs_1.readFileSync)((0, node_path_1.resolve)(settings_1.settings.projectRoot, settings_1.settings.tlsCertFile)),
        key: (0, node_fs_1.readFileSync)((0, node_path_1.resolve)(settings_1.settings.projectRoot, settings_1.settings.tlsKeyFile)),
    } : undefined;
    const app = await core_1.NestFactory.create(app_module_1.AppModule, { httpsOptions });
    app.useWebSocketAdapter(new platform_ws_1.WsAdapter(app));
    app.enableShutdownHooks();
    const webRoot = (0, node_path_1.resolve)(settings_1.settings.projectRoot, 'apps/web/dist');
    if ((0, node_fs_1.existsSync)(webRoot))
        app.useStaticAssets(webRoot);
    await app.listen(settings_1.settings.port, settings_1.settings.host);
    const logger = new common_1.Logger('Bootstrap');
    logger.log(`Listening on ${tlsEnabled ? 'https' : 'http'}://${settings_1.settings.host}:${settings_1.settings.port}`);
    logger.log(`Pairing code: ${settings_1.settings.pairingCode}`);
    logger.log(`Simulator target: ${settings_1.settings.xplaneHost}:${settings_1.settings.xplanePort}`);
    if (!(0, node_fs_1.existsSync)(webRoot))
        logger.warn('Web build not found. Run pnpm build to serve the interface');
}
void bootstrap().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
//# sourceMappingURL=main.js.map