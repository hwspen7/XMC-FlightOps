# Landing quality development milestone

Simulator only. Baseline f2e9862095b356a68afd206fb047555e6e2614af; measured runtime fd11868e90d1a14d0dd308874ded2eeae9faacba (flare-response-14).

ZGSZ–ZGSD completed with zero go-arounds, but touchdown sink was -388.1148 fpm. This experimental patch adds bounded late reserve when persistent sink deficit coincides with falling pitch and diminishing energy margin. The sink target, go-around limits, contact watchdog, runway reserve and actuator limits remain unchanged.

Five rollout readback flags coincided with irregular capture intervals and a one-command lag. Reassociation requires ordered native captures, match masks, request identity timestamps and two matching feedback values. Otherwise the reviewer uses raw timing. The original rate threshold and independent command check remain. This does not prove physical elevator continuity.

Existing evidence compatibility revision is retained until the new runtime is qualified; identify this experiment by source commit. New closed-loop checks and X-Plane flight evidence are required before claiming landing qualification. Main and live-flight remain unchanged.


## Second iteration: prevent premature release

The recorded 142-frame flare has a nose-down pitch rate while the sink is still about -585 to -420 fpm. The added normal-landing arrest reserve acts on measured sink above the 250 fpm comfort objective, persistent target error, unloading pitch, low height, and bounded speed margin. It smoothly releases as those conditions clear, and leaves the existing sink limits, contact/landing window, fault protection and actuator ceilings unchanged. The new test uses sparse actual observations with interpolation, not a fabricated closed-loop flight. Existing independent closed-loop plant tests also report observed pre-contact sink for each normal approach. The branch-scoped Windows runtime workflow publishes only back to the exact checked-out authorized branch; main and live-flight are not publication targets for a landing-quality run.


## Third iteration: preserve acquired support during the terminal descent

Measured session 1797304819705 (source 3d9386492fb3d45b388554ae9670d5eccbaeac04) reached -269.4 fpm at 12.16 ft AGL, then descended again to -395.3 fpm. Pitch and thrust support had already fallen as the instantaneous sink error narrowed. The normal flare now retains its previously acquired bounded arrest reserve with gradual decay, independently of a momentary small target error. Actual arrested descent, float/target overshoot, excessive pitch response, high load, or excessive speed reduce or clear that reserve. All existing actuator limits, landing thresholds and recovery guards remain unchanged. The 152 actual measured flare frames are retained in an input regression, including comparisons at 14.31, 12.16 and 10.10 ft. Source replay alone cannot establish a new touchdown sink or flight quality; an independent X-Plane flight is necessary.


## Isolated enroute feedback clock-gap recovery

Session 1797306238089 (source 65b9e59) was interrupted in climb at 148.080490 s after the previous accepted clock 147.849579 s, a 230.911 ms interval. The new policy leaves the controller's 200.5 ms threshold and 0.2 s integration bound unchanged. Only normal, clean, direct-control enroute flight with adequate height, remaining route distance, valid native ownership and independently consistent airspeed can hold an isolated gap up to 300 ms. The first observation establishes a pending anchor, without dispatching a command, refreshing the watchdog, advancing dwell or integrating the gap. A later independently timed observation must arrive within the original 450 ms wall/source budget and provide a normal physical interval; otherwise the existing protective stop remains. Rebase measured speed and monitor observation baselines, not guidance or actuator state. Repeated gaps are constrained to at most three per mission and at least ten seconds apart. Critical flight phases, scenarios, gain trials, abnormal aircraft states and reverse operation remain ineligible. Diagnostics expose attempts, actual skipped integration seconds and recovered intervals; no missing observations are fabricated. The measured timing is covered by a deterministic policy regression; the other fixture fields are explicit synthetic conditions. Landing-quality guidance is unchanged.
