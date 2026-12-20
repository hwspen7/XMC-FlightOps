import {FlightPlanner,PlanPreview,emptyPlan,matchesPlan,missionRequest} from './FlightPlanner';
import {IncidentArchive} from './Incidents';
import {incidentCases} from '@xplane/shared';
import { FlightResult, PhysicsPanel, PhysicsReadout } from './PhysicsPanel';
import { FlightCatalog } from './FlightCatalog';
import { FlightReview, SystemsPanel, RouteProfile } from './FlightReview';
import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Circle, History, Pause, Play, Square } from 'lucide-react';
import { playerProfile, type FlightLeg, type LivePoint } from '@xplane/shared';
import type { useControlSocket } from '../../network/useControlSocket';
import { AviationChart } from './AviationChart';

const utc = (at: number) => new Date(at).toISOString().slice(11, 19);
const date = (at: number) => new Date(at).toISOString().slice(0, 10);
const fmt = (value?: number, n = 0) => (value == null ? '—' : value.toFixed(n));
const minutes = (leg: FlightLeg) => Math.ceil((leg.end - leg.start) / 60000);
function state(p: LivePoint) {
  if (p.ground) return p.speedMps > 35 ? 'Runway roll' : p.speedMps > 1 ? 'Taxi' : 'Stationary';
  return p.climbMps > 1 ? 'Climb' : p.climbMps < -1 ? 'Descent' : 'Level flight';
}
interface Props {
  planning:boolean;
  socket: ReturnType<typeof useControlSocket>;
  tabs: ReactNode;
  checks: ReadonlyArray<readonly [boolean | undefined, string]>;
  initialHex: string;
}
export function HistoricalFlight({ planning, socket, tabs, checks, initialHex }: Props) {
  const {
    archive,
    conditions,
    connected,
    send,
    notice,
    serverStatus: { liveFlight: live, simulator: sim },
  } = socket;
  const [code, setCode] = useState(''),
    [hex, setHex] = useState(initialHex);
  const [record,selectRecord]=useState(incidentCases[0]);
  const [draft,setDraft]=useState(emptyPlan);
  const [planToken,setPlanToken]=useState('');
  const [generated,setGenerated]=useState('');
  const [planError,setPlanError]=useState('');
  const [day, setDay] = useState(date(Date.now() - 86400000));
  const [pending, setPending] = useState(false),
    [loading, setLoading] = useState(false);
  const [id, setId] = useState(''),
    [cursor, setCursor] = useState(0);
  const [seek, setSeek] = useState<number | null>(null);
  const [rate, setRate] = useState(1),
    [weather, setWeather] = useState(false);
  const [error, setError] = useState(''),
    [filter, setFilter] = useState('');
  const replay = live?.replay,
    active = !!replay,
    physics = !!replay?.physics,
    progress = replay?.progress,
    owner = live?.owner;
  const selectedId=replay?.id??(planning?generated:id);
  const leg=archive?.legs.find(l=>l.id===selectedId&&(active||(planning?matchesPlan(draft,l):!l.plannedMission)));
  const samples = conditions?.id === leg?.id ? conditions?.samples : undefined;
  const rows = archive?.legs.filter((l) => l.callsign.includes(filter.trim().toUpperCase())) ?? [];
  const at = active ? (seek ?? live?.target?.at ?? replay.start) : cursor;
  const preview = leg?.preview.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
  const p = physics ? progress?.actual : active && seek === null ? live?.target : preview;
  const wx =
    (physics ? live?.target?.weather : p?.weather) ??
    ((active ? replay.weather : weather)
      ? samples?.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a))
      : undefined);
  const covered = leg?.preview.filter((x) => x.ground);
  const stage =
    p &&
    leg &&
    !p.ground &&
    covered?.length &&
    p.speedMps < 110 &&
    p.climbMps > 1 &&
    covered.some((x) => x.at <= at && at - x.at < 90000)
      ? 'Takeoff'
      : p && leg && !p.ground && covered?.some((x) => x.at > at && x.at - at < 90000) && p.climbMps < 0
        ? 'Final approach'
        : p
          ? state(p)
          : '';
  const profile = playerProfile(sim);
  const ready = checks.every(([ok]) => ok) && sim.livePlugin?.replay;
  const busy = pending || !!planToken || loading || active;
  const canControl = owner && live?.phase === 'tracking';
  useEffect(() => {
    setPending(false);
    if(!archive?.planRequestId) setGenerated('');
    setFilter('');
    const only = archive?.legs.length === 1 ? archive.legs[0] : undefined;
    setId(only&&!only.plannedMission?only.id:'');
    if (only) setCursor(only.start);
    setWeather(false);
  }, [archive]);
  useEffect(() => {
    setLoading(false);
    setWeather(!!conditions?.samples);
  }, [conditions]);
  useEffect(() => {
    if(!connected){setPending(false);setLoading(false);setGenerated('');}
    if (live?.paired || !connected) setCode('');
  }, [connected, live?.paired]);
  useEffect(() => {
    if (!active) setSeek(null);
  }, [active]);
  useEffect(()=>{
    if(!planToken)return;
    if(!connected){
      setPlanError('Connection lost. Reconnect and generate the route again.');
      setPlanToken('');
      return;
    }
    if(archive?.planRequestId!==planToken)return;
    const result=archive.legs.length===1?archive.legs[0]:undefined;
    if(!archive.error&&result&&matchesPlan(draft,result)){
      setGenerated(result.id);
      setCursor(result.start);
    }else setPlanError(archive.error||'The returned route does not match this plan. Generate it again.');
    setPlanToken('');
  },[connected,archive,planToken,draft]);
  useEffect(()=>{
    if(!planToken)return;
    const timer=setTimeout(()=>{
      setPlanToken('');
      setPlanError('Planning timed out. Check the server and generate the route again.');
    },60000);
    return ()=>clearTimeout(timer);
  },[planToken]);
  function generate(){
    const token=Array.from(crypto.getRandomValues(new Uint8Array(18)),v=>v.toString(16).padStart(2,'0')).join('');
    setGenerated('');
    setPlanError('');
    setWeather(false);
    if(send('flight-history',{pairingCode:code.trim(),planRequestId:token,mission:missionRequest(draft)}))
      setPlanToken(token);
    else setPlanError('Could not send the plan. Check the server connection.');
  }
  function commitSeek() {
    if (active && seek != null) controls({ at: seek });
    setSeek(null);
  }
  const request = (file?: string, catalogId?: string,scenarioId?:string,recorder?:string) => {
    setError('');
    if (send('flight-history', { pairingCode: code.trim(), hex: hex.trim(), day, file, catalogId,scenarioId,recorder }))
      setPending(true);
  };
  function upload(file?: File,recorder?:string) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return setError('Choose a trace smaller than 8 MiB.');
    const reader = new FileReader();
    reader.onload = () => request(String(reader.result).split(',')[1],undefined,undefined,recorder);
    reader.onerror = () => setError('Could not read this trace.');
    reader.readAsDataURL(file);
  }
  const pair = connected && (live?.paired || !!code.trim());
  const controls = (data: object) => send('replay-control', data);
  return (
    <main className={planning?"xlf xpd-dashboard xplan":"xlf xpd-dashboard"}>
      <header>
        <div>
          <small>REAL-WORLD FLIGHT OPERATIONS</small>
          <h1>{planning?'Plan Flight':'Historical Flight'}</h1>
        </div>
        {tabs}
        {planning?<div className="xlf-source">B738 · Runway to runway</div>:<div className="xlf-source">
          <a href="https://www.adsb.lol/docs/open-data/historical" target="_blank" rel="noreferrer">
            adsb.lol
          </a>{' '}
          · ODbL 1.0
        </div>}
      </header>
      {!planning&&<IncidentArchive record={record} select={selectRecord} loadRoute={pair&&!busy?()=>request(undefined,undefined,record.id):undefined}/>}
      <div className="xlf-grid">
        <section className="xlf-directory">
          <div className="xlf-heading">
            <h2>{planning?'Route setup':'Flight archive'}</h2>
            <small>{planning?'B738':'B738 · UTC'}</small>
          </div>
          <div className="xlf-fields">
            {!live?.paired && (
              <label>
                <input
                  aria-label="Pairing code"
                  type="password"
                  placeholder="Server pairing code"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            )}
            {planning?<FlightPlanner draft={draft} busy={busy} pending={!!planToken} paired={!!pair} connected={connected}
              error={planError} ready={!!leg} change={next=>{setGenerated('');setPlanError('');setDraft(next);}} generate={generate}/>:<>
            <label>
              <input
                aria-label="UTC date"
                type="date"
                value={day}
                max={date(Date.now())}
                onChange={(e) => setDay(e.target.value)}
              />
            </label>
            <FlightCatalog
              socket={socket}
              changeDay={setDay}
              pairing={code}
              day={day}
              disabled={!pair || busy}
              open={(key) => request(undefined, key)}
            />
            <small>DIRECT LOOKUP · OPTIONAL</small>
            <label>
              <input
                aria-label="Aircraft address"
                placeholder="ICAO hex, e.g. A35CFE"
                maxLength={6}
                value={hex}
                onChange={(e) => setHex(e.target.value.toUpperCase())}
              />
            </label>
            <button onClick={() => request()} disabled={!pair || busy || !/^[a-f0-9]{6}$/i.test(hex) || !day}>
              Find history
            </button>
            <small>DECODED B738 RECORDER · CSV / FDR</small>
            <p>Select the recording date above. CSV seconds start at UTC midnight. Legacy FDR uses TIME plus DATA offsets.</p>
            <a download="b738-recorder.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent('time_s,lat,lon,altitude_ft,heading_deg,pitch_deg,roll_deg,ground,gs_kt,track_deg,vs_fpm,ias_kt,n1_left,n1_right,load_g\n')}>Download CSV header</a>
            <input aria-label="Open B738 recorder" type="file" disabled={!pair||busy} accept=".csv,.fdr" onChange={e=>{
              const file=e.target.files?.[0];if(file)upload(file,file.name.toLowerCase().endsWith('.fdr')?'fdr':'csv');e.target.value='';
            }}/>
            <small>IMPORT A READSB TRACE · SAVED ON SERVER</small>
            <input
              aria-label="Open trace"
              type="file"
              disabled={!pair || busy}
              accept=".json,.gz,.gzip"
              onChange={(e) => {
                upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            </>}
          </div>
          {!planning&&<>
          {(error || (!archive?.planRequestId&&archive?.error)) && <p role="alert">{error || archive?.error}</p>}
          {pending ? (
            <p role="status">Reading trace…</p>
          ) : archive?.planRequestId || !archive?.legs.length ? (
            <p>Choose a date and index it once. You can also import a local B738 trace.</p>
          ) : (
            <>
              <label>
                <input
                  aria-label="Filter segments"
                  placeholder="Filter by callsign"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
              <div className="xlf-row">
                <small>FLIGHT</small>
                <small>UTC</small>
                <small>MIN</small>
              </div>
              <div className="xlf-results">
                {rows.map((l) => (
                  <button
                    className="xlf-row"
                    key={l.id}
                    aria-pressed={leg === l}
                    disabled={busy}
                    onClick={() => {
                      setCursor(l.start);
                      setId(l.id);
                      setWeather(false);
                    }}
                  >
                    <span>
                      <b>{l.callsign}</b>
                      <small>{l.registration || l.hex}</small>
                    </span>
                    <span>{utc(l.start).slice(0, 5)}</span>
                    <span>{minutes(l)}</span>
                  </button>
                ))}
              </div>
              <footer>
                {rows.length} {rows.length === 1 ? 'segment' : 'segments'} · Gaps over two minutes split the
                trace.
              </footer>
            </>
          )}
          </>}
        </section>
        <section className="xlf-track">
          <div className="xlf-heading">
            <div>
              <h2>{leg?.callsign ?? (planning?'Flight path':live?.source?.callsign ?? 'Flight path')}</h2>
              <small>
                {leg?.plannedMission&&leg.plan
                  ? leg.plan.departure.name+' → '+leg.plan.arrival.name+' · '+Math.round(leg.plan.distanceM/1852)+' NM'
                  : leg ? date(leg.start) + ' · ' + leg.hex.toUpperCase() + ' · ' + leg.count + ' FIXES'
                  : 'BOEING 737-800'}
              </small>
            </div>
            <strong role="status" className={live?.phase === 'tracking' ? 'xlf-confirmed' : ''}>
              {active ? (replay.paused ? 'HOLDING' : live?.phase.toUpperCase()) : leg ? 'PREVIEW' : planning ? (planToken?'PLANNING':planError?'CHECK PLAN':'DRAFT') : 'ARCHIVE'}
            </strong>
          </div>
          {leg?.recorder&&<div className="xinc">
             <small>RECORDER · {leg.count} SAMPLES · LARGEST GAP {leg.recorder.maxGapSec.toFixed(3)} S</small>
             <p>Full sample stream for pose replay. Preview uses downsampled points. Missing ground speed, track and vertical speed are derived from positions. Validate placeholder values before use.</p>
             {p?.recorded&&<details open><summary>Nearest source sample</summary><div className="xlf-values">{Object.entries(p.recorded).map(([name,v])=><div key={name}><small>{name}</small><b>{v}</b></div>)}</div></details>}
          </div>}
          {leg?.plannedMission&&<p>Route source · {leg.plan?.navigation?.procedures?'published navigation data':leg.plan?.navigation?'airways with synthetic terminals':'generated geometry'} · Estimated times. {leg.missionAlternate?'Fuel alternate: '+leg.missionAlternate.runway:'No alternate selected; total fuel budget remains unverified.'}</p>}
          {progress?.faultControl&&progress.faultControl.mode!=='normal'&&<p role="alert">SIMULATOR FAULT CONTROL · {progress.faultControl.mode.toUpperCase()} · {progress.faultControl.reasons.join(' · ')}</p>}
          {progress?.controlAuthority&&<p>Observed control authority · {(['pitch','roll','yaw'] as const).map(axis=>{const a=progress.controlAuthority!.axes[axis];return axis+' '+a.status+(a.ratio!=null?' ('+Math.round(a.ratio*100)+'% local response)':'')+(a.confidence==='unverified'?' [unverified]':'');}).join(' · ')}</p>}
          {progress?.gainTrial&&<p role="alert">EXPERIMENTAL SIMULATOR GAIN TRIAL · {progress.gainTrial.profile.regime} · {progress.gainTrial.status} · {Math.round(progress.gainTrial.activeSeconds)} s applied. {progress.gainTrial.abortReason??''}</p>}
          {progress?.fuelPlan&&<div className="xinc"><small>SIMULATOR FUEL BUDGET · {progress.fuelPlan.status.toUpperCase()}</small><p>Trip {Math.round(progress.fuelPlan.tripKg)} kg · reserve {Math.round(progress.fuelPlan.reserveKg)} kg · alternate {progress.fuelPlan.alternateKg==null?'unverified':Math.round(progress.fuelPlan.alternateKg)+' kg'} · total {progress.fuelPlan.requiredKg==null?'unverified':Math.round(progress.fuelPlan.requiredKg)+' kg'}. {progress.fuelPlan.scope}.</p></div>}
          {leg?.plan?.navigation&&<p>Local AIRAC {leg.plan.navigation.cycle} · {leg.plan.navigation.airways.join(' / ')} · {leg.plan.navigation.cruiseAltitudeFt} ft · enroute MORA max {leg.plan.navigation.moraMaxFt} ft. Terminal terrain {leg.plan.navigation.terminalClearance}. {leg.plan.navigation.procedures?'Obstacle and flown-procedure compliance unverified.':'Published procedure / obstacle clearance unverified.'}</p>}
          {leg?.plan?.navigation?.excludedData&&<details>
            <summary>Local navigation data exclusions</summary>
            <p>Database-wide · {leg.plan.navigation.excludedData.rejected} rejected records · {leg.plan.navigation.excludedData.unresolved} unresolved airway segments</p>
            {leg.plan.navigation.excludedData.examples.map(example=><p key={example}>{example}</p>)}
          </details>}
          {leg?.plan?.navigation?.procedures&&<details open><summary>Published procedure route</summary>
            <p>SID {leg.plan.navigation.procedures.sid} {leg.plan.navigation.procedures.sidTransition} · STAR {leg.plan.navigation.procedures.star} {leg.plan.navigation.procedures.starTransition} · APP {leg.plan.navigation.procedures.approach} {leg.plan.navigation.procedures.approachTransition}</p>
            <p>{leg.plan.navigation.fixes.map(f=>f.id.split(' ')[0]).join(' → ')}</p>
            {leg.plan.navigation.procedures.departure.map(f=>f.climbGate&&<p key={f.key}>Initial {f.climbGate.kind==='VA'?'heading':'course'} {f.climbGate.magneticDeg}° magnetic to {f.climbGate.altitudeFt} ft MSL. Turn position estimated on map. Flight uses measured altitude.</p>)}
            <p>FMS uses verified fix positions and planned altitudes. Missed approach uses separate simulator recovery.</p>
          </details>}
          {leg?.plan?.terrain&&<p>Local DEM corridor · {leg.plan.terrain.tiles.length} tiles · {leg.plan.terrain.segments.length} segments · minimum margin {Math.round(leg.plan.terrain.minMarginM)} m. Simulator terrain screening only. Obstacles unverified.</p>}
          {leg?.scenarioId&&<p role="alert">Synthetic route · simulated guidance and times. No recorded flight track. {leg.scenarioId==='AO-2023-007'?'Runways assumed.':'Runways from the investigation.'}</p>}
          {p ? (
            <AviationChart
              key={leg?.id}
              initialMode="street"
              routeTrack={p.track}
              live={true}
              history={progress?.incident?.decisions?.slice().reverse().find(d=>d.track)?.track?.map((x,i)=>({at:i,latitude:x.lat,longitude:x.lon})) ?? leg?.preview.map((x) => ({ at: x.at, latitude: x.lat, longitude: x.lon })) ?? []}
              t={{
                latitudeDegrees: p.lat,
                longitudeDegrees: p.lon,
                headingDegrees: p.heading ?? p.track,
                flightPathDegrees: (Math.atan2(p.climbMps, p.speedMps) * 180) / Math.PI,
              }}
            />
          ) : planning&&!active ? <PlanPreview draft={draft} pending={!!planToken} error={planError}/> : (
            <div className="xlf-empty">
              <History size={40} strokeWidth={1.2} />
              <b>{physics ? 'Waiting for flight telemetry' : 'Choose a recorded segment'}</b>
              {!physics && <span>Preview the route and start time before moving the aircraft.</span>}
            </div>
          )}
          {leg && (
            <div className="xlf-timeline">
              <RouteProfile leg={leg} at={at} />
              <div>
                <small>{utc(leg.start)}</small>
                <b>
                  {physics ? 'Reference · ' : ''}
                  {utc(at)} UTC
                </b>
                <small>{utc(leg.end)}</small>
              </div>
              <input
                type="range"
                aria-label={planning?'Route preview position':'Replay time'}
                min={leg.start}
                max={leg.end - 1}
                step={1}
                value={Math.min(at, leg.end - 1)}
                disabled={physics || (active && !canControl)}
                onChange={(e) =>
                  active ? setSeek(e.target.valueAsNumber) : setCursor(e.target.valueAsNumber)
                }
                onKeyUp={commitSeek}
                onPointerUp={commitSeek}
                onPointerCancel={() => setSeek(null)}
                onBlur={commitSeek}
              />
              <div>
                {active && !physics && (
                  <button disabled={!canControl} onClick={() => controls({ paused: !replay.paused })}>
                    {replay.paused ? <Play size={14} /> : <Pause size={14} />}
                    {replay.paused ? 'Resume' : 'Pause'}
                  </button>
                )}
                <span>{physics ? (progress?.stage ?? 'Loading runway') : stage}</span>
                {!planning&&<select
                  aria-label="Replay speed"
                  disabled={physics || (active && !canControl)}
                  value={replay?.rate ?? rate}
                  onChange={(e) =>
                    active ? controls({ rate: Number(e.target.value) }) : setRate(Number(e.target.value))
                  }
                >
                  {[0.5, 1, 2, 4].map((n) => (
                    <option key={n} value={n}>
                      {n}×
                    </option>
                  ))}
                </select>}
              </div>
            </div>
          )}
          {p && (!planning||active) && (
            <>
              <div className="xlf-values">
                {[
                  ['ALT · FT MSL', p.ground ? 'GND' : fmt(p.mslM / 0.3048)],
                  ['GS · KT', fmt((p.speedMps * 3600) / 1852)],
                  ['TRACK · °', fmt(p.track, 1)],
                  ['VS · FT/MIN', fmt((p.climbMps * 60) / 0.3048)],
                  ['HEADING · °', fmt(p.heading, 1)],
                  ['PITCH · °', fmt(p.pitch, 1)],
                  ['BANK · °', fmt(p.roll, 1)],
                  ['SOURCE', physics ? 'X-Plane' : active ? 'Replay' : 'Preview'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
              {!physics && (
                <footer>
                  {leg?.recorder?'Recorded attitude · ': 'Estimated attitude · '}
                  {leg?.recorder?'Decoded source':leg?.scenarioId?'Modeled fixes':leg?.ground ? 'Terrain-aligned ground fixes' : 'Airborne coverage only'}
                  {leg?.barometric ? ' · Includes pressure altitude estimates' : ''} ·{' '}
                  {active ? 'Seek within 30 km' : 'Preview uses nearest route sample'}
                </footer>
              )}
            </>
          )}
          {physics ? (
            progress && <PhysicsReadout progress={progress} sim={sim} />
          ) : (
            !planning&&<SystemsPanel point={p} sim={sim} active={active && seek === null} />
          )}
          {leg && !leg.scenarioId && !leg.plannedMission && <FlightReview leg={leg} weather={samples} jump={active ? undefined : setCursor} />}
        </section>
        <section className="xlf-sync">
          <div className="xlf-heading">
            <h2>X-Plane 12</h2>
            <small>{sim.simPaused ? 'PAUSED' : (sim.livePlugin?.state.toUpperCase() ?? 'OFFLINE')}</small>
          </div>
          <div className="xlf-checks">
            {checks.map(([ok, label], i) => {
              const pass = ok && (i !== 0 || sim.livePlugin?.replay);
              return (
                <span key={label} className={pass ? 'xlf-check' : ''}>
                  {pass ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                  {i === 0 && !planning ? 'Reconstruction plugin' : label}
                </span>
              );
            })}
          </div>
          {sim.telemetryFresh && profile.issue && <p role="alert">{profile.issue}</p>}
          {planning?<div className="xplan-launch">
            <h2>Physics flight</h2>
            <p>Simulator time and weather · 1×</p>
            {!active&&!leg&&<p>Generate a route to unlock flight setup.</p>}
          </div>:<div className="xlf-weather">
            <h2>Route weather</h2>
            {!active && (
              <button
                disabled={!leg || !!leg.plannedMission || busy}
                onClick={() => {
                  if (weather) setWeather(false);
                  else if (samples) setWeather(true);
                  else if (send('flight-weather', leg?.id)) setLoading(true);
                }}
              >
                {loading ? 'Loading…' : weather ? 'Use simulator weather' : 'Load historical weather'}
              </button>
            )}
            {conditions?.id === leg?.id && conditions?.error && <p role="alert">{conditions.error}</p>}
            {wx ? (
              <p>
                {fmt(wx.qnh, 1)} hPa · {fmt(wx.seaC, 1)} °C MSL
                <br />
                Surface wind {fmt(wx.winds[0].direction)}° / {fmt(wx.winds[0].speed * 1.94384)} kt
                <br />
                Cloud {fmt(wx.cloud * 100)}% · Precip. intensity {fmt(wx.rain * 100)}%
              </p>
            ) : (
              <p>Simulator weather</p>
            )}
            <footer>
              <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
                Open-Meteo
              </a>{' '}
              · CC BY 4.0 · Loading sends route samples and dates. Weather replaces regional settings during
              replay or physics flight. Historical weather is optional and independent of installed scenery.
            </footer>
          </div>}
          {leg && leg.route?.aircraft !== 'B738' && (
            <p>Analysis only. B738 replay requires a matching flight.</p>
          )}
          {!planning && weather && !sim.livePlugin?.weather && (
            <p role="alert">Weather controls unavailable. Check the plugin or use simulator weather.</p>
          )}
          {live?.phase==='stopped' && !busy && !live.evidence && <>
            {!live.paired && <p>Enter the server pairing code to retrieve the last physics report.</p>}
            <button type="button" disabled={!pair} onClick={()=>send('last-flight-report',{pairingCode:code.trim()})}>
              Retrieve last flight report
            </button>
          </>}
          {live?.evidence && !busy && !planning && <FlightResult report={live.evidence} />}
          {!live?.evidence && live?.message && <p role="alert">{live.message}</p>}
          {notice && <p role="alert">{notice.message}</p>}
          {active && (
            <p>
              Player · {fmt(sim.telemetry.latitudeDegrees ?? undefined, 5)}° /{' '}
              {fmt(sim.telemetry.longitudeDegrees ?? undefined, 5)}°<br />
              {fmt(sim.telemetry.altitudeFeet ?? undefined)} ft MSL
            </p>
          )}
          {!busy && leg?.route?.aircraft === 'B738' && (
            <PhysicsPanel
              key={leg.id + profile.name + JSON.stringify(record)}
              record={record} weatherEnabled={!planning&&weather}
              leg={leg}
              sim={sim}
              ready={!!ready && (planning || !weather || !!sim.livePlugin?.weather)}
              launch={(options) => send('route-start', { id: leg.id, weather:!planning&&weather, ...options })}
            />
          )}
          {(!planning||active)&&<p>
            {physics
              ? 'Physics flight · ' +
                (progress?.stage ?? 'Loading runway') +
                '. Stop requests a pause. Reload before resuming.'
              : live?.phase === 'positioning'
                ? 'Waiting for scenery and native tracking…'
                : 'Replay moves the player aircraft. Stop or completion requests a pause. Reload the flight before resuming.'}
          </p>}
          {physics && owner && progress?.stage === 'Final approach' && !progress.attempts && (
            <button className="xlf-goaround" onClick={() => send('route-go-around')}>
              Go around
            </button>
          )}
          {active ? (
            <button className="xlf-stop" disabled={!owner} onClick={() => send('live-stop')}>
              <Square size={14} />
              {owner ? (physics ? 'Stop flight' : 'Stop replay') : 'In use by another console'}
            </button>
          ) : !planning&&(
            <button
              className="xlf-start"
              disabled={
                busy ||
                !ready ||
                !leg ||
                !!leg.scenarioId || !!leg.plannedMission || leg.route?.aircraft !== 'B738' ||
                (weather && !sim.livePlugin?.weather)
              }
              onClick={() => send('replay-start', { id, at: cursor, rate, weather })}
            >
              <Play size={16} />
              Start replay
            </button>
          )}
        </section>
      </div>
      {planning&&live?.evidence&&!busy&&<FlightResult report={live.evidence}/>}
    </main>
  );
}
