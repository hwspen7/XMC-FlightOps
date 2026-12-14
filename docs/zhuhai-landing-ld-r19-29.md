# LD-R19–29 simulator field qualification

Source 0d127ac6, session 1797225158921, ZGSZ 15 → ZGSD 23. Completed and stop confirmed; landing quality FAIL. Touchdown -381.8224 ft/min, 1.44544 G; rollout peak 1.5327 G, pitch rate -5.9576 deg/s. First main contact 769.790955, first nose contact 771.054565, reported interval 2.005798 s due to later nose recontact overwriting the first interval. 558 rollout observations; 184 rows show positive native reverse demand but zero current server request. Native signed handle was verified before publishing state 1/2, while generic throttle readback equals the reverse magnitude. No bilateral full deployment observed.

| Gate | Code change / software regression | Software acceptance | X-Plane field acceptance |
|---|---|---|---|
| LD-R19 | Resolve throttle magnitude with native acknowledged reverse state and matching demand; unknown fails closed. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R20 | One-way deployment/withdrawal lifecycle; no re-extension after withdrawal in continuous rollout. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R21 | Native observed demand reactivation fails report review. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R22 | Confirm deployment from both measured doors plus acknowledged demand. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R23 | Filtered sink-error response and bounded attitude target release. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R24 | Retain bounded energy support during persistent measured sink deficit. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R25 | Preserve contact pitch hold and rate damping, no increase to command authority. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R26 | Initial spoiler/brake coordination only when stopping margin permits; emergency braking unchanged. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R27 | First nose-contact interval immutable; record later contacts separately. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R28 | Urgent stopping-margin release hysteresis; unchanged immediate distance gate. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |
| LD-R29 | Recorded magnitude examples, synthetic actuator cycle, invalid-state, first-contact and report tests. | IMPLEMENTED AND TEST PASSED | UNVERIFIED |

The simulator response changes require new X-Plane observations; replaying measured inputs cannot establish counterfactual landing quality. Existing project acceptance thresholds unchanged. Exact-source CI and Windows runtime publication have been verified below; new X-Plane observations remain required.

Raw-observation cross-check: 184 native positive-demand episodes and 368 server request zero/nonzero transitions (including initial application and final withdrawal). Maximum absolute difference between generic throttle magnitude and positive native demand in states 1/2: 3e-8. The nose recontact occurred at 771.796753 s. The regression uses eight actual flare observations with explicitly synthetic dwell; it is not a new physical simulation.

Offline reviewer now requires flare-response-4 and recomputes the forward-idle evidence directly from raw magnitude and acknowledged native demand. Historical reports remain readable but are not evidence of the current controller. Stow transition requires zero native demand as well as closed doors.

Source-built offline tests now use a separate synthetic current-revision evidence fixture. Previous-revision data remains unchanged; current qualification requires the actual fields, rather than merely changing the version label.

## Verified software acceptance and release

- Source: [d19de812bdca5ae736b9e11ed9c4822688ff6c15](https://github.com/hwspen7/XMC-FlightOps/commit/d19de812bdca5ae736b9e11ed9c4822688ff6c15).
- [Quality Checks 49222700881](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49222700881): SUCCESS, including Windows, Linux and macOS native core jobs.
- Frontend 145/145; backend 365/365 (guidance-shaping 22/22, route 78/78, landing-rollout-evidence 17/17); physics feedback 37/37; integrated qualification 9/9. Total 556/556, excluding native CTest and without double-counting suites.
- [Windows publication 49222700749](https://github.com/hwspen7/XMC-FlightOps/actions/runs/49222700749): SUCCESS; publication commit [792c82f](https://github.com/hwspen7/XMC-FlightOps/commit/792c82fc90c9c3963dc39a5c89dd1a6bc6b82c7a). Manifest server/native/web source commits all match the qualified source. Publication logs also show Windows native CTest 9/9.
- Software scope: 11/11 IMPLEMENTED AND TEST PASSED at the exact source above. This documentation-only update does not change the qualified controller or runtime binaries.
- Field acceptance: UNVERIFIED. A new simulator session must independently demonstrate one continuous reverse deployment/withdrawal cycle, observed bilateral deployment and stow, acceptable touchdown and rollout quality, correct first nose-contact timing, and verified stationary release. Recorded-input and synthetic actuator tests do not prove actual aircraft response. The previous session remains FAIL.
