# Simulator landing and recovery validation

This workflow targets the stock Laminar 737-800 in X-Plane 12 at 1×. All limits below are project test settings. They have no operational aircraft authority.

## Build and evidence

For this landing experiment use the tracked runtime published on `feature/landing-quality`. The value in `runtime/plugin/BUILD-REVISION.txt` must match the source, server, web and native commit fields in `runtime/BUILD-MANIFEST.json`. Reinstall the matching plugin with X-Plane closed. Keep each new flight JSON unmodified. The current landing controller reports `flare-response-29`. Older captures are useful for diagnostics only.

For automatic recovery route changes use simulator weather, normal flight with no gain trial or incident, and installed local scenery. Set `XMC_TERRAIN_ROOT` to a directory of uncompressed signed big-endian HGT tiles covering all candidates before starting the server. Valid tile sizes are 1201 or 3601 samples per side. Missing coverage, voids or stale screening prevent a route change. The first compatible recovery normally retains the original runway. The planner can evaluate alternatives on repeated attempts, modeled runway incompatibility or a fuel constraint. It screens up to 64 local runways using measured wind, mass and fuel, then checks a candidate corridor before switching. The HGT check covers terrain only. It does not represent obstacles, ATC clearance or a published procedure.

After native guidance, require independent direct control readbacks for 0.65 seconds, AP and autothrottle off, and no AP request. If an FMS was loaded, maintain direct feedback while the plugin stages the new fixes. Confirm that the transferred epoch matches the recovery attempt, the received index advances without gaps, the destination initially reads back as leg 2, and the old plan cannot satisfy confirmation. Review `normalRecovery.decisions`, `recoveryFms`, `recoveryInterruption`, and the raw recovery frames. A failed transfer or lost authority must not produce a verified landing.

## Flight matrix

Collect distinct flights on one source build, plugin, manifest and model. Do not mix deliberate rejection tests with the successful flight campaign. Retain failed flights separately when measuring the frequency of unintended go-arounds.

| Coverage | Checks |
| --- | --- |
| KCMH 28L to KDAY 24L | Compare approach energy, both contact forecasts and remaining stopping reserve against the earlier negative-reserve case. Do not waive reserve checks. |
| ZGSZ 15 to ZGSD 23 | Check late secondary sink, main-to-nose timing, nose unloading and reverse stow. |
| VHHH 25R to ZGGG 01R | Verify continuous wheel support, bilateral reverse, braking and confirmed handover. |
| Weather and loading | Cover calm, both crosswind directions, headwind and tailwind with measured final wind. Include two arrival airports, at least 600 m runway length span, 5000 kg mass span and 3 percentage points of CG span. |
| Same runway | Exercise a go-around and a completed second approach. Check circuit order, sustained climb, attempt isolation and the new reverse epoch. |
| Changed route | Include a completed alternate or runway change. Verify independent HGT review of the observed track and FMS staging when loaded. |
| Negative tests | Isolate low or missing fuel flow, a missing tile, failed readback, unexpected AP engagement, timeout and missing wheel release. Confirm the cause and verify that no completion was recorded. |

The general touchdown screen is −360 to 0 ft/min. For the current runway-to-pilot campaign both the indicated and verified MSL rates must be within −250 to 0 ft/min. Check the approachPrecision.entry history and the first flareController.motion selection, including entryExcessM, profileWeight, scheduledDownMps and accelerationResidual. Review the measured approach and touchdown bracket, independently observed wheel sequence, normal load, rollout pitch rate, deceleration and handover as well. A completed flight can fail these criteria.

## Offline checks

From the repository root in PowerShell, point the report directory at a single campaign and use the same terrain dataset used in the simulator.

```powershell
$env:XMC_TERRAIN_ROOT = 'D:\XMC\HGT'
$reports = @(Get-ChildItem -LiteralPath 'D:\XMC\campaign' -Filter 'flight-*.json' -File | Select-Object -ExpandProperty FullName)
node scripts/qualify-actual-flight.cjs --physical-matrix @reports
node scripts/qualify-actual-flight.cjs --prediction-confidence @reports
```

The physical matrix requires at least five qualifying sessions and all coverage above. The separate prediction check uses at least 19 landings sorted by session ID. It uses the first half, rounded down, for calibration and the remainder for held-out evaluation. Each flight contributes one maximum absolute station error across both forecast models and all matched frames. The radius is the order statistic at rank ceil(0.90 × (n + 1)). It is an offline split-conformal prediction interval under exchangeability. A very wide interval can achieve high coverage. Inspect the radius in metres and individual residuals before interpreting the result. Neither coverage nor the radius changes in-flight logic.

Exit codes are 0 for PASS, 1 for FAIL and 2 for insufficient evidence or input errors. These checks evaluate supplied traces. They cannot launch X-Plane or authenticate the physical origin of a JSON file.

