# Flight Analytics for X-Plane 12

Open [Flight Analytics](http://127.0.0.1:3000/?view=desktop&page=analytics) in the desktop app. The analyzer reads X-Plane telemetry without an aircraft whitelist. Live and historical control of the player aircraft support the Laminar and [Zibo 737-800](Live-Flight.md#zibo-737-800) profiles. Check the recorded player model before comparing two B738 flights. The controls for path synchronization are independent of flight recording.

Physics flight records actual simulator telemetry alongside acknowledged route references. Open **Flight Reconstruction → Engineering review → Flight vs route** to compare horizontal distance, altitude and ground track at matched route progress. The time of arrival is free to change. Native performance and contact analysis remain enabled during verified physics runs. The archive preview and its landing estimates refer to the source flight.

For a gate departure, confirm pushback and lineup from the simulator ground track and wheel speeds. At arrival, distinguish the runway exit from the final stop. Ground targets refer to estimated taxi nodes. During a go-around the reference follows the projection onto the current generated circuit leg. Keep those intervals separate from comparisons with the original airborne track. Inspect the actual servo, navigation and throttle telemetry before attributing a deviation to the native autopilot. A requested mode alone gives no evidence of capture.

## Start here

1. Update the plugin and the server together. Load your chosen aircraft and start a normal simulator flight. Open **Flight Analytics** to see the live feed, installed engine channels, energy and wind. Close a recording to return to the live feed.
2. After recording, choose **Open flight package**. Use **Load time segment** before import for long flights. Use the sidebar for the 13 report panels and two interactive tools. Select a chart or an event time to move the shared cursor. Use **Start at cursor** and **End at cursor** to recompute the selected interval. **Full range** restores the imported window. Changes to settings or bounds clear report comparisons. The tools retain their inputs when you switch panels within the same analysis session.
3. In **Review settings**, enter the target IAS and adjust limits for the airframe and test. Verify the zero-based left and right main gear slots. Automatic selection uses the outermost laterally separated wheels with positive tire radius. It can select outriggers on a nonstandard aircraft. Select **Set runway** to import apt.dat or enter endpoints and width. Return to **Flight Analytics**. Choose a separate runway for each departure or arrival as needed.
4. **Inspect in replay** preserves the sample cursor. Flight Reconstruction also retains its own Engineering Review and local control diagnostics. Review limits in the two workspaces are independent. **Study JSON** and **Study CSV** cover the Flight Analytics selection. **Print / PDF** opens the full preview and the browser print dialog. Navigation and lab results have separate exports in their respective tools.

![Approach Analysis with synthetic four-engine telemetry](flight-analytics.png)

## Coverage and acceptance matrix

The browser regression opens every panel using artificial telemetry. The right column lists checks that require a running simulator and the chosen model. No real-aircraft or simulator interoperability certification is implied.

| Panel | Implemented and visible in the desktop app | In-simulator acceptance check |
| --- | --- | --- |
| Flight Overview | Source, coverage, segments, clock breaks, fuel and performance measurements | Compare native time and aircraft metadata across aircraft changes and pauses |
| Flight Performance | Climb gradient, observed load versus IAS, speed margins, lift/drag, angles, thrust, specific power and paired fuel efficiency | Compare available reference speeds and force signs with the installed model |
| Flight Dynamics | Three local velocities, accelerations, body rates, moments, angles, moment slopes and oscillatory modes | Compare with a reference maneuver and simulator data output |
| Flight Control | Rate identification, input coefficients, readback error, time to 90%, overshoot and settling time | Compare manual excitation and closed-loop segments separately |
| Energy Management | Potential and kinetic height, specific power, power shares, energy change per kg of fuel, descent and approach energy residual | Check a climb, level flight and descent at normal speed |
| Takeoff Analysis | Observed roll above 5 kt, rotation speed and pitch, acceleration, liftoff, first 50 ft and initial climb | Compare telemetry with the replay time bracket |
| Approach Analysis | Continuous final segment, adjustable checks, gate events, NAV1 deviations and reference path | Verify the selected aid, terrain, speed target and gear configuration |
| Landing Analysis | Contact brackets, independent wheel transitions and loads, deceleration, reverse delay and runway usage | Confirm actual main gear indices, assigned runway and observed stop |
| Propulsion Analysis | Indexed engine outputs, temperatures, thrust response, fuel efficiency and engine spread | Verify channel availability on piston, turboprop, jet, electric and multi-engine models |
| Atmospheric Analysis | Density, dynamic pressure, vertical wind, wind variations and nearest layer shear and turbulence | Check layer altitude and changes against configured weather |
| Flight Comparison | Signed differences, 101 route stations, history, confidence intervals and trends | Compare similar flights by aircraft, duration, mass and conditions |
| Event Analysis | Native episodes, approach excursions, gaps, score and event cursor | Confirm event onset, persistence and resolution in replay |
| Engineering Reports | Cross-panel JSON, CSV, report preview and printable charts | Retain the recording, settings and exported evidence together |
| Navigation & Airport | Plan overlay, airborne track errors, fix proximity, taxi segments and runway matching | Verify the same plan and scenery in X-Plane, including displaced thresholds |
| Engineering Lab | Derived signals, filtering, regression, frequency analysis, comparison and SVG | Check known inputs, source clocks and matched aircraft types |

## Compare a flight with its plan

Open **Navigation & Airport** on a simulator or physics recording. Choose the matching [X-Plane flight plan](https://developer.x-plane.com/article/flightplan-files-v11-fms-file-format/) in the 1100 text format. The importer accepts 2–512 listed fixes up to 1 MiB. Check the cycle, departure, arrival and fix sequence. The chart uses an azimuthal equidistant projection centered at the first recorded position, with equal scales and straight connectors. Distortion increases on long routes.

The analysis compares up to 6,001 sampled positions with bounded great-circle legs. It selects the nearest leg at first acquisition and after a break. Tracking then considers the current leg and the next two in order. Inspect ambiguous overlaps, holding patterns, shortcuts and diversions manually. Procedure names are retained as labels. The tool does not expand SID, STAR or approach geometry from a navigation database. The distance and RMS include separation from leg endpoints. Signed cross-track distance is positive to the right and omitted beyond the endpoints. A fix gets an altitude difference only within 1 NM and with a nonzero planned altitude. The track CSV includes elapsed time, gaps and the assigned leg. The navigation JSON adds the plan, contact events and ground segments.

Load the relevant scenery's **apt.dat** or gzip file. Each takeoff and landing gets its own runway candidate using position and direction. Ambiguous candidates remain unresolved. Select a matched runway to apply it to other panels and move the cursor. Verify the active runway before interpreting a different event. Ground segments use the full selected sample set and require consecutive ground observations between 1 and 30 kt. These estimates may include pushback and slow runway movement. They exclude stops, missing contact state and discontinuities.

## Analyze a signal

In **Engineering Lab**, select two numeric channels and a formula. For example, choose true airspeed in knots as X and altitude in feet as Y, then enter `y + (x * 1852 / 3600) * (x * 1852 / 3600) / (2 * 9.80665 * 0.3048)` with output unit `ft` for energy height. Enter the output unit yourself. Run the analysis after changing any setting. Missing pairs and undefined arithmetic are excluded. Each first-order filter restarts at a gap. Its cutoff must be below half the slowest valid sampling rate.

The table compares X with the derived, optionally filtered output using Pearson correlation and ordinary least squares. Shared inputs can create artificial correlation. A constant X has no fitted slope. **Compare recording** analyzes a second recording of the same known aircraft type over its entire duration. Chart times begin at each recording's own start. The dashed regression line fits A. Click a position on an A time trace or scatterplot to inspect that sample.

The one-sided spectrum uses mean removal, a Hann window and coherent-gain amplitude normalization. It uses the first power-of-two window of 32–65,536 samples from the longest continuous segment. Timing variation over 5% suppresses the spectrum. Review bin width and segment length before interpreting peaks. Export full derived pairs and frequency bins as CSV, calculations as JSON or individual plots as SVG. Plot subsampling only affects the visual traces.

## How to interpret the estimates

- Native collection supports up to 16 engine indices and 10 gear slots. Fuel requires all installed flow channels. Unpowered aircraft have no fuel total. Legacy archives without an engine count use the two recorded flow channels only if both are available. Fixed gear bypasses deployment checks. Individual wheel timing needs a transition in the selected slot. Skids have no wheel timing. Conventional runway and approach assumptions may not apply to rotorcraft, seaplanes or vertical operations.
- The analyzer uses standard [X-Plane datarefs](https://developer.x-plane.com/datarefs/). Some add-ons supply partial data, private channels or constant placeholder values. A displayed zero may be a model default. A dash indicates no usable result. Coverage in trace tables is relative to the entire selection, including time outside the applicable segment.
- Climb gradient divides vertical speed by horizontal ground speed above 5 kt. Lift/drag uses the flight-path force channels with positive drag. The speed envelope shows observed load extrema per 5 kt band. Speed references are simulator values. No type-specific structural limits are inferred.
- Integrated specific range divides paired ground distance by fuel burned over the same continuous airborne intervals at normal simulation rate. Both endpoints need ground speed and every required fuel flow. Coverage is relative to observed normal-rate airborne intervals. The 10 kt IAS bands use interval midpoint speed. Mean thrust requires all engines. Thrust times true airspeed is a power proxy. Wind affects observed ground range.
- Takeoff roll above 5 kt and landing deceleration are bounded by the selected runway when the contact is inside it. Without a match, the ground path can include taxi. Initial climb uses the first continuous 15 seconds airborne. Rotation speed and pitch use a pitch-rate onset estimate. Landing percentages exclude displaced threshold distance. A partial rollout gives no distance to a 5 kt stop.
- Pitch and yaw slopes regress aerodynamic moment divided by dynamic pressure against angle of attack or sideslip. They require at least 30 airborne near-neutral samples with low angular rate, servos off and angle variation. These observational slopes are sensitive to trim, control surface motion and configuration. They cannot establish static stability on their own.
- For dynamic identification, select a single manual airborne maneuver with at least 64 samples and three seconds of regular capture. The model predicts each angular rate from two previous rates, an intercept and a lagged control input when it varies sufficiently. Constant input gives an output-only estimate. Poles map to continuous time through their complex logarithm. Missing signals, clock breaks, active servos, weak excitation, singular fits and in-sample R² below 0.85 suppress estimates. Frequency and damping need a resolved complex pair with at least two observed cycles. These are candidate single-axis modes, not a six-axis aerodynamic derivative model. Step checks use recorded native commands and joystick readback.
- The reference profile uses horizontal distance before the selected threshold, path angle and threshold height. Comparison with AGL includes terrain changes. The energy target approximates target TAS from the local TAS/IAS ratio. Power ratios and energy gain per fuel mass are descriptive measures affected by wind, kinetic energy and propulsion type.
- Continuous approach checks start on descent at or below 1,000 ft AGL and exclude samples below threshold height. A climb above 300 ft/min lasting over two seconds ends a run. Only NAV1 signals marked valid are used for dot checks. Missing guidance is excluded. A missing required input with no other exceedance is reported separately and excluded from the assessed fraction.
- Relative wind changes use up to 10 seconds of recent observations. Height-normalized change needs at least 50 ft of vertical separation. Load standard deviation is affected by maneuvers. The nearest configured weather layer is separate from the effective wind at the aircraft. Neither is an operational hazard detector.
- **Historical baseline** reads two or more distinct, complete, checksum-verified, matching archives. Select comparable prior flights. The table uses a sample standard deviation, a two-sided Student interval for the mean and a least-squares slope over ordered valid flights. Beyond 30 degrees of freedom the critical value is conservatively held at the 30-degree value. A standardized deviation requires nonzero spread. Amber at two standard deviations is a review cue. Unrelated flight segments can invalidate these comparisons.
- Externally driven archives retain geometry and tracking diagnostics. The other panels are disabled because the source cannot support the same physical interpretation.

## Reproduce the software checks

Run `pnpm typecheck`, `pnpm test`, `pnpm build`, the native CTest suite and `node --test scripts/install-live-flight.test.cjs`. With the local server running, install Python Playwright and Chromium, then run `python scripts/verify-flight-analytics.py`. Set PORT or CHROMIUM_PATH for a non-default server port or Chromium executable. The script generates temporary synthetic records and exercises navigation, cursor selection, all three comparison modes and exports without commanding a simulator.

## Recording and reconstruction

### Review a flight

1. Install Node.js 24. Extract the full Windows package into a writable folder. Close X-Plane and the previous server, run **Install.cmd** to update the native plugin, then run **Start.cmd**. Keep the server running.
2. Load the aircraft you intend to analyze. For a simulator flight, capture at normal speed from before taxi through parking. Movement at 2 kt or an airborne sample starts recording with a bounded pre-roll. After a flight, the recorder normally finalizes after two minutes below 1 kt with engines off, or five minutes with an engine running. Paused frames are skipped. An external session is recorded separately and ends when the plugin releases the path.
3. Open [Flight Reconstruction](http://127.0.0.1:3000/?view=desktop&page=reconstruction). Select **Open Flight Package** and choose a finalized .xmc.jsonl.gz or .xmc.jsonl file from the installation's flight-archives directory. A custom XMC_FLIGHT_ARCHIVE_DIR overrides the default. Raw provider traces belong in Historical Flight. The review reads XMC recordings locally.
4. Check the source, integrity, elapsed coverage and continuity breaks first. For a long archive, enable **Load time segment** before opening and select a start and duration in minutes. Each import retains up to 500,000 samples. Time segments exclude events outside the selected interval. A readable unfinished JSONL file has incomplete status. A failed declared checksum blocks import. A legacy file can lack source markers, so confirm how it was recorded before interpreting it.
5. Use **Engineering Review** to select a metric, gate, contact or advisory time. The replay cursor moves to the corresponding sample. Use **Takeoff & Landing** to select the correct runway direction from airport data or enter both endpoints and width. Return to the review to see runway-relative measurements. Verify the threshold displacement and direction before drawing conclusions.
6. Use **Export JSON** for the structured review and sampled profile or **Export CSV** for tabular results. Preserve the original recording with the export. Sample indices are zero-based within each imported window. Capture timestamps use epoch milliseconds. Reports can include flight identity and position information.

### Read the results

| Measurement | Interpretation |
| --- | --- |
| Coverage | The native monotonic clock takes priority. Receive time is the fallback when both native timestamps are absent. Intervals with sequence breaks, a clock reversal, more than one second between samples or a source change are excluded. Position jumps also break engineering totals. Skipped sequences can include pauses. |
| Flight segments | Native recognition uses persistence and recent motion, including acceleration before takeoff, landing before rollout and a climb after approach. Labels such as rejected takeoff and go-around are candidates for inspection. Intervals are assigned to the ending sample. |
| Performance and dynamics | Distance sums valid horizontal displacements. Angular accelerations and ground acceleration are finite differences sensitive to noise. RMS and extrema use available samples. Input error is simulator joystick ratio minus native command ratio. It measures input tracking only. |
| Energy and propulsion | Energy height uses MSL altitude plus true airspeed squared divided by twice gravity in consistent units. Specific power uses the change in this energy per unit mass over capture time. Both engine fuel flows are integrated with the trapezoid rule. Check fuel coverage. Accelerated simulation changes the interpretation of rates and totals. |
| Approach | The first descending airborne sample crossing 1,000 or 500 ft AGL is checked. Defaults allow 1,000 ft/min sink, 15 degrees absolute bank and 10 kt either side of an optional target IAS. Each monitored gear deployment ratio must reach 0.97 if enabled. Enter your target and choose **Apply settings**. A missing target or channel leaves an incomplete check. AGL follows terrain and can differ from height over the threshold. These snapshots cannot establish stability between gates. |
| Ground contact | Aircraft-level ground transitions provide a time bracket. Prior vertical speed, sampled peak load, rotation and flare candidates cannot establish wheel impact speed or exact contact time. Runway distances use the aircraft reference point. Positive lateral offset is right of centreline. Wind components are positive for a headwind and wind from the right. A partial roll may end before the aircraft stops. |
| Advisories | Consecutive native flag samples form episodes. An open episode has no observed clearance before a gap or the recording end. Absent channels or flags limit what can be assessed. |

### Live and historical synchronization

When the player aircraft follows an external path, the review compares simulator readback against the command acknowledged by the plugin for that session and issue time. Inspect paired coverage, RMS and maximum errors for horizontal position, altitude and attitude. Ground and terrain-referenced commands omit vertical error. Timing between frames, interpolation and extrapolation can contribute to discrepancies. This test measures reproduction of the commanded path. It cannot establish the original aircraft's position accuracy, aerodynamics, engine performance or landing loads. The review suppresses those assessments for externally driven recordings.

## Compare two recordings

- **Flight metrics** requires the same known aircraft type and matching source modes. Differences are A minus B in the displayed units. Choose comparable durations and inspect missing channels before comparing totals.
- **Route alignment** accepts simulator positions and acknowledged external paths for the same aircraft type. Each route must have at least 1 km of continuous movement with valid positions. The start and end must each agree within the smaller of 5 km and 15% of the shorter route. Gaps, unmatched commands and detected jumps prevent alignment.
- The review interpolates each path at 101 fractions of its own horizontal length, including both endpoints. It reports horizontal separation, signed altitude, ground speed and elapsed-time differences, RMS values and peak separation. Missing altitude or speed pairs are excluded from the corresponding RMS. Equal progress may occur at different times. The last station includes a recorded stop. Elapsed times use simulator sample intervals or source command times. The endpoint difference compares recording durations, without inferring schedule delay.

## Simulator acceptance checklist

For physics sessions retain the [flight report](Live-Flight.md#verification-and-flight-reports) alongside the original archive. Check the flight origin and simulator log independently. Native guidance duration requires matching mode readback and consecutive accepted telemetry. Confirm the pause, input release, last airborne sample, parking indication and any coverage gaps before interpreting a successful stop.

- In a test flight, check the native clock, wind and engine channels, then verify taxi, takeoff, airborne segments, approach, landing and rollout against the recorded timeline. Compare the displayed contact bracket with replay.
- Repeat with a pause and a go-around. Check for a continuity break and the new approach crossings. Inspect a recording with missing channels to confirm that unavailable values stay blank.
- In a separate historical session, pause, resume and stop. Verify simulator pause before reloading the flight. Confirm an independent archive, paired command coverage and suppression of landing assessments.
- Compare two similar routes, inspect the largest separation in replay and verify the same station in the exported data. Retain the package checksum, logs and original archives with the result.
