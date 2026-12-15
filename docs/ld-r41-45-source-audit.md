# LD-R41–45 reverse control audit (Windows native X-Plane 12)

Base: 95186065b9b6a370e1029ff57ff3cd3b23c09595. Simulator only.

- R41: existing native live-session gate rejects manual input while live is active. Native route writer now detects an externally changed owned handle instead of overwriting it, and does not write throttle during conflicting release.
- R42: native route-level one-cycle latch and irreversible stow phase; independently enforce deployment timeout. Server never falls back to legacy rollout when native reverse observations disappear. Taxi handoff requires verified native stow.
- R43: independent left/right deployment and signed native handle, not inferred from generic throttle magnitude. A single deployed side is not a success; loss of either side after deployment withdraws the request.
- R44: strict native field validity and conflict handling; existing native packet sequence and watchdog gates retained. Missing/invalid observations cannot qualify or leave a reverse request latched.
- R45: long repeated-request native SDK-stub test and 12,000 server update assertions after five failure types. Independent offline reviewer checks continuous bilateral deployment, signed handle, forward request exclusion, no reactivation and terminal stow.
- Current evidence revision flare-response-7; no old physical report promoted. Software regression and actual native X-Plane sessions are different levels of qualification. No runtime release implied.
