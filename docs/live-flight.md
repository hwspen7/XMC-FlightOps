# Live and Historical Flight for X-Plane 12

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

## Historical Flight

Use **Real-World Flight Ops → Historical Flight** for real aircraft tracks. The separate **Flight Reconstruction** workspace still opens local simulator recordings.

1. Enter the pairing code and a six-character ICAO hex address. To copy an address, select a row in **Live Flight** before switching tabs. Set the UTC day and choose **Find history**. For a known example, try **A35CFE** on **2026-12-11**, then filter for **NAC2755**. Availability depends on the archive.
2. Alternatively, open a single [adsb.lol readsb trace](https://www.adsb.lol/docs/open-data/historical) as JSON or gzip. Extract the individual aircraft file from a daily download first. Both the input and decompressed JSON must fit within 8 MiB. Files go to your paired server. It keeps the selected archive in memory for the connection.
3. Choose a segment. The chart and time slider show a sampled preview. Drag to choose any start time. The server reconstructs from the full segment during playback. Source times are UTC. The simulated date and time of day remain unchanged.
4. Optional **Load historical weather** sends sampled coordinates and dates to [Open-Meteo](https://open-meteo.com/en/docs/historical-forecast-api) and selects regional weather replacement for this replay. Review the preview. Choose **Use simulator weather** to leave the weather alone. If retrieval fails, the error stays visible and you can still start without weather. Avoid running other weather plugins at the same time.
5. With the stock Boeing 737-800 loaded, the simulator unpaused and mobile inputs disarmed, choose **Start replay**. The source clock waits for the plugin to confirm tracking. Use **Pause** to hold the position and **Resume** to continue. Select 0.5×, 1×, 2× or 4×. Displayed speeds and moving velocity datarefs use the original flight's units and rate. Changing speed scales the replay clock. In-flight seeks are limited to 30 km from the current position to stay in loaded scenery.
6. **Stop replay**, the end of the segment or a lost connection requests a simulator pause and releases the player path. Check the pause and weather settings, then reload the flight before resuming. Do not simply unpause. A replay pause keeps the path active. Pausing X-Plane itself stops synchronization.

### Coverage and estimates

- The server requests one aircraft and UTC date from the adsb.lol globe archive, or the recent trace for today. The globe endpoint can change or return no data. The [published archives](https://github.com/adsblol/globe_history) offer a separate import route. The source is licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Search by callsign applies within that aircraft's returned segments. Midnight crossings require separate daily lookups.
- Stale and repeated reports are skipped. Leg flags, callsign changes, large jumps and gaps over 120 seconds split the path. Segments shorter than five seconds are omitted. Ground, departure and arrival coverage depends on the receivers. Ground positions use a terrain probe with an approximate 2.5 m aircraft reference height. Landing gear, wheels, flaps and cockpit systems are not animated by the replay.
- Geometric altitude is converted to MSL using EGM96. Pressure-only fixes are identified in the preview and adjusted using nearby paired geometric reports when available. A bounded vertical filter reduces quantization jumps before shape-preserving cubic interpolation. Direction and longitude wrap through the shortest arc. Roll uses reported bank or an estimate from speed and turn rate. Pitch uses flight path angle plus a small airborne offset. Heading uses true heading if present, otherwise ground track with a wind correction when regional weather was loaded. These estimates are for visual playback.
- [Weather data by Open-Meteo](https://open-meteo.com/) is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Check the provider's terms for commercial use. The server uses hourly historical forecasts, with the forecast service's recent data for the most recent week. It samples the route at roughly 15-minute intervals, up to 32 points, and interpolates hourly data and route samples in UTC. Wind uses surface and 850, 500 and 250 hPa data mapped to approximate heights. Regional sea-level temperature uses a standard lapse rate, precipitation intensity saturates at 10 mm per hour, and cloud fraction maps to a single existing cloud layer. Cloud type, base, visibility, turbulence and exact conditions at the aircraft are not reconstructed.
- The plugin stores the regional values it changes, updates them once per second and restores them on normal stop, timeout or plugin disable. [X-Plane weather](https://developer.x-plane.com/article/weather-datarefs-in-x-plane-12/) can take time to render clouds. A process crash can prevent restoration. Verify weather mode after an interruption.

## Live data and timing

- [adsb.lol](https://www.adsb.lol/docs/open-data/api) provides live data under ODbL 1.0. The server fetches /v2/type/B738 on demand, then /v2/hex/{address} every 5 seconds during a session. Only the server reads the optional ADSB_LOL_API_KEY from .env. The anonymous allowance of 500 requests per day per IP at release covers about 41 minutes at this interval, less searches and other usage. Check the provider for current limits. HTTP 429 stops sync and honors Retry-After. Coverage and continuity vary.
- [readsb fields](https://github.com/wiedehopf/readsb/blob/dev/README-json.md) supply position age, geometric height above WGS84, ground speed, true track and geometric or barometric climb rate. EGM96 converts height to metres MSL. Pressure altitude alone cannot drive the aircraft. Ground targets, incomplete observations and positions beyond 85° latitude are excluded.
- The server resamples at a nominal 20 Hz with a 9-second delay and up to 3 seconds of extrapolation. It rejects impossible jumps, identity changes and reports older than 12 seconds. A new selection requires an explicit start. No synthetic fallback is used.
- The native plugin calls [XPLMPlaceUserAtLocation](https://developer.x-plane.com/sdk/XPLMPlaceUserAtLocation/) for distant scenery. During tracking it controls only override_planepath[0], converts coordinates via XPLMWorldToLocal and writes local position and velocity each flight loop. It checks the written values and reports a session-specific acknowledgment. Loss of fresh commands for 1.25 seconds while tracking triggers a pause request and override release when the flight loop runs. Scenery loading has a separate 180-second startup window.
- Live orientation uses measured heading and roll when available, with estimates from track, turn rate and climb angle otherwise. The real-time feed requires airborne observations. Historical playback also accepts ground reports. [X-Plane positioning behavior](https://developer.x-plane.com/article/movingtheplane/) means derived instruments such as IAS can freeze during override. Use the ADS-B ground speed and position readback for verification. For simulation only.

## Verification

Run `pnpm typecheck`, `pnpm build`, `pnpm test`, `node --test scripts/install-live-flight.test.cjs` and CTest as above. For historical acceptance, check that the route, source clock, terrain alignment and weather follow the selected segment. Verify that holding replay prevents drift, changing speed advances source time correctly and stopping restores the weather values. For live simulator acceptance, confirm initial relocation, sustained movement, pause and override release on stop, and repeat with a console disconnect. A test host can verify plugin calls but cannot validate actual scenery, the flight model or instrument behavior. A Windows X-Plane 12 session is required for final in-simulator acceptance.