## Repeated automatic go-arounds

Run `node scripts/qualify-actual-flight.cjs --go-around-audit <files...>` on every normal approach from one test campaign, including interrupted flights. Keep deliberate rejection, incident and tuning trials separate. An incomplete archive, mixed source versions or a duplicate session suppresses the rate. The numerator counts sessions with an automatic trigger, including simultaneous console requests. Review each event against the observed runway, energy, wheel and forecast data before classifying any as unnecessary. Rejected requests are listed separately.

For the current controller, compare the pitch request and measured pitch rate through the first nose contact and any rebound. Check for stable bilateral main support, one reverse cycle, and continued emergency braking capability. Review the change in optional approach speed after a long contact projection. The next approach must retain reference and wind protection. Observe the reverse stow and epoch acknowledgements on recovery, progress after final interception, and native authority through every replacement FMS frame. A deadline or attempt limit is an interruption and cannot qualify as a landing.

## Longitudinal control regression

The normal simulator controller captures the initial pitch, speed and sink for each flare. It follows a linear sink profile with height and retains additional support for persistent secondary descent. The nominal terminal sink target is −0.75 m/s. A constrained approach may use −0.95 m/s with measured mass and surface, sufficient entry IAS and a restrictive speed budget. The controller removes that adjustment if speed drops more than two knots below reference or measured sink exceeds 1.83 m/s below four metres. Forecast and stopping reserve checks remain independent.

The simplified longitudinal plant in `route.test.ts` exercises 12 main-contact cases and six negative reserve cases. It supplies idealized wheel signals and constant load and angle of attack. It verifies the controller path through first main contact or a required go-around. It cannot validate tire rebound, reverse deployment, braking, handover or real X-Plane aerodynamic response.

## ZGSD late flare and first second of rollout

On the first attempt, inspect the missing VSI trend root separately from loss of measured closure. The bounded cross-check in `landingTransitionEvidence.samples[].decision.performance.closure` requires decreasing MSL and terrain clearance, downward SDK velocity, a dry long runway and positive stopping reserve. The trend remains unverified. No closure allowance applies to a positive hazard, a real arrest, a console request or an expired flare watchdog. With the instrument trend missing, an independent forecast uses the larger upward acceleration from measured velocity change and load for 0.2 s, then projects continued descent to zero clearance. It includes a further 0.3 s of runway travel at increased speed. Only a finite projection inside the station and stopping budgets may supply pitch rate feedback. It cannot supply extra power or extend the flare watchdog. The cross-check is limited to 2.5 s per attempt, including at most 1.25 s without that independent projection. Neither budget renews after a transient recovery.

The 81-case continuation test starts from the ZGSD replay state 437 m along the runway. It varies pitch response, vertical acceleration bias, terrain rise and sampling interval. The plant stops at 0.48 m clearance. It cannot predict wheel compression, subsequent bounce or rollout. These development cases are not independent physical validation.

On rollout, review both main strut forces, pitch rate, request and readback together. The light-load relief should release excess aft command without forcing the nose down. Any loss of bilateral support inhibits new brake, spoiler and reverse commands. Compare `feedbackDiagnostics.contactEvents` with the last accepted sample. A candidate is an observation before controller validation. No skipped frame counts as continuous support or a successful landing. Two isolated samples followed by fresh coherent feedback at 187 ms are covered by a constructed session test. The older flight log did not save the isolated packets or the deciding packet.

Require a new complete simulator capture for qualification. Confirm no unintended go-around, first contact 350–600 m along this runway, indicated and measured sink magnitudes at most 250 fpm, main-wheel pitch at least 2°, at least 1 s to nose contact, and independent rollout and handover evidence.

## Main-to-nose control on flare-response-26

The previous ZGSD flight completed with no recovery or bounce. At 553.71 m, main contact pitch was 2.79°. Nose contact followed 2.51 s later at −2.159°/s. The measured pitch request and readback spent 0.657 s near the old 0.95 request limit. The project limit remains 2°/s at nose contact and 3°/s maximum nose drop before contact.

The airborne controller stays at terminal-response-13. During stable bilateral main support the new feedback anticipates nose drop using the measured pitch, rate, load on each strut and pitch readback. The last 5% of normalized simulator travel is gated by developed aft response. The existing actuator slew still applies. Pre-nose wheel braking can ease only with ample stopping reserve. Review the optional derotation fields alongside measured brake ratios, pitch command and readback, wheel loads and actual nose timing. The fields describe demand, not achieved motion.

The regression follows measured pitch-indexed forcing, integrates to the recorded nose angle and varies gain, sample hold, response lag, rate damping and brake effect. The final interval assumes continuing nose-down acceleration without crediting nose reaction. These are sensitivity tests. Repeat in the simulator to verify contact geometry, loads, potential rebound, reverse and handover.

