# Direct Windows runtime checkout

This directory contains the compiled Windows runtime extracted from the release package in commit `a134e3ff161c8538069aa540a23df349a19524f5` (application source revision `9407126d37b807b034e2cdefcc4e4e94836ccea6`). The bundled plugin, compiled JS/CSS, airport references and local shared package are tracked directly. Third-party npm dependencies are restored using the original package-lock.json; node_modules is not committed. No ZIP extraction or C++ compilation is required for this published revision.

From the repository root, with X-Plane and any previous XMC server closed:

```powershell
.\Install.cmd "G:\Steam\steamapps\common\X-Plane 12"
.\Start.cmd
```

Node.js 24 or newer and network access to the npm registry are required for installation. Re-run Install.cmd after runtime updates. The installer creates runtime/.env, backs up the old plugin and configuration in runtime/live-flight-backups, and copies win.xpl into the simulator. The server runs from runtime/apps/server; see console output and docs/live-flight.md for test procedure. A source change does not automatically update these compiled files; publish matching runtime files whenever the application or plugin changes. The existing ZIP is retained as a legacy offline deployment alternative.

The compiled build has not been qualified in a real X-Plane 12 / Zibo simulator session. Follow the supervised acceptance procedure in [Live-Flight.md](Live-Flight.md).

## Native compatibility update

The source adds recognition of Zibo under `Aircraft/Laminar Research/B737-800X/`. Until the Windows plugin is rebuilt and the tracked runtime is published, the previous binary does not support this layout. `Install.cmd` refuses to install the stale default plugin; an explicitly supplied rebuilt plugin path may be used as the second argument. The original ZIP is unchanged.

The server runtime includes the physics initial acknowledgement update. The native plugin is unchanged. Camera/view controls remain independent of flight controls. See Live-Flight.md for the bounded initial brake hold and feedback diagnostics.

Physics feedback protocol 2 requires the newly published native plugin. Close X-Plane and the server, pull the publication commit and rerun Install.cmd. The marker runtime/plugin/FEEDBACK-PROTOCOL.txt is created by the Windows build only. The legacy ZIP remains unchanged.
