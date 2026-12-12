# Flight engineering review

Use this workspace to investigate a simulator flight, check how closely X-Plane followed a commanded path, or compare two recordings. The target configuration is the stock Laminar Research Boeing 737-800 in X-Plane 12. The review is for simulator analysis. Its thresholds are project settings and carry no Boeing or operational approval.

## Review a flight

1. Install Node.js 24. Extract the full Windows package into a writable folder. Close X-Plane and the previous server, run **Install.cmd** to update the native plugin, then run **Start.cmd**. Keep the server running.
2. Load the stock aircraft. For a simulator flight, capture at normal speed from before taxi through parking. Movement at 2 kt or an airborne sample starts recording with a bounded pre-roll. After a flight, the recorder normally finalizes after two minutes below 1 kt with engines off, or five minutes with an engine running. Paused frames are skipped. An external session is recorded separately and ends when the plugin releases the path.
3. Open [Flight Reconstruction](http://127.0.0.1:3000/?view=desktop&page=reconstruction). Select **Open Flight Package** and choose a finalized .xmc.jsonl.gz or .xmc.jsonl file from the installation's flight-archives directory. A custom XMC_FLIGHT_ARCHIVE_DIR overrides the default. Raw provider traces belong in Historical Flight. The review reads XMC recordings locally.
4. Check the source, integrity, elapsed coverage and continuity breaks first. For a long archive, enable **Load time segment** before opening and select a start and duration in minutes. Each import retains up to 500,000 samples. Time segments exclude events outside the selected interval. A readable unfinished JSONL file has incomplete status. A failed declared checksum blocks import. A legacy file can lack source markers, so confirm how it was recorded before interpreting it.
5. Use **Engineering Review** to select a metric, gate, contact or advisory time. The replay cursor moves to the corresponding sample. Use **Takeoff & Landing** to select the correct runway direction from airport data or enter both endpoints and width. Return to the review to see runway-relative measurements. Verify the threshold displacement and direction before drawing conclusions.
6. Use **Export JSON** for the structured review and sampled profile or **Export CSV** for tabular results. Preserve the original recording with the export. Sample indices are zero-based within each imported window. Capture timestamps use epoch milliseconds. Reports can include flight identity and position information.

## Read the results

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
- The review interpolates each path at 101 fractions of its own horizontal length, including both endpoints. It reports horizontal separation, signed altitude difference, RMS values and the location of maximum separation. Vertical RMS uses only valid pairs. Equal progress may correspond to different times and locations on differing routes. This is a geometric comparison, independent of speed and schedule.

## Simulator acceptance checklist

- In a test flight, check the native clock, wind and engine channels, then verify taxi, takeoff, airborne segments, approach, landing and rollout against the recorded timeline. Compare the displayed contact bracket with replay.
- Repeat with a pause and a go-around. Check for a continuity break and the new approach crossings. Inspect a recording with missing channels to confirm that unavailable values stay blank.
- In a separate historical session, pause, resume and stop. Verify simulator pause before reloading the flight. Confirm an independent archive, paired command coverage and suppression of landing assessments.
- Compare two similar routes, inspect the largest separation in replay and verify the same station in the exported data. Retain the package checksum, logs and original archives with the result.
