# LD-R12–18 — X-Plane landing/recovery transition

Observed session 1797221382071, source 50a7cf5: last flare clock 768.394653, AGL 5.357709 ft, sink -397.8728 ft/min, IAS 153.654 kt, ground speed 154.6858 kt. Stage timeline: Flare at 757846 ms, Go-around at 769857 ms, ended 770366 ms. Terminal native fault 0, both mains contacted, nose airborne, ground speed 153.9319 kt. The exact pre-abort runway station and reason were not recorded; the 12-second watchdog is a plausible trigger, not proven. New tests use observed inputs with explicitly synthetic in-window station geometry.

| Gate | Software change |
|---|---|
| LD-R12 | Watchdog uses bounded measured imminent-contact projection and unchanged stopping reserve; legacy law unchanged |
| LD-R13 | Projected touchdown outside existing envelope triggers recovery; no claim of aircraft-certified performance |
| LD-R14 | Distinguish off-runway contact from bounded, observed bilateral contact during newly initiated simulator go-around; continue recovery only within guarded conditions, no landing devices or completion flag |
| LD-R15 | Bounded late sink-deficit correction with anti-windup and decay |
| LD-R16 | Geometry-based touchdown window and independent stopping reserve |
| LD-R17 | Preserve reason, runway-relative geometry, projected reserve, motion and actuator observations; exact rejected frame retained separately |
| LD-R18 | Controller transition, watchdog, invalid contact, recorded-input response and evidence regressions |

Recovery-contact observations are explicitly separate from landing success. A multi-attempt recovery contact requires separate simulator qualification. Existing rejection of off-runway, unverified contact, loss of authority and exhausted margins is not disabled. The new guard does not guarantee an interrupted flight can always safely continue, and does not certify a real aircraft. Exact-source CI pending; real X-Plane landing and recovery behavior remain unverified.
