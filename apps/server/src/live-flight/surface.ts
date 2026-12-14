import { createReadStream } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type {
  FlightLeg,
  FlightTelemetry,
  LivePoint,
  RouteRunway,
  SurfaceLeg,
  SurfacePoint,
  PilotInputs,
} from '@xplane/shared';
import { delta, offset, station, initialInputs } from './route';
import { shortest } from './trajectory';
import { nearbyRunways } from './review';
import { groundHeadingError,groundSlew,newTaxiMotion,taxiMotion } from './ground-motion';
import { gearContact } from './gear-evidence';

type Location = { file: string; start: number; size: number };
// Keep byte offsets only. Parsing every taxiway in Global Airports would
// consume the memory needed by the live sampling loop.
async function indexAirports(file: string) {
  const entries = new Map<string, Location>();
  let pos = 0,
    fragment = Buffer.alloc(0),
    current: Location | undefined;
  function line(text: string, start: number) {
    const h = /^(?:1|16|17)\s+\S+\s+\S+\s+\S+\s+(\S+)/.exec(text);
    if (h) {
      if (current) current.size = start - current.start;
      current = { file, start, size: 0 };
      if (/^1\s/.test(text)) entries.set(h[1].toUpperCase(), current);
    } else if (current) {
      const code = /^1302\s+icao_code\s+(\S+)/.exec(text)?.[1];
      if (code) entries.set(code.toUpperCase(), current);
    }
  }
  for await (const chunk of createReadStream(file, { highWaterMark: 512 * 1024 })) {
    const block = Buffer.concat([fragment, chunk]);
    let start = 0;
    for (;;) {
      const end = block.indexOf(10, start);
      if (end < 0) break;
      if (
        block[start] === 49 &&
        (block[start + 1] === 32 ||
          block[start + 1] === 9 ||
          block[start + 1] === 51 ||
          block[start + 1] === 54 ||
          block[start + 1] === 55)
      )
        line(block.toString('utf8', start, end).trim(), pos + start);
      start = end + 1;
    }
    fragment = block.subarray(start);
    if (fragment.length > 65536) throw Error('Invalid airport data.');
    pos += start;
  }
  if (current) current.size = pos + fragment.length - current.start;
  return entries;
}
const cache = new Map<string, Promise<Map<string, Location>>>();
async function scenery(root: string) {
  const files: string[] = [];
  const custom = join(root, 'Custom Scenery');
  const ini = await readFile(join(custom, 'scenery_packs.ini'), 'utf8').catch(() => '');
  const global = join(root, 'Global Scenery', 'Global Airports', 'Earth nav data', 'apt.dat');
  for (const line of ini.split(/\r?\n/)) {
    const m = /^SCENERY_PACK\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    if (m[1] === '*GLOBAL_AIRPORTS*') {
      files.push(global);
      continue;
    }
    files.push(resolve(root, m[1], 'Earth nav data', 'apt.dat'));
  }
  const sources: string[] = [];
  for (const file of new Set([
    ...files,
    global,
    join(custom, 'Global Airports', 'Earth nav data', 'apt.dat'),
  ])) {
    if ((await stat(file).catch(() => null))?.isFile()) sources.push(file);
  }
  return sources;
}
async function airport(code: string, files: string[]) {
  for (const file of files) {
    let data = cache.get(file);
    if (!data) {
      data = indexAirports(file);
      cache.set(file, data);
    }
    const entry = (await data).get(code);
    if (!entry) continue;
    if (entry.size <= 0 || entry.size > 24 * 1024 * 1024) throw Error('Invalid airport record.');
    const fd = await open(entry.file, 'r');
    try {
      const buffer = Buffer.alloc(entry.size);
      let i = 0;
      while (i < entry.size) {
        const { bytesRead } = await fd.read(buffer, i, entry.size - i, entry.start + i);
        if (!bytesRead) throw Error('Airport data changed. Restart the server.');
        i += bytesRead;
      }
      return buffer.toString('utf8');
    } finally {
      await fd.close();
    }
  }
  throw Error('Missing scenery for ' + code + '.');
}
const roots = new Map<string, Promise<string[]>>();
// Read runway endpoints from the installed, scenery-priority airport data.
export function parseLocalRunway(text:string,icao:string,id:string):RouteRunway {
 const rows=text.split(/\r?\n/).map(l=>l.trim().split(/\s+/));
 const h=rows.find(r=>r[0]==='1'),elevation=Number(h?.[1])*.3048;
 if(!Number.isFinite(elevation))throw Error('Local airport elevation unavailable: '+icao);
 const matches=rows.filter(r=>r[0]==='100'&&(r[8]===id||r[17]===id));
 if(matches.length!==1)throw Error('Local runway missing or ambiguous: '+icao+' '+id);
 const r=matches[0],a=r[8]===id?8:17,b=a===8?17:8;
 const from={lat:Number(r[a+1]),lon:Number(r[a+2])},to={lat:Number(r[b+1]),lon:Number(r[b+2])};
 const width=Number(r[1]),displaced=Number(r[a+3]);
 if(![from.lat,from.lon,to.lat,to.lon,width,displaced].every(Number.isFinite)||[from,to].some(p=>Math.abs(p.lat)>70||Math.abs(p.lon)>180)||width<29||displaced<0)throw Error('Invalid local runway geometry');
 const d=delta(from,to);
 if(!Number.isFinite(d.distance)||d.distance-displaced<1800)throw Error('Local runway too short');
 const runway={...from,name:icao+' '+id,course:d.course,elevation,length:d.distance-displaced,width};
 return {...runway,...station(runway,displaced)};
}
export async function localMissionRunways(root:string|undefined,request:unknown){
 if(!root)throw Error('Configure X-Plane installation for independent missions');
 const q=request as {origin?:string;destination?:string;departureRunway?:string;arrivalRunway?:string;alternate?:string;alternateRunway?:string};
 if(!q||![q.origin,q.destination].every(x=>typeof x==='string'&&/^[A-Z0-9]{4}$/.test(x))||![q.departureRunway,q.arrivalRunway].every(x=>typeof x==='string'&&/^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/.test(x)))throw Error('Invalid mission airport/runway');
 if(!roots.has(root))roots.set(root,scenery(root));
 const files=await roots.get(root)!;
 const pairs=[[q.origin!,q.departureRunway!],[q.destination!,q.arrivalRunway!]];
 if(q.alternate||q.alternateRunway){if(!q.alternate||!q.alternateRunway||!/^[A-Z0-9]{4}$/.test(q.alternate)||!/^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/.test(q.alternateRunway))throw Error('Invalid alternate');pairs.push([q.alternate,q.alternateRunway]);}
 const values=await Promise.all(pairs.map(async ([code,id])=>parseLocalRunway(await airport(code,files),code,id)));
 const map=new Map(values.map(r=>[r.name,r]));
 return (code:string,id:string)=>{const r=map.get(code+' '+id);if(!r)throw Error('Unresolved local mission runway');return r;};
}
export async function addSurface(info: FlightLeg, points: LivePoint[]) {
  if (!info.plan) return;
  const root = process.env.XMC_SIM_ROOT;
  const options: NonNullable<FlightLeg['surfaceOptions']> = {};
  info.surfaceOptions = options;
  if (!root) {
    info.surfaceError = 'Set the simulator folder with the installer to load taxi routes.';
    options.departureError = options.arrivalError = info.surfaceError;
    return;
  }
  const message = (e: unknown) => e instanceof Error && !('code' in e) ? e.message : 'Unable to read local airport scenery.';
  try {
    if (!roots.has(root)) roots.set(root, scenery(root));
    const files = await roots.get(root)!;
    const { departure, arrival } = info.plan;
    try {
      options.outbound = groundPlan(await airport(departure.name.split(' ')[0], files), departure, true, points[0]);
    } catch (e) { options.departureError = message(e); }
    try {
      const text = await airport(arrival.name.split(' ')[0], files);
      options.inbound = groundPlan(text, arrival, false, points[points.length - 1]);
      options.alternatives = [];
      let last = options.inbound;
      for (let i = 0; i < 12; i++) {
        const start = offset(arrival, last.nodes[0], arrival.course).along + 50;
        if (start > arrival.length - 80) break;
        try { last = groundPlan(text, arrival, false, points[points.length - 1], start); }
        catch { break; }
        options.alternatives.push(last);
      }
    } catch (e) { options.arrivalError = message(e); }
    if (options.outbound && options.inbound) info.surface = { outbound: options.outbound, inbound: options.inbound, alternatives: options.alternatives };
    info.surfaceError = [options.departureError, options.arrivalError].filter(Boolean).join(' · ') || undefined;
  } catch (e) {
    info.surfaceError = options.departureError = options.arrivalError = message(e);
  }
  await addRunwaySceneryCoverage(info,points);
}

