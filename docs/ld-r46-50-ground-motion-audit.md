# LD-R46–50 simulator ground-motion audit

Base 80bda76a59f86f80b906db42cd379399f2bc8dc9. Windows native X-Plane 12 only. Scope includes outbound pushback/taxi, arrival rollout/exit/taxi/docking, and measured ground motion. No position or attitude overrides added.

- R46: keep coordinated rollout authority until verified stow and low-speed full wheel support; preserve the braking floor at high speed. Never request taxi power with unresolved native brakes or reverse.
- R47: measured deceleration and variability provide a conservative stopping-margin estimate; insufficient history stays unverified. Choose the nearest feasible later directed exit.
- R48: stateful taxi target, speed and yaw feedback, hysteresis and bounded command slew; throttle/brake interlock and stopped hold.
- R49: segment cross-track steering, heading wrapping and speed-dependent steering authority; retain runway/path limits.
- R50: seed taxi commands from previous authority; retain terminal hold and require native parking brake/idle readback. Preserve the original emergency braking gate.
- Surface oscillation: slew pushback force/moment, do not reset steering and speed state per frame. Native physical jitter requires fresh gate-to-gate telemetry.

## Second audit pass

Raw ground-motion evidence now includes pushback, taxi-out, line-up, rollout, taxi-in, docking and parking. It independently recomputes observed attitude/body rates, load jerk, longitudinal acceleration/filtered jerk, steering/brake/power command slew, wheel support and parking dwell. Project screening thresholds are explicit, not certified airframe limits. Gate-to-gate evidence cannot qualify from a completion flag or a cached verdict. Current landing revision flare-response-9 retains the prior reverse evidence requirements. Pushback force is interlocked with native brake readback; no added pose override. Synthetic fixtures exercise the verifier, not actual airframe dynamics.

## Third audit pass

The exit controller now retains spoiler position across authority handoff and slews retraction, with native spoiler-stow and parking-brake readback interlocks before surface power. The independent test fixture uses a continuous measured deceleration into the parking stage; screening limits were not relaxed. The simulated body vibration diagnosis remains provisional until real X-Plane telemetry is supplied.
