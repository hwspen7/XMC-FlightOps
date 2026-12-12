import type { LivePoint } from '@xplane/shared';
import { FRESH_MS } from './source';

export const DELAY_MS = 9000;
const rad = Math.PI / 180;
const radius = 6371008.8;
const wrap = (x:number) => ((x % 360) + 360) % 360;
const shortest = (angle:number) => wrap(angle + 180) - 180;

export function separationM(a: LivePoint, b: LivePoint) {
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 2*radius*Math.asin(Math.min(1,Math.sqrt(h)));
}

export class Trajectory {
  private points: LivePoint[] = [];
  get last() { return this.points.at(-1); }

  add(point: LivePoint) {
    const previous = this.last;
    if (previous) {
      const dt = (point.at-previous.at)/1000;
      if (dt <= 0) return false;
      if (separationM(previous,point) > 420*dt+180 || Math.abs(point.mslM-previous.mslM) > 65*dt+60) {
        throw new Error('Implausible change in ADS-B position or altitude.');
      }
    }
    this.points.push(point);
    this.points = this.points.slice(-12);
    return true;
  }

  sample(now: number): LivePoint | null {
    const at = now - DELAY_MS, last = this.last;
    if (!last || this.points.length < 2 || now-last.at > FRESH_MS || at < this.points[0].at) return null;
    if (at > last.at) {
      // Dead reckoning is capped at FRESH_MS - DELAY_MS. No indefinite coasting.
      const dt = (at-last.at)/1000, d = dt*last.speedMps/radius, p = last.lat*rad, t = last.track*rad;
      const lat = Math.asin(Math.sin(p)*Math.cos(d)+Math.cos(p)*Math.sin(d)*Math.cos(t));
      const dl = Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(p), Math.cos(d)-Math.sin(p)*Math.sin(lat));
      return { ...last, at, lat: lat/rad, lon: shortest(last.lon+dl/rad), mslM: last.mslM+last.climbMps*dt };
    }
    const i = this.points.findIndex(p => p.at >= at);
    if (i === 0) return this.points[0];
    const a = this.points[i-1], b = this.points[i], f = (at-a.at)/(b.at-a.at);
    const mix = (x:number,y:number) => x + f*(y-x);
    return { at, lat: mix(a.lat,b.lat), lon: shortest(a.lon+f*shortest(b.lon-a.lon)),
      track: wrap(a.track+f*shortest(b.track-a.track)), mslM: mix(a.mslM,b.mslM),
      speedMps: mix(a.speedMps,b.speedMps), climbMps: mix(a.climbMps,b.climbMps) };
  }
}
