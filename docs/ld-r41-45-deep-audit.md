# LD-R41–45 second-pass audit

Simulator-only Windows X-Plane 12 scope. Base 36b302b7581c3e741bf017990040ecf9795789c5. Native register write idempotence, separate stow watchdog, independently checked recovery-attempt marker, release ownership protection, single-rise magnitude envelope, and per-acknowledgement source clock / demand checks. Preserve prior feedback guards. No new physical forces or flightworthiness claims. Exact-source CI is required. A new X-Plane session is required to validate actual thrust direction and physical flight quality.

## Independent evidence gate

Revision flare-response-8 retains actual per-engine raw thrust_n measurements with same-sign/nonzero checks and observed peak magnitude discrepancy. It does not infer reverse-direction force from the sign of a cockpit indicator. Source clock, ACK identifier, request and attempt are recorded separately from the next control request. Current reviewer rejects missing, contradictory or renewed magnitude observations. Separate fixture is synthetic and cannot establish physical flight quality.

## Required audit policy for later modules

1. Inspect latest exact source and dependency boundaries, not just the previous pass table.
2. Reproduce defects and test ordinary, missing, stale, contradictory, interrupted and long-duration cases. Do not relax existing guards merely to pass tests.
3. Inspect new source a second time, including initialization, handoff, cleanup, version and independent evidence. Close confirmed code defects or document why closure is not justified.
4. Verify the exact final commit's frontend, backend, integrated, physics, Windows native and release identity CI logs; record test counts without double counting.
5. Do not equate software tests with actual native simulator physics. Keep runtime publication and native X-Plane session evidence separate.
