# Direct Windows runtime checkout

This directory contains the compiled Windows runtime extracted from the release package in commit `a134e3ff161c8538069aa540a23df349a19524f5` (application source revision `9407126d37b807b034e2cdefcc4e4e94836ccea6`). The bundled plugin, compiled JS/CSS, airport references and local shared package are tracked directly. Third-party npm dependencies are restored using the original package-lock.json; node_modules is not committed. No ZIP extraction or C++ compilation is required for this published revision.

From the repository root, with X-Plane and any previous XMC server closed:

```powershell
.\Install.cmd "G:\Steam\steamapps\common\X-Plane 12"
.\Start.cmd
```

Node.js 24 or newer and network access to the npm registry are required for installation. Re-run Install.cmd after runtime updates. The installer creates runtime/.env, backs up the old plugin and configuration in runtime/live-flight-backups, and copies win.xpl into the simulator. The server runs from runtime/apps/server; see console output and docs/live-flight.md for test procedure. A source change does not automatically update these compiled files; publish matching runtime files whenever the application or plugin changes. The existing ZIP is retained as a legacy offline deployment alternative.

The compiled build has not been qualified in a real X-Plane 12 / Zibo simulator session. Follow the supervised acceptance procedure in [Live-Flight.md](Live-Flight.md).

## Current native runtime: physics feedback protocol 3

The current tracked Windows plugin includes the native stationary command lease and coordinated feedback recovery. Pull the latest feature/live-flight commit, verify the protocol marker contains 3, close X-Plane and the server, and rerun Install.cmd. See Live-Flight.md for the current thresholds and qualification procedure. The earlier ZIP and its embedded plugin remain legacy artifacts and are not suitable for protocol 3. The native runtime has passed automated regression tests; actual sustained Laminar 737-800 flight is not yet qualified.

**Current version: protocol 4.** Pull the published protocol 4 native runtime, close the simulator and server, rerun Install.cmd. 1x clock lock and targeted flight command guards are active only during autonomous physics flight. See Live-Flight.md. The older ZIP is unchanged.

**Current version: protocol 5.** Reinstall after the matching Windows and web publication. MCP targets and geographic FMS sequencing are available on the stock B738; actual native mode capture remains optional and must be verified in the simulator.

**Protocol 6:** Arrival taxi can be requested independently of departure pushback capability. Select Arrival taxi for runway-to-gate, and optionally Historical departure date / UTC daylight and separately loaded historical weather. A missing local airport route disables the associated taxi option. Default DSF checks are advisory, not a scenery installer. When no verified exit is reachable, the controller attempts a runway stop and reports incomplete taxi. Actual traffic and gate occupancy are not yet verified. Install the matching published version 6 runtime.

### Protocol 7: native trim and measured authority/contact transitions

Stock B738 direct-feedback flight can unload sustained elevator demand through the real writable elevator trim selector, only in stable clean airborne conditions, with simulated-time dwell, rate and relative travel limits, verified readback, and immediate inhibition on conflicts. Native AP and ground/approach phases retain their own authority. No trim is reset on stop. Feedback re-seeds from measured attitude, speed, rates and available pilot input readbacks on native AP release, not a position write. Gear evidence identifies an unambiguous tricycle layout using existing geometry and contact telemetry; unknown or discontinuous data cannot certify nose contact. Pitch proxy remains separately labeled. Quality reports expose actual trim range, writes, and main/nose wheel events. The optional trim path must be verified in real X-Plane; this is not a certified flight controller or a full airframe identification. Reinstall matched protocol 7 Windows/web/server runtime. Legacy ZIP unchanged.
