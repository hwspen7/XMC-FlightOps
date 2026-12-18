import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HistoricalWeather, SimulatorStatus } from '@xplane/shared';
import { emptyTelemetry } from '../xplane/telemetry';
import { encodeRoute, parseNativeTelemetry } from '../native/native-protocol';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {RouteCommand} from '@xplane/shared';
import { loadHistory, parseTrace } from './history';
import { LiveSession } from './session';
import { reconstruct, smoothHistory } from './trajectory';
import { fetchWeather, weatherAt, windHeading } from './weather';

const timestamp = Date.parse('2025-02-01T00:00Z') / 1000;
const fix = (dt: number, lon: number, id = 'ABC123', alt: number | string = 8000) => [
  dt,
  0,
  lon,
  alt,
  240,
  90,
  0,
  600,
  { flight: id + '  ' },
  'adsb_icao',
  null,
  null,
  null,
  null,
];
const trace = {
  icao: 'A123FE',
  t: 'B738',
  r: 'N123',
  timestamp,
  trace: [fix(0, 0), fix(10, 0.01), fix(20, 0.02)],
};
const file = gzipSync(JSON.stringify(trace)).toString('base64');
const leg = parseTrace(trace)[0];
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Archive selection', () => {
  it('loads gzip and readsb offsets, rejects invalid types and corrupt archives', async () => {
    const [l] = await loadHistory({ file });
    expect(l.info).toMatchObject({
      hex: 'a123fe',
      callsign: 'ABC123',
      count: 3,
      start: timestamp * 1000,
      barometric: true,
    });
    expect(l.points[1].speedMps).toBeCloseTo(123.4667);
    expect(l.points[1].climbMps).toBeCloseTo(3.048);
    expect(() => parseTrace({ ...trace, t: 'B38M' })).toThrow(/B738/);
    await expect(loadHistory({ file: 'e30=' })).rejects.toThrow(/B738/);
    await expect(loadHistory({ file: 'invalid' })).rejects.toThrow(/Invalid/);
  });
  it('pins the archive domain, aircraft identity and requested calendar day', async () => {
    const fetcher = vi.fn(async () => Response.json(trace));
    vi.stubGlobal('fetch', fetcher);
    for (const day of ['2025-02-29', '../../', '2048-02-01']) {
      await expect(loadHistory({ hex: trace.icao, day })).rejects.toThrow(/date/);
    }
    await expect(loadHistory({ hex: '../123', day: '2025-02-01' })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    await loadHistory({ hex: trace.icao, day: '2025-02-01' });
    expect(fetcher).toHaveBeenCalledWith(
      'https://adsb.lol/globe_history/2025/02/01/traces/fe/trace_full_a123fe.json',
      expect.anything(),
    );
    await expect(loadHistory({ hex: 'abcdef', day: '2025-02-01' })).rejects.toThrow(/different/);
    await expect(loadHistory({ hex: trace.icao, day: '2025-02-02' })).rejects.toThrow(/continuous/);
  });
  it('splits changes of callsign, implausible jumps and outages and skips stale and repeated points', () => {
    const stale = fix(4, 0.005);
    stale[6] = 1;
    const legs = parseTrace({
      ...trace,
      trace: [
        fix(0, 0),
        stale,
        fix(10, 0.01),
        fix(10, 0.01),
        fix(11, 0.011, 'OTHER'),
        fix(20, 0.02, 'OTHER'),
        fix(21, 1, 'OTHER'),
        fix(30, 1.01, 'OTHER'),
        fix(160, 1.1, 'OTHER'),
        fix(170, 1.11, 'OTHER'),
      ],
    });
    expect(legs.map((x) => x.info.count)).toEqual([2, 2, 2, 2]);
    expect(legs[1].info.callsign).toBe('OTHER');
  });
  it('handles moving ground reports without barometric height, speed or track', () => {
    const g = [0, 0, 0, 'ground', null, null, 0, null, { flight: 'ABC123' }];
    const l = parseTrace({
      ...trace,
      trace: [g, [5, 0, 0.0005, 'ground', 10, 90, 0, 0], fix(10, 0.002, 'ABC123', 120)],
    })[0];
    expect(l.points[0].track).toBeCloseTo(90);
    expect(l.points[0].speedMps).toBeCloseTo(11.12, 1);
    expect(reconstruct(l.points, l.info.start)).toMatchObject({ pitch: 0, roll: 0, terrain: 1 });
    expect(reconstruct(l.points, l.info.start + 7500).terrain).toBeCloseTo(0.5);
  });
});

