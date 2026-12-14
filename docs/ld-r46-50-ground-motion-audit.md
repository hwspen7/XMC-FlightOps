# LD-R46–50 simulator ground-motion audit

Base 80bda76a59f86f80b906db42cd379399f2bc8dc9. Windows native X-Plane 12 only. Scope includes outbound pushback/taxi, arrival rollout/exit/taxi/docking, and measured ground motion. No position or attitude overrides added.

- R46: keep coordinated rollout authority until verified stow and low-speed full wheel support; preserve the braking floor at high speed. Never request taxi power with unresolved native brakes or reverse.
- R47: measured deceleration and variability provide a conservative stopping-margin estimate; insufficient history stays unverified. Choose the nearest feasible later directed exit.
- R48: stateful taxi target, speed and yaw feedback, hysteresis and bounded command slew; throttle/brake interlock and stopped hold.
- R49: segment cross-track steering, heading wrapping and speed-dependent steering authority; retain runway/path limits.
- R50: seed taxi commands from previous authority; retain terminal hold and require native parking brake/idle readback. Preserve the original emergency braking gate.
- Surface oscillation: slew pushback force/moment, do not reset steering and speed state per frame. Native physical jitter requires fresh gate-to-gate telemetry.
