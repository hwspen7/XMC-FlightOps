# Live and Historical Flight for X-Plane 12

Live Flight follows one airborne Boeing 737-800. Load the intended player aircraft manually. The plugin checks ICAO type B738 and the model path relative to the simulator installation. It sends a model code and control status to the server. The local aircraft path stays in the simulator.

## Zibo 737-800

Install Zibo separately. Update the XMC plugin and server together. Use one of these layouts under the X-Plane folder.

| Model | Recognized aircraft file |
| --- | --- |
| Laminar Research | `Aircraft/Laminar Research/Boeing 737-800/b738.acf` |
| Zibo | `Aircraft/B737-800X/b738.acf` or `Aircraft/B737-800X/b738_4k.acf` |
| Zibo in Extra Aircraft | `Aircraft/Extra Aircraft/B737-800X/b738.acf` or `Aircraft/Extra Aircraft/B737-800X/b738_4k.acf` |
| Zibo in Laminar Research | `Aircraft/Laminar Research/B737-800X/b738.acf` or `Aircraft/Laminar Research/B737-800X/b738_4k.acf` |

Open **Real-World Flight Ops**. Check that **Zibo 737-800** appears in the simulator checklist. Wait for the aircraft systems to finish loading. Disengage both CMD channels and turn A/T ARM off. The plugin reads `cmd_a_status`, `cmd_b_status` and `autothrottle_status` under `laminar/B738/autopilot/`. A missing or invalid indication blocks startup. Losing the indications, engaging automation or changing the aircraft during tracking stops control. Older stock-only plugins cannot identify Zibo. Renamed folders and other B738 models are excluded. The path check cannot detect a modification made in place.

- **Live Flight** and **Start replay** drive the path and attitude. Optional weather works independently. Cockpit estimates stay on the dashboard. Zibo manages its own instruments. Ground clearance uses the same approximate aircraft reference height as the Laminar model.
- **Fly route** uses experimental simulator feedback and standard pilot inputs. Automatic departure setup requests the exact recognized aircraft file already loaded. Stock FMS programming and native autopilot coupling are disabled for Zibo. Gate operations require compatible scenery, available tug controls and no competing pushback plugin. Check the actual throttle, flap, brake and gear response before continuing.
- **Flight Analytics** shows the player model from new recordings. A model change closes the old recording. Older B738 recordings retain their original aircraft code with no inferred variant.

**Simulator acceptance is pending.** Start a separate supervised session with engines running. Check the model after loading the departure runway, then verify takeoff, approach, landing, release and pause in X-Plane. Repeat with your installed Zibo build after any update. The automated tests exercise simulated aircraft interfaces and cannot verify custom aircraft behavior.

## Windows setup

Close X-Plane and any other XMC server first. Use a separate test flight. Starting sync relocates the player aircraft and may load scenery and initialize running engines. Stopping requests a pause. Reload the flight before resuming physics. Manual takeover is unavailable.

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