describe('Motion and route weather', () => {
  it('preserves endpoints and bounds uneven intervals without overshooting a turn', () => {
    const points = leg.points.map((p, i) => ({
      ...p,
      roll: undefined,
      at: [0, 2000, 8200][i],
      track: [355, 0, 10][i],
      mslM: [800, 920, 910][i],
    }));
    for (let at = 0; at <= 8200; at += 10) {
      const p = reconstruct(points, at);
      expect(p.mslM).toBeLessThanOrEqual(920.000001);
      expect(p.mslM).toBeGreaterThanOrEqual(800);
      expect(p.track < 11 || p.track >= 355).toBe(true);
      expect(p.roll).toBeGreaterThan(0);
      expect(p.roll).toBeLessThanOrEqual(35);
    }
    expect(reconstruct(points, 2000)).toMatchObject({ track: 0, mslM: 920 });
    expect(
      reconstruct(
        points.map((p) => ({ ...p, roll: -5, heading: 6 })),
        2000,
      ),
    ).toMatchObject({ roll: -5, heading: 6 });
  });
  it('corrects gaps in geometric altitude and limits bank and pitch changes', () => {
    const raw = [fix(0, 0), fix(5, 0.005), fix(10, 0.01)];
    raw[0][10] = raw[2][10] = 6900;
    const { points } = parseTrace({ ...trace, trace: raw })[0];
    expect(Math.abs(points[1].mslM - points[0].mslM)).toBeLessThan(2);
    const smoothed = smoothHistory(
      points.map((p, i) => ({ ...p, at: 1000 * i, roll: i === 1 ? 60 : 0, pitch: i === 1 ? 15 : 0 })),
    );
    expect(smoothed[1].roll).toBeLessThanOrEqual(5);
    expect(smoothed[1].pitch).toBeLessThanOrEqual(2);
    expect(smoothed.map((x) => x.lon)).toEqual(points.map((x) => x.lon));
  });
  it('interpolates wind across north and corrects for crosswind at altitude', () => {
    const wx = (at: number, direction: number): HistoricalWeather => ({
      at,
      qnh: 1000,
      seaC: 12,
      cloud: 0,
      rain: 0,
      winds: [0, 0, 0, 20].map((speed) => ({ speed, direction })),
    });
    expect(weatherAt([wx(0, 350), wx(10, 10)], 5).winds[0].direction).toBeCloseTo(0);
    expect(windHeading(0, 200, 11000, wx(0, 90))).toBeCloseTo(5.71, 1);
    expect(windHeading(0, 200, 0, wx(0, 90))).toBeCloseTo(0);
  });
  it('uses UTC hourly samples and refuses missing weather', async () => {
    const hourly: Record<string, (number | null)[]> = {
      time: [timestamp, timestamp + 3600],
      pressure_msl: [1001, 1002],
      temperature_2m: [10, 10],
      precipitation: [2, 2],
      cloud_cover: [20, 20],
    };
    for (const level of ['10m', '850hPa', '500hPa', '250hPa']) {
      hourly['wind_speed_' + level] = [5, 10];
      hourly['wind_direction_' + level] = [350, 10];
    }
    const site = { hourly, elevation: 100, hourly_units: { pressure_msl: 'hPa', wind_speed_10m: 'm/s' } };
    vi.stubGlobal('fetch', async () => Response.json([site, site]));
    const wx = await fetchWeather(leg);
    expect(wx[0]).toMatchObject({ rain: 0.2, qnh: 1001, cloud: 0.2, seaC: 10.65 });
    expect(wx[1].winds[0].speed).toBeCloseTo(5 + 20 / 720);
    hourly.pressure_msl[0] = null;
    await expect(fetchWeather(leg)).rejects.toThrow(/incomplete/);
  });
});

