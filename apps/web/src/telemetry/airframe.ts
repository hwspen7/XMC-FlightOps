import type { FlightTelemetry as T, EngineSignal } from '@xplane/shared';
import { finite } from './flightPackage';
export function engines(t: T) {
  return Number.isInteger(t.engineCount) && t.engineCount! >= 0 && t.engineCount! <= 16 ? t.engineCount! : null;
}
export function engine(t: T, key: EngineSignal, i: number) {
  if (i < 0 || i >= (engines(t) ?? 2)) return null;
  let v = t[`${key}${i}`];
  if (v == null && i < 2) {
    if (key === 'engFlow') v = i ? t.fuelFlowRightKgS : t.fuelFlowLeftKgS;
    if (key === 'engN1') v = i ? t.n1RightPercent : t.n1LeftPercent;
    if (key === 'engEgt') v = i ? t.egtRightC : t.egtLeftC;
    if (key === 'engThrottle' && engines(t) === 1) v = t.throttleRatio;
  }
  return finite(v) ? v : null;
}
export function totalFuel(t: T) {
  const n = engines(t) ?? 2;
  if (!n) return null;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = engine(t, 'engFlow', i);
    if (v == null || v < 0) return null;
    total += v;
  }
  return total;
}
export function gearMinimum(t: T) {
  if (t.gearRetractable === 0) return null;
  const slots: number[] = [];
  for (let i = 0; i < 10; i++)
    if ((t[`wheelRadius${i}`] ?? 0) > 0) {
      const down = t[`wheelDeploy${i}`];
      if (!finite(down)) return null;
      slots.push(down);
    }
  const values = slots.length ? slots : [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio];
  return values.every(finite) ? Math.min(...values) : null;
}