1. Load a supported Boeing 737-800, leave the simulator running at normal speed, and disarm mobile control. Check for other plugins controlling the player aircraft.
2. Open [Live Flight](http://127.0.0.1:3000/?view=desktop&page=live) or use **Real-World Flight Ops** in the desktop console. Enter the server pairing code and click **Find flights**. Search the snapshot by ICAO callsign, registration or six-digit hex address. A marketed ticket number may differ from the transmitted callsign.
3. Select a cruising flight with recent position reports. Previewing a snapshot leaves X-Plane unchanged. Check the four connection indicators, then click **Start sync**. Allow roughly 9 seconds for the buffer and additional time for scenery. Stay connected to the server. The browser may remain in the background.
4. Wait for **Tracking** and compare the player readback against the moving target. **Predicting** means the newest observation is slightly behind the playback clock. **Positioning** means the plugin has yet to confirm writes. The map plots the commanded path. If tiles fail, a coordinate grid remains available.
5. Click **Stop sync**. Check that X-Plane pauses and the player override clears. Reload the flight instead of unpausing the externally positioned aircraft. The system never attempts to resume it. If a server or network failure interrupts a flight, verify the pause directly in X-Plane.

## Historical Flight

Open **Real-World Flight Ops → Historical Flight** and enter the pairing code shown by the server. Use **Flight Reconstruction** for your own simulator recordings.

1. Select a completed UTC date. Choose **Index worldwide archive for this day** and confirm the download. The server streams the public [adsb.lol releases](https://github.com/adsblol/globe_history) into a local SQLite database. Allow several GB of bandwidth and disk space per day. Results appear during indexing. Stopping retains saved traces. Repeating the import transfers the day again and replaces identical segment keys. The prebuilt ZIP contains reference data only.
2. Search saved flights by callsign or approximate flight number, registration, operator name or code, airport codes or cities, date and aircraft type. Clear the date for all saved days. Clear B738 to analyze other types. **Both takeoff and landing observed** restricts results to one sustained airborne interval bracketed by ground reports. Each transition must span at most 30 seconds with airborne speed above 15 m/s. Review the largest gap before replay. The filter does not guarantee a continuous recording of all ground operations.
3. Click a result. Check the altitude profile, ground coverage and approach gates. The timeline uses a sampled preview. Click a gate to set the preview time or drag the slider before playback. Player replay requires a supported B738 and a B738 trace. All stored fixes drive playback. The simulator clock is unchanged.
4. Optional **Load historical weather** sends sampled coordinates and dates to [Open-Meteo](https://open-meteo.com/en/docs/historical-forecast-api) and selects regional weather replacement for this replay. Review the preview. Choose **Use simulator weather** to leave the weather alone. If retrieval fails, the error stays visible and you can still start without weather. Avoid running other weather plugins at the same time.
5. With a supported Boeing 737-800 loaded, the simulator unpaused and mobile inputs disarmed, choose **Start replay**. The source clock waits for the plugin to confirm tracking. Use **Pause** to hold the position and **Resume** to continue. Select 0.5×, 1×, 2× or 4×. Displayed speeds and moving velocity datarefs use the original flight's units and rate. Changing speed scales the replay clock. In-flight seeks are limited to 30 km from the current position to stay in loaded scenery.
6. **Stop replay**, the end of the segment or a lost connection requests a simulator pause and releases the player path. Check the pause and weather settings, then reload the flight before resuming. Do not simply unpause. A replay pause keeps the path active. Pausing X-Plane itself stops synchronization.

### Search sources and storage

- Public daily indexing supports dated GitHub releases with a TAR or contiguous TAR parts and individual readsb traces. Availability varies by year and date. Callsigns and registrations come from the trace. The operator and approximate IATA number use the callsign prefix. Operational callsigns, code shares and changed airline designators may not resolve to a marketed number. Endpoint estimates use the nearest reference airport within 6 km on the ground or 9.5 km near field elevation with a matching climb or descent. These estimates can be ambiguous.
- **Online flight numbers** optionally uses [Flightradar24](https://fr24api.flightradar24.com/docs). Configure FR24_API_TOKEN in the server environment before launch. A search requests up to 30 summaries and opening a result requests its track. Each can use subscription credits. Only paired clients can search. The server retains online results in the connection session. Provider summaries supply route metadata but track altitude alone cannot establish ground contact. For actual ground transitions, use a readsb trace.
- Direct lookup accepts a six-digit aircraft hex and UTC date. Import also accepts one B738 readsb JSON or gzip file, limited to 8 MiB before and after decompression. Direct and imported traces persist alongside the daily index in the flight-history folder, accessible to paired clients. Set XMC_HISTORY_DIR to change its location. To clear saved history, stop the server and move the entire folder to a backup location. Keep personal recordings separate from shared catalogs.
- The bundled OurAirports reference is public domain. The OpenFlights operator reference is distributed under ODbL. See apps/server/data/NOTICE.md. Public ADS-B traces are subject to [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Check data terms before redistribution. UTC midnight splits daily files. Separate segments require separate playback.

### Physics flight

**Fly route** runs an experimental feedback controller for Laminar and Zibo 737-800 models in X-Plane 12. The result is a new simulator flight using historical route geometry. **Start replay** remains available for synchronized visual playback with a timeline. Neither mode is for real aircraft or training credit.

1. Update the plugin, server and web app together. Open a separate simulator flight with the intended aircraft. Use normal speed, disarm mobile controls, disengage autopilot and autothrottle and disable conflicting input plugins. Check fuel, payload and weather for the intended duration. Start in light winds.
2. Choose a historical B738 segment with both transitions observed. Look under **Physics flight** for the two estimated runway identifiers, true courses and usable lengths. Verify the selected runways against your installed scenery. A missing or ambiguous match blocks launch. Public data and add-on scenery can disagree.
3. For a runway start, line up with engines running, stopped on the centerline near the departure threshold. The manual check allows 120 m before to 350 m beyond the threshold, within 8° of true runway course and below 4 kt. Where supported, selecting **Load departure runway** and clicking **Fly route** requests a new simulator flight 55 m along the runway with engines running. This ends the current flight and may reset simulator settings. Leave the option unchecked to retain your own setup. The console never falls back to forced placement.
4. Select any optional features below. Click **Fly route** and keep the console connected. Preparation holds the brakes until both engines, all three gear indications and flap deployment are confirmed. Watch commanded inputs, actual IAS, engine response, fuel, flight path and deviations. The map shows the simulator aircraft. The profile, reference UTC and historical approach review describe the archive. Time follows the simulation and can differ from the original schedule. Seeking and accelerated replay are disabled.
5. Supervise the entire run. **Stop flight**, disconnects, loss of feedback, conflicting authority, detected flight envelope violations and completion request a pause and release controls. Check the pause in X-Plane and reload before resuming. There is no player handoff. Flight archives are saved on the server. Open **Flight Reconstruction** for **Flight vs route**, contact, fuel and energy measurements.

#### Optional features

- **Load FMS route** replaces the active simulator flight plan. Save your existing plan first. Preview the route before departure. The server reduces the recorded horizontal and vertical profile to at most 96 coordinate fixes with altitudes in feet. The plugin receives the entire sequence while holding the brakes, writes the plan and reads back the count, positions and altitudes. The plugin continues checking one entry per flight loop. A change to the entry count or a mismatched coordinate or altitude interrupts the run. A failed write may leave a partial plan. Reload the flight if this occurs. Published procedures, performance initialization and airline FMC programming are outside this reconstruction.
- **Use native autopilot** also selects FMS loading. When supported, the plugin requests lateral GPS tracking, FMS vertical guidance and autothrottle during the airborne portion. Short routes may never enter the engagement window. Watch the active leg, control source, LNAV, VNAV, autothrottle and servo indications. The plugin releases its axis overrides and stops commanding throttle during the attempt. Capture requires servo and autothrottle confirmation, lateral capture and an active FMS vertical speed or path mode. Altitude hold is displayed separately and cannot confirm VNAV. Guidance falls back if the active leg moves backwards or outside the expected route corridor. The panel displays the release reason. A four-second timeout, lost capture or sustained excessive deviation returns control to the feedback controller when authority is clear. Conflicts stop the run. Approach and landing always use feedback control.
- **Gate to gate** requires connected taxi routes at both ends and plugin pushback support. Inspect the proposed gates and taxiways. Gates are estimated from scenery and any nearby observations. Start stopped with engines running at the displayed stand, aligned with the stand heading. Where available, **Load departure gate** starts a new simulator flight there. A virtual tug applies force and yaw moment during pushback. Leave other tugs disconnected. The controller then taxis out, lines up and starts the departure sequence. Turn anticipation uses the angle between taxi segments. After landing the controller estimates stopping margin and can select one of up to three later connected exits. A changed taxiway or stand appears on the panel. Parking requires sustained brake readback while stopped. An unreachable exit without an alternative, excessive ground motion or lost path interrupts the session.
- **Go around** requests a single retry on the first final approach before flare. The controller may also initiate a retry for poor alignment, landing configuration or unstable flight. The generated circuit uses runway geometry to climb, turn downwind, turn base and rejoin final. Lateral deviation during the circuit refers to the active circuit leg. The circuit is independent of published procedures. Monitor terrain and keep traffic clear. A second failed approach ends the run.

The installer sets `XMC_SIM_ROOT` to the X-Plane directory. For a source build, set it in the project environment and restart after scenery changes. The server reads enabled scenery in `Custom Scenery/scenery_packs.ini` and Global Airports. The first lookup can take time. It uses [airport data](https://developer.x-plane.com/article/airport-data-apt-dat-12-00-file-format-specification/) to find jet stands and follow directed taxi edges, excluding marked undersized links and runway shortcuts. Some layouts lack usable ramps, access points or connected routes. The panel explains why the gate option is unavailable. Runway operation remains available on eligible routes. Check the route visually in an empty test scenario.

#### How it works

The route builder uses a sustained airborne interval of at least 60 seconds, two ground transitions within 30 seconds each, runway geometry and at least 18 km of track. The simulated runway length filters are 1,800 m for departure and 1,650 m for arrival. These filters cannot establish aircraft performance. The builder accounts for displaced thresholds and rejects contradictory backward fixes where the adjacent reported tracks agree. Progress follows the aircraft's projection onto a local portion of the route. Crossing a later segment does not advance the flight clock to that segment.

The controller steers with roll, pitch and yaw inputs. It uses measured airspeed, wind, speed trend, thrust response and weight when available to adjust targets and power. It can intercept the route after a moderate deviation. It requests gear, flaps, speedbrakes, brakes and available lights. Position, velocity, attitude, engine spool, thrust, fuel burn, forces, loads, gear deployment and wheel contact come from the simulator. Targets include a geometric 3° final and heuristic speed margins. The original crew's inputs, payload, exact weather, cockpit settings and touchdown loads remain unknown. Curved finals, short fields, extreme winds and scenery differences can lead to an interruption or an unsuccessful landing.

The optional [flight initialization API](https://developer.x-plane.com/sdk/XPLMInitFlight/) is resolved at runtime. The plugin uses FLY or the extended OPS message with an immutable start point. It never enables the player path override for a physics session. Only the three pilot axes and toe brakes acquire input overrides. During tracking the server rejects feedback older than 300 ms or an unrecognized or overdue command acknowledgement. The plugin independently stops after a 500 ms command gap. These are simulator safeguards. Always check the simulator directly after an interruption.

#### Verification and flight reports

Install the plugin, server and browser bundle together. Physics flight requires current ownership telemetry. A normal start requires a clear player path and free pilot inputs. During tracking, each accepted sample must agree with the plugin's reported control authority. Repeated samples never advance the controller. A stale acknowledgement stops the run. There is no automatic restart.

**Projected clearance** uses six scenery probes spaced two seconds apart along the current local velocity vector, refreshed every 200 ms above 35 m/s horizontal speed. A missing probe invalidates the estimate. It is a straight-line estimate in the current scenery. It cannot assess traffic, obstacles, turns or the complete route. A predicted clearance below 12 m for 0.4 seconds above 35 m AGL triggers a retry on final or interrupts the run elsewhere. The expected runway intersection in the last part of final is excluded. These thresholds are simulator heuristics. Check conditions and monitor the simulator throughout.

After a physics session, check **Last physics flight** on the historical flight page. Confirm both pause and release before reloading. The server allows 3.5 seconds for simulator acknowledgement and flags missing evidence. **Download flight report** saves JSON. A copy is also written to `route-reports` under the flight archive directory. Reports distinguish completion from interrupted runs, show capture duration and release reason, and flag unavailable measurements. A completed run with missing evidence still requires review.

The report records control-loop observations. Use the full archived telemetry for detailed analysis. The touchdown bracket uses the last airborne and first ground observations. The displayed vertical speed is the last airborne sample. The actual touchdown instant and impact load remain uncertain. A report reflects the connected telemetry source, which can also be a test fixture. Preserve simulator logs and record scenery, aircraft, weather and payload for acceptance.

#### Validation

After a build, set XMC_HISTORY_DIR to an indexed archive directory. Run the following from the repository root.

```sh
node scripts/check-physics-routes.cjs
node scripts/check-route-feedback.cjs 20 0
TEST_SURFACE=1 GO_AROUND=1 node scripts/check-route-feedback.cjs 20 0
```

The first check samples all matching route profiles. The second takes a count and offset in sorted segment order and feeds the controller a simplified point-mass model with lagged controls. Only that test model advances the synthetic aircraft. It does not reproduce the stock aircraft, real terrain, system delays or simulated weather. An exclusion is a segment with no eligible plan. An interruption on an eligible plan fails the test.

The third command adds synthetic airport layouts and requests a go-around. FMS acknowledgements are simulated. The test requires evidence of pushback, taxi, lineup, recovery, docking and parking. This measures controller behavior in a simplified plant. Native servo capture and real scenery compatibility still require the simulator.

For an additional protocol check, point `NATIVE_ROUTE_TEST` at the compiled `xmc_live_tests` executable. For example, in PowerShell after building the tests and indexing an archive day, run

```powershell
$env:TEST_SURFACE = "1"
$env:GO_AROUND = "1"
$env:NATIVE_ROUTE_TEST = (Resolve-Path build/native/Release/xmc_live_tests.exe).Path
node scripts/check-route-feedback.cjs 5 0
```

Each selected flight sends its serialized commands to the production C++ decoder and flight loop against SDK stubs. The check verifies command acceptance, throttle, parking, stop and path ownership. The plant remains independent of this second pass. These results cannot establish native flight performance.

In X-Plane, test manual and automatic runway setup separately. Verify that sim/operation/override/override_planepath[0] remains zero, that position and velocity respond continuously to the controls and that N1, IAS, fuel, gear and wheel contact change in the simulator. Repeat with a change in wind. Check the approach against the actual scenery, then verify rollout, full stop, pause and override release. Repeat with a console disconnect and with an input conflict. Save the archived telemetry and compare flight duration, route deviations and contact evidence. Offline regression cannot replace this check.

Repeat with FMS loading and compare the preview with the simulator plan. Observe actual lateral and vertical mode capture, throttle authority and servo release before approach. Check fallback when capture is unavailable. On a supported airport pair inspect the gate position before pushback, wheel motion, turns, runway exit and final parking brake. In a clear scenario request one go-around and verify a continuous climb and second approach. Record simulator version, aircraft, scenery, weather and telemetry with each result.

### Aircraft systems and landing review

The visual estimates below apply to path playback. During physics flight the cockpit readouts use simulator telemetry.

- Engine speed, thrust, lights, gear, flaps, spoilers, speedbrakes, guidance, fuel and weight are visual estimates. The two engines share an assumed throttle schedule and simplified altitude correction. Indicated speed is a density proxy from ground speed. Initial historical fuel depends on segment duration with a 5,000 to 20,500 kg range. The live model starts at 9,000 kg. Fuel flow is integrated on source time above an assumed zero-fuel mass of 57,000 kg. The model cannot infer actual fuel loads or autopilot selections.
- On the Laminar model the plugin attempts 22 optional channels after acquiring the player path. Each channel needs a compatible writable DataRef. The display counts immediate matching readbacks. Aircraft code may change them afterwards. The plugin snapshots and restores touched channels when the same stock aircraft and path are still owned. Guidance and weight estimates never command the autopilot or change fuel tanks. Reload after stopping.
- Landing review uses original fixes before preview sampling and motion smoothing. It infers a runway from field proximity, track and centerline clearance, excluding ambiguous matches. The interval between last air and first ground reports bounds possible touchdown. Its midpoint is shown only at up to five seconds and less than 400 m of projected span. Station starts at the displaced threshold. Centerline offset is positive right. Exact contact loads cannot be inferred.
- At 1,000, 500 and 200 ft above threshold, the nearest descending sample within 15 percent or 75 ft, whichever is smaller, is compared with a 3° path crossing at 50 ft. The lateral angle uses the runway axis. Neither value is a receiver indication. Flags cover vertical error above the larger of 50 ft or 15 percent of gate height, angular error above 1.25°, track error above 10°, sink above 1,000 fpm and derived inputs. These are simulator review heuristics.
- Crosswind uses the nearest recent trace wind or modeled surface wind projected across the runway. Energy loss is the change in potential plus ground-relative kinetic energy per unit mass. Deceleration averages observed rollout down to 15 m/s or 90 seconds, stopping at gaps over ten seconds. A flare candidate requires a sustained reduction in descent rate below 60 ft, at least five recent measured rate samples and intervals of one second or less. Missing evidence is shown as a dash.

### Repeatable verification

Build and index one day, then run `node scripts/check-historical-flights.cjs` from the repository root. The script opens every qualifying B738 segment from the selected catalog and checks reconstructed command ranges at one-second intervals. This is an offline consistency check. Verify visible gear and flap movement, indicators, weather, stop, timeout and pause inside the stock simulator separately.

### Coverage and estimates

- Stale and repeated reports are skipped. Leg flags, callsign changes, large jumps and gaps over 120 seconds split the path. Segments shorter than five seconds are omitted. Ground, departure and arrival coverage depends on the receivers. Ground positions use a terrain probe with an approximate 2.5 m aircraft reference height.
- Geometric altitude is converted to MSL using EGM96. Pressure-only fixes are identified in the preview and adjusted using nearby paired geometric reports when available. A bounded vertical filter reduces quantization jumps before shape-preserving cubic interpolation. Direction and longitude wrap through the shortest arc. Roll uses reported bank or an estimate from speed and turn rate. Pitch uses flight path angle plus a small airborne offset. Heading uses true heading if present, otherwise ground track with a wind correction when regional weather was loaded. These estimates are for visual playback.
- [Weather data by Open-Meteo](https://open-meteo.com/) is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Check the provider's terms for commercial use. The server uses hourly historical forecasts, with the forecast service's recent data for the most recent week. It samples the route at roughly 15-minute intervals, up to 32 points, and interpolates hourly data and route samples in UTC. Wind uses surface and 850, 500 and 250 hPa data mapped to approximate heights. Regional sea-level temperature uses a standard lapse rate, precipitation intensity saturates at 10 mm per hour, and cloud fraction maps to a single existing cloud layer. Cloud type, base, visibility, turbulence and exact conditions at the aircraft are not reconstructed.
- The plugin stores the regional values it changes, updates them once per second and restores them on normal stop, timeout or plugin disable. [X-Plane weather](https://developer.x-plane.com/article/weather-datarefs-in-x-plane-12/) can take time to render clouds. A process crash can prevent restoration. Verify weather mode after an interruption.

## Live data and timing

- [adsb.lol](https://www.adsb.lol/docs/open-data/api) provides live data under ODbL 1.0. The server fetches /v2/type/B738 on demand, then /v2/hex/{address} every 5 seconds during a session. Only the server reads the optional ADSB_LOL_API_KEY from .env. The anonymous allowance of 500 requests per day per IP at release covers about 41 minutes at this interval, less searches and other usage. Check the provider for current limits. HTTP 429 stops sync and honors Retry-After. Coverage and continuity vary.
- [readsb fields](https://github.com/wiedehopf/readsb/blob/dev/README-json.md) supply position age, geometric height above WGS84, ground speed, true track and geometric or barometric climb rate. EGM96 converts height to metres MSL. Pressure altitude alone cannot drive the aircraft. Ground targets, incomplete observations and positions beyond 85° latitude are excluded.
- The server resamples at a nominal 20 Hz with a 9-second delay and up to 3 seconds of extrapolation. It rejects impossible jumps, identity changes and reports older than 12 seconds. A new selection requires an explicit start. No synthetic fallback is used.
- The native plugin calls [XPLMPlaceUserAtLocation](https://developer.x-plane.com/sdk/XPLMPlaceUserAtLocation/) for distant scenery. During tracking it acquires override_planepath[0], converts coordinates via XPLMWorldToLocal and writes local position and velocity each flight loop. It checks the written values and reports a session-specific acknowledgment. Loss of fresh commands for 1.25 seconds while tracking triggers a pause request and override release when the flight loop runs. Scenery loading has a separate 180-second startup window.
- Live orientation uses measured heading and roll when available, with estimates from track, turn rate and climb angle otherwise. The real-time feed requires airborne observations. Historical playback also accepts ground reports. [X-Plane positioning behavior](https://developer.x-plane.com/article/movingtheplane/) means derived instruments such as IAS can freeze during override. Use the ADS-B ground speed and position readback for verification. For simulation only.

## Verification

Run `pnpm typecheck`, `pnpm build`, `pnpm test`, `node --test scripts/install-live-flight.test.cjs` and CTest as above. For historical acceptance, check that the route, source clock, terrain alignment and weather follow the selected segment. Verify that holding replay prevents drift, changing speed advances source time correctly and stopping restores the weather values. For live simulator acceptance, confirm initial relocation, sustained movement, pause and override release on stop, and repeat with a console disconnect. A test host can verify plugin calls but cannot validate actual scenery, the flight model or instrument behavior. A Windows X-Plane 12 session is required for final in-simulator acceptance.

### Physics feedback protocol 3 (current)

For supervised runway-to-runway simulation with the Laminar Research 737-800, the 300 ms heartbeat and 450 ms acknowledgement thresholds detect degraded feedback. While stationary in Preparing, the server may keep the last verified zero-thrust/full-brake command alive at a limited rate. The server recovery deadline is 1,800 ms after the last accepted controller sample (initial acknowledgement window 2,500 ms; heartbeat age never exceeds 1,800 ms). On the simulator thread, a separate 2,500 ms stationary command lease is permitted only before propulsion or other non-preparation control begins, with verified exclusive input ownership, ground contact, low speed, idle throttle and both service brakes applied. The native hold never acknowledges an unapplied command and does not advance the route. A new, fresh stationary command is required to leave the hold; stale queued packets cannot renew the native lease. Movement or a non-preparation mode permanently disables this extended protection for that session. In moving flight the server observes for at most 450 ms without renewing stale demands and the native 500 ms command watchdog remains independent. Any incompatible aircraft or control state is rejected. Repeated telemetry does not advance the pilot, and a preparation feedback interruption resets the continuous readiness timer.

Reports include native hold count, stale command count, stationary keepalives, native callback gap, command gap and callback work-time peaks, plus the existing UDP diagnostics. These distinguish scheduling and simulator-side stalls from transport faults. View controls remain independent; severe stalls can still stop the flight. The native test plant covers 563 ms and 1,430 ms stationary stalls and expired lease rejection; actual simulator acceptance remains required.

Close X-Plane and the server before updating. Install the tracked protocol 3 runtime with Install.cmd; verify runtime/plugin/FEEDBACK-PROTOCOL.txt contains 3. The legacy ZIP is unchanged.

### Physics feedback protocol 4: 1x autonomous flight and view freedom (current)

Protocol 4 supersedes protocol 3 deployment and keeps its stationary and moving watchdog limits. It locks the configured simulator and ground-speed multipliers to 1 on the simulator thread and verifies write readback. Actual achieved sim rate is diagnostic, not grounds for an isolated speed abort. Pilot integration uses bounded increments of the native flight clock, not UDP arrival time, with no integration over recovery or initial handshake. A flight-clock reset, unavailable time source or inability to maintain the configured rate stops the route. The Laminar B738 registers targeted handlers for flight/acceleration/replay commands during physics sessions; camera/view commands and emergency pause/stop remain available. The plugin does not globally intercept mouse or keyboard, and direct cockpit DataRef edits or third-party plugins are not a supported interaction; control ownership checks remain fail-closed. This is supervised simulation, not a security boundary. Reports include actual rate range, requested rate readback, clock corrections, blocked command count and integrated simulation seconds. Reinstall the protocol 4 plugin and server together. Legacy ZIP remains unchanged. Real simulator acceptance remains required.

### Protocol 5: cockpit synchronization (Laminar B738)

The stock B738 receives the guidance controller's actual IAS, target altitude, true course converted using measured magnetic heading, and vertical speed targets through writable MCP selectors. The MCP readback bitmask records which selectors matched. Native modes and servos are never spoofed. The historical route is simplified to verified geographic FMS fixes (up to 96, not an airline dispatch plan or full AIRAC procedures); the web interface recommends loading it by default. Feedback flight sequences its active destination from measured route progress. Native LNAV/VNAV remains optional and uses verified authority handoff; approach and landing stay with the feedback controller. Native FMS pages, map presentation, AP capture and real-simulator landing quality require actual X-Plane acceptance. No changes to installed navigation database, camera, 1x clock, or simulator physics. For FMS transfer, stationary safe-command recovery also covers Loading FMS. Install matched Protocol 5 server, web and native runtime; legacy ZIP is unchanged.