describe('Historical replay', () => {
  async function setup() {
    vi.useFakeTimers();
    vi.setSystemTime(1750000000000);
    const sim = {
      transport: 'native',
      simPaused: false,
      nativeArmed: false,
      outputEnabled: true,
      telemetryFresh: true,
      telemetry: { ...emptyTelemetry(), aircraftIcao: 'B738' },
      livePlugin: { stockB738: true, state: 'ready', session: 0, replay: true, weather: true },
    } as SimulatorStatus;
    const liveFrame = vi.fn(),
      session = new LiveSession({ status: () => sim, liveFrame }),
      owner = {};
    const [l] = await session.history(owner, { file });
    const tick = (ms: number) => {
      vi.advanceTimersByTime(ms);
      if (sim.telemetry.routeSimTimeSec != null) {
        sim.telemetry.routeSimTimeSec += ms/1000;
        // Physical test snapshots model the current native capture protocol;
        // acknowledgement timestamps alone are deliberately insufficient.
        sim.telemetry.nativeSampleSequence=(sim.telemetry.nativeSampleSequence??0)+1;
        sim.telemetry.nativeSampleTimeUs=(sim.telemetry.nativeSampleTimeUs??0)+ms*1000;
      }
      session.tick();
    };
    return { session, liveFrame, sim, owner, tick, request: { id: l.id, at: l.start, rate: 1 } };
  }
  it('requires paired selection and native capability before starting', async () => {
    const { session, sim, request, owner, liveFrame } = await setup();
    expect(session.replay({}, request)).toMatch(/historical/);
    expect(session.replay(owner, { ...request, weather: true })).toMatch(/weather/);
    expect(session.replay(owner, { ...request, at: NaN })).toMatch(/Invalid/);
    sim.livePlugin!.replay = false;
    expect(session.replay(owner, request)).toMatch(/plugin/);
    expect(liveFrame).not.toHaveBeenCalled();
    expect(
      parseNativeTelemetry(Buffer.from('XMT1|token|armed=0|live=ready:0:1:0'), 'token')?.livePlugin,
    ).toMatchObject({ replay: true, weather: false });
  });
  async function trackingSession(){
    const { session, owner, sim, liveFrame, tick } = await setup();
    const segment = { ...trace, trace: [...trace.trace, fix(30, 0.03)] };
    const [leg] = await session.history(owner, { file: gzipSync(JSON.stringify(segment)).toString('base64') });
    const request = { id: leg.id, initialize: true };
    expect(session.fly(owner, request)).toMatch(/ground transitions/);
    const departure = { name: 'A', lat: 0, lon: 0, length: 3000, width: 45, course: 90, elevation: 0 };
    leg.plan = {
      departure,
      arrival: { ...departure, name: 'B', lon: 0.3 },
      first: 1,
      last: 2,
      distanceM: 33000,
    };
    Object.assign(sim.telemetry, {
      routeCapability: 2,
      routeHold: 0,
      routeMcpReady: 1,
      routeSceneryStatus: 1,
      routeEnvironmentReady: 1,
      routeTrimReady: 1,
      routeClockReady: 1,
      routeSimRateSet: 1,
      routeGroundRateSet: 1,
      routeSimTimeSec: 0,
      routeChecks: 17,
      autopilotServosOn: 0,
      autothrottleOn: 0,
      onGround: 1,
      latitudeDegrees: 0,
      longitudeDegrees: 0.0005,
      headingDegrees: 90,
      groundSpeedKnots: 0,
      verticalSpeedFpm: 0,
      altitudeFeet: 0,
      aglFeet: 0,
      indicatedAirspeedKnots: 0,
      pitchDegrees: 0,
      rollDegrees: 0,
      pitchRateDegreesPerSecond: 0,
      rollRateDegreesPerSecond: 0,
      yawRateDegreesPerSecond: 0,
      groundTrackTrue: 90,
      flapDeployRatio: 0,
      gearDeploy0Ratio: 1,
      gearDeploy1Ratio: 1,
      gearDeploy2Ratio: 1,
    });
    sim.lastHeartbeatAgeMs = 10;
    expect(session.fly({}, request)).toMatch(/Select/);
    for(const flags of [{ground:true},{departureTaxi:true},{arrivalTaxi:true},{ground:true,departureTaxi:false,arrivalTaxi:false}]) {
      expect(session.fly(owner,{...request,...flags})).toMatch(/Only runway-to-runway/);
      expect(session.active).toBe(false);
      expect(liveFrame).not.toHaveBeenCalled();
    }
    expect(session.fly(owner,{...request,ground:false,departureTaxi:false,arrivalTaxi:false})).toBe('');
    const start = Date.now();
    expect(liveFrame.mock.calls[0][3]).toMatchObject({initialize:true,ops:{tow:0,moment:0}});
    Object.assign(sim.livePlugin!, { session: start, state: 'tracking' });
    Object.assign(sim.telemetry, { routeActive: 1, routeChecks:9, nativePathIssuedMs: start });
    tick(50);
    expect(session.status(owner).replay?.progress?.stage).toBe('Preparing');
    expect(session.reference(sim)?.mode).toBe('physics');
    expect(session.adjust(owner, { rate: 4 })).toMatch(/unavailable/);
    expect(liveFrame.mock.calls[1][3]).toMatchObject({
      initialize: false,
      inputs: { brakes: 1, throttle: 0 },
    });
    const acknowledged=liveFrame.mock.calls[1][3] as RouteCommand;
    expect(encodeRoute('A_ValidPrivateToken123',start,Date.now(),{...acknowledged,inputs:{...acknowledged.inputs,reverse:.3}}).toString()).toContain('|REV|0.300000');
    return {session,owner,sim,liveFrame,tick,start};
  }
  it.each(['ground','air','unresolved','overdue','duplicate','wrong epoch','source gap','sim gap'])(
   'isolates two rollout conflicts before an independent 187 ms observation (%s)',async mode=>{
    const {session,sim,liveFrame,tick}=await trackingSession();
    const run=session['run']!,route=run.route!,pilot=route.pilot;
    pilot.progress!.stage='Rollout';
    Object.assign(route.command.inputs,{brakes:0,spoiler:0,reverse:0,throttle:0});
    // Exercise the real transport and controller clock boundary. Route
    // response after the observation is tested separately on measured data.
    const update=vi.spyOn(pilot,'update').mockReturnValue(pilot.flight.path.sample(0));
    vi.spyOn(route.audit,'record').mockImplementation(()=>{});
    route.normalRecovery=undefined;
    const t=sim.telemetry;
    Object.assign(t,{routeControlFault:0,routeFault:0,routeReverseAttempt:0,routeDirector:0,routeReverseReady:1,
     routeReverseStowed:1,routeReverseLeft:0,routeReverseRight:0,routeReverseHandle:0,routeReverseState:0,routeReverseDemand:0,
     speedbrakeRatio:0,leftBrakeRatio:0,rightBrakeRatio:0,groundSpeedKnots:159,aglFeet:1.5,pitchDegrees:3.8,
     onGround:0,nativePathIssuedMs:Date.now()});
    for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,
      ['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i===2?1:0});
    const before=liveFrame.mock.calls.length;
    tick(63);tick(62);
    expect(liveFrame.mock.calls.length).toBe(before);
    expect(update).not.toHaveBeenCalled();
    expect(run.feedbackDiagnostics.isolatedContactFrames).toBe(2);
    if(mode!=='unresolved')t.wheelGround2=0;
    if(mode==='ground')Object.assign(t,{onGround:1,wheelGround1:1,wheelGround2:1});
    if(mode==='duplicate')t.nativeSampleSequence=t.nativeSampleSequence!-1;
    if(mode==='wrong epoch')t.routeReverseAttempt=1;
    if(mode==='source gap')t.nativeSampleTimeUs!+=20000;
    if(mode==='sim gap')t.routeSimTimeSec!+=.02;
    tick(mode==='overdue'?80:62);
    if(mode==='air'||mode==='ground'){
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][1]).toBeCloseTo(.187,6);
      expect(run.feedbackDiagnostics.recoveries).toBe(1);
      expect(session.active).toBe(true);
    }else{
      expect(update).not.toHaveBeenCalled();
      expect(session.active).toBe(false);
    }
    expect(run.feedbackDiagnostics.contactEvents?.length).toBe(3);
    expect(run.feedbackDiagnostics.contactEvents?.[1]).toMatchObject({gapMs:125,ground:0,attempt:0,
      status:'isolated',wheels:{left:false,right:true,nose:false}});
    expect(run.feedbackDiagnostics.contactEvents?.[2].status).toBe(mode==='air'||mode==='ground'?'candidate':'expired');
   });
  it.each(['release','loaded','clock','ack','epoch','spoiler','ownership','reverse','unresolved','nose','overdue','missing force','layout','stale'])(
   'replays the ZGSD dual-clock contact ambiguity through session and pilot (%s)',async mode=>{
    const {session,owner,sim,liveFrame,tick}=await trackingSession();
    const run=session['run']!,route=run.route!,pilot=route.pilot,f=pilot.flight,t=sim.telemetry;
    pilot.progress!.stage='Rollout';
    Object.assign(f,{rolling:true,airborne:true,final:true,flare:true,adaptiveLanding:true,touchdown:true,
      contactElapsed:.552613,bothMainContactSeen:true,previousBilateralMain:true,mainStableSeconds:.552613,
      contactPitch:3.77111,contactCommand:.5735,landingWheelLayout:'0/1/2'});
    Object.assign(f.path,{distance:f.path.total,index:f.path.distances.length-2});
    Object.assign(route.command.inputs,{brakes:.01111118,spoiler:.1919313,reverse:0,throttle:0,pitch:.483389,gear:1,flap:.875});
    Object.assign(f.inputs,route.command.inputs);
    Object.assign(run,{lastStamp:25673,lastSimTime:763.817322,lastNativeSource:9769403295});
    Object.assign(t,{routeControlFault:0,routeFault:0,routeChecks:11,routeReverseAttempt:0,routeDirector:0,routeReverseReady:1,
      routeReverseStowed:1,routeReverseLeft:0,routeReverseRight:0,routeReverseHandle:0,routeReverseState:0,routeReverseDemand:0,
      speedbrakeRatio:.1919313,leftBrakeRatio:.0111,rightBrakeRatio:.0111,groundSpeedKnots:160,aglFeet:1.6,pitchDegrees:3.35,
      altitudeFeet:2,longitudeDegrees:.305,flapDeployRatio:.875,indicatedAirspeedKnots:160,trueAirspeedKnots:160,
      normalLoadG:.98,pitchRateDegreesPerSecond:-.55,verticalSpeedFpm:-110,mslVelocityMps:.32,routeControlMatched:32767,
      engineRunningLeft:1,engineRunningRight:1,grossWeightKg:76957,throttleRatio:0,simJoystickPitchRatio:.483389,onGround:1,nativePathIssuedMs:Date.now()});
    for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.347:i<3?.564:0,['wheelX'+i]:i===1?-2.85:i===2?2.85:0,
      ['wheelAttachX'+i]:i===1?-2.85:i===2?2.85:0,['wheelDeploy'+i]:1,['wheelGround'+i]:0,['wheelForce'+i]:0});
    const before=liveFrame.mock.calls.length;
    const sample=(ms:number,clock:number,source:number,seq:number)=>{
      Object.assign(t,{routeSimTimeSec:clock-ms/1000,nativeSampleTimeUs:source-ms*1000,nativeSampleSequence:seq-1});
      tick(ms);
    };
    sample(62,763.885254,9769471213,25675);
    if(mode==='missing force')t.wheelForce2=null;
    if(mode==='layout')Object.assign(t,{wheelX1:2.85,wheelX2:-2.85,wheelAttachX1:2.85,wheelAttachX2:-2.85});
    sample(63,763.94989,9769535764,25677);
    expect(liveFrame.mock.calls.length).toBe(before);
    expect(run.lastStamp).toBe(25673);
    t.onGround=mode==='unresolved'?1:0;
    if(mode==='loaded')t.wheelForce1=2600;
    if(mode==='epoch')t.routeReverseAttempt=1;
    if(mode==='reverse')t.routeReverseStowed=0;
    if(mode==='spoiler')t.speedbrakeRatio=.5;
    if(mode==='ack')t.nativePathIssuedMs=Date.now()-20;
    if(mode==='ownership')t.routeChecks=17;
    if(mode==='nose')Object.assign(f,{noseContactLatched:true});
    if(mode==='stale')sim.lastHeartbeatAgeMs=170;
    const time=run.feedbackDiagnostics.simulatedSeconds;
    sample(mode==='overdue'?80:63,764.018188,mode==='clock'?9769624009:9769604009,25679);
    if(mode==='release'){
      expect(session.status(owner).message).toBe('');
      expect(session.active).toBe(true);
      expect(run.feedbackDiagnostics.simulatedSeconds).toBe(time);
      expect(run.feedbackDiagnostics.contactEvents?.at(-1)).toMatchObject({status:'candidate',controlStepSec:0,gapMs:188});
      expect(run.lastStamp).toBe(25679);
      expect(f['bounceTime']).toBeCloseTo(.200866,6);
      expect(f['reboundDwell']).toBe(0);
      expect(f['mainStableSeconds']).toBe(0);
      expect(pilot.progress?.stage).toBe('Landing bounce');
      expect(liveFrame.mock.calls.length).toBe(before+1);
      expect(route.command.inputs).toMatchObject({throttle:0,brakes:0,spoiler:0,pitch:.483389});
      expect(route.command.inputs.reverse).toBeUndefined();
      t.nativePathIssuedMs=Date.now();t.leftBrakeRatio=t.rightBrakeRatio=t.speedbrakeRatio=0;
      tick(63);
      expect(session.active).toBe(true);
      expect(f['bounceTime']).toBeCloseTo(.263866,6);
      expect(f['reboundDwell']).toBeCloseTo(.063,6);
    }else{
      expect(session.active).toBe(false);
      expect(run.lastStamp).toBe(25673);
      expect(run.feedbackDiagnostics.contactEvents?.at(-1)?.status).toBe('expired');
      expect(liveFrame.mock.calls.slice(before).every(call=>call[2]===null)).toBe(true);
    }
  });
  it('locks physics to its owner, recovers stationary feedback, and stops at the hard deadline', async () => {
    const {session,owner,sim,liveFrame,tick,start}=await trackingSession();
    tick(500);
    expect(session.active).toBe(true);
    expect(session.status(owner).message).toMatch(/recovering \(brake-hold\)/);
    expect(liveFrame.mock.calls.at(-1)![3]).toMatchObject({initialize:false,inputs:{brakes:1,throttle:0}});
    sim.telemetry.nativePathIssuedMs = Date.now();
    tick(50);
    expect(session.status(owner).replay?.progress?.stage).toBe('Preparing');
    expect(session.status(owner).message).toBe('');
    sim.lastHeartbeatAgeMs = 563;
    tick(563);
    expect(session.active).toBe(true);
    expect(session.status(owner).message).toContain('Heartbeat stale (563 ms)');
    expect(liveFrame.mock.calls.at(-1)![3]).toMatchObject({inputs:{brakes:1,throttle:0}});
    sim.lastHeartbeatAgeMs = 10;
    sim.telemetry.nativePathIssuedMs = Date.now();
    tick(50);
    expect(session.status(owner).message).toBe('');
    // Enter another bounded hold, then deliver a fresh acknowledgement only
    // after its deadline: late recovery must not advance the controller.
    sim.lastHeartbeatAgeMs = 314;
    tick(314);
    expect(session.active).toBe(true);
    sim.lastHeartbeatAgeMs = 10;
    sim.telemetry.nativePathIssuedMs = Date.now();
    tick(1500);
    expect(session.status(owner).message).toMatch(/feedback lost: recovery deadline expired/);
    expect(session.status(owner).evidence).toMatchObject({completed:false,stopConfirmed:false,samples:3,
      feedbackDiagnostics:{peakHeartbeatAgeMs:563,recoveries:2,degradedTicks:3}});
    expect(session.status(owner).evidence?.playerModel).toBe('Laminar Research 737-800');
    expect(session.status({}).evidence).toBeUndefined();
    expect(liveFrame).toHaveBeenLastCalledWith(start, Date.now(), null);
  });
  it('contains an actual reverse encoder exception at the timer boundary and saves the rejected command before acknowledgment', async () => {
    const { session, owner, sim, liveFrame, tick } = await setup();
    const segment = { ...trace, trace: [...trace.trace, fix(30, 0.03)] };
    const [leg] = await session.history(owner, { file: gzipSync(JSON.stringify(segment)).toString('base64') });
    const request = { id: leg.id, initialize: true };
    expect(session.fly(owner, request)).toMatch(/ground transitions/);
    const departure = { name: 'A', lat: 0, lon: 0, length: 3000, width: 45, course: 90, elevation: 0 };
    leg.plan = {
      departure,
      arrival: { ...departure, name: 'B', lon: 0.3 },
      first: 1,
      last: 2,
      distanceM: 33000,
    };
    Object.assign(sim.telemetry, {
      routeCapability: 2,
      routeHold: 0,
      routeMcpReady: 1,
      routeSceneryStatus: 1,
      routeEnvironmentReady: 1,
      routeTrimReady: 1,
      routeClockReady: 1,
      routeSimRateSet: 1,
      routeGroundRateSet: 1,
      routeSimTimeSec: 0,
      routeChecks: 17,
      autopilotServosOn: 0,
      autothrottleOn: 0,
      onGround: 1,
      latitudeDegrees: 0,
      longitudeDegrees: 0.0005,
      headingDegrees: 90,
      groundSpeedKnots: 0,
      verticalSpeedFpm: 0,
      altitudeFeet: 0,
      aglFeet: 0,
      indicatedAirspeedKnots: 0,
      pitchDegrees: 0,
      rollDegrees: 0,
      pitchRateDegreesPerSecond: 0,
      rollRateDegreesPerSecond: 0,
      yawRateDegreesPerSecond: 0,
      groundTrackTrue: 90,
      flapDeployRatio: 0,
      gearDeploy0Ratio: 1,
      gearDeploy1Ratio: 1,
      gearDeploy2Ratio: 1,
    });
    sim.lastHeartbeatAgeMs = 10;
    expect(session.fly({}, request)).toMatch(/Select/);
    expect(session.fly(owner, request)).toBe('');
    const start = Date.now();
    expect(liveFrame.mock.calls[0][3]).toMatchObject({initialize:true});
    Object.assign(sim.livePlugin!, { session: start, state: 'tracking' });
    Object.assign(sim.telemetry, { routeActive: 1, routeChecks:9, nativePathIssuedMs: start });
    const directory=mkdtempSync(join(tmpdir(),'xmc-dispatch-fault-'));
    const old=process.env.XMC_FLIGHT_ARCHIVE_DIR;
    process.env.XMC_FLIGHT_ARCHIVE_DIR=directory;
    const errorLog=vi.spyOn(console,'error').mockImplementation(()=>{});
    try{
      liveFrame.mockImplementationOnce((_session,_at,_target,command:RouteCommand)=>{
        // Inject the exact old setup/reverse conflict in the outgoing packet.
        command.initialize=true;command.inputs.reverse=.3;
        encodeRoute('A_ValidPrivateToken123',start,Date.now(),command);
      });
      expect(()=>tick(50)).not.toThrow();
      expect(session.active).toBe(false);
      expect(session.status(owner).message).toContain('Invalid simulator reverse request');
      expect(liveFrame).toHaveBeenLastCalledWith(start,Date.now(),null);
      const checkpoint=JSON.parse(readFileSync(join(directory,'route-reports','flight-'+start+'.interrupted.json'),'utf8'));
      expect(checkpoint).toMatchObject({completed:false,stopConfirmed:false,feedbackDiagnostics:{dispatchFailure:{initialize:true,stage:'Preparing',inputs:{reverse:.3}}}});
      expect(checkpoint.flightQuality.landingTransitionEvidence.rejected.reason).toContain('Invalid simulator reverse request');
      // The next timer callback still executes; it is not an uncaught process exception.
      expect(()=>tick(50)).not.toThrow();
    }finally{
      errorLog.mockRestore();
      if(old===undefined)delete process.env.XMC_FLIGHT_ARCHIVE_DIR;else process.env.XMC_FLIGHT_ARCHIVE_DIR=old;
      rmSync(directory,{recursive:true,force:true});
    }
  });
  it('holds for scenery and pause, checks ownership, seeks, scales time and stops at the end', async () => {
    const { session, sim, request, owner, liveFrame, tick } = await setup();
    const start = Date.now(),
      target = () => session.status(owner).target!;
    expect(session.replay(owner, request)).toBe('');
    expect(session.start(owner, trace.icao)).toMatch(/progress/);
    sim.telemetryFresh = false;
    for (let i = 0; i < 10; i++) tick(1000);
    expect(target().at).toBe(request.at);
    sim.telemetryFresh = true;
    Object.assign(sim.livePlugin!, { session: start, state: 'tracking' });
    tick(50);
    tick(500);
    expect(target().at).toBe(request.at + 500);
    expect(session.adjust({}, { paused: true })).toMatch(/unavailable/);
    session.adjust(owner, { paused: true });
    tick(500);
    expect(target()).toMatchObject({ rate: 0, at: request.at + 500 });
    expect(session.adjust(owner, { at: request.at + 18000 })).toBe('');
    session.adjust(owner, { rate: 4 });
    session.adjust(owner, { paused: false });
    tick(500);
    expect(target().at).toBe(request.at + 20000);
    tick(500);
    expect(session.active).toBe(false);
    expect(liveFrame).toHaveBeenLastCalledWith(start, Date.now(), null);
    expect(session.status(owner).message).toMatch(/complete/);
  });
});

