import type { FlightTelemetry } from '@xplane/shared';

export function feedbackIssue(t: FlightTelemetry, now: number, age: number | null | undefined, sent: ReadonlyMap<number, unknown>, lastStamp: number): string {
    if (t.routeActive !== 1) return 'Native physics state not active';
    if (!t.routeCapability) return 'Native physics capability unavailable';
    if (age == null || !Number.isFinite(age) || age < 0 || age > 300) return 'Heartbeat stale (' + String(age) + ' ms)';
    const issued = t.nativePathIssuedMs;
    if (issued == null) return 'Command acknowledgement missing';
    if (now < issued) return 'Command acknowledgement is in the future';
    if (!sent.has(issued)) return 'Command acknowledgement does not match sent commands (' + issued + ')';
    if (now - issued > 450) return 'Command acknowledgement stale (' + (now - issued) + ' ms)';
    const stamp = t.nativeSampleSequence ?? issued;
    if (stamp < lastStamp) return 'Out-of-order native sample (' + stamp + ' < ' + lastStamp + ')';
    return '';
}
export function startupMayWait(t: FlightTelemetry, age: number | null | undefined, elapsed: number, issue: string): boolean {
    const flags = t.routeChecks ?? 0;
    return elapsed >= 0 && elapsed < 2500 &&
        t.routeActive === 1 && !!t.routeCapability &&
        (flags & 25) === 9 && t.onGround === 1 &&
        t.groundSpeedKnots != null && t.groundSpeedKnots >= 0 && t.groundSpeedKnots < 4 &&
        t.autopilotServosOn === 0 && t.autothrottleOn === 0 &&
        age != null && age >= 0 && age <= 300 &&
        (issue === 'Command acknowledgement missing' || issue.startsWith('Command acknowledgement stale') ||
         issue.startsWith('Command acknowledgement does not match sent commands'));
}
