import type { FlightSample } from './flightPackage';
import { intervalSeconds, finite } from './flightPackage';

// Fit y[k] = c + a y[k-1] + b y[k-2] (+ d u[k-1]) over a single
// contiguous, nearly uniform record. Reject singular and weak fits.
export function identify(samples: FlightSample[], axis: 'Roll' | 'Pitch' | 'Yaw') {
  const rows: number[][] = [];
  const rate = {
    Roll: 'rollRateDegreesPerSecond',
    Pitch: 'pitchRateDegreesPerSecond',
    Yaw: 'yawRateDegreesPerSecond',
  } as const;
  const stick = { Roll: 'effectiveRollRatio', Pitch: 'effectivePitchRatio', Yaw: 'rudderRatio' } as const;
  let dt = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i],
      t = s.telemetry;
    if (
      t.onGround !== 0 ||
      t.autopilotServosOn !== 0 ||
      !finite(t[rate[axis]]) ||
      !finite(t[stick[axis]]) ||
      Math.abs((t.simRate ?? 1) - 1) > 0.05
    )
      return null;
    if (i) {
      const h = intervalSeconds(samples[i - 1], s);
      if (!h || h > 0.25) return null;
      if (!dt) dt = h;
      if (Math.abs(h - dt) > 0.15 * dt) return null;
      dt += (h - dt) / i;
    }
    rows.push([t[rate[axis]]!, t[stick[axis]]!]);
  }
  if (rows.length < 64 || dt * rows.length < 3) return null;
  const n = rows.length - 2;
  const means = [0, 0, 0, 0],
    gram = means.map(() => means.map(() => 0));
  for (let i = 2; i < rows.length; i++) {
    const v = [rows[i - 1][0], rows[i - 2][0], rows[i - 1][1], rows[i][0]];
    for (let j = 0; j < 4; j++) {
      means[j] += v[j] / n;
      for (let k = 0; k < 4; k++) gram[j][k] += (v[j] * v[k]) / n;
    }
  }
  gram.forEach((row, j) => row.forEach((_, k) => (row[k] -= means[j] * means[k])));
  if (gram[3][3] < 0.0025) return null;
  const dim = gram[2][2] > 0.000025 ? 3 : 2;
  const m = gram.slice(0, dim).map((row) => [...row.slice(0, dim), row[3]]);
  for (let j = 0; j < dim; j++) {
    const pivot = m[j][j];
    if (pivot < 1e-8 * gram[j][j] || pivot <= 0) return null;
    m[j] = m[j].map((v) => v / pivot);
    for (let k = 0; k < dim; k++) if (j !== k) m[k] = m[k].map((v, l) => v - m[k][j] * m[j][l]);
  }
  const coef = m.map((row) => row[dim]),
    [a, b] = coef;
  const fit = coef.reduce((v, c, j) => v + c * gram[j][3], 0) / gram[3][3];
  if (!finite(fit) || fit < 0.85 || fit > 1.00001) return null;
  const out = { fit: Math.min(1, fit), a, b, gain: coef[2] ?? null, dt, n };
  if (a * a + 4 * b >= 0) return { ...out, hz: null, damping: null };
  const sigma = Math.log(Math.sqrt(-b)) / dt,
    omega = Math.acos(a / (2 * Math.sqrt(-b))) / dt;
  const wn = Math.hypot(sigma, omega);
  if (omega * n * dt < 4 * Math.PI || omega * dt > Math.PI / 2) return { ...out, hz: null, damping: null };
  return { ...out, hz: wn / (2 * Math.PI), damping: -sigma / wn };
}

// Each observation is one independent flight summary. Student critical
// values for two-sided 95% intervals, conservatively grouped above 30 df.
export function history(values: number[], current: number | null) {
  const xs = values.filter(finite),
    n = xs.length;
  if (n < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const critical = [
    0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
    2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
  ][Math.min(30, n - 1)];
  const margin = (critical * sd) / Math.sqrt(n);
  const slope = (xs.reduce((v, x, i) => v + (i - (n - 1) / 2) * (x - mean), 0) * 12) / (n * (n * n - 1));
  return {
    n,
    mean,
    sd,
    low: mean - margin,
    high: mean + margin,
    slope,
    z: sd > 0 && finite(current) ? (current - mean) / sd : null,
  };
}