it('retries only the native release packet after loss, never a flight or pause command',()=>{
 vi.useFakeTimers();try{
  vi.setSystemTime(1750000000000);const now=Date.now(),sessionId=now-10000;
  const t={...emptyTelemetry(),routeActive:1,routeChecks:13,routeFault:0,autopilotServosOn:0,autothrottleOn:0,onGround:1,groundSpeedKnots:0,latitudeDegrees:.002,longitudeDegrees:.01,routeReverseReady:1,routeReverseStowed:1,routeReverseDemand:0,routeReverseHandle:0,routeReverseLeft:0,routeReverseRight:0,leftBrakeRatio:1,rightBrakeRatio:1,throttleRatio:0,speedbrakeRatio:0};
  for(let i=0;i<10;i++)Object.assign(t,{['wheelRadius'+i]:i===0?.4:i<3?.6:0,['wheelX'+i]:i===1?-3:i===2?3:0,['wheelAttachX'+i]:i===1?-3:i===2?3:0,['wheelDeploy'+i]:1,['wheelGround'+i]:i<3?1:0});
  const sim={telemetryFresh:true,simPaused:false,livePlugin:{session:sessionId,state:'tracking'},telemetry:t} as unknown as SimulatorStatus;
  const liveFrame=vi.fn(),session=new LiveSession({status:()=>sim,liveFrame});
  const r={session:sessionId,completed:false,ended:now,surfaceMode:'runway-to-exit',gaps:[],runwayExit:{runways:[{lat:0,lon:0,course:90,length:3500,width:45,elevation:0,name:'A'}],position:{lat:.002,lon:.01},handoverRequested:true,handoverAttempts:2,handoverLastIssuedMs:now}};
  Object.assign(session,{pendingStop:r});session.tick();expect(liveFrame).not.toHaveBeenCalled();
  for(let i=0;i<4;i++){vi.setSystemTime(now+(i+1)*200);session.tick();expect(liveFrame.mock.calls[i]).toEqual([sessionId,now+(i+1)*200,null,undefined,true]);}
  expect(r.runwayExit.handoverAttempts).toBe(6);vi.setSystemTime(now+1000);session.tick();expect(liveFrame).toHaveBeenCalledTimes(4);expect(r.completed).toBe(false);
  r.runwayExit.handoverAttempts=2;sim.telemetry.groundSpeedKnots=3;vi.setSystemTime(now+1200);session.tick();expect(liveFrame).toHaveBeenCalledTimes(4);
 }finally{vi.useRealTimers();}
});
