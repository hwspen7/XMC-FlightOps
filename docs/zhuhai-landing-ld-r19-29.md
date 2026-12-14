# LD-R19–29 simulator field qualification

Source 0d127ac6, session 1797225158921, ZGSZ 15 → ZGSD 23. Completed and stop confirmed; landing quality FAIL. Touchdown -381.8224 ft/min, 1.44544 G; rollout peak 1.5327 G, pitch rate -5.9576 deg/s. First main contact 769.790955, first nose contact 771.054565, reported interval 2.005798 s due to later nose recontact overwriting the first interval. 558 rollout observations; 184 rows show positive native reverse demand but zero current server request. Native signed handle was verified before publishing state 1/2, while generic throttle readback equals the reverse magnitude. No bilateral full deployment observed.

| Gate | Code change / software regression |
|---|---|
| LD-R19 | Resolve throttle magnitude with native acknowledged reverse state and matching demand; unknown fails closed. |
| LD-R20 | One-way deployment/withdrawal lifecycle; no re-extension after withdrawal in continuous rollout. |
| LD-R21 | Native observed demand reactivation fails report review. |
| LD-R22 | Confirm deployment from both measured doors plus acknowledged demand. |
| LD-R23 | Filtered sink-error response and bounded attitude target release. |
| LD-R24 | Retain bounded energy support during persistent measured sink deficit. |
| LD-R25 | Preserve contact pitch hold and rate damping, no increase to command authority. |
| LD-R26 | Initial spoiler/brake coordination only when stopping margin permits; emergency braking unchanged. |
| LD-R27 | First nose-contact interval immutable; record later contacts separately. |
| LD-R28 | Urgent stopping-margin release hysteresis; unchanged immediate distance gate. |
| LD-R29 | Recorded magnitude examples, synthetic actuator cycle, invalid-state, first-contact and report tests. |

The simulator response changes require new X-Plane observations; replaying measured inputs cannot establish counterfactual landing quality. Existing project acceptance thresholds unchanged. CI and Windows release not yet verified at this source revision.

Raw-observation cross-check: 184 native positive-demand episodes and 368 server request zero/nonzero transitions (including initial application and final withdrawal). Maximum absolute difference between generic throttle magnitude and positive native demand in states 1/2: 3e-8. The nose recontact occurred at 771.796753 s. The regression uses eight actual flare observations with explicitly synthetic dwell; it is not a new physical simulation.

Offline reviewer now requires flare-response-4 and recomputes the forward-idle evidence directly from raw magnitude and acknowledged native demand. Historical reports remain readable but are not evidence of the current controller. Stow transition requires zero native demand as well as closed doors.

Source-built offline tests now use a separate synthetic current-revision evidence fixture. Previous-revision data remains unchanged; current qualification requires the actual fields, rather than merely changing the version label.
