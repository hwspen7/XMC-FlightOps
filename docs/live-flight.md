# Live Flight for X-Plane 12

Live Flight moves the player aircraft along one airborne Boeing 737-800 trajectory. Only the stock Laminar Research 737-800 is supported. Both aircraft must report ICAO type B738. Select the simulator aircraft manually. The plugin also checks the player model path against `Aircraft/Laminar Research/Boeing 737-800/b738.acf` under the simulator root. Third-party aircraft in other folders are rejected, even if their type code matches. An in-place modification of the original file cannot be detected.

## Windows setup

Close X-Plane and any other XMC server first. Use a separate test flight. Starting sync relocates the player aircraft and may load scenery and initialize running engines. Stopping requests a pause. Reload the flight before resuming physics. This version provides no manual takeover or cockpit systems reconstruction.

For the prebuilt Windows x64 package, install Node.js 24, extract to a writable folder, run **Install.cmd** and enter the folder that contains X-Plane.exe. Run **Start.cmd** to launch the server. The package includes the compiled server, web interface, runtime dependencies and player plugin. Keep the extracted directory intact.

For a source build, install Node.js 24, pnpm 12, Visual Studio with C++ support, CMake and the official X-Plane SDK. From the repository root in PowerShell run the following commands, substituting your installation paths.

```powershell
pnpm install --frozen-lockfile
pnpm build
cmake -S native/xplane-plugin -B build/native -A x64 -DXPLANE_SDK_DIR="C:/SDK"
cmake --build build/native --config Release
ctest --test-dir build/native -C Release --output-on-failure
node scripts/install-live-flight.cjs "G:\Steam\steamapps\common\X-Plane 12" "build/native/Release/win.xpl"
pnpm start:server
```

The local installer sets loopback HTTP port 3000, disables TLS in this copy, enables native simulator output, and generates a shared random token. It installs under Resources/plugins/XPlaneMotionController/64 and writes controller.conf one level above. Existing files and a restore manifest are backed up in live-flight-backups. Keep these backups private. To revert, close both applications, restore the originals listed in the manifest, and remove only files marked as newly created. For an existing LAN setup, skip the installer, replace the binary manually, preserve your TLS and token settings, and use XPLANE_TRANSPORT=native with XPLANE_OUTPUT_ENABLED=true. The native UDP link uses a shared secret in cleartext. Keep it on a trusted network and synchronize both computer clocks.

## First flight

1. Load the stock Boeing 737-800, leave the simulator running at normal speed, and disarm mobile control. Check for other plugins controlling the player aircraft.
2. Open [Live Flight](http://127.0.0.1:3000/?view=desktop&page=live) or use **Real-World Flight Ops** in the desktop console. Enter the server pairing code and click **Find flights**. Search the snapshot by ICAO callsign, registration or six-digit hex address. A marketed ticket number may differ from the transmitted callsign.
3. Select a cruising flight with recent position reports. Previewing a snapshot leaves X-Plane unchanged. Check the four connection indicators, then click **Start sync**. Allow roughly 9 seconds for the buffer and additional time for scenery. Stay connected to the server. The browser may remain in the background.
4. Wait for **Tracking** and compare the player readback against the moving target. **Predicting** means the newest observation is slightly behind the playback clock. **Positioning** means the plugin has yet to confirm writes. The map plots the commanded path. If tiles fail, a coordinate grid remains available.
5. Click **Stop sync**. Check that X-Plane pauses and the player override clears. Reload the flight instead of unpausing the externally positioned aircraft. The system never attempts to resume it. If a server or network failure interrupts a flight, verify the pause directly in X-Plane.

## Data and timing

- [adsb.lol](https://www.adsb.lol/docs/open-data/api) provides live data under ODbL 1.0. The server fetches /v2/type/B738 on demand, then /v2/hex/{address} every 5 seconds during a session. Only the server reads the optional ADSB_LOL_API_KEY from .env. The anonymous allowance of 500 requests per day per IP at release covers about 41 minutes at this interval, less searches and other usage. Check the provider for current limits. HTTP 429 stops sync and honors Retry-After. Coverage and continuity vary.
- [readsb fields](https://github.com/wiedehopf/readsb/blob/dev/README-json.md) supply position age, geometric height above WGS84, ground speed, true track and geometric or barometric climb rate. EGM96 converts height to metres MSL. Pressure altitude alone cannot drive the aircraft. Ground targets, incomplete observations and positions beyond 85° latitude are excluded.
- The server resamples at a nominal 20 Hz with a 9-second delay and up to 3 seconds of extrapolation. It rejects impossible jumps, identity changes and reports older than 12 seconds. A new selection requires an explicit start. No synthetic fallback is used.
- The native plugin calls [XPLMPlaceUserAtLocation](https://developer.x-plane.com/sdk/XPLMPlaceUserAtLocation/) for distant scenery. During tracking it controls only override_planepath[0], converts coordinates via XPLMWorldToLocal and writes local position and velocity each flight loop. It checks the written values and reports a session-specific acknowledgment. Loss of fresh commands for 1.25 seconds while tracking triggers a pause request and override release when the flight loop runs. Scenery loading has a separate 180-second startup window.
- Track, flight-path inclination and level wings approximate visual orientation. Wind correction, detailed attitude, ground movement, weather, history and interactive takeover are outside Live Flight. [X-Plane positioning behavior](https://developer.x-plane.com/article/movingtheplane/) means derived instruments such as IAS can freeze during override. Use the ADS-B ground speed and position readback for verification. For simulation only.

## Verification

Run `pnpm typecheck`, `pnpm build`, `pnpm test`, `node --test scripts/install-live-flight.test.cjs` and CTest as above. For simulator acceptance, confirm initial relocation, sustained movement, pause and override release on stop, and repeat with a console disconnect. A test host can verify plugin calls but cannot validate actual scenery, the flight model or instrument behavior. A Windows X-Plane 12 session is required for final in-simulator acceptance.
