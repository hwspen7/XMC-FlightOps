import {SystemsPanel} from './FlightReview';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Radio, RefreshCw, Search, Square, Plane, CheckCircle2, Circle } from 'lucide-react';
import { playerProfile, type LiveAircraft, type LivePoint } from '@xplane/shared';
import type { useControlSocket } from '../../network/useControlSocket';
import { HistoricalFlight } from './HistoricalFlight';
import { AviationChart } from './AviationChart';
import '../../styles/live-flight.css';

const fmt = (x?: number | null, digits = 0) => x == null ? '—' : x.toFixed(digits);
const feet = (p?: LivePoint | null) => p ? fmt(p.mslM/.3048) : '—';
const knots = (p?: LivePoint | null) => p ? fmt(p.speedMps*3600/1852) : '—';
const utc = (ms: number) => new Date(ms).toISOString().slice(11,19)+' UTC';
export function filterFlights(aircraft: LiveAircraft[], query: string) {
  const key = query.trim().toUpperCase();
  return aircraft.filter(p => [p.callsign,p.registration,p.hex].some(s => s.toUpperCase().includes(key)));
}

export function LiveFlight({socket,visible}:{socket:ReturnType<typeof useControlSocket>;visible:boolean}) {
  const { directory, serverStatus, connected, send, notice } = socket;
  const { liveFlight: live, simulator: sim } = serverStatus;
  const [code,setCode] = useState(''), [query,setQuery] = useState(''), [hex,setHex] = useState('');
  const [view,setView]=useState<'live'|'plan'|'history'>('live');
  const [busy,setBusy] = useState(false);
  const [history,setHistory] = useState<{at:number; latitude:number; longitude:number}[]>([]);
  const running = live && !['idle','stopped'].includes(live.phase);
  const selected = directory?.aircraft.find(row => row.hex === hex);
  const aircraft = live?.source ?? (running && !live?.owner ? null : selected);
  const target = live?.target;
  const point = target ?? aircraft;
  const results = useMemo(()=>filterFlights(directory?.aircraft ?? [],query),[directory,query]);
  const tracking = live?.phase === 'tracking' || live?.phase === 'predicting';
  const profile = playerProfile(sim);
  const checks = [
    [connected && sim.transport === 'native' && sim.telemetryFresh && !!sim.livePlugin, 'Native plugin'],
    [sim.outputEnabled,'Output enabled'],
    [!profile.issue,profile.name],
    [!serverStatus.armed && sim.nativeArmed === false && sim.simPaused === false &&
      !!sim.livePlugin && !['busy','unsupported'].includes(sim.livePlugin.state), 'Controls clear'],
  ] as const;
  const ready = checks.every(([ok])=>ok);
  useEffect(()=>{setBusy(false); if(!connected) { setCode(''); setHex(''); }},[directory,connected]);
  useEffect(()=>{if(live?.paired) setCode('');},[live?.paired]);
  useEffect(()=>{setHistory([]);},[aircraft?.hex,running]);
  useEffect(()=>{
    if (!target || live?.replay) return;
    setHistory(prev => {
      const last = prev.at(-1);
      return last && target.at-last.at < 500 ? prev : [...prev.slice(-1199),{at:target.at,latitude:target.lat,longitude:target.lon}];
    });
  },[target]);
  if(!visible) return null;
  const refresh = () => {
    if (send('live-directory',{pairingCode: code.trim()})) {setBusy(true); setHex('');}
  };
  const current=running?(live?.replay?(live.replay.plannedMission?'plan':'history'):'live'):view;
  const tabs=<div className="xlf-tabs" role="group" aria-label="Flight mode">
    {([['live','Live Flight'],['plan','Plan Flight'],['history','Historical Flight']] as const).map(([key,label])=>
      <button key={key} aria-pressed={current===key} disabled={running} onClick={()=>setView(key)}>{label}</button>)}
  </div>;
  if (current!=='live') return <HistoricalFlight planning={current==='plan'} socket={socket} tabs={tabs} checks={checks} initialHex={hex}/>;
  return <main className="xlf xpd-dashboard">
    <header><div><small>REAL-WORLD FLIGHT OPERATIONS</small><h1>Live Flight</h1></div>
      {tabs}
      <div className="xlf-source"><Radio size={16}/> ADS-B · <a href="https://www.adsb.lol/docs/open-data/api" target="_blank" rel="noreferrer">adsb.lol</a> · ODbL 1.0</div>
    </header>
    <div className="xlf-grid">
      <section className="xlf-directory">
        <div className="xlf-heading"><h2>Airborne 737-800s</h2><small>{directory ? results.length+' MATCHES' : 'B738'}</small></div>
        <form onSubmit={e=>{e.preventDefault();refresh();}}>
          {live?.paired ? <label><Search size={16}/><input aria-label="Filter flights" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Callsign, registration or hex"/></label>
            : <label><input aria-label="Pairing code" value={code} type="password" autoComplete="off" placeholder="Server pairing code" onChange={e=>setCode(e.target.value)}/></label>}
          <button type="submit" disabled={!connected || busy || running || (!live?.paired && !code.trim())} aria-label={live?.paired?'Refresh flights':'Find flights'}>
            {live?.paired ? <RefreshCw size={16}/> : 'Find flights'}</button>
        </form>
        {directory?.error && <p role="alert">{directory.error}</p>}
        {busy ? <p role="status">Requesting airborne aircraft…</p> :
          !directory ? <p>{connected ? 'Use the pairing code printed by the XMC server to load current flights.' : 'Waiting for the XMC server…'}</p> :
          !results.length && !directory.error ? <p>No matching flights. Try an ICAO callsign or refresh the list.</p> : null}
        {!busy && results.length>0 && <>
          <div className="xlf-row"><small>CALLSIGN</small><small>MSL · FT</small><small>GS · KT</small></div>
          <div className="xlf-results">{results.slice(0,80).map(row =>
            <button className="xlf-row" disabled={running} aria-pressed={row.hex===aircraft?.hex} key={row.hex} onClick={()=>setHex(row.hex)}>
              <span><b>{row.callsign}</b><small>{row.registration || row.hex.toUpperCase()}</small></span>
              <span>{feet(row)}</span><span>{knots(row)}</span>
            </button>)}</div>
          <footer>{results.length>80?'Top 80 · Filter to narrow results. ':''}Snapshot · {utc(results[0].at)}</footer>
        </>}
      </section>
      <section className="xlf-track">
        <div className="xlf-heading"><div><h2>{aircraft?.callsign ?? 'Flight path'}</h2>
          <small>{aircraft ? [aircraft.registration,aircraft.hex.toUpperCase(),'B738'].filter(Boolean).join('  /  ') : 'BOEING 737-800'}</small></div>
          <strong role="status" className={tracking?'xlf-confirmed':''}>{running ? live.phase.toUpperCase() : selected?'PREVIEW':live?.phase.toUpperCase() ?? 'OFFLINE'}</strong></div>
        {point ? <AviationChart key={aircraft?.hex} initialMode="street" live={true} history={history}
          t={{latitudeDegrees:point.lat,longitudeDegrees:point.lon,headingDegrees:point.track,flightPathDegrees:Math.atan2(point.climbMps,point.speedMps)*180/Math.PI}}/> :
          <div className="xlf-empty"><Plane size={40} strokeWidth={1.2}/><b>Select an airborne flight</b>
            <span>Preview its reported position before moving the player aircraft.</span></div>}
        <div className="xlf-values">
          {[['ALTITUDE · FT MSL',feet(point)],['GROUND SPEED · KT',knots(point)],['TRUE TRACK · °',fmt(point?.track,1)],
            ['VERTICAL · FT/MIN', point ? fmt(point.climbMps*60/.3048) : '—']].map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}
        </div>
        <SystemsPanel point={target} sim={sim} active={!!tracking}/>
        {target && <footer>Estimated attitude · HDG {fmt(target.heading,1)}° · Pitch {fmt(target.pitch,1)}° · Bank {fmt(target.roll,1)}°</footer>}
        <footer>{target?'Commanded path · '+live!.delayMs/1000+' s delay':aircraft?'ADS-B snapshot · '+utc(aircraft.at):'ADS-B observations'}
          {live?.ageMs != null && ' · Last fix '+fmt(live.ageMs/1000,1)+' s ago'}
</footer>
      </section>
      <section className="xlf-sync">
        <div className="xlf-heading"><h2>X-Plane 12</h2><small>{sim.livePlugin?.state.toUpperCase() ?? 'NO LIVE PLUGIN'}{sim.simPaused?' · PAUSED':''}</small></div>
        <div className="xlf-checks">{checks.map(([ok,label])=><span key={label} className={ok?'xlf-check':''}>
          {ok?<CheckCircle2 size={15}/>:<Circle size={15}/>}{label}</span>)}</div>
        {tracking && <div className="xlf-player">
          <small>PLAYER READBACK</small>
          <p>{fmt(sim.telemetry.latitudeDegrees,5)}° / {fmt(sim.telemetry.longitudeDegrees,5)}°<br/>
            {fmt(sim.telemetry.altitudeFeet)} ft MSL · {fmt(sim.telemetry.headingDegrees,1)}°</p>
        </div>}
        {live?.message && <p role="alert">{live.message}</p>}
        {notice && <p role="alert">{notice.message}</p>}
        <p>{!connected ? 'Reconnect to the XMC server.' :
          live?.phase==='buffering' ? 'Validating the selected flight and buffering live positions…' :
          live?.phase==='positioning' ? 'Waiting for X-Plane to load scenery and confirm tracking…' :
          running ? 'Keep this browser tab open. Stopping requests a simulator pause. Reload the flight before resuming.' :
          !checks[0][0] ? 'Install the updated plugin and set XPLANE_TRANSPORT=native.' :
          !sim.outputEnabled ? 'Set XPLANE_OUTPUT_ENABLED=true and restart the server.' :
          !checks[2][0] ? profile.issue :
          sim.simPaused ? 'Simulator paused. Reload the flight before resuming. No automatic handoff.' :
          !ready ? 'Check simulator pause, motion control and other plugins using the player aircraft.' :
          'Sync moves the player aircraft. Stop requests a pause. Reload the flight before resuming.'}</p>
        {running ? <button className="xlf-stop" disabled={!live.owner} onClick={()=>send('live-stop')}><Square size={14}/>{live.owner ? 'Stop sync' : 'In use by another console'}</button>
          : <button className="xlf-start" disabled={!ready || !selected || busy} onClick={()=>send('live-start',hex)}>Start sync <ArrowRight size={16}/></button>}
        <footer>Simulation only. Orientation follows the flight path. Cockpit instruments may differ from ADS-B.</footer>
      </section>
    </div>
  </main>;
}
