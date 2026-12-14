# XMC FlightOps simulator maturity gates

Scope: Laminar Research 737-800, X-Plane 12 only. No actual aircraft use. A completed route, source build, or surrogate test does not qualify real simulator flight quality. All gates are conjunctive and must be satisfied by the same tested build.

All 19 gates below are P0. Code acceptance is separate from actual simulator qualification. The only successful code-gate label is **IMPLEMENTED AND TEST PASSED** (已实现并通过测试). It requires the complete software scope of that gate, passing gate-specific tests, and successful CI at the referenced source revision. A partial regression pass, build, observation-only implementation, or surrogate result does not close an incomplete code gate.

| ID | Gap | Priority | Code acceptance | Required closure evidence | Simulator verdict |
| --- | --- | --- | --- | --- | --- |
| FC-01 | Hard landing and flare control | P0 | IMPLEMENTED AND TEST PASSED | Independent simulator landing matrix; measured pre-contact sink, attitude, wheel order, no bounce | UNVERIFIED |
| FC-02 | Measured control gain calibration | P0 | IMPLEMENTED AND TEST PASSED | Independent identification, candidate comparison and closed-loop qualification | UNVERIFIED |
| FC-03 | Complex-weather control quality | P0 | IMPLEMENTED AND TEST PASSED | Distinct wind matrix sessions and disturbed-flight evidence | UNVERIFIED |
| FC-04 | Attitude continuity and control smoothness | P0 | IMPLEMENTED AND TEST PASSED | Continuous measured attitude, rates, actuator slew and phase-transition evidence; predefined limits | UNVERIFIED |
| SYS-01 | Active aircraft subsystem management | P0 | IMPLEMENTED AND TEST PASSED | Supported subsystem command/readback and unavailable-state handling across phases | UNVERIFIED |
| SYS-02 | Actuator command readback | P0 | IMPLEMENTED AND TEST PASSED | Timestamped command/readback, mismatch and unavailable-state verification | UNVERIFIED |
| SYS-03 | Fault retention during telemetry loss | P0 | IMPLEMENTED AND TEST PASSED | Confirmed fault persists across unknown/stale telemetry; simulator loss/recovery evidence | UNVERIFIED |
| FTC-01 | Sensor redundancy and fault isolation | P0 | IMPLEMENTED AND TEST PASSED | Independent fault injection, isolation correctness and false-positive evidence | UNVERIFIED |
| FTC-02 | Residual control authority identification | P0 | IMPLEMENTED AND TEST PASSED | Measured available authority under each supported simulator failure | UNVERIFIED |
| FTC-03 | Fault-tolerant control-law reconfiguration | P0 | IMPLEMENTED AND TEST PASSED | Independent degraded-mode transition and outcome evidence per supported failure | UNVERIFIED |
| PERF-01 | Mass data continuity | P0 | IMPLEMENTED AND TEST PASSED | Measured mass continuity, validity and simulator cross-check | UNVERIFIED |
| PERF-02 | Center-of-gravity performance model | P0 | IMPLEMENTED AND TEST PASSED | Simulator-calibrated CG observations and independent validation | UNVERIFIED |
| PERF-03 | Thrust performance model | P0 | IMPLEMENTED AND TEST PASSED | Measured thrust response across tested simulator conditions and validation | UNVERIFIED |
| PERF-04 | Complete fuel planning | P0 | IMPLEMENTED AND TEST PASSED | Measured fuel use and independent route fuel prediction validation | UNVERIFIED |
| PERF-05 | Takeoff and runway performance | P0 | IMPLEMENTED AND TEST PASSED | Simulator-calibrated takeoff/landing and runway-condition evidence | UNVERIFIED |
| MIS-01 | Archive-free independent route | P0 | IMPLEMENTED AND TEST PASSED | Archive-free route generation and completed simulator mission | UNVERIFIED |
| MIS-02 | Complete airway and terrain planning | P0 | IMPLEMENTED AND TEST PASSED | Validated navigation data, route and scenery coverage with independent simulator execution | UNVERIFIED |
| QA-01 | Mandatory landing-quality qualification | P0 | IMPLEMENTED AND TEST PASSED | Negative-test evidence, independent report review and simulator landing matrix | UNVERIFIED |
| QA-02 | Integrated actual simulator qualification | P0 | IMPLEMENTED AND TEST PASSED | All 19 gates on same source/runtime build, CI and actual simulator reports | UNVERIFIED |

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