/** Active runway-only missions do not resolve stands or taxi graphs. */
export async function addRunwaySceneryCoverage(info:FlightLeg,points:LivePoint[]) {
  const root=process.env.XMC_SIM_ROOT;
  if(!info.plan||!root)return;
  const inventory = routeSceneryTiles(points);
  const signed = (x: number, width: number) => (x < 0 ? '-' : '+') + String(Math.abs(x)).padStart(width, '0');
  const missing: string[] = [];
  const samples = inventory.tiles.slice(0, 512);
  for (const {lat,lon} of samples) {
    const tile = signed(lat,2)+signed(lon,3);
    const folder = signed(Math.floor(lat/10)*10,2)+signed(Math.floor(lon/10)*10,3);
    const file = join(root,'Global Scenery','X-Plane 12 Global Scenery','Earth nav data',folder,tile+'.dsf');
    if (!(await stat(file).catch(() => null))?.isFile()) missing.push(tile);
  }
  info.sceneryCoverage = { checked: samples.length, missing, scope: 'Route centerline default DSF inventory: '+samples.length+'/'+inventory.tiles.length+' tiles checked, '+inventory.invalidPoints+' invalid fixes. '+(samples.length===inventory.tiles.length&&!inventory.invalidPoints?'Inventory complete. ':'Inventory incomplete. ')+'Ocean/custom scenery may be valid without a default file; no terrain or obstacle clearance is established.' };
}

