import {IncidentEditor,IncidentStatus,incidentIssue} from './Incidents';
import type {IncidentPlan,IncidentCase} from '@xplane/shared';
import { useState } from 'react';
import { PlaneTakeoff } from 'lucide-react';
import type { FlightEvidence, FlightLeg, SimulatorStatus, RouteProgress } from '@xplane/shared';

const n = (v?: number | null, digits = 0) => (v == null ? '—' : v.toFixed(digits));
const percent = (v?: number | null) => (v == null ? '—' : n(v * 100) + '%');
export function PhysicsPanel({
  leg,
  sim,
  ready,
  launch,record,weatherEnabled,
}: {
  leg: FlightLeg;
  sim: SimulatorStatus;
  ready: boolean;
  record:IncidentCase;weatherEnabled?:boolean;
  launch: (options: { armedFailures?:boolean; incident?:IncidentPlan; initialize: boolean; historicalTime: boolean; native: boolean; fms: boolean }) => void;
}) {
  const [incident,setIncident]=useState<IncidentPlan|undefined>(leg.scenarioId?{mode:'historical',caseId:leg.scenarioId}:undefined),[armed,arm]=useState(false);
  const [setup, setSetup] = useState(false);
  const [historicalTime,setHistoricalTime] = useState(false),
    [native, setNative] = useState(false),
    [fms, setFms] = useState(true);
  const caps = sim.telemetry.routeFeatures ?? 0;
  const autoDiversion=incident?.mode==='scheduled' && incident.automaticDiversion;
  const canLoad = !autoDiversion && !!(caps & 1) && !!leg.fms?.length;
  const t = sim.telemetry,
    plan = leg.plan;
  const initialize = t.routeCapability === 2 && setup;
  const missingFeedback=t.routeHold==null||t.routeClockReady!==1||t.routeSimTimeSec==null||
    t.routeSceneryStatus==null||t.routeTrimReady==null||t.routeMcpReady!==1;
  const issue = (autoDiversion&&weatherEnabled?"Switch to simulator weather before starting.":"") || (leg.scenarioId&&leg.scenarioId!==record.id?'Load the new case route or reselect its record.':'') || incidentIssue(incident,t) || (incident&&!armed?"Arm the selected scenario before starting.":"") || (
    t.routeChecks == null
      ? 'Update the simulator plugin to enable flight verification.'
      : missingFeedback
        ? 'Waiting for protocol 7 physics feedback and MCP readiness.'
      : t.rollOverrideState||t.pitchOverrideState||t.rudderOverrideState
        ? 'Another controller owns the flight controls.'
      : (t.routeChecks & 25) !== 17
        ? 'Check simulator input and flight path overrides.'
        : !t.routeCapability
          ? 'Install the current plugin and connect X-Plane.'
          : t.autopilotServosOn !== 0 || t.autothrottleOn !== 0
            ? 'Check telemetry. Turn off autopilot and autothrottle.'
            : !initialize && (t.onGround !== 1 || (t.groundSpeedKnots ?? 4) >= 4)
              ? 'Stop on the departure runway.'
              : '');
  return (
    <div className="xlf-physics">
      {!leg.plannedMission&&<h2>Physics flight</h2>}
      <p>Automatic landing · low-speed pilot handover · manual runway exit.</p>
      {!plan ? (
        <p>{leg.planError ?? 'No matching runway pair.'}</p>
      ) : (
        <>
          <div className="xlf-pair">
            {[plan.departure, plan.arrival].map((r, i) => (
              <div key={i}>
                <small>{i ? 'ARRIVE' : 'DEPART'}</small>
                <b>{r.name}</b>
                <small>
                  {n(r.course, 1)}°T · {n(r.length)} m
                </small>
              </div>
            ))}
          </div>
          <p>Remain ready to take control after landing. Normal handover occurs before the runway exit.</p>
          <p>Autonomous · 1× · View only. MCP targets follow XMC guidance. Engines running, AP and A/T off at launch.</p>
          <div className="xlf-options">
            <label>
              <input
                type="checkbox"
                disabled={!canLoad}
                checked={fms && canLoad}
                onChange={(e) => {
                  setFms(e.target.checked);
                  if (!e.target.checked) setNative(false);
                }}
              />
              Load FMS / ND route (recommended)
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!!incident || !canLoad || !(caps & 2)}
                checked={native}
                onChange={(e) => {
                  setNative(e.target.checked);
                  if (e.target.checked) setFms(true);
                }}
              />
              Use native LNAV/VNAV when verified (optional)
            </label>
            {fms && canLoad && (
              <p role="alert">
                This replaces the active flight plan.{' '}
                {native ? 'LNAV, VNAV and autothrottle require simulator confirmation.' : ''}
              </p>
            )}
            {!canLoad && !autoDiversion && <footer>Connect the updated plugin to load the FMS.</footer>}
            {leg.fms && (
              <details>
                <summary>{leg.fms.length} route fixes · preview</summary>
                <ol>
                  {leg.fms.map((fix, i) => (
                    <li key={i}>
                      {fix.ident&&fix.ident+' · '}{n(fix.lat, 3)}°, {n(fix.lon, 3)}° · {fix.altitude} ft
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {!leg.plannedMission&&<label><input type="checkbox" disabled={t.routeEnvironmentReady!==1} checked={historicalTime} onChange={e=>setHistoricalTime(e.target.checked)} /> Historical departure date / UTC daylight</label>}
            {leg.sceneryCoverage && <footer>Default scenery tiles: {leg.sceneryCoverage.checked-leg.sceneryCoverage.missing.length}/{leg.sceneryCoverage.checked} present. {leg.sceneryCoverage.scope} {leg.sceneryCoverage.missing.slice(0,12).join(' ')}</footer>}
          </div>
          <p>Line up at the departure threshold or use automatic runway setup if available.</p>
          {t.routeCapability === 2 && (
            <label>
              <input type="checkbox" checked={setup} onChange={(e) => setSetup(e.target.checked)} />
              Load departure runway
            </label>
          )}
          <IncidentEditor record={record} leg={leg} t={t} plan={incident} armed={armed} arm={arm} change={next=>{
            setIncident(next);arm(false);if(next)setNative(false);
          }}/>
          {autoDiversion&&<p role="alert">Automatic rerouting uses simulator weather and leaves the FMS unchanged. Disable historical weather to start.</p>}
          {initialize && <p role="alert">Starting replaces your current simulator flight.</p>}
          {issue && <p role="alert">{issue}</p>}
          <button
            className="xlf-start"
            disabled={
              !ready || !!issue || (native && (!canLoad || !(caps & 2)))
            }
            onClick={() => {
              arm(false);launch({ incident,armedFailures:armed,initialize, historicalTime:!leg.plannedMission&&historicalTime, native: native && canLoad, fms: fms && canLoad });
              setSetup(false);
            }}
          >
            <PlaneTakeoff size={16} />
            Fly route
          </button>
          <footer>
            Experimental · Monitor the flight. Stop requests a pause. No timeline jumps or speed changes.
          </footer>
        </>
      )}
    </div>
  );
}
export function PhysicsReadout({ progress: p, sim }: { progress: RouteProgress; sim: SimulatorStatus }) {
  const t = sim.telemetry,
    u = p.inputs;
  const bits = t.routeNavBits ?? 0;
  const coupled = t.routeDirector === 2 || t.routeDirector === 1;
  const mode = (bit: number) => (bits & bit ? 'Captured' : p.apRequested ? 'Requested' : 'Off');
  return (
    <div className="xlf-physics">
      <div className="xlf-heading">
        <h2>{p.stage}</h2>
        <small>
          PHYSICS FLIGHT · {Math.floor(p.elapsed / 60)} MIN{' '}
          {String(Math.floor(p.elapsed % 60)).padStart(2, '0')} S
        </small>
      </div>
      {p.propulsion&&<b>Propulsion · {p.propulsion}</b>}
      {p.aircraftHealth&&<div className="xlf-authority"><b>Measured aircraft systems</b><span>Electrical · {p.aircraftHealth.electrical} · Hydraulic 1/2 · {p.aircraftHealth.hydraulic1}/{p.aircraftHealth.hydraulic2}</span><span>Cabin · {p.aircraftHealth.pressurization} · Gear · {p.aircraftHealth.gear??'unknown'} · Flap · {p.aircraftHealth.flap??'unknown'}</span><span>Mass · {n(p.aircraftHealth.performance.massKg)} kg ({p.aircraftHealth.performance.massSource}) · Fuel · {n(p.aircraftHealth.performance.fuelKg??undefined)} kg</span>{!!p.aircraftHealth.flags.length&&<span role="alert">{p.aircraftHealth.flags.join(' · ')}</span>}</div>}
      {p.incident&&<IncidentStatus report={p.incident}/>}
      <div className="xlf-authority">
        <b>{p.guidance}</b>
        {t.routeSceneryStatus!=null && <span>Terrain probe · {['No hit','Land','Water'][t.routeSceneryStatus] ?? 'Unknown'} · Historical clock {t.routeEnvironmentSet===1?'applied':'off'}</span>}
        {!!p.fmsCount && (
          <span>
            FMS · {t.routeLoaded ?? 0}/{p.fmsCount} fixes · Active leg {t.routeLeg || '—'}
          </span>
        )}
        {!!p.fmsCount && t.routeFmsVerticalBlocked===1 && <span role="alert">FMS vertical profile differs · native VNAV inhibited · fix {(t.routeFmsAltitudeIndex??-1)+1}: planned {n(t.routeFmsAltitudeExpected)} ft / native {n(t.routeFmsAltitudeActual)} ft · {n(t.routeFmsAltitudeDelta)} ft delta · {n(t.routeFmsAltitudeEvents)} changes</span>}
        {t.routeTrimReady!=null && <span>Pitch trim · {n(t.elevatorTrimRatio,3)} · {t.routeTrimReady===0?'Unavailable':['Standby','Monitoring','Tracking','Limited','Inhibited'][t.routeTrimState??0]??'Unknown'} · {n(t.routeTrimWrites)} verified writes</span>}
        {t.routeMcpReady === 1 && <span>MCP · IAS {n(t.routeMcpSpeed)} kt · ALT {n(t.routeMcpAltitude)} ft · HDG {n(t.routeMcpHeading)}°M · V/S {n(t.routeMcpVertical)} fpm · {t.routeMcpStatus === 15 ? 'Verified' : 'Awaiting readback'}</span>}
        {p.approachChecks && <span role="alert">Approach · {p.approachChecks.join(' · ')}</span>}
        {p.releaseReason && <span>AP release · {p.releaseReason}</span>}
        {p.rolloutControl&&<span>Rollout · deceleration {n(p.rolloutControl.decelMps2,2)} / {n(p.rolloutControl.targetDecelMps2,2)} m/s² · predicted stop margin {n(p.rolloutControl.stopMarginM)} m · brake {n(p.inputs.brakes*100)}% · spoiler {n(p.inputs.spoiler*100)}% · reverse {n((p.inputs.reverse??0)*100)}% · {t.routeReverseReady===0?'Unavailable':['Stowed','Deploying','Deployed','Inhibited','Stowing','Readback fault'][t.routeReverseState??0]??'Unknown'} · left/right doors {n(t.routeReverseLeft==null?null:t.routeReverseLeft*100)}/{n(t.routeReverseRight==null?null:t.routeReverseRight*100)}%</span>}
        {p.handoverDwellSeconds!=null&&<span>Pilot handover · measured readiness {n(p.handoverDwellSeconds,2)} s / 0.5 s · manual runway exit</span>}
        {p.exitGuidance&&<span>Runway exit · {p.exitGuidance.name} · {p.exitGuidance.phase} · entry {n(p.exitGuidance.gapM)} m ahead · target ground speed {n(p.exitGuidance.targetMps*1.94384449)} kt · {p.exitGuidance.candidates} candidate exits</span>}
        {p.fmsOriginalOnly&&<span role="alert">Original FMS retained · active feedback route replanned</span>}
        {t.routeCockpitAxisMask!=null&&<span>Cockpit axes {t.routeCockpitAxisMask}/7 · linked yoke roll/pitch {n(t.routeLinkedYokeRoll,2)}/{n(t.routeLinkedYokePitch,2)} · tiller {t.routeTillerOwned===1?'owned':t.routeTillerConflict===1?'conflict':'released'} {n(t.routeTillerDemand,1)}° / {n(t.routeTillerActual,1)}° observed</span>}
        {t.routeLandingSwitchCount!=null&&<span>Landing lights · switch readback {n(t.routeLandingSwitchMatched)}/{n(t.routeLandingSwitchCount)} · emitted {percent(t.routeLandingBrightness)} · nav {percent(t.routeNavBrightness)} · taxi {percent(t.routeTaxiBrightness)}</span>}
        {p.recovery && <span role="alert">Approach retry · {p.recovery}</span>}
      </div>
      <progress aria-label="Route progress" max={p.distanceM + p.remainingM} value={p.distanceM} />
      {(
        [
          [
            'Flight control',
            [
              ['LNAV', mode(1)],
              [
                'Vertical mode',
                t.routeVertical === 3
                  ? 'Altitude hold'
                  : t.routeVertical === 1
                    ? 'VNAV path'
                    : t.routeVertical === 2
                      ? 'VNAV speed'
                      : p.apRequested
                        ? 'Requested'
                        : 'Off',
              ],
              ['FMS lateral integrity', !p.fmsCount ? '—' : (t.routeChecks ?? 0) & 2 ? 'Verified' : 'Pending'],
              ['FMS vertical compatibility', !p.fmsCount || t.routeFmsVerticalBlocked==null ? '—' : t.routeFmsVerticalBlocked===1 ? 'Diverged · AP inhibited' : (t.routeChecks??0)&2 ? 'Verified' : 'Pending'],
              ['Path override', t.routeChecks == null ? '—' : t.routeChecks & 1 ? 'Off' : 'Conflict'],
              ['Parking brake', t.routeChecks == null ? '—' : t.routeChecks & 4 ? 'Set' : 'Released'],
              ['Projected clearance · m', n(p.clearanceM)],
              ['Autothrottle', bits & 4 ? 'Active' : mode(4)],
              ['AP servos', t.autopilotServosOn === 1 ? 'On' : 'Off'],
              ['Peak thrust · kN', n(p.maxThrust, 1)],
              ['Thrust response', p.maxThrust ? n(p.response, 2) + '×' : '—'],
            ],
          ],
          [
            'Route guidance',
            [
              ['Remaining · NM', n(p.remainingM / 1852, 1)],
              ['Cross track · m', n(p.lateralM)],
              ['Vertical error · ft', n(p.verticalM / 0.3048)],
              ['Target IAS · kt', n(p.targetKt)],
              ['Target pitch', n(p.targetPitch, 1) + '°'],
              ['Target bank', n(p.targetBank, 1) + '°'],
            ],
          ],
          [
            'Simulator measurements',
            [
              ['IAS · kt', n(t.indicatedAirspeedKnots)],
              ['AGL · ft', n(t.aglFeet)],
              ['N1 · L / R %', n(t.n1LeftPercent, 1) + ' / ' + n(t.n1RightPercent, 1)],
              ['N2 · L / R %', n(t.n2LeftPercent, 1) + ' / ' + n(t.n2RightPercent, 1)],
              ['Gross · kg', n(t.grossWeightKg)],
              ['Fuel · kg', n(t.fuelWeightKg)],
              ['Fuel used · kg', n(p.fuelUsed, 1)],
              ['Load · g', n(t.normalLoadG, 2)],
              ['Flaps', percent(t.flapDeployRatio)],
              [
                'Gear · N / L / R',
                [t.gearDeploy0Ratio, t.gearDeploy1Ratio, t.gearDeploy2Ratio].map(percent).join(' / '),
              ],
              ['Speedbrake', percent(t.speedbrakeRatio)],
              ['Throttle', percent(t.throttleRatio)],
            ],
          ],
          [
            coupled ? 'Feedback targets · axes and throttle released to X-Plane' : 'Commanded inputs',
            [
              ['Pitch', percent(u.pitch)],
              ['Roll', percent(u.roll)],
              ['Yaw', percent(u.yaw)],
              ['Throttle', percent(u.throttle)],
              ['Brakes', percent(u.brakes)],
              ['Gear', u.gear ? 'Down' : 'Up'],
              ['Flaps', percent(u.flap)],
              ['Spoiler', percent(u.spoiler)],
            ],
          ],
        ] as const
      ).map(([title, values]) => (
        <div key={title}>
          <h3>{title}</h3>
          <div className="xlf-values">
            {values.map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
        </div>
      ))}
      <footer>
        Clearance samples the next 12 seconds along the current velocity vector. Terrain samples can be
        unavailable and exclude traffic. Positive cross track
        is right of course. Positive vertical error means below guidance. The profile and landing review
        describe the archive.
      </footer>
    </div>
  );
}

export function FlightResult({ report: r }: { report: FlightEvidence }) {
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
    a.download = 'flight-' + r.session + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const landing=r.flightQuality?.landingQualification;
  const plan=r.missionExecution?.plan, nav=plan?.airwayPlan, procedures=nav?.procedures;
  const feedback=r.feedbackDiagnostics, terminal=feedback?.terminalNativeDetail;
  const watchdog=['unspecified','callback entry checks failed','delivery state invalid','command or clock invalid',
    'observation deadline expired','clock or authority changed','motion command timed out','unsafe stationary restart'];
  const fmsAudit=r.feedbackDiagnostics?.terminalNativeDetail?.routeFmsAltitudeEvents!=null?r.feedbackDiagnostics.terminalNativeDetail:r.feedbackDiagnostics?.fmsAltitudeAudit;
  return (
    <section className="xlf-physics xlf-report" aria-label="Last flight report">
      <small>LAST PHYSICS FLIGHT · {r.callsign}{r.playerModel && ' · ' + r.playerModel}</small>
      <h2>
        {!r.completed
          ? 'Interrupted'
          : !r.stopConfirmed || r.gaps.length || landing?.status!=='pass'
            ? 'Completed · review needed'
            : 'Completed · landing qualified'}
      </h2>
      <p>
        {r.departure} → {r.arrival}
      </p>
      <p>{r.message}</p>
      {plan&&<p>Route source · {procedures&&nav
        ? 'AIRAC '+nav.cycle+' · SID '+procedures.sid+' · '+nav.airways.join(' / ')+' · STAR '+procedures.star+' · APP '+procedures.approach
        : nav?'AIRAC '+nav.cycle+' · airways with synthetic terminals':'Generated geometry'}
        {r.missionExecution?.replanDetected&&' · Replanned in flight'}</p>}
      {terminal?.routeFault===7&&terminal.routeWatchdogDetail!=null&&<p role="alert">
        Command watchdog · {watchdog[terminal.routeWatchdogDetail]??'unknown'}
        {terminal.routeWatchdogDetail>=2&&terminal.routeWatchdogDetail<=5&&
         ' · callback wait '+n(terminal.routeStallWaitMs)+' ms · command age '+n(terminal.routeStallAgeMs)+' ms'}
      </p>}
      {!!feedback?.callbackEvents?.length&&<p>Callback recoveries confirmed · {feedback.callbackRecoveries??0} · Last event · {feedback.callbackEvents.at(-1)?.action}</p>}
      <p role={landing?.status==='fail'?'alert':undefined}>Landing quality · {landing?.status.toUpperCase()??'UNVERIFIED'}{r.flightQuality?.landingControlRevision?' · '+r.flightQuality.landingControlRevision:''}</p>
      {!!landing?.failures.length&&<p role="alert">{landing.failures.join(' · ')}</p>}
      {!!landing?.missing.length&&<p>{landing.missing.join(' · ')}</p>}
      <p>LD-12 rollout evidence · {r.flightQuality?.landingRolloutQualification?.status.toUpperCase()??'UNVERIFIED'} · {r.flightQuality?.landingRolloutEvidence?.samples.length??0} recorded observations · terminal snapshot {r.flightQuality?.landingRolloutEvidence?.terminal?'present':'pending or unavailable'}</p>
      {r.incident&&<IncidentStatus report={r.incident}/>}
      <b>{r.pilotHandoverConfirmed ? (r.surfaceMode==='runway-to-pilot'?'Pilot control restored · Manual runway exit':'Runway vacated · Pilot control restored') : r.stopConfirmed ? (r.completed?'Terminal stop confirmed':'Automatic control stopped · flight interrupted') : r.pauseReleaseConfirmed ? 'Pause and control release verified · terminal stop incomplete' : 'Pause or release unconfirmed'}</b>
      {r.terminalMotion&&<p>Terminal aircraft · {r.terminalMotion.state.replaceAll('-',' ')} · measured ground speed {n(r.terminalMotion.groundSpeedKt,1)} kt · simulator {r.terminalMotion.paused===null?'unverified':r.terminalMotion.paused?'paused':'running'}</p>}
      {!r.terminalMotion&&!r.completed&&r.flightQuality?.landingRolloutEvidence?.terminal&&<p>Terminal aircraft · {r.flightQuality.landingRolloutEvidence.terminal.ground===1?'on ground':'airborne or unverified'} · measured ground speed {n(r.flightQuality.landingRolloutEvidence.terminal.speedKt??undefined,1)} kt · simulator {r.flightQuality.landingRolloutEvidence.terminal.paused?'paused':'not paused'}</p>}
      {r.runwayExit&&<p>Selected runway exit · {r.runwayExit.exit??'unverified'} · Pilot handover {r.pilotHandoverConfirmed?'verified':'unconfirmed'}</p>}
      {r.flightQuality?.recoveryFlightQualification&&<p>Continuous simulator recovery evidence · {r.flightQuality.recoveryFlightQualification.status.toUpperCase()} · {r.flightQuality.recoveryFlightEvidence?.samples.length??0} observations</p>}
      {r.normalRecovery&&<p>Automatic recovery · {r.normalRecovery.attempts} go-arounds · {r.originalArrival?'original '+r.originalArrival+' → ':''}{r.arrival}{r.normalRecovery.fmsOriginalOnly?' · cockpit FMS original route only':''}{r.normalRecovery.decisions.map(d=>' · '+d.action+' '+d.selected).join('')}</p>}
      {r.flightQuality?.cockpitIntegration&&<p>Cockpit integration · linked-yoke observations {r.flightQuality.cockpitIntegration.linkedYokeSamples} · landing switch array matched {r.flightQuality.cockpitIntegration.landingArrayMatchedSamples}/{r.flightQuality.cockpitIntegration.landingArraySamples} · actual steering samples {r.flightQuality.cockpitIntegration.actualTillerSamples??0} · steering conflict samples {r.flightQuality.cockpitIntegration.tillerConflictSamples}</p>}
      {r.reverseStowConfirmed!=null&&<p>Independent reverser stow · {r.reverseStowConfirmed?'verified':'unconfirmed'}</p>}
      <details>
        <summary>
          {r.samples} samples · {r.stages.length} stage changes
        </summary>
        <p>
          Peak acknowledgement age {Math.max(r.maxAckMs,feedback?.peakAckAgeMs??0)} ms · {r.terrainSamples} airborne frames with terrain data
        </p>
        <p>
          FMS {!r.fmsExpected ? 'off' : r.verified ? 'lateral route verified' : 'unverified'} · Native AP{' '}
          {r.nativeSeconds.toFixed(1)} s {r.nativeRelease && ' · ' + r.nativeRelease}
        </p>
        {r.fmsExpected>0 && fmsAudit?.routeFmsVerticalBlocked!=null && <p role={fmsAudit.routeFmsVerticalBlocked===1?'alert':undefined}>FMS vertical profile · {fmsAudit.routeFmsVerticalBlocked===1?'Diverged · native VNAV inhibited':'No observed divergence'} · {n(fmsAudit.routeFmsAltitudeEvents)} changes{(fmsAudit.routeFmsAltitudeIndex??-1)>=0 && ` · Fix ${(fmsAudit.routeFmsAltitudeIndex??-1)+1}: ${n(fmsAudit.routeFmsAltitudeExpected)} → ${n(fmsAudit.routeFmsAltitudeActual)} ft (${n(fmsAudit.routeFmsAltitudeDelta)} ft delta)`}</p>}
        <p>
          {r.approachCount} final approaches
        </p>
        {r.flightQuality && <div>
          <p>Flight quality · {Object.keys(r.flightQuality.phases).length} phases · {r.flightQuality.derotationSource??'Derotation unverified'} {n(r.flightQuality.derotationSeconds,2)} s</p>
          {r.flightQuality.touchdown && <p>Touchdown pitch {n(r.flightQuality.touchdown.pitchDeg,1)}° · bank {n(r.flightQuality.touchdown.bankDeg,1)}° · sink {n(r.flightQuality.touchdown.sinkFpm)} fpm · normal load {n(r.flightQuality.touchdown.normalG,2)} G</p>}
          {r.flightQuality.trim && <p>Pitch trim {n(r.flightQuality.trim.minRatio,3)}–{n(r.flightQuality.trim.maxRatio,3)} · {r.flightQuality.trim.verifiedWrites} verified writes</p>}
          {r.flightQuality.warnings.length>0 && <p>{r.flightQuality.warnings.join(' · ')}</p>}
        </div>}
        {r.touchdown && (
          <p>
            First ground sample {n(r.touchdown.along)} m past threshold, {n(r.touchdown.lateral, 1)} m signed
            offset · last airborne VS {n(r.touchdown.sinkFpm)} fpm · {r.touchdown.intervalMs} ms contact
            bracket
          </p>
        )}
        <ol>
          {r.stages.map((s, i) => (
            <li key={i}>
              {(s.time / 1000).toFixed(1)} s · {s.name}
            </li>
          ))}
        </ol>
      </details>
      {r.gaps.length > 0 && <p role="alert">{r.gaps.join(' · ')}</p>}
      <button type="button" onClick={download}>
        Download flight report
      </button>
    </section>
  );
}