## Code acceptance evidence (not simulator qualification)

Verified source: [d7eac07](https://github.com/hwspen7/XMC-FlightOps/commit/d7eac07aa9d9c39fc7477177a4fdbb4e8646069d). [Quality Checks 49178848849](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49178848849): web 145/145, server 201/201, native Linux/macOS/Windows jobs succeeded. [Windows runtime publication 49178848801](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49178848801) succeeded and produced [runtime commit 3a5647b](https://github.com/hwspen7/XMC-FlightOps/commit/3a5647b0170a60e0c5e2e9db0e5f162586e85350).

| Gate | Accepted software scope | Code acceptance |
| --- | --- | --- |
| SYS-02 | Native readback of 15 supported control-request registers; matched, mismatched, unavailable and non-requested states; simulator-time evidence; AP exclusion; existing configuration feedback; native and protocol negative tests. This does not establish physical control-surface position. | IMPLEMENTED AND TEST PASSED |
| SYS-03 | Confirmed tracked health faults retained across unavailable telemetry, including configuration mismatch and empty fuel; recovery requires valid evidence. | IMPLEMENTED AND TEST PASSED |
| PERF-01 | Mass validity, continuity rejection, accepted-mass consistency checks, and measured/last-valid/nominal provenance. | IMPLEMENTED AND TEST PASSED |
| QA-01 | Mandatory landing outcome qualification, independent measured touchdown evidence and negative cases; completed route message and report explicitly carry PASS, FAIL or UNVERIFIED. | IMPLEMENTED AND TEST PASSED |

### Subsequent software qualification

Verified source: [622e05d](https://github.com/hwspen7/XMC-FlightOps/commit/622e05dff2b5e78445344b7351a613bec77b91b4). [Quality Checks](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49180290918): web 145/145, server 222/222, physics-feedback 36/36; all three native platform jobs passed. [Windows runtime publication](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49180290856) succeeded.

| Gate | Accepted software scope | Code acceptance |
| --- | --- | --- |
| FC-04 | Phase-aware attitude, angular rate and acceleration, command slew, normal-load jerk and continuity audit; phase coverage, limit violations and incomplete evidence have explicit verdicts. Existing command shaping regression and 5 handling-audit tests pass. Thresholds are simulator project criteria. | IMPLEMENTED AND TEST PASSED |
| PERF-02 | Measured CG/trim observations with configuration, mass and airspeed, independent-session regression and held-out validation, rejection of inadequate or inaccurate fits and out-of-domain predictions. Real calibration coefficients require actual simulator reports; no automatic activation. | IMPLEMENTED AND TEST PASSED |
| PERF-03 | Measured thrust observations with throttle, density and airspeed, independent-session regression, held-out validation and out-of-domain rejection. Real calibration coefficients require actual simulator reports; no automatic activation. | IMPLEMENTED AND TEST PASSED |
| PERF-05 | Continuous measured takeoff roll and landing deceleration distance, regional friction condition, condition-specific regression, independent holdout and rejection of inaccurate or unseen-condition predictions. Two runway-audit and three independent runway-model tests passed; actual simulator calibration remains unverified. | IMPLEMENTED AND TEST PASSED |

Additional completed components (not full gate closure): phase fuel planning and alternate input, archive-independent route generation, directed same-cycle local airway graph, enroute MORA/altitude checks. Terminal procedure/terrain clearance is explicitly unverified. [Additional runway-model tests](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49180538334) passed full Quality Checks at source [3b215c2](https://github.com/hwspen7/XMC-FlightOps/commit/3b215c2a513f396fe3422fd097197a61b1aa0d8e) (web 145/145, server 225/225, calibration 7/7, all three native platform jobs); publication for that test-only revision was not yet confirmed at this record.

### Flight control and active systems software qualification

Verified source: [169edeec](https://github.com/hwspen7/XMC-FlightOps/commit/169edeec3d310d059c26739817a1794e0b95682a). [Quality Checks 49182082930](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49182082930) completed successfully: web 145/145, server 255/255, physics-feedback 36/36 (436/436 total, excluding native tests); Linux, macOS and Windows native jobs passed. Release identity self-test passed. [Windows runtime publication 49182082946](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49182082946) was in progress at the time of this record; publication is not asserted by this source-test result.

| Gate | Accepted software scope and test evidence | Code acceptance |
| --- | --- | --- |
| FC-01 | Adaptive flare entry, measured sink feedback and flare energy compensation integrated in route control; pre-contact touchdown checks, variable-wind synthetic route tests and same-build landing matrix; flare evidence revision 3. Existing landing limits retained. | IMPLEMENTED AND TEST PASSED |
| FC-02 | Six-state identification, independent session candidate screening and held-out validation, explicitly opted-in build-bound clean-enroute simulator gain trial with bounded ramp, baseline fallback, latched abort and independent baseline/candidate report review. No automatic gain promotion. Coupled-screening 6/6 and gain-trial 5/5. Actual fitted gains and simulator outcomes still require measured reports. | IMPLEMENTED AND TEST PASSED |
| FC-03 | Signed wind-vector monitoring, disturbance detection, recovery and automatic go-around integration, continuous evidence and distinct-session same-build weather matrix. Weather audit 5/5 plus route integration disturbance tests. | IMPLEMENTED AND TEST PASSED |
| FC-04 | Phase-aware attitude and rate/acceleration audit, actual measured joystick/rudder/throttle slew, verified direct-control ownership, missing readback handling and AP exclusion. Handling audit 7/7. | IMPLEMENTED AND TEST PASSED |
| SYS-01 | Normal automatic startup for supported battery, generator, hydraulic and fuel pump, pitot heat, bleed and pack switches; measured icing activates supported wing/cowl heat. Twenty native switch channels, independent request/readback masks, unavailable and inhibited states, incident-mode write exclusion and confirmed-mismatch departure interlock. Subsystem audit 4/4 plus native and route integration tests. Does not claim physical subsystem output or universal emergency automation. | IMPLEMENTED AND TEST PASSED |

Route integration suite 62/62; guidance shaping 6/6. All listed suite counts are included in the server total. Actual X-Plane landing, gain-trial, wind and subsystem evidence must still be collected on the same published runtime; no synthetic fixture is treated as an actual simulator observation.

### Fault-tolerant control software qualification

Verified source: [aa4a435](https://github.com/hwspen7/XMC-FlightOps/commit/aa4a4357c876ab31dcdd1e3b20319405d06933cd). [Quality Checks](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49183989446) succeeded on all jobs.

| Gate | Accepted software scope | Code acceptance |
| --- | --- | --- |
| FTC-01 | Temporal three-source IAS and barometric altitude voting, dual attitude disagreement monitoring, common-mode veto, latched isolation and recovery; native readback and sensor tests. | IMPLEMENTED AND TEST PASSED |
| FTC-02 | Local passive surface and angular response identification, independent baseline windows, held-out fits and explicit unknown/reduced/lost states; no extrapolated authority. | IMPLEMENTED AND TEST PASSED |
| FTC-03 | Bounded measured-response gain changes, degraded guidance envelope, AP release, integrator inhibition, terminal stop and independent incident outcome review for representative supported cases. Not arbitrary effector substitution or all failure selectors. | IMPLEMENTED AND TEST PASSED |

### Independent mission, fuel and terrain software qualification

Verified source: [a2a7f54](https://github.com/hwspen7/XMC-FlightOps/commit/a2a7f54ec409fe280e07e2dfe2a13dee117e9e43). [Quality Checks 49185416887](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49185416887) completed successfully: web 145/145, server 301/301, physics feedback 36/36 (482/482 total excluding native tests); Linux, Windows and macOS native jobs passed. [Windows runtime publication](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49185416909) was still in progress when this source-test result was recorded.

| Gate | Accepted software scope and evidence | Code acceptance |
| --- | --- | --- |
| PERF-04 | Full phase-distance fuel budget, taxi/trip/contingency/alternate/reserve accounting, measured mass/wind provenance, actual planned alternate phase profile, in-flight observed phase flow, tank/flow reconciliation and independent whole-mission training/holdout validation. Fuel mission suite 6/6. Actual calibrated rates require independent simulator reports and are not automatically deployed. | IMPLEMENTED AND TEST PASSED |
| MIS-01 | Local installed scenery runway resolution, archive-free deterministic route generation, primary/alternate plan identity, closed-loop generated-route test, continuous measured execution/stage/corridor audit and independent same-build review. Mission execution suite 5/5; route integration 65/65. | IMPLEMENTED AND TEST PASSED |
| MIS-02 | Within the supported simulator synthetic-terminal route scope: directed same-cycle local airway chain, altitude/MORA constraints, bounded full primary/alternate HGT corridor screening including terminal connections, missing/void data rejection, exact terrain segment coverage, actual native-probe and flown-corridor audit, and independent geometry/airway matrix. Terrain corridor 8/8; nav-data 4/4. Arbitrary published SID/STAR/APPCH execution and obstacle clearance are not implemented or claimed. Local DEM files must be supplied separately; preview geometry is not accepted as terrain-screened. | IMPLEMENTED AND TEST PASSED |

See [independent-mission-qualification.md](independent-mission-qualification.md) for setup and evidence commands. These are source-level simulator software tests, not actual simulator outcomes or flight dispatch certification. No historical flight replay or synthetic report can qualify an actual simulator gate.

### Integrated simulator qualification workflow

Verified source: [06364cd](https://github.com/hwspen7/XMC-FlightOps/commit/06364cd1a163d0eb747baa2ba9e416160410e27d). [Quality Checks 49188470357](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49188470357) completed successfully: web 145/145, server 305/305, physics feedback 36/36, integrated workflow 8/8 (494/494 total excluding native tests); release identity self-test and Linux, macOS and Windows native jobs passed. [Windows runtime publication 49188470355](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49188470355) was still in progress at this check.

| Gate | Accepted software scope and evidence | Code acceptance |
| --- | --- | --- |
| QA-02 | Unified 19-gate offline evidence workflow invokes independent reviewers for all 18 prerequisite gates, checks same-source CI and publication records, runtime/installed plugin file hashes at start and stop, distinct report identities, independent training/holdout and candidate-trial binding, fault cleanup, health retention and mass continuity, and rejects incomplete or failed evidence. All prerequisites are conjunctive. CLI produces gate-level PASS/FAIL/UNVERIFIED and exit 0/1/2. Eight dedicated workflow tests, including positive orchestration fixture, actual reviewer negative tests and CLI failure behavior; server health/identity tests 4/4. | IMPLEMENTED AND TEST PASSED |

See [integrated-simulator-qualification.md](integrated-simulator-qualification.md) and [qualification-campaign.example.json](qualification-campaign.example.json). Positive orchestration tests use explicit synthetic reviewer fixtures; actual independent reviewers are also tested separately. Neither these fixtures nor supplied offline records authenticate the source of measurements or attest the loaded plugin binary. Local supported aircraft/scenery, DEM availability, actual fault/channel coverage, sufficient excitation and measured flight outcomes remain required.

Code gates accepted: 19/19 within the documented supported simulator software scope. Actual simulator gates accepted: 0/19. All actual simulator verdicts remain UNVERIFIED until independent same-build native simulator reports and the full QA-02 campaign qualify. No actual aviation or certification claim.