## Rebound and report delivery on flare-response-27

The recorded first rebound followed right then bilateral main contact. The global ground flag briefly disagreed with three unloaded wheels. The interval from the last supported sample to rejection was 0.505 s. Only 0.378 s was bracketed by verified airborne readings. AGL was 0.626 m at rejection. Derotation support had not engaged. The first airborne command rose from 0.587 to 0.702.

Keep the cumulative 0.45 s assessment and the original elevated go-around gates. In the stock simulator, allow a first low rebound to settle only with prior bilateral capture, verified unloaded wheels, near-level vertical motion or bounded descent, ample runway, and independent device feedback. The cumulative limit is 1.35 s including uncertainty. Subsequent unloading cannot renew that allowance. Do not restore ground authority based on a predicted touchdown. An airborne interval still fails landing quality even if the flight later completes.

Repeat the dry 1× route and check the first second of main loading, pitch request versus readback, independent nose timing, reverse cycle and manual handover. The regression uses measured attitude, forces and timing with constructed route and telemetry inputs. Recontact, continued unloading and elevated recovery are synthetic continuations. Flight qualification needs a fresh simulator capture.

After a stopped flight, check that a paired monitor receives the full report once, then small status updates referring to the same session. Reconnect without a pairing code and check that no report is exposed. Use the server pairing code and Retrieve last flight report while the same server retains the stopped mission. The request must not resume playback or acquire aircraft controls.

## Main-wheel compression and conflicting release signals on flare-response-28

On the V27 ZGSD capture the last supported command requested 0.0111 wheel braking and 0.1919 spoiler. During two consecutive frames the global ground bit remained set with no tire contacts and zero wheel forces. The next observation agreed on airborne status. Wall time since the last reliable sample was 188 ms, source time 200.714 ms and simulator time 200.866 ms. The old delayed recovery path required zero requested brake and spoiler and no more than 200.5 ms on either observation clock. No bounce transition was reached.

Keep both the old coherent in-step path and the 200 ms control integration bound. The new first-release path accepts only a corroborated airborne observation after prior main support. The 180 ms isolation deadline, 200 ms outer wall budget, per-hop identity and clock checks, control ownership, device bounds and reverse checks still apply. The two independent clocks must each span at most 240 ms, agree within 5 ms and remain close to wall time. No command is sent from an isolated packet. Start at the coherent observation with zero integration and zero ground-device demand. Charge the full simulator gap to the cumulative bounce budget. Do not grant dwell. An airborne interval after touchdown still fails landing quality.

For the stock simulator rerun inspect the new contact event fields, first-second strut forces, pitch command/readback and post-release stages. The session regression uses recorded timing, prior requests and force/ground conflict with constructed telemetry for values absent from the archive. The compression regression uses fixed recorded attitude and strut loads. Neither establishes that lift-off was prevented. Check for stable support, no renewed pull-up, measured nose contact and complete rollout in a fresh 1× simulator run.

## Light main-wheel support on flare-response-29

In the V28 ZGSD capture, total main-wheel force fell from 58.2 to 31.0 kN between 0.501 and 0.564 seconds after first contact. Aft demand increased from 0.599 to 0.624. The added limit only attenuates increases above the previous nonnegative command after the existing compression calculation. It fades out as main support rises from 15% to 18% of weight, pitch decreases from 3.20° to 2.85°, pitch rate falls from −1.08 to −1.40°/s or contact time advances from 0.65 to 0.90 seconds.

Replay the recorded forces and attitude through the transition to single-main contact. Check command continuity, then repeat ZGSZ 15 to ZGSD 23 at 1×. Verify continuous support, independent nose-wheel timing and pitch rate, touchdown zone and low-speed handover. Fixed-input replay cannot establish whether the simulator aircraft will bounce.

## High-altitude flight-loop interruptions

Tokyo session 1797633076898 (RJTT 34R to RJBB 24L) recorded a 354 ms and then 479 ms heartbeat age, a final native command watchdog fault, and a session maximum source interval of 964.218 ms. The maximum has no event timestamp. The regression supplies synthetic post-gap observations. It does not assume that the maximum caused the terminal fault or that physics stopped advancing.

Use a matching server and plugin. In normal direct feedback above 5,000 ft AGL and beyond 18 km remaining, silence can start observation only. The native plugin distinguishes an interrupted callback from a running loop missing commands. The latter retains its 500 ms timeout. A clean callback gap of 300–1,050 ms must start from recent control and advance simulation at most 200.5 ms. The upper bound covers the recorded maximum plus approximately one server tick and one telemetry period. The normal observation window lasts 200 ms. The consecutive callback case below shares the unused part of the original callback budget. It discards queued commands and does not write controls or refresh the applied timestamp while waiting. The 1,250 ms server limit includes this confirmation window. Two consistent samples are required, with at most 300 ms total simulated advance through resynchronization. Controller integration uses only the interval between fresh samples. Count a callback recovery only after native acknowledgement. Three recoveries per mission remain the limit. Within ten seconds allow only a second verified freeze following a callback interruption of at most 450 ms, with at least 500 ms and six accepted control frames between interruptions. Each skipped simulated interval in the pair is capped at 100.25 ms, sharing one 200.5 ms budget. A third close interruption requires a stop.

