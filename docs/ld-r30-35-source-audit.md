# LD-R30–35 source audit — candidate, not field qualification

Base: 3e9e31d7c175e1cff7cea48845816c9eb7ae6682. X-Plane simulator only. Existing control authority, landing-quality targets, flare gains and physical dynamics are unchanged.

Confirmed source defects addressed:
- LD-R32/35: a zero-duration update previously replaced the finite-difference sink baseline. Ignore it after initialization; add an equivalent-state regression.
- LD-R31/34/35: measured flare could silently switch to the legacy memoryless command when load readback disappeared. Reject the simulator update explicitly rather than switching laws. No claim of fault-tolerant physical recovery.
- LD-R33: independent wheel contact could contradict the global ground bit without an explicit raw reviewer failure. Reject that contradiction; test both directions.

Open: mass/configuration/CG sensitivity and native response (LD-R30), vertical-energy coordination and residual sink physical verification (LD-R31/32), floating/bounce scenarios (LD-R33), ground-effect physical response (LD-R34), measured pitch/command continuity across frame rates (LD-R35). Existing source already scales approach reference with mass and uses measured sink/speed for entry; that is not sufficient evidence for all configuration changes. Do not retune gains or relax landing thresholds on historical input replay. Full CI and new native simulator runs are required before closure. No runtime publication is authorized by this candidate.

## Second candidate

- LD-R30/34: capture raw simulator configuration and near-ground context in each landing observation (including missing values). A bounded input matrix spans four control periods, three reference speeds and three entry sinks; it does not simulate CG-dependent aerodynamics.
- LD-R31/35: keep recorded vertical/pitch targets identical to the feedback controller's actual internal targets; avoid the misleading second target-only filter.
- LD-R33: cap the original watchdog grace at a single three-second interval and reject contradictory measured main-wheel/nose contact or late contact before declaring touchdown.
- LD-R32/35: exercise bounded response over the synthetic input matrix; existing historical transient tests remain unchanged.
- No physical gain retuning, invented ground effect, changed touchdown quality targets or actual X-Plane qualification. CI and field status remain unverified until independently observed.

## Third candidate — Windows simulator scope

- LD-R30: capture the existing mass-scheduled reference per measured flare attempt; reset on recovery, avoid mid-attempt reference jumps. CG and flap remain measured configuration evidence; no unvalidated CG-specific coefficient or synthetic aircraft force is introduced.
- LD-R34: use the native measured load and vertical acceleration feedback, explicitly bound the single-sample load contribution and reject invalid measured-input domains before mutation. X-Plane remains the sole ground-effect physics model.
- Added two focused unit tests and a route integration assertion. Software qualification does not establish cross-configuration physical landing quality. Windows is the requested runtime target; cross-platform CI remains unchanged.

## Current-revision evidence separation

The recorder and offline actual-flight reviewer now use `flare-response-5`. Historical reports remain readable and retain their original verdicts, but cannot satisfy the current-revision actual-flight gate. Current flare observations must contain raw configuration and near-ground context. Separate synthetic fixtures test this requirement; none is represented as a physical flight.