type Gate = SurfacePoint & { heading: number; name: string };
type Edge = { to: string; via: string };
const valid = (p: SurfacePoint) =>
  Number.isFinite(p.lat + p.lon) && Math.abs(p.lat) < 86 && Math.abs(p.lon) <= 180;
// Start the search at each legal runway access. Reverse the directed network
// for outbound searches. Never use the runway itself as a taxi shortcut.
export function groundPlan(
  text: string,
  r: RouteRunway,
  out: boolean,
  record: LivePoint,
  minimumExit = 900,
): SurfaceLeg {
  const nodes = new Map<string, SurfacePoint>(),
    graph = new Map<string, Edge[]>(),
    runways = new Set<string>();
  const gates: Gate[] = [];
  let gateAdded = false;
  for (const row of text.split(/\r?\n/)) {
    const f = row.trim().split(/\s+/);
    const p = { lat: Number(f[1]), lon: Number(f[2]) };
    if (f[0] === '1201' && valid(p) && f[4]) nodes.set(f[4], p);
    if (f[0] === '1300') {
      gateAdded =
        valid(p) && f[4] === 'gate' && /(?:^|\|)(all|jets)(?:$|\|)/.test(f[5]) && Number.isFinite(+f[3]);
      if (gateAdded)
        gates.push({
          ...p,
          heading: ((+f[3] % 360) + 360) % 360,
          name: f.slice(6).join(' ').slice(0, 60) || 'Gate',
        });
    }
    if (f[0] === '1301' && gateAdded) {
      if (/^[AB]$/i.test(f[1])) gates.pop();
      gateAdded = false;
    }
    if (f[0] !== '1202') continue;
    if (f[4] === 'runway') {
      runways.add(f[1]);
      runways.add(f[2]);
      continue;
    }
    if (!/^taxiway(?:_[c-f])?$/i.test(f[4]) || !['twoway', 'oneway'].includes(f[3])) continue;
    const edge = (a: string, b: string) => {
      if (!graph.has(a)) graph.set(a, []);
      graph.get(a)!.push({ to: b, via: f[5] || '' });
    };
    edge(out ? f[2] : f[1], out ? f[1] : f[2]);
    if (f[3] === 'twoway') edge(out ? f[1] : f[2], out ? f[2] : f[1]);
  }
  if (!gates.length || !nodes.size || nodes.size > 30000)
    throw Error('No compatible jet gates or taxi graph at ' + r.name + '.');
  const costs = new Map<string, number>(),
    prev = new Map<string, Edge>(),
    pending = new Set<string>();
  for (const id of runways) {
    const p = nodes.get(id);
    if (!p) continue;
    const d = offset(r, p, r.course);
    if (Math.abs(d.lateral) > Math.min(13, r.width * 0.3)) continue;
    if (out ? d.along < -100 || d.along > 215 : d.along < minimumExit || d.along > r.length - 80) continue;
    pending.add(id);
    costs.set(id, out ? Math.abs(d.along) : Math.abs(d.along - 1850) * 0.6);
  }
  while (pending.size) {
    let id = '',
      best = Infinity;
    for (const key of pending)
      if (costs.get(key)! < best) {
        id = key;
        best = costs.get(key)!;
      }
    pending.delete(id);
    for (const edge of graph.get(id) ?? []) {
      const p = nodes.get(edge.to);
      if (!p || runways.has(edge.to)) continue;
      const distance = delta(nodes.get(id)!, p).distance;
      if (distance > 1500 || best + distance >= (costs.get(edge.to) ?? Infinity)) continue;
      costs.set(edge.to, best + distance);
      prev.set(edge.to, { to: id, via: edge.via });
      pending.add(edge.to);
    }
  }
  let selected: { id: string; gate: Gate; score: number } | undefined;
  for (const gate of gates) {
    const reported = record.ground && record.speedMps < 4 ? delta(gate, record).distance : 0;
    const behind = station({ ...r, ...gate, course: gate.heading }, -48);
    for (const [id, cost] of costs) {
      if (!prev.has(id)) continue;
      const node = nodes.get(id)!;
      if (Math.abs(node.lat - behind.lat) > 0.0015) continue;
      const d = offset(gate, node, gate.heading);
      if (d.along > -23 || d.along < -145 || Math.abs(d.lateral) > Math.min(36, -d.along * 0.6)) continue;
      const next = nodes.get(prev.get(id)!.to)!;
      const angle = Math.abs(shortest((out ? delta(node, next) : delta(next, node)).course - gate.heading));
      if (angle > (out ? 145 : 155)) continue;
      const score = cost * 0.05 + reported + delta(behind, node).distance * 2 + angle * 0.15;
      if (!selected || score < selected.score) selected = { id, gate, score };
    }
  }
  if (!selected) throw Error('No connected gate and usable runway access at ' + r.name + '.');
  const { gate } = selected,
    via: string[] = [],
    path: SurfacePoint[] = [{ lat: gate.lat, lon: gate.lon }];
  let id = selected.id;
  for (;;) {
    const p = nodes.get(id)!;
    if (delta(path.at(-1)!, p).distance > 1) path.push(p);
    const e = prev.get(id);
    if (!e) break;
    if (e.via && via.at(-1) !== e.via) via.push(e.via);
    id = e.to;
  }
  if (path.length < 3 || path.length > 800) throw Error('Unsupported taxi path at ' + r.name + '.');
  if (out) path.push(station(r, Math.min(325, offset(r, path.at(-1)!, r.course).along + 100)));
  else {
    path.reverse();
    via.reverse();
  }
  return { gate: gate.name, heading: gate.heading, nodes: path, via };
}

