import { finite, displacement, intervalSeconds, isDriven, type FlightPackage } from './flightPackage';
import type { FlightTelemetry as T } from '@xplane/shared';
type Eval = (x: number, y: number) => number;
export type LabConfig = {
  x: string;
  y: string;
  formula: string;
  unit: string;
  filter: 'none' | 'low' | 'high';
  cutoff: number;
};
export const labDefaults: LabConfig = {
  x: 'indicatedAirspeedKnots',
  y: 'verticalSpeedFpm',
  formula: 'y',
  unit: 'ft/min',
  filter: 'none',
  cutoff: 1,
};

// Bounded arithmetic grammar. Expressions cannot access objects or globals.
export function expression(source: string) {
  const bad = () => Error('Use x, y, numbers, parentheses, + − * /, abs() or sqrt().');
  if (source.length > 120) throw bad();
  const tokens =
    source
      .trim()
      .replaceAll('−', '-')
      .match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z]+|[^\s]/gi) ?? [];
  let i = 0;
  function factor(): Eval {
    const v = tokens[i++];
    if (v === 'x') return (x) => x;
    if (v === 'y') return (_, y) => y;
    if (v === '-' || v === '+') {
      const f = factor();
      return (x, y) => (v === '-' ? -f(x, y) : f(x, y));
    }
    if (v === '(' || v === 'abs' || v === 'sqrt') {
      if (v !== '(' && tokens[i++] !== '(') throw bad();
      const f = sum();
      if (tokens[i++] !== ')') throw bad();
      return (x, y) => (v === 'abs' ? Math.abs(f(x, y)) : v === 'sqrt' ? Math.sqrt(f(x, y)) : f(x, y));
    }
    const c = Number(v);
    if (!finite(c)) throw bad();
    return () => c;
  }
  function product(): Eval {
    let a = factor();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++],
        left = a,
        right = factor();
      a = (x, y) => (op === '*' ? left(x, y) * right(x, y) : left(x, y) / right(x, y));
    }
    return a;
  }
  function sum(): Eval {
    let a = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++],
        left = a,
        right = product();
      a = (x, y) => (op === '+' ? left(x, y) + right(x, y) : left(x, y) - right(x, y));
    }
    return a;
  }
  const f = sum();
  if (i !== tokens.length) throw bad();
  return f;
}

// One-sided Hann-windowed amplitude spectrum. Remove DC before windowing.
export function amplitude(values: number[], hz: number) {
  const n = values.length;
  if (n < 32 || n > 65536 || (n & (n - 1)) !== 0 || !finite(hz) || hz <= 0 || !values.every(finite))
    throw Error('FFT requires regular finite samples in a power-of-two window.');
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const re = new Float64Array(n),
    im = new Float64Array(n);
  let weight = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    weight += w;
    re[i] = w * (values[i] - mean);
  }
  for (let i = 1, j = 0; i < n; i++) {
    let k = n >> 1;
    for (; j & k; k >>= 1) j ^= k;
    j ^= k;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= n; len *= 2) {
    for (let i = 0; i < n; i += len)
      for (let j = 0; j < len / 2; j++) {
        const a = i + j,
          b = a + len / 2,
          theta = (-2 * Math.PI * j) / len;
        const u = Math.cos(theta) * re[b] - Math.sin(theta) * im[b],
          v = Math.cos(theta) * im[b] + Math.sin(theta) * re[b];
        re[b] = re[a] - u;
        im[b] = im[a] - v;
        re[a] += u;
        im[a] += v;
      }
  }
  return Array.from({ length: n / 2 }, (_, i) => ({
    hz: ((i + 1) * hz) / n,
    value: (Math.hypot(re[i + 1], im[i + 1]) * (i + 1 === n / 2 ? 1 : 2)) / weight,
  }));
}

