# FMS altitude divergence — simulator field regression

Session 1797214587171, ZGGG 20R to ZGSZ 15, source 93d963b. The terminal acknowledgement reported routeFault=9, routeControlFault=2, routeFmsFaultDetail=2, routeFmsFaultIndex=4, routeFmsFaultCount=7, routeFmsFaultFields=1, routeOwnershipFault=0. The expected and actual altitude values were not captured by that build. The underlying reason for the native FMC edit remains unknown.

Policy:
- Initial complete plan loading and native autopilot engagement remain strict, including altitude.
- During direct feedback, valid native display-only altitude changes are audited and do not mutate the uploaded route or stop independent flight. Lateral geometry, entry count, invalid altitude, and ownership conflicts remain hard failures.
- A detected vertical divergence inhibits native AP/VNAV for the remainder of the session. All entries are checked before granting authority; already coupled operation retains strict integrity checks.
- Record mismatch event count, currently observed divergent entry count, last differing index (zero-based), planned/actual altitude and signed delta. No in-flight FMS rewriting or automatic adoption of native values.
- Distinguish horizontal plan confirmation from vertical compatibility using explicit telemetry and report fields.

Actual simulator repeat remains required; automated SDK-stub coverage does not establish real aircraft or simulator completion.

Tokyo session 1797633076898 recorded six altitude events, two mismatched entries and a last reported delta of −4,468 ft at zero-based index 5 (34,472 to 30,004 ft). The terminal error was the command watchdog. Preserve the last 64 distinct observed altitude events by epoch and counter with the mission stage and time in feedbackDiagnostics.fmsAltitudeHistory. A counter jump does not reconstruct intermediate values. Managed guidance must also decline engagement on a mismatch count or altitude readback conflict when the block bit is absent. Retain the native altitude and original plan separately.