For a 1× repeat, compare feedbackDiagnostics.callbackEvents, callbackRecoveries, clockGapSkippedSeconds, nativeLinkStart/End and finalNativeFault. Verify a gap, two increasing observations, one new command and its exact confirmation. A command timeout with an uninterrupted loop must stop and pause. Check healthy flight through descent and complete landing independently. No change to the landing controller or qualification limits.

### Consecutive high-altitude callback delays

Session 1797796927316 ran a7a03cf. Descent began at 1,281,713 ms. After silence on sequence 53054, sequence 53055 showed a 414.439 ms source gap, a 414 ms native marker and a 50.171 ms simulation step. It was still the latest sample 206 ms later when the server expired the observation window. No recovery command had been sent. The report cannot establish when the next usable sample would have arrived or why callbacks stalled.

For a clean, unpaired initial freeze advancing simulation by at most 100.25 ms, the plugin can advertise the unused part of 1,050 ms as routeStallWindowMs. The matching server checks the value and fixes the deadline at the first marker, capped by 1,250 ms from last control feedback. In this case the maximum second wait is 636 ms. Legacy markers retain the 200 ms limit. Only an uninterrupted delay until the very next native callback can use the extra time. A live loop waiting for commands receives no extension. The next sequence must advance by exactly one, with consistent native timing and 0–100.25 ms of strictly positive simulated motion. The plugin checks the time of command creation against the observed callback and the independent delivery age. The server processes the first applied acknowledgement on receipt. No duplicate can renew a deadline, drive an actuator or contribute simulated dwell.

For a 1× RJTT 34R to RJBB 24L repeat, retain the complete route report and flight archive. Inspect callbackEvents for the first marker, any continued silence, one fresh command and confirmation. Correlate nativeSourceUs, receivedAt, simClockSec, serverTickGapMs, previousLoopWorkUs and the terminal sample. A recent sceneryLoadAgeMs records an X-Plane notification only and does not establish a cause. Report completion, approach, landing and runway exit separately. Test continuations beyond the last recorded frame use synthetic inputs.

### Rapid simulator clock advances during descent

Session 1797799397075 ran 407bd69. The last accepted clock was 1285.714478 s. The first observed gap was 251.342 ms. The rejected sample (45836) was at 1286.217041 s, a further 251.221 ms just 62 ms after the hold in server time. The previous policy rejected both the second interval and the combined 502.563 ms. No callback recovery or native fault was recorded. The terminal sample had a scenery notification age of 151 ms. The report cannot establish the trigger, spacing of intervening native packets or instantaneous rate at the two polls.

During normal enroute flight, the server checks advancing native snapshots before the next timer poll when simulator time has advanced at least 100 ms, the measured rate is elevated or scenery was recently loaded. The same session, identity, acknowledgement, controller and audit checks apply. A pending anchor wakes on the next packet. Normal intervals still use measured time with a 200 ms maximum integration step.

If two actual observations each advance more than 200.5 ms, the second may establish a zero-duration baseline only under the existing enroute recovery checks plus the following conditions.

- Both observations are at least 5,000 ft AGL, locked at 1x with no stall marker and have adjacent sequence numbers.
- Each advance is at most 300 ms. Native captures are 25–200.5 ms apart. The second simulator advance divided by native elapsed time must be between 1.5 and 6, with either a scenery notification in the last second or an elevated measured simulator rate in that range.
- The first observation cannot send a command. Neither observation renews the original 450 ms feedback deadline. The controller uses the current measurement and skips the entire unobserved interval. If the second advance fits the controller but the total exceeds 450 ms, the same checks allow integrating just that second advance.
- Existing eligibility, cooldown, three-event limit and independent native watchdog remain in force. A further unsupported gap still stops the run. Audit discontinuities are retained.

Run the controller continuity and route tests and the shipped feedback check. The regressions use observed simulator timing and synthetic aircraft, native timing and continuation data. On a new 1x RJTT 34R to RJBB 24L run, retain the report and raw archive. Check callbackEvents for clock-anchor, clock-resume, clock-rebase or clock-rejected and compare previousClockSec, anchorClockSec, simClockSec, sequence, nativeSourceUs, simRate, sceneryLoadAgeMs and ackAgeMs. A continuous run may have no recovery events. Require progress beyond the prior interruption, route completion and verified handover separately.
