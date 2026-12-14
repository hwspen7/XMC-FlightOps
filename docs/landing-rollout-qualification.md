# Landing and rollout upgrade (X-Plane 12 only)

Field session 1797215790534: ZGGG–ZGSZ, touchdown -608.573 fpm / 1.629844 G, rollout peak 7.427186 deg/s / 1.868689 G; pitch proxy 0.449769 s, independent wheel contact unavailable. No real-world aviation use.

| Gate | Implementation | Evidence |
|---|---|---|
| LD-01 | Adaptive flare entry and continuous sink target for normal independent missions with measured AoA, normal load and actuator readback | Measured-input regression + existing route plant |
| LD-02 | Bounded near-ground attitude response and pitch reference continuity | Measured-input regression + route plant |
| LD-03 | Bounded sink/airspeed-related thrust support | Measured-input regression + route plant |
| LD-04 | Independent measured normal-load limits and rollout quality rejection | Qualification regression |
| LD-05 | Contact pitch reset, rate damping, derotation schedule, XP12 tire radius readback | Controller and native regression |
| LD-06–12 | Out of scope for this first batch | Pending |

Software tests are not X-Plane acceptance. Real simulator landing dynamics and wheel layout remain unverified until repeat field evidence. Existing non-independent and degraded flight flare policy retained. No artificial forces, position writes or lowered sink acceptance threshold.
