# Landing and rollout upgrade (X-Plane 12 only)

Field session 1797215790534: ZGGG–ZGSZ, touchdown -608.573 fpm / 1.629844 G, rollout peak 7.427186 deg/s / 1.868689 G; pitch proxy 0.449769 s, independent wheel contact unavailable. No real-world aviation use.

| Gate | Implementation | Evidence |
|---|---|---|
| LD-01 | Adaptive flare entry and continuous sink target for normal independent missions with measured AoA, normal load and actuator readback | Measured-input regression + existing route plant |
| LD-02 | Bounded near-ground attitude response and pitch reference continuity | Measured-input regression + route plant |
| LD-03 | Bounded sink/airspeed-related thrust support | Measured-input regression + route plant |
| LD-04 | Independent measured normal-load limits and rollout quality rejection | Qualification regression |
| LD-05 | Contact pitch reset, rate damping, derotation schedule, XP12 tire radius readback | Controller and native regression |
| LD-06 | Native signed reverse request, independent left/right deployment telemetry | Protocol + RouteControls SDK-stub regression |
| LD-07 | Ground and both-main-wheel interlock, idle and AP/tow/park exclusion, stow before forward | Native lifecycle regression |
| LD-08 | Coordinated reverse, spoiler and brake demand; no credit for unconfirmed deployment | Closed-loop simulator ground plant |
| LD-09 | Deceleration feedback and brake slew, weak response detection | Ground plant + response-failure regression |
| LD-10 | Runway reserve estimate and urgent braking | Reserve regression |
| LD-11 | Verified stationary dwell, three-wheel contact, reverse stow, brake readback, release evidence | Stop and failure regression |
| LD-12 | Full landing evidence qualification and archival audit, including independent terminal readback | IMPLEMENTED AND TEST PASSED |

The monitor and basic rollout summary expose measured deployment separately from requests. Full-rate landing/rollout observations and an independent report reviewer are integrated below. Foreign reverse state is a separate fail-closed native fault.

Software tests are not X-Plane acceptance. Real simulator landing dynamics and wheel layout remain unverified until repeat field evidence. Existing non-independent and degraded flight flare policy retained. No artificial forces, position writes or lowered sink acceptance threshold.

## LD-12 evidence contract

The `ld12-1` report records final approach, flare, bounce, full rollout and (when applicable) arrival taxi observations without the older six-second rollout limit. A bounded 60,000-observation buffer never silently drops earlier evidence; overflow makes qualification incomplete. Each observation retains simulator clock, native sequence, independent wheel layout/contact, measured speed, attitude and acceleration, actuator readbacks and masks, native reverse demand and both deployment readings, and explicitly labeled controller requests and predicted stop margin. The terminal record captures the actual same-session pause/release acknowledgement, not the controller's proposed stop.

The reviewer recomputes the nominal landing and rollout verdict from supplied observations, rather than trusting a stored PASS or stationary flag. It requires a continuous touchdown bracket, observed reverse and spoiler/brake response, no airborne reverse demand, no runway overrun, reverse stow and measured stopped/held evidence (or observed low-speed exit, stow and parking for arrival taxi), and a same-session native stop acknowledgement. Arrival taxi requires a measured stationary parking-brake dwell, a final parked observation, and independent wheel contact. Ordered landing phases and consistent terminal wheel identity are also checked. Missing, stale, malformed, truncated, legacy or incomplete evidence cannot qualify. The older QA-01 touchdown limits are unchanged. Reverse-unavailable fallback remains operationally distinct from nominal reverse qualification. No commands, forces, control gains or real-world aircraft procedures are changed by LD-12.

The report is offline evidence, not authenticated simulator provenance or real-world certification. The original Shenzhen field report predates LD-12 and is not eligible for a new PASS.

## Software acceptance

Verified source [caa8a44](https://github.com/hwspen7/XMC-FlightOps/commit/caa8a44a94fc2c45818d1651c6b14dcec3a099ae): [Quality Checks 49205270987](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49205270987) SUCCESS. Web 145/145, server 342/342 (including LD-12 12/12), physics feedback 37/37, integrated qualification 8/8; total 532/532 excluding the independent Windows, Linux and macOS native suites, all of which passed. Release identity self-test, typecheck and production build passed. Previous code regressions retained. Code scope LD-01 through LD-12 at that verified source: 12/12 implemented and tested. Additional parking dwell and phase integrity checks passed the exact-source CI below. Actual X-Plane landing and rollout acceptance remains UNVERIFIED; synthetic observations qualify the reviewer only, not measured aircraft behavior. Windows publication and exact installed version must be checked before field retest.


Verified follow-up source [c8dde20](https://github.com/hwspen7/XMC-FlightOps/commit/c8dde2048bab0a7835c3f78b58e936923d4d1f14): [Quality Checks 49205587708](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49205587708) SUCCESS. Web 145/145, server 343/343 (LD-12 13/13), physics feedback 37/37, integrated qualification 8/8; total 533/533 excluding native tests. Windows, Linux and macOS native jobs all completed successfully. This verifies LD-01–12 software scope with the additional parking dwell, ordered phase and terminal wheel identity checks. [Windows publication 49205587615](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49205587615) was in progress when checked; actual simulator qualification remains UNVERIFIED.
