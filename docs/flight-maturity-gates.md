# XMC FlightOps simulator maturity gates

Scope: Laminar Research 737-800, X-Plane 12 only. No actual aircraft use. A completed route, source build, or surrogate test does not qualify real simulator flight quality. All gates are conjunctive and must be satisfied by the same tested build.

| ID | Gap | Required closure evidence | Current evidence |
| --- | --- | --- | --- |
| FC-01 | Hard landing / flare | All normal simulator landing cases pass independent landing qualification; no bounce or missing wheel contact evidence | Ten longitudinal surrogate cases meet the existing sink band; simulator evidence missing |
| FC-02 | Gain calibration | Independent simulator identification, candidate comparison, and full closed-loop qualification | Offline candidates only; deployment blocked |
| FC-03 | Complex weather | Distinct simulator sessions across normal wind matrix and independent disturbed-flight evidence | Normal matrix reviewer exists; simulator reports missing |
| SYS-01 | System management | Measured command/readback, unavailable-state handling, and simulator verification of supported controls | Gear/flap observational monitor; other subsystems not closed |
| FTC-01 | Fault tolerance | Separate fault effect, diagnostic correctness, control authority and outcome evidence; verified simulator response under each supported failure | Detection and selected recovery mechanisms; full control-law reconfiguration not qualified |
| PERF-01 | Performance | Simulator-calibrated mass, CG, thrust, fuel, takeoff/landing and runway-condition evidence | Mass/fuel observations only; full performance model not qualified |
| MIS-01 | Independent mission | Archive-free route generation, route and scenery validation, and actual complete simulator execution | Bounded geometry-only mission implemented; validated airway/terrain planning and actual flight missing |

## Rules

- CI must pass for the exact source/runtime revision; published frontend must match the release.
- Use pre-contact measured descent rate, not the post-contact zero value. Project landing quality uses the existing -360 to 0 fpm band plus the existing attitude, wheel sequence and continuity checks. Do not lower acceptance requirements to make a case pass.
- No automatic gain activation from unverified supplied reports. The offline review does not authenticate simulator provenance.
- Record actual simulator reports and link them to the tested build. Missing evidence is UNVERIFIED, never PASS.
- Do not infer real aircraft airworthiness or certification from any of these tests.

Landing reports include a bounded measured trace for debugging. The offline landing matrix rejects missing current flare revision and duplicate session coverage; the revision label is not cryptographic build authentication.

Confirmed health faults persist through missing telemetry; an unknown channel cannot clear a prior confirmed fault. This is fault-evidence integrity, not full degraded-control qualification.
