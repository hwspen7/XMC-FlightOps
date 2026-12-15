# Simulator touchdown command dispatch crash

Field log: Node v24.12.0, source abd1099, `Invalid simulator reverse request` thrown by encodeRoute -> NativeBridgeService.liveFrame -> LiveSession.tick -> ControlGateway timer. Port 3000 stopped listening, raw package retained as .partial, no route report generated. Exact rejected packet not retained in the field log. Code inspection confirms a persistent initialization flag conflicts with reverse encoding: server never retired initialize, and native active session treated the flag as immutable. Other reverse conflict guards remain enforced.

Changes: retire setup only after fresh acquired-route feedback, native accepts only one-way setup retirement after acquisition and application, keep all other identity checks, preserve strict protocol reverse validation. Catch runtime dispatch errors at session boundary, request independent native stop before audit, capture offending command and rejected telemetry, persist separate interrupted report immediately, then finalize ordinary report after stop acknowledgement. These do not guarantee recovery from hard process kills or hardware/disk failures. Existing .partial files must remain unmodified; they are incomplete evidence.

CI pending; actual X-Plane repeat test required.
