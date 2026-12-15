# ZGGG–VHHH field regression (simulation only)

Original session 1797211863366, native archive 2026-12-14T01-31-30-577Z-dd8e6508-e110-40bd-aca7-79829357c405.xmc.jsonl.gz. 15,226 samples, 479.371 s receive-time span. Final recorded routeActive=1, routeFault=0, routeLeg=5, routeMcpStatus=15, expected/matched control masks 32767. The report later recorded control-application-failed. The old archive omitted the paused terminal acknowledgement; its exact trigger cannot be reconstructed. The last recorded matching FMS leg is not proof that a transition was attempted.

Corrections:
- Keep direct-feedback FMS destination acknowledgement asynchronous and separately audited; never ignore actual entry/count disagreement or control ownership conflict.
- Record the requested one-based FMS leg alongside actual leg. Preserve failure detail, zero-based index, observed entry count and destination, mismatch bits (1 altitude, 2 latitude, 4 longitude), ownership conflict bits (1 unavailable, 2 AP servos, 4 autothrottle, 8 global joystick, 16 throttle override, 32/64/128/256 individual override).
- Preserve same-session terminal telemetry in the archive footer, separate from moving samples. Do not treat missing terminal evidence as an authenticated fault cause.
- Retain passive axis-specific identification windows across short sample intervals and unrelated pitch trim changes. Do not force excitation, lower the evidence thresholds or promote a quiet axis to nominal.
- Retry missing ground/lookahead probes more promptly; report missing mask and attempt/miss counts. A partial horizon is not a valid clearance result. Do not substitute stale or invented heights.

The prior speed continuity, stage-dwell, and standby pitot correction remain in place. Actual simulator regression remains unverified until the new runtime is installed and tested on the same route. Simulator-only scope; no real-world operation or certification.