const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export class SurfaceDriver {
  index = 1;
  done = false;
  private wait = 0;
  private best = Infinity;
  private starting = true;
  private pushing: boolean;
  private stopped = 0;
  private turning = false;
  private turnBest=Infinity;
  private turnSeconds=0;
  private pushBrake=0;
  readonly input: PilotInputs = initialInputs();
  tow = 0;
  moment = 0;
  park = false;
  remaining = 0;
  speed = 0;
  private brakeTime = 0;
  private stoppedAtGoal = false;
  private motion=newTaxiMotion();
  private towCommand=0;
  private momentCommand=0;
  private previousAxes={roll:0,pitch:0};
  private wheelLayout?:string;
  stage = '';
  constructor(
    readonly leg: SurfaceLeg,
    readonly outbound: boolean,
    seed?:PilotInputs,
  ) {
    if(leg.nodes.length<(outbound?3:2)||leg.nodes.some(n=>!Number.isFinite(n.lat)||!Number.isFinite(n.lon)))throw Error('Invalid simulator surface path.');
    this.pushing = outbound;
    if(seed){this.motion=newTaxiMotion(seed);this.previousAxes={roll:seed.roll,pitch:seed.pitch};Object.assign(this.input,seed,{reverse:0});}
  }
  step(t: FlightTelemetry, p: LivePoint, dt: number) {
    if (!p.ground || ![p.speedMps,p.heading,t.yawRateDegreesPerSecond,dt].every(Number.isFinite)||p.speedMps<0||p.speedMps > 13||dt<0||dt>.2) throw Error('Unexpected ground motion.');
    if(t.routeActive===1){
      const w=gearContact(t);
      if(t.onGround!==1||!w?.nose||!w.left||!w.right)throw Error('Verified wheel support lost during simulator surface motion.');
      const key=[w.layout.nose,w.layout.left,w.layout.right].join('/');
      if(this.wheelLayout&&this.wheelLayout!==key)throw Error('Surface wheel identity changed.');
      this.wheelLayout=key;
    }
    if(dt===0&&!this.starting)return this.leg.nodes[this.index];
    const points = this.leg.nodes,
      u = this.input;
    if (
      this.starting &&
      this.outbound &&
      (delta(p, points[0]).distance > 8 ||
        Math.abs(shortest(p.heading! - this.leg.heading)) > 10 ||
        p.speedMps > 0.55)
    )
      throw Error('Verify the starting gate position, heading and speed before pushback.');
    this.starting = false;
    if (![t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].every((x) => x != null && x >= 0.95))
      throw Error('Gear deployment lost on the ground.');
    this.speed = 0;
    let goal = points[this.index],
      d = delta(p, goal);
    this.tow = this.moment = 0;
    Object.assign(u, initialInputs(), { flap: 0, lights: 19,reverse:0 });
    this.previousAxes.roll=groundSlew(this.previousAxes.roll,0,.5,dt);
    this.previousAxes.pitch=groundSlew(this.previousAxes.pitch,0,.5,dt);
    u.roll=this.previousAxes.roll;u.pitch=this.previousAxes.pitch;
    const next = points[this.index + 1];
    const turn = next
      ? Math.abs(shortest(delta(goal, next).course - delta(points[this.index - 1], goal).course))
      : 0;
    // Steering radius depends on geometry even at low taxi speed.
    const lead = clip(17 * Math.tan((Math.min(90, turn) * Math.PI) / 360), 5, 17);
    const projection=offset(points[this.index-1],p,delta(points[this.index-1],goal).course);
    if (!this.pushing && next && (d.distance < lead||projection.along>=delta(points[this.index-1],goal).distance&&Math.abs(projection.lateral)<15)) {
      this.index++;
      this.best = Infinity;
      this.wait = 0;
      goal = points[this.index];
      d = delta(p, goal);
    }
    const last = this.index === points.length - 1;
    this.remaining = d.distance;
    for (let i = this.index + 1; i < points.length; i++)
      this.remaining += delta(points[i - 1], points[i]).distance;
    if (d.distance < this.best - 0.5) {
      this.best = d.distance;
      this.wait = 0;
    } else this.wait += dt;
    if (
      this.wait > 55 ||
      Math.abs(offset(points[this.index - 1], p, delta(points[this.index - 1], goal).course).lateral) > 30
    )
      throw Error('Surface path lost. Check airport scenery and ground controls.');
    if (this.pushing) {
      this.stage = 'Pushback';
      const along = offset(points[0], p, this.leg.heading).along;
      if (along > 6 || p.speedMps > 3.2) throw Error('Unexpected pushback motion.');
      if (d.distance < 4) this.turning = true;
      const heading = this.turning ? delta(goal, points[2]).course : shortest(d.course + 180);
      const err = shortest(heading - p.heading!);
      if(this.turning){
        this.turnSeconds+=dt;
        if(Math.abs(err)<this.turnBest-.5){this.turnBest=Math.abs(err);this.wait=0;}
        if(this.turnSeconds>55)throw Error('Simulator pushback turn timed out.');
      }
      if (!this.turning) {
        const desired = clip((d.distance - 2) * 0.26, 0.4, 1.65);
        this.speed = -desired;
        const signed = p.speedMps<.1?0:p.speedMps * Math.cos((shortest(t.groundTrackTrue! - p.heading!) * Math.PI) / 180);
        this.tow = clip((desired + signed) * 0.45 * (t.grossWeightKg ?? 65000) + 13000, -30000, 60000);
        u.brakes = clip((p.speedMps - desired) * 0.6, 0, 0.5);
      } else u.brakes = p.speedMps > 0.3 ? 0.6 : 0.02;
      this.moment = clip(22000 * err - 70000 * t.yawRateDegreesPerSecond!, -450000, 450000);
      this.pushBrake=groundSlew(this.pushBrake,u.brakes,.6,dt);u.brakes=this.pushBrake;
      const brakesReleased=t.routeActive!==1||((t.routeChecks??0)&4)===0&&t.leftBrakeRatio!=null&&t.rightBrakeRatio!=null&&t.leftBrakeRatio>=0&&t.rightBrakeRatio>=0&&t.leftBrakeRatio<=.05&&t.rightBrakeRatio<=.05&&t.routeReverseReady===1&&t.routeReverseStowed===1&&t.routeReverseDemand===0;
      // Do not drive the simulated tug against a held wheel/parking brake.
      const towDemand=u.brakes>.05||!brakesReleased?0:this.tow;
      const momentDemand=u.brakes>.05||!brakesReleased?0:this.moment;
      this.towCommand=groundSlew(this.towCommand,towDemand,65000,dt);this.momentCommand=groundSlew(this.momentCommand,momentDemand,350000,dt);
      if(!brakesReleased||u.brakes>.05)this.towCommand=this.momentCommand=0;
      this.tow=this.towCommand;this.moment=this.momentCommand;
      if (this.turning && Math.abs(err) < 7 && p.speedMps < 0.5&&Math.abs(this.tow)<100&&Math.abs(this.moment)<35000) {
        this.pushing = false;
        this.index++;
        this.wait = 0;
        this.best = Infinity;
        this.moment = this.momentCommand=0;
        this.tow=this.towCommand=0;this.motion=newTaxiMotion(u);
      }
    } else {
      this.stage = this.outbound ? (last ? 'Line up' : 'Taxi out') : last ? 'Docking' : 'Taxi in';
      const axis = delta(points[this.index - 1], goal).course;
      const approachAxis=last&&d.distance<60?(this.outbound?axis:this.leg.heading):axis;
      const cross=offset(last&&d.distance<60?goal:points[this.index-1],p,approachAxis).lateral;
      const angle=groundHeadingError(approachAxis,p.heading!,cross,p.speedMps,Math.max(12,p.speedMps*3.5));
      let speed = last
        ? clip((d.distance - 1) * 0.22, 0.85, 3.5)
        : clip(6.5 - Math.abs(angle) * 0.08, 1.6, 6.5);
      if (!last) {
        const upcoming = Math.abs(shortest(delta(goal, points[this.index + 1]).course - axis));
        const limit = clip(6.5 - upcoming * 0.045, 2, 6.5);
        speed = Math.min(speed, Math.sqrt(limit * limit + 1.4 * Math.max(0, d.distance - 13)));
      }
      const stop=last&&(d.distance<3||this.stoppedAtGoal);
      // The endpoint taper must account for the current measured speed, not
      // just the target speed. This avoids carrying the earlier cruise target
      // all the way into the gate's stopping region.
      if(last)speed=Math.min(speed,Math.sqrt(1.6*Math.max(0,d.distance-2)));
      // Use the actual native brake feedback before releasing taxi power.
      const nativeStowed=t.routeReverseReady===1&&t.routeReverseStowed===1&&t.routeReverseDemand===0&&t.routeReverseHandle!=null&&t.routeReverseHandle>=-.02&&t.routeReverseHandle<=1.02&&t.routeReverseLeft!=null&&t.routeReverseLeft>=0&&t.routeReverseLeft<=.02&&t.routeReverseRight!=null&&t.routeReverseRight>=0&&t.routeReverseRight<=.02&&t.speedbrakeRatio!=null&&t.speedbrakeRatio>=0&&t.speedbrakeRatio<=.05;
      const powerAllowed=t.routeActive!==1||(nativeStowed&&((t.routeChecks??0)&4)===0&&Number.isFinite(t.leftBrakeRatio)&&Number.isFinite(t.rightBrakeRatio)&&t.leftBrakeRatio!>=0&&t.rightBrakeRatio!>=0&&t.leftBrakeRatio!<=.05&&t.rightBrakeRatio!<=.05);
      const motion=taxiMotion(this.motion,{speed:p.speedMps,target:speed,headingError:angle,yawRate:t.yawRateDegreesPerSecond!,dt,stop,powerAllowed});
      this.speed=stop?0:motion.target;u.yaw=motion.yaw;u.throttle=motion.throttle;u.brakes=motion.brake;
      if (stop) {
        this.stoppedAtGoal = true;
        this.speed = 0;
        u.throttle = 0;
        if(p.speedMps<.35)u.brakes=1;
        if (d.distance > 7) throw Error('Missed surface stop.');
        this.stopped = p.speedMps < 0.35 ? this.stopped + dt : 0;
        if (this.park && p.speedMps >= 0.35) throw Error('Aircraft moved after docking.');
        if (!this.outbound && this.stopped > 0.5) {
          this.park = true;
          const readback=((t.routeChecks??0)&4)!==0&&(t.routeActive!==1||(t.leftBrakeRatio!=null&&t.rightBrakeRatio!=null&&t.leftBrakeRatio>=.95&&t.rightBrakeRatio>=.95&&t.throttleRatio!=null&&t.throttleRatio>=0&&t.throttleRatio<=.025&&nativeStowed&&((t.routeControlMatched??0)&112)===112));
          this.brakeTime = readback ? this.brakeTime + dt : 0;
          this.stage = this.brakeTime >= 0.75 ? 'Parked' : 'Verifying parking brake';
          if (this.stopped > 6 && this.brakeTime < 0.75) throw Error('Parking brake did not remain set.');
          if (this.brakeTime < 0.75) return goal;
        }
        if (this.stopped > 2) {
          if (!this.outbound && Math.abs(shortest(this.leg.heading - p.heading!)) > 28)
            throw Error('Gate alignment outside limits.');
          this.done = true;
        }
      }
    }
    return goal;
  }
}