export function analyzeSignals(archive: FlightPackage, config: LabConfig) {
  const s = archive.samples;
  if (s.some(isDriven)) throw Error('External path override. Select a recording with simulator dynamics.');
  const apply = expression(config.formula);
  const raw = (t: T, k: string) => (Object.hasOwn(t, k) ? t[k as keyof T] : null);
  const samples: { index: number; seconds: number; x: number; y: number; value: number; gap: boolean }[] = [];
  let meanX = 0,
    mean = 0,
    xx = 0,
    yy = 0,
    xy = 0,
    sumSq = 0,
    low = 0;
  let longest = 0,
    start = 0,
    offset = 0,
    last = -2,
    clock = 0,
    segments = 0;
  for (let index = 0; index < s.length; index++) {
    const p = s[index],
      dt = index ? intervalSeconds(s[index - 1], p) : null;
    if (index) clock += dt ?? Math.max(0, (p.at - s[index - 1].at) / 1000);
    const x = raw(p.telemetry, config.x),
      y = raw(p.telemetry, config.y);
    if (!finite(x) || !finite(y)) continue;
    const result = apply(x, y);
    if (!finite(result) || Math.abs(result) > 1e100 || Math.abs(x) > 1e100) continue;
    const step = dt && displacement(s[index - 1].telemetry, p.telemetry);
    const gap = !dt || index !== last + 1 || !!(step && Math.hypot(...step) > 100 + 450 * dt);
    if (gap) {
      offset = samples.length;
      low = result;
      segments++;
    } else if (config.filter !== 'none') {
      if (!finite(config.cutoff) || config.cutoff <= 0 || config.cutoff >= 0.5 / dt)
        throw Error('Cutoff must be positive and below half the slowest sampling rate.');
      low += (1 - Math.exp(-2 * Math.PI * config.cutoff * dt)) * (result - low);
    }
    last = index;
    const value = config.filter === 'low' ? low : config.filter === 'high' ? result - low : result;
    samples.push({ index, seconds: clock, x, y, value, gap });
    const n = samples.length,
      dx = x - meanX,
      dy = value - mean;
    meanX += dx / n;
    mean += dy / n;
    xx += dx * (x - meanX);
    yy += dy * (value - mean);
    xy += dx * (value - mean);
    sumSq += value * value;
    if (n - offset > longest) {
      start = offset;
      longest = n - offset;
    }
  }
  const count = samples.length;
  if (count < 2) throw Error('Fewer than two valid pairs. Check channel coverage and formula domain.');
  const slope = xx > 0 ? xy / xx : null,
    correlation = xx > 0 && yy > 0 ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx) / Math.sqrt(yy))) : null;
  const n = Math.min(65536, 2 ** Math.floor(Math.log2(longest)));
  const window = samples.slice(start, start + n);
  const dt = n > 1 ? (window[n - 1].seconds - window[0].seconds) / (n - 1) : 0;
  const regular =
    n >= 32 &&
    dt > 0 &&
    window.every((p, i) => !i || Math.abs(p.seconds - window[i - 1].seconds - dt) <= dt * 0.05);
  const spectrum = regular
    ? amplitude(
        window.map((p) => p.value),
        1 / dt,
      )
    : [];
  const peak = spectrum.reduce<(typeof spectrum)[number] | null>(
    (a, b) => (b.value > Math.max(a?.value ?? 0, 1e-12) ? b : a),
    null,
  );
  return {
    config,
    aircraft: archive.aircraft,
    started: s[0].at,
    integrity: archive.integrity,
    complete: archive.complete,
    segment: !!archive.segment,
    count,
    total: s.length,
    segments,
    mean,
    rms: Math.sqrt(sumSq / count),
    sd: Math.sqrt(Math.max(0, yy) / (count - 1)),
    slope,
    intercept: slope == null ? null : mean - slope * meanX,
    correlation,
    r2: correlation == null ? null : correlation * correlation,
    fft: regular ? { hz: 1 / dt, n, start: window[0].index, resolution: 1 / (dt * n), peak } : null,
    spectrum,
    samples,
  };
}
export type LabResult = ReturnType<typeof analyzeSignals>;
