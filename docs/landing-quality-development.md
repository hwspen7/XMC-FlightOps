# Landing quality development milestone

Simulator only. Baseline f2e9862095b356a68afd206fb047555e6e2614af; measured runtime fd11868e90d1a14d0dd308874ded2eeae9faacba (flare-response-14).

ZGSZ–ZGSD completed with zero go-arounds, but touchdown sink was -388.1148 fpm. This experimental patch adds bounded late reserve when persistent sink deficit coincides with falling pitch and diminishing energy margin. The sink target, go-around limits, contact watchdog, runway reserve and actuator limits remain unchanged.

Five rollout readback flags coincided with irregular capture intervals and a one-command lag. Reassociation requires ordered native captures, match masks, request identity timestamps and two matching feedback values. Otherwise the reviewer uses raw timing. The original rate threshold and independent command check remain. This does not prove physical elevator continuity.

Existing evidence compatibility revision is retained until the new runtime is qualified; identify this experiment by source commit. New closed-loop checks and X-Plane flight evidence are required before claiming landing qualification. Main and live-flight remain unchanged.


## Second iteration: prevent premature release

The recorded 142-frame flare has a nose-down pitch rate while the sink is still about -585 to -420 fpm. The added normal-landing arrest reserve acts on measured sink above the 250 fpm comfort objective, persistent target error, unloading pitch, low height, and bounded speed margin. It smoothly releases as those conditions clear, and leaves the existing sink limits, contact/landing window, fault protection and actuator ceilings unchanged. The new test uses sparse actual observations with interpolation, not a fabricated closed-loop flight. Existing independent closed-loop plant tests also report observed pre-contact sink for each normal approach. The branch-scoped Windows runtime workflow publishes only back to the exact checked-out authorized branch; main and live-flight are not publication targets for a landing-quality run.
