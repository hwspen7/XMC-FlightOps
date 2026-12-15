import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SimulatorStatus } from '@xplane/shared';
import { emptyTelemetry } from '../xplane/telemetry';
import { parseNativeTelemetry } from '../native/native-protocol';
import { AdsbSource, aircraftFromFeed } from './source';
import { LiveSession } from './session';
import { Trajectory } from './trajectory';

const time = 1797099014000;
const raw = {hex:'a12345', t:'B738', flight:'XMC12   ', r:'N01234', lat:0, lon:0, alt_geom:32000,
  alt_baro:31000, gs:450, track:90, baro_rate:600, seen_pos:0.5};
const row = aircraftFromFeed({now:time,ac:[raw]},time)[0];
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

describe('ADS-B ingestion',()=>{
  it('preserves position time, units and height datum',()=>{
    expect(row.at).toBe(time-500);
    expect(row.callsign).toBe('XMC12');
    expect(row.speedMps).toBeCloseTo(231.5);
    expect(row.climbMps).toBeCloseTo(3.048);
    expect(row.mslM).toBeCloseTo(32000*.3048-17.16,0);
  });
  it('excludes stale, non-B738, surface, incomplete and invalid records',()=>{
    const invalid = [{seen_pos:14},{alt_baro:'ground'},{gs:NaN},{alt_geom:null},
      {lat:95},{t:'B38M'},{flight:' '},{track:366},{hex:'~12345'},{baro_rate:null}];
    expect(aircraftFromFeed({now:time,ac:invalid.map(v=>({...raw,...v}))},time)).toEqual([]);
    expect(()=>aircraftFromFeed({now:time,ac:[raw]},time+13000)).toThrow(/expired/);
  });
  it('shares directory requests and honors rate limiting',async()=>{
    const fetcher = vi.fn(async()=>new Response('',{status:429,headers:{'Retry-After':'30'}}));
    vi.stubGlobal('fetch',fetcher);
    const feed = new AdsbSource();
    const first = feed.list();
    expect(feed.list()).toBe(first);
    await expect(first).rejects.toThrow(/quota/);
    await expect(feed.read(row.hex)).rejects.toThrow(/rate limit/);
    await expect(feed.read('../bad')).rejects.toThrow(/Invalid/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('bounded source-time resampling',()=>{
  it('wraps track and longitude along the short arc',()=>{
    const path = new Trajectory();
    path.add({...row,lon:179.995,track:359,at:0});
    expect(path.sample(9000)).toBeNull();
    path.add({...row,lon:-179.995,track:1,at:5000});
    expect(path.sample(11500)).toMatchObject({lon:-180,track:0});
    expect(path.sample(15000)!.mslM).toBeCloseTo(row.mslM+3.048);
    expect(path.sample(17001)).toBeNull();
  });
  it('rejects replayed or implausible positions',()=>{
    const path = new Trajectory();
    path.add(row);
    expect(path.add(row)).toBe(false);
    expect(path.add({...row,at:row.at-1})).toBe(false);
    expect(()=>path.add({...row,at:row.at+5000,lon:20})).toThrow(/Implausible/);
    expect(path.last).toBe(row);
  });
});

function harness() {
  vi.useFakeTimers();vi.setSystemTime(time);
  const source = new AdsbSource();
  vi.spyOn(source,'list').mockResolvedValue([row]);
  const read = vi.spyOn(source,'read').mockImplementation(async()=>({...row,at:Date.now()}));
  const sim:SimulatorStatus = {reachable:true,telemetryFresh:true,transport:'native',outputEnabled:true,
    nativeArmed:false,simPaused:false,livePlugin:{stockB738:true,state:'ready',session:0},host:'localhost',port:49051,
    lastHeartbeatAgeMs:10,receivedFields:10,subscribedFields:10,telemetry:{...emptyTelemetry(),aircraftIcao:'B738'}};
  const liveFrame = vi.fn();
  const session = new LiveSession({status:()=>sim,liveFrame},source);
  const owner = {};
  const advance = async (seconds:number)=>{
    for(let i=0;i<seconds;i++){await vi.advanceTimersByTimeAsync(1000);session.tick();}
    await vi.advanceTimersByTimeAsync(0);
  };
  return {owner,session,sim,liveFrame,read,advance};
}

describe('Live Flight ownership and native acknowledgments',()=>{
  it('requires a per-client selection and enabled native B738',async()=>{
    const {session,owner,sim,liveFrame}=harness();
    await session.directory(owner);
    expect(session.start({},row.hex)).toMatch(/select/);
    expect(session.start(owner,'bbbbbb')).toMatch(/select/);
    sim.outputEnabled=false;expect(session.start(owner,row.hex)).toMatch(/output/);
    sim.outputEnabled=true;sim.telemetry.aircraftIcao='B789';expect(session.start(owner,row.hex)).toMatch(/B738/);
    sim.telemetry.aircraftIcao='B738';sim.nativeArmed=true;expect(session.start(owner,row.hex)).toMatch(/Disarm/);
    sim.nativeArmed=false;
    sim.livePlugin!.stockB738=false;
    expect(session.start(owner,row.hex)).toMatch(/Laminar Research/);
    sim.livePlugin=null;expect(session.start(owner,row.hex)).toMatch(/plugin/);
    expect(liveFrame).not.toHaveBeenCalled();
  });
  it('interrupts and releases twice when the native encoder rejects the first flight packet',async()=>{
    const {session,owner,advance,liveFrame}=harness();
    await session.directory(owner);
    expect(session.start(owner,row.hex)).toBe('');
    liveFrame.mockImplementationOnce(()=>{throw Error('Invalid simulator reverse request');});
    const run=(session as unknown as {run:{sent:Map<number,unknown>}}).run;
    const log=vi.spyOn(console,'error').mockImplementation(()=>{});
    try{await advance(9);}finally{log.mockRestore();}
    expect(run.sent.size).toBe(0);
    expect(session.active).toBe(false);
    expect(session.status(owner).message).toMatch(/Live Flight runtime error: Invalid simulator reverse request/);
    expect(liveFrame.mock.calls.slice(1)).toEqual([[time+9000,time+9000,null],[time+9000,time+9000,null]]);
    await advance(1);
    expect(liveFrame).toHaveBeenCalledTimes(3);
  });
  it('buffers two positions, waits for player confirmation and stops on loss',async()=>{
    const {session,owner,sim,liveFrame,advance}=harness();
    await session.directory(owner);
    expect(session.start(owner,row.hex)).toBe('');
    expect(session.start({},row.hex)).toMatch(/progress/);
    expect(session.isOwner({})).toBe(false);
    await advance(8);expect(liveFrame).not.toHaveBeenCalled();
    await advance(1);expect(session.status(owner).phase).toBe('positioning');
    sim.livePlugin={stockB738:true,state:'tracking',session:time+9000};
    await advance(1);expect(session.status(owner).phase).toBe('tracking');
    sim.telemetryFresh=false;
    await advance(1);expect(session.active).toBe(false);
    expect(liveFrame).toHaveBeenLastCalledWith(time+9000,time+11000,null);
  });
  it('never moves an aircraft on callsign change',async()=>{
    const {session,owner,read,advance,liveFrame}=harness();
    await session.directory(owner);
    read.mockResolvedValue({...row,callsign:'XMC13'});
    session.start(owner,row.hex);await advance(1);
    expect(session.status(owner).message).toMatch(/identity/);
    expect(liveFrame).not.toHaveBeenCalled();
  });
  it('cannot revive a stopped run with an outstanding response',async()=>{
    const {session,owner,advance,liveFrame}=harness();
    await session.directory(owner);
    session.start(owner,row.hex);session.stop('Disconnected');
    await advance(20);
    expect(session.status(owner)).toMatchObject({phase:'stopped',source:null});
    expect(liveFrame).not.toHaveBeenCalled();
  });
  it('rejects malformed, repeated and spoofed acknowledgments',()=>{
    const parse = (x:string)=>parseNativeTelemetry(Buffer.from('XMT1|secret|armed=0|live='+x),'secret');
    expect(parse('tracking:123')?.livePlugin).toEqual({state:'tracking',session:123,stockB738:false});
    expect(parse('ready:0:1')?.livePlugin?.stockB738).toBe(true);
    expect(parse('ready:0:2')).toBeNull();
    expect(parse('ready:0:2:1:0')).toBeNull();
    for(const bad of ['ready:0:2:1','ready:0:2:1:9','ready:0:1:1:0','ready:0:0:0:1'])expect(parse(bad)).toBeNull();
    expect(parse('tracking:123|live=ready:0')).toBeNull();
    expect(parse('moving:1')).toBeNull();
    expect(parse('tracking:NaN')).toBeNull();
    expect(parseNativeTelemetry(Buffer.from('XMT1|wrong|armed=0|live=tracking:123'),'secret')).toBeNull();
  });
});
