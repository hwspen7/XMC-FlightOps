# LD-R30–35 source audit — candidate, not field qualification

Base: 3e9e31d7c175e1cff7cea48845816c9eb7ae6682. X-Plane simulator only. Existing control authority, landing-quality targets, flare gains and physical dynamics are unchanged.

Confirmed source defects addressed:
- LD-R32/35: a zero-duration update previously replaced the finite-difference sink baseline. Ignore it after initialization; add an equivalent-state regression.
- LD-R31/34/35: measured flare could silently switch to the legacy memoryless command when load readback disappeared. Reject the simulator update explicitly rather than switching laws. No claim of fault-tolerant physical recovery.
- LD-R33: independent wheel contact could contradict the global ground bit without an explicit raw reviewer failure. Reject that contradiction; test both directions.

Open: mass/configuration/CG sensitivity and native response (LD-R30), vertical-energy coordination and residual sink physical verification (LD-R31/32), floating/bounce scenarios (LD-R33), ground-effect physical response (LD-R34), measured pitch/command continuity across frame rates (LD-R35). Existing source already scales approach reference with mass and uses measured sink/speed for entry; that is not sufficient evidence for all configuration changes. Do not retune gains or relax landing thresholds on historical input replay. Full CI and new native simulator runs are required before closure. No runtime publication is authorized by this candidate.
