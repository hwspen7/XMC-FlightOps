# LD-R01–11 field-response repair (X-Plane simulator only)

Session 1797219368369, ZGSZ 15 to ZGSD 23, installed source 01f45dd. The report recorded 9.71 s flare, -656.04 fpm touchdown, 1.989982 G first contact, 2.475761 G rollout, 7.767181 deg/s rollout pitch rate, 3 bounce observations, and 3519/3519 missing wheel layouts. Neither reverser nor ground spoiler requested. Operator stopped before stationary. Earlier independent archive session 1797211863366 provided all-zero old wheel lateral values with radii 0.347472, 0.56388, 0.56388 and valid individual ground contacts. This is a directly observed defect in the prior DataRef chain; actual new DataRef behavior requires a new simulator report.

| Gate | Change |
|---|---|
| LD-R01–03 | Stateful entry-referenced pitch, vertical acceleration damping and height/energy-based power taper |
| LD-R04–05 | Retained contact pitch input and rate damping; no synthetic force or pose |
| LD-R06 | Physical tire x and independent attachment x, exact tricycle geometry, conflict rejection, raw diagnostic arrays |
| LD-R07–08 | Same measured geometry in native gate and server; no full ground spoiler without main contact; reverse ground/idle/ownership interlocks retained |
| LD-R09 | No claimed numeric stop margin before sufficient measured deceleration; urgent brake logic remains |
| LD-R10 | Actual reverse stow plus deployment readings required for stopped dwell |
| LD-R11 | Recorded-input controller/geometry regressions and existing native/route suites |

The replay exercises controller requests from observed inputs, not counterfactual aircraft dynamics. No claim of improved touchdown, bounce-free contact or actual reverser deployment until a fresh X-Plane session. No acceptance limits weakened. Exact CI pending.
