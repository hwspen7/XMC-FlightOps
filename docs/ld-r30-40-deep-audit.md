# LD-R30–40 second-pass simulator audit

Base a25de46f02efe713f4783a0ada3604b2c4436489, Windows native X-Plane 12 only. Findings:
- A zero-duration initial flare update could consume entry state; now it does not mutate the response.
- The native wheel evidence gate omitted active-route capability and allowed missing wheel data during flare. Native entry cannot silently select a legacy law when an independent measured normal attempt lacks necessary input.
- Native wheel support timing and cumulative bounce handling no longer depend solely on selection of the adaptive flare law. Loss of previously settled support is explicitly rejected.
- The independent reviewer records the actual per-attempt reference separately from the outer speed target. It validates reference stability and the declared 0.3 s impact window with observed sample brackets, not just 0.1 s coverage.
- Current evidence revision flare-response-10 retains prior reverse and Gate-to-Gate checks. Historical evidence remains historical. No claim of physical landing qualification; actual X-Plane data are required for configuration-dependent aerodynamics, contact force peaks and landing quality.

## Second source pass

The locked flare reference now also drives the outer speed/energy checks. Verified derotation support time advances only across positive-duration intervals whose two endpoints both contain bilateral main support. First contact, brief airborne intervals and first recontact do not consume the derotation interval. These changes do not claim that the native aircraft's CG or ground-effect response has been physically qualified.