// Inventory the cells intersected by the piecewise-linear route centerline.
// Default DSF existence is not terrain/obstacle or procedure clearance.
export function routeSceneryTiles(points:readonly {lat:number;lon:number}[]){
 const tiles=new Map<string,{lat:number;lon:number}>();
 const valid=(p:{lat:number;lon:number})=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.lat>=-90&&p.lat<90&&p.lon>=-180&&p.lon<=180;
 const wrap=(x:number)=>((x+180)%360+360)%360-180;
 const add=(lat:number,lon:number)=>{const y=Math.floor(lat),x=Math.floor(wrap(lon));tiles.set(y+','+x,{lat:y,lon:x});};
 const boundaries=(a:number,b:number,steps:Set<number>)=>{if(a===b)return;for(let x=Math.floor(Math.min(a,b))+1;x<Math.max(a,b);x++)steps.add((x-a)/(b-a));};
 let invalidPoints=0;
 for(let i=0;i<points.length;i++){
  const b=points[i];if(!valid(b)){invalidPoints++;continue;}add(b.lat,b.lon);
  if(!i||!valid(points[i-1]))continue;
  const a=points[i-1],dy=b.lat-a.lat,dx=wrap(b.lon-a.lon),x=a.lon+dx;
  const steps=new Set<number>([0,1]);boundaries(a.lat,b.lat,steps);boundaries(a.lon,x,steps);
  const t=[...steps].sort((a,b)=>a-b);
  for(let j=1;j<t.length;j++){const k=(t[j-1]+t[j])*.5;add(a.lat+dy*k,a.lon+dx*k);}
 }
 return {tiles:[...tiles.values()],invalidPoints};
}

