# XMC FlightOps simulator maturity gates

Scope: Laminar Research 737-800, X-Plane 12 only. No actual aircraft use. A completed route, source build, or surrogate test does not qualify real simulator flight quality. All gates are conjunctive and must be satisfied by the same tested build.

All 19 gates below are P0. Implementation status is not simulator qualification. Initial engineering statuses are transcribed from the maintainer's 2026-12-13 checklist; none is a new independent test result.

| ID | Gap | Priority | Engineering status | Required closure evidence | Simulator verdict |
| --- | --- | --- | --- | --- | --- |
| FC-01 | Hard landing and flare control | P0 | Surrogate tests pass | Independent simulator landing matrix; measured pre-contact sink, attitude, wheel order, no bounce | UNVERIFIED |
| FC-02 | Measured control gain calibration | P0 | Awaiting simulator tests | Independent identification, candidate comparison and closed-loop qualification | UNVERIFIED |
| FC-03 | Complex-weather control quality | P0 | Awaiting simulator tests | Distinct wind matrix sessions and disturbed-flight evidence | UNVERIFIED |
| FC-04 | Attitude continuity and control smoothness | P0 | Partially verified | Continuous measured attitude, rates, actuator slew and phase-transition evidence; predefined limits | UNVERIFIED |
| SYS-01 | Active aircraft subsystem management | P0 | Partially implemented | Supported subsystem command/readback and unavailable-state handling across phases | UNVERIFIED |
| SYS-02 | Actuator command readback | P0 | Partially implemented | Timestamped command/readback, mismatch and unavailable-state verification | UNVERIFIED |
| SYS-03 | Fault retention during telemetry loss | P0 | Focused tests pass | Confirmed fault persists across unknown/stale telemetry; simulator loss/recovery evidence | UNVERIFIED |
| FTC-01 | Sensor redundancy and fault isolation | P0 | Open | Independent fault injection, isolation correctness and false-positive evidence | UNVERIFIED |
| FTC-02 | Residual control authority identification | P0 | Open | Measured available authority under each supported simulator failure | UNVERIFIED |
| FTC-03 | Fault-tolerant control-law reconfiguration | P0 | Open | Independent degraded-mode transition and outcome evidence per supported failure | UNVERIFIED |
| PERF-01 | Mass data continuity | P0 | Focused tests pass | Measured mass continuity, validity and simulator cross-check | UNVERIFIED |
| PERF-02 | Center-of-gravity performance model | P0 | Open | Simulator-calibrated CG observations and independent validation | UNVERIFIED |
| PERF-03 | Thrust performance model | P0 | Partially implemented | Measured thrust response across tested simulator conditions and validation | UNVERIFIED |
| PERF-04 | Complete fuel planning | P0 | Partially implemented | Measured fuel use and independent route fuel prediction validation | UNVERIFIED |
| PERF-05 | Takeoff and runway performance | P0 | Open | Simulator-calibrated takeoff/landing and runway-condition evidence | UNVERIFIED |
| MIS-01 | Archive-free independent route | P0 | Basic implementation | Archive-free route generation and completed simulator mission | UNVERIFIED |
| MIS-02 | Complete airway and terrain planning | P0 | Open | Validated navigation data, route and scenery coverage with independent simulator execution | UNVERIFIED |
| QA-01 | Mandatory landing-quality qualification | P0 | Implemented | Negative-test evidence, independent report review and simulator landing matrix | UNVERIFIED |
| QA-02 | Integrated actual simulator qualification | P0 | Awaiting simulator tests | All 19 gates on same source/runtime build, CI and actual simulator reports | UNVERIFIED |

## Rules

- CI must pass for the exact source/runtime revision; published frontend must match the release.
- Use pre-contact measured descent rate, not the post-contact zero value. Project landing quality uses the existing -360 to 0 fpm band plus the existing attitude, wheel sequence and continuity checks. Do not lower acceptance requirements to make a case pass.
- No automatic gain activation from unverified supplied reports. The offline review does not authenticate simulator provenance.
- Record actual simulator reports and link them to the tested build. Missing evidence is UNVERIFIED, never PASS.
- Do not infer real aircraft airworthiness or certification from any of these tests.

Landing reports include a bounded measured trace for debugging. The offline landing matrix rejects missing current flare revision and duplicate session coverage; the revision label is not cryptographic build authentication.

Confirmed health faults persist through missing telemetry; an unknown channel cannot clear a prior confirmed fault. This is fault-evidence integrity, not full degraded-control qualification.

- Each gate requires its own evidence; build success or flight completion alone does not close a gate.
- A gate may be marked PASS only after its independent evidence is reviewed against predefined criteria on the exact tested build. QA-02 requires all other 18 gates to pass.

## Code regression evidence (not simulator qualification)

Verified source revision: [592bed7](https://github.com/hwspen7/XMC-FlightOps/commit/592bed7ebb0a40b72f1b572027f33f38ab2d1860). [Quality Checks run 49177768899](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49177768899) succeeded: web 145/145, server 182/182, native core jobs on Linux, macOS and Windows succeeded. Windows runtime publication is not established by this run.

| Gate | Verified software regression scope | Result |
| --- | --- | --- |
| FC-03 | Invalid disturbance telemetry/time rejection | TEST PASSED (focused scope) |
| FC-04 | Invalid guidance demand/time rejection | TEST PASSED (focused scope) |
| SYS-03 | Gear mismatch retention on missing telemetry | TEST PASSED (focused scope) |
| PERF-01 | Discontinuous airborne mass rejection | TEST PASSED (focused scope) |
| PERF-04 | Fuel-flow integration continuity | TEST PASSED (focused scope) |
| QA-01 | Six synthetic landing evidence cases, including hard touchdown, bounce and invalid wheel evidence | TEST PASSED (focused scope) |

These regression results do not close the full engineering or simulator gates. Remaining functionality and integration evidence must be tracked separately. A later source revision requires fresh CI evidence.
