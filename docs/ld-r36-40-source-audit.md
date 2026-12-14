# LD-R36–40 contact and authority review (Windows X-Plane simulator)

Base: 0a79f3c33915166198c09bfb2cd13c2f93abfabe. Scope: native simulator observations, no new physical force model or certified aircraft claims.

- R36: reject missing/contradictory independent contact on measured touchdown; require preceding verified bilateral main support for nose contact; allow an initial single main.
- R37: keep cumulative airborne time within the same attempt; do not reset a used reverser cycle on a brief bounce. Existing conditional recovery envelope is unchanged.
- R38: advance derotation only during measured bilateral support; do not reseed the shaped target abruptly at contact. Existing pitch command/target slew retained.
- R39: record raw indexed wheel force channels and derive first-contact brackets for each wheel from consecutive native observations. Body normal load is not wheel force; no invented per-wheel force limits.
- R40: recompute pitch command/readback continuity during landing using the existing project 2 ratio/s handling threshold.
- Current recorder/reviewer revision: flare-response-6. Synthetic fixture is explicitly not a native flight.

Software verification must use exact-source CI and Windows native tests. Native landing quality still requires new X-Plane sessions. No release or merge authorized by this candidate.

## Second audit pass

Track native wheel identity across the attempt, independently corroborate raw geometry in current reports, and retain measured sample peaks within the first 0.3 s after each contact. Missing samples cannot be treated as a zero-force observation. Per-wheel recontact is flagged separately. These are observed peak samples, not an extrapolated physical maximum or a certified gear-load limit.