// Simulator-only conservative geometric buffer; not an ATC clearance or
// surveyed runway holding-position boundary.
export function runwayExitClearance(runways:readonly RouteRunway[],p:SurfacePoint){
 if(!Array.isArray(runways)||!runways.length||!valid(p))return -Infinity;
 return Math.min(...runways.map(r=>{
  if(!r||!valid(r)||![r.course,r.length,r.width].every(Number.isFinite)||r.length<=0||r.width<=0)return -Infinity;
  const q=offset(r,p,r.course);
  return Math.hypot(Math.max(0,-q.along,q.along-r.length),Math.max(0,Math.abs(q.lateral)-r.width/2))-100;
 }));
}
export function planRunwayExits(text:string,r:RouteRunway):import('@xplane/shared').RunwayExitPlan{
 const rows=text.split(/\r?\n/).map(x=>x.trim().split(/\s+/)),nodes=new Map<string,SurfacePoint>(),graph=new Map<string,Edge[]>(),runwayNodes=new Set<string>();
 const runways:RouteRunway[]=[];
 for(const a of rows){
  if(a[0]==='100'){
   const from={lat:+a[9],lon:+a[10]},to={lat:+a[18],lon:+a[19]},w=+a[1],d=delta(from,to);
   if(!valid(from)||!valid(to)||!Number.isFinite(w)||w<=0||d.distance<100)throw Error('Invalid airport runway footprint');
   runways.push({...from,name:a[8]+' / '+a[17],course:d.course,length:d.distance,width:w,elevation:r.elevation});
  }
  if(a[0]==='1201'){const q={lat:+a[1],lon:+a[2]};if(valid(q)&&a[4])nodes.set(a[4],q);}
  if(a[0]!=='1202')continue;
  if(a[4]==='runway'){runwayNodes.add(a[1]);runwayNodes.add(a[2]);continue;}
  if(!/^taxiway(?:_[c-f])?$/i.test(a[4])||!['oneway','twoway'].includes(a[3]))continue;
  const edge=(x:string,y:string)=>{const e=graph.get(x)??[];e.push({to:y,via:a.slice(5).join(' ')});graph.set(x,e);};
  edge(a[1],a[2]);if(a[3]==='twoway')edge(a[2],a[1]);
 }
 if(!runways.length||!nodes.size||nodes.size>30000)throw Error('Local runway/taxi graph unavailable');
 const exits:SurfaceLeg[]=[];
 for(const id of runwayNodes){
  const start=nodes.get(id);if(!start)continue;
  const d=offset(r,start,r.course);
  if(Math.abs(d.lateral)>Math.min(13,r.width*.3)||d.along<600||d.along>r.length-40)continue;
  const pending=[{id,path:[id],via:[] as string[],cost:0}],seen=new Set<string>();
  while(pending.length&&seen.size<400){
   pending.sort((a,b)=>a.cost-b.cost);const q=pending.shift()!;
   if(seen.has(q.id))continue;seen.add(q.id);
   const point=nodes.get(q.id)!;
   if(q.path.length>=2&&runwayExitClearance(runways,point)>=12){
    const points=q.path.map(x=>nodes.get(x)!);
    exits.push({gate:q.via[0]||'Runway exit',via:q.via,heading:delta(points.at(-2)!,point).course,nodes:points});break;
   }
   for(const e of graph.get(q.id)??[]){
    const next=nodes.get(e.to);if(!next||runwayNodes.has(e.to)||seen.has(e.to))continue;
    const leg=delta(point,next),cost=q.cost+leg.distance;
    if(leg.distance<2||leg.distance>350||cost>650)continue;
    const before=q.path.length===1?r.course:delta(nodes.get(q.path.at(-2)!)!,point).course;
    if(Math.abs(shortest(leg.course-before))>110)continue;
    let crosses=false;
    for(const other of runways){
     const same=Math.abs(shortest(other.course-r.course))<3||Math.abs(shortest(other.course-r.course))>177;
     const on=offset(other,start,other.course);
     if(same&&Math.abs(on.lateral)<other.width/2&&on.along>=-5&&on.along<=other.length+5)continue;
     for(let k=0;k<=Math.ceil(leg.distance/5);k++){
      const z=station({...r,...point,course:leg.course},Math.min(leg.distance,k*5)),o=offset(other,z,other.course);
      if(o.along>=-30&&o.along<=other.length+30&&Math.abs(o.lateral)<=other.width/2+30)crosses=true;
     }
    }
    if(!crosses)pending.push({id:e.to,path:[...q.path,e.to],via:[...q.via,e.via],cost});
   }
  }
 }
 exits.sort((a,b)=>offset(r,a.nodes[0],r.course).along-offset(r,b.nodes[0],r.course).along);
 if(!exits.length)throw Error('No locally verified directed runway exit to a clear taxiway point');
 return {runways,exits:exits.slice(0,32)};
}
export async function addRunwayExit(info:FlightLeg){
 if(!info.plan)return;
 const root=process.env.XMC_SIM_ROOT;
 if(!root){info.runwayExitError='Local airport scenery unavailable';return;}
 try{
  if(!roots.has(root))roots.set(root,scenery(root));
  const r=info.plan.arrival;
  info.runwayExit=planRunwayExits(await airport(r.name.split(' ')[0],await roots.get(root)!),r);
 }catch(e){info.runwayExitError=e instanceof Error?e.message:'Runway exit data unavailable';}
}

