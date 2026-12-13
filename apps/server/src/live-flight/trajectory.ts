import { interpolateSystems } from './systems';
import type { LivePoint } from '@xplane/shared';
import { FRESH_MS } from './source';

export const DELAY_MS = 9000;
const rad = Math.PI / 180;
const radius = 6371008.8;
export const wrap = (x: number) => ((x % 360) + 360) % 360;
export const shortest = (angle: number) => wrap(angle + 180) - 180;

export function separationM(a: LivePoint, b: LivePoint) {
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
}

export class Trajectory {
  private points: LivePoint[] = [];
  get last() {
    return this.points.at(-1);
  }

  add(point: LivePoint) {
    const previous = this.last;
    if (previous) {
      const dt = (point.at - previous.at) / 1000;
      if (dt <= 0) return false;
      if (
        separationM(previous, point) > 420 * dt + 180 ||
        Math.abs(point.mslM - previous.mslM) > 65 * dt + 60
      ) {
        throw new Error('Implausible change in ADS-B position or altitude.');
      }
    }
    this.points.push(point);
    this.points = this.points.slice(-12);
    return true;
  }

  sample(now: number): LivePoint | null {
    const at = now - DELAY_MS,
      last = this.last;
    if (!last || this.points.length < 2 || now - last.at > FRESH_MS || at < this.points[0].at) return null;
    if (at > last.at) {
      // Dead reckoning is capped at FRESH_MS - DELAY_MS. No indefinite coasting.
      const dt = (at - last.at) / 1000,
        d = (dt * last.speedMps) / radius,
        p = last.lat * rad,
        t = last.track * rad;
      const lat = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(t));
      const dl = Math.atan2(
        Math.sin(t) * Math.sin(d) * Math.cos(p),
        Math.cos(d) - Math.sin(p) * Math.sin(lat),
      );
      return {
        ...reconstruct(this.points, last.at),
        at,
        lat: lat / rad,
        lon: shortest(last.lon + dl / rad),
        mslM: last.mslM + last.climbMps * dt,
      };
    }
    return reconstruct(this.points, at);
  }
}

// Shape-preserving Hermite interpolation on irregularly spaced fixes. Zero the
// tangent at extrema to avoid overshooting the runway or a level-off.
function tangent(left: number, right: number, h: number, k: number) {
  if (left * right <= 0) return 0;
  return (3 * (h + k)) / ((h + 2 * k) / left + (2 * h + k) / right);
}
export function reconstruct(points: LivePoint[], at: number): LivePoint {
  let lo = 0,
    hi = points.length - 1;
  at = Math.min(points[hi].at, Math.max(points[0].at, at));
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (points[mid].at <= at) lo = mid;
    else hi = mid;
  }
  const a = points[lo],
    b = points[hi],
    prev = points[lo - 1],
    next = points[hi + 1];
  const h = b.at - a.at,
    left = prev ? a.at - prev.at : h,
    right = next ? next.at - b.at : h;
  const f = (at - a.at) / h,
    smooth = f * f * (3 - 2 * f);
  function curve(key: 'lat' | 'lon' | 'mslM' | 'track' | 'speedMps' | 'climbMps') {
    const diff = (x: number) => (key === 'lon' || key === 'track' ? shortest(x) : x);
    const d = diff(b[key] - a[key]) / h;
    const m = prev ? tangent(diff(a[key] - prev[key]) / left, d, left, h) : d;
    const n = next ? tangent(d, diff(next[key] - b[key]) / right, h, right) : d;
    return a[key] + h * (smooth * d + f * (1 - f) * ((1 - f) * m - f * n));
  }
  const pose = (p: LivePoint, l: LivePoint, r: LivePoint) => {
    const omega = (shortest(r.track - l.track) * rad * 1000) / (r.at - l.at);
    const level = p.ground || p.speedMps < 25;
    const bank = Math.atan((omega * p.speedMps) / 9.80665) / rad;
    const path = Math.atan2(p.climbMps, p.speedMps) / rad;
    return {
      heading: p.heading ?? p.track,
      roll: level && !p.recorded ? 0 : (p.roll ?? Math.max(-35, Math.min(35, bank))),
      pitch: level && !p.recorded ? 0 : (p.pitch ?? Math.max(-12, Math.min(20, path + 2))),
    };
  };
  const x = pose(a, prev ?? a, b),
    y = pose(b, a, next ?? b);
  const track = wrap(curve('track'));
  const surface = (p: LivePoint) => (p.ground ? 1 : 0);
  const crabA = shortest(x.heading - a.track),
    crabB = shortest(y.heading - b.track);
  return {
    at,
    ...(a.recorded && b.recorded ? {recorded:f<.5?a.recorded:b.recorded}:{}),
    ...(a.systems && b.systems ? { systems: interpolateSystems(a.systems, b.systems, f) } : {}),
    terrain: surface(a) + smooth * (surface(b) - surface(a)),
    lat: curve('lat'),
    lon: shortest(curve('lon')),
    track,
    mslM: curve('mslM'),
    speedMps: curve('speedMps'),
    climbMps: curve('climbMps'),
    ground: !!(f < 0.5 ? a.ground : b.ground),
    heading: wrap(track + crabA + smooth * shortest(crabB - crabA)),
    roll: x.roll + smooth * (y.roll - x.roll),
    pitch: x.pitch + smooth * (y.pitch - x.pitch),
  };
}

// A complete archive lets us use observations on both sides of a fix.
// Suppress short altitude quantisation steps and implausible attitude rates
// without changing source time, ground transitions or horizontal coordinates.
export function smoothHistory(input: LivePoint[]) {
  const points = input.map((p) => ({ ...p }));
  for (let i = 1; i < points.length - 1; i++) {
    const a = input[i - 1],
      p = input[i],
      b = input[i + 1];
    if (p.ground || a.ground || b.ground || b.at - a.at > 30000) continue;
    const left = (p.at - a.at) / 1000,
      right = (b.at - p.at) / 1000;
    const from = a.mslM + (left * (a.climbMps + p.climbMps)) / 2;
    const to = b.mslM - (right * (b.climbMps + p.climbMps)) / 2;
    const estimate = (right * from + left * to) / (left + right);
    points[i].mslM = Math.min(15500, Math.max(-500, p.mslM + 0.6 * (estimate - p.mslM)));
  }
  const poses = points.map((p) => reconstruct(points, p.at));
  points.forEach((p, i) => {
    p.roll = poses[i].roll;
    p.pitch = poses[i].pitch;
  });
  function limit(p: LivePoint, neighbor: LivePoint) {
    const dt = Math.abs(p.at - neighbor.at) / 1000;
    const bound = (x: number, center: number, rate: number) =>
      Math.max(center - rate * dt, Math.min(center + rate * dt, x));
    if (p.ground) return;
    // The Hermite derivative can peak at 1.5 times the secant slope.
    p.roll = bound(p.roll!, neighbor.roll!, 5);
    p.pitch = bound(p.pitch!, neighbor.pitch!, 2);
    if (!neighbor.ground) {
      const rate = Math.max(16, Math.abs(p.climbMps), Math.abs(neighbor.climbMps));
      p.mslM = bound(p.mslM, neighbor.mslM, rate + 2);
    }
  }
  for (let i = 1; i < points.length; i++) limit(points[i], points[i - 1]);
  for (let i = points.length - 2; i >= 0; i--) limit(points[i], points[i + 1]);
  return points;
}