export async function preloadRecoveryRunways(info:FlightLeg,root=process.env.XMC_SIM_ROOT):Promise<RouteRunway[]>{
 if(!root||!info.plan)return [];
 if(!roots.has(root))roots.set(root,scenery(root));
 const files=await roots.get(root)!;
 const {departure,arrival}=info.plan;
 const preferred=info.missionAlternate?.runway?.split(' ')[0];
 const close=nearbyRunways(arrival,180).sort((a,b)=>delta(arrival,a).distance-delta(arrival,b).distance);
 const codes=[...new Set([arrival.name.split(' ')[0],preferred,departure.name.split(' ')[0],...close.map(r=>r.name.split(' ')[0])].filter((x):x is string=>typeof x==='string'&&/^[A-Z0-9]{4}$/.test(x)))].slice(0,24);
 const out:RouteRunway[]=[];
 for(const code of codes){
  try{
   const data=await airport(code,files);
   const ids=[...new Set(data.split(/\r?\n/).flatMap(line=>{const r=line.trim().split(/\s+/);return r[0]==='100'?[r[8],r[17]]:[];}))];
   for(const id of ids){
    if(!/^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/.test(id))continue;
    try{out.push(parseLocalRunway(data,code,id));}catch{/* unsupported local geometry */}
   }
  }catch{/* unavailable candidate scenery */}
  if(out.length>=64)break;
 }
 return out.slice(0,64);
}
