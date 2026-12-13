import { useState } from 'react';
import { PlaneTakeoff } from 'lucide-react';
import type { FlightLeg, SimulatorStatus, RouteProgress } from '@xplane/shared';

const n = (v?: number | null, digits = 0) => (v == null ? '—' : v.toFixed(digits));
const percent = (v?: number | null) => (v == null ? '—' : n(v * 100) + '%');
export function PhysicsPanel({
  leg,
  sim,
  ready,
  launch,
}: {
  leg: FlightLeg;
  sim: SimulatorStatus;
  ready: boolean;
  launch: (options: { initialize: boolean; ground: boolean; native: boolean; fms: boolean }) => void;
}) {
  const [setup, setSetup] = useState(false);
  const [ground, setGround] = useState(false),
    [native, setNative] = useState(false),
    [fms, setFms] = useState(false);
  const caps = sim.telemetry.routeFeatures ?? 0;
  const taxi = leg.surface;
  const canTaxi = !!taxi && !!(caps & 4);
  const canLoad = !!(caps & 1) && !!leg.fms?.length;
  const t = sim.telemetry,
    plan = leg.plan;
  const initialize = t.routeCapability === 2 && setup;
  const issue = !t.routeCapability
    ? 'Install the current plugin and connect X-Plane.'
    : t.autopilotServosOn !== 0 || t.autothrottleOn !== 0
      ? 'Check telemetry. Turn off autopilot and autothrottle.'
      : !initialize && (t.onGround !== 1 || (t.groundSpeedKnots ?? 4) >= 4)
        ? 'Stop on the departure runway.'
        : '';
  return (
    <div className="xlf-physics">
      <h2>Physics flight</h2>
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
          <p>Normal speed · Engines running · Autopilot and autothrottle off at launch.</p>
          <div className="xlf-options">
            <label>
              <input
                type="checkbox"
                disabled={!canLoad}
                checked={fms}
                onChange={(e) => {
                  setFms(e.target.checked);
                  if (!e.target.checked) setNative(false);
                }}
              />
              Load FMS route
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!canLoad || !(caps & 2)}
                checked={native}
                onChange={(e) => {
                  setNative(e.target.checked);
                  if (e.target.checked) setFms(true);
                }}
              />
              Use native autopilot
            </label>
            {fms && (
              <p role="alert">
                This replaces the active flight plan.{' '}
                {native ? 'LNAV, VNAV and autothrottle require simulator confirmation.' : ''}
              </p>
            )}
            {!canLoad && <footer>Connect the updated plugin to load the FMS.</footer>}
            {leg.fms && (
              <details>
                <summary>{leg.fms.length} route fixes · preview</summary>
                <ol>
                  {leg.fms.map((fix, i) => (
                    <li key={i}>
                      {n(fix.lat, 3)}°, {n(fix.lon, 3)}° · {fix.altitude} ft
                    </li>
                  ))}
                </ol>
              </details>
            )}
            <label>
              <input
                type="checkbox"
                disabled={!canTaxi}
                checked={ground}
                onChange={(e) => {
                  setGround(e.target.checked);
                  setSetup(false);
                }}
              />
              Gate to gate
            </label>
            {taxi ? (
              <div className="xlf-taxi">
                {[taxi.outbound, taxi.inbound].map((l, i) => (
                  <div key={i}>
                    <small>
                      {i ? 'PARK' : 'PUSHBACK'} · {l.gate}
                    </small>
                    <span>{l.via.join(' → ') || 'Unnamed taxiways'}</span>
                  </div>
                ))}
                <footer>
                  Estimated gates from local scenery. Check taxi paths and clear traffic before starting.
                </footer>
              </div>
            ) : (
              <footer>{leg.surfaceError ?? 'No connected taxi route.'}</footer>
            )}
          </div>
          <p>
            {ground
              ? 'Start at ' + taxi?.outbound.gate + ' or load the gate below.'
              : 'Line up at the departure threshold or use automatic setup if available.'}
          </p>
          {t.routeCapability === 2 && (
            <label>
              <input type="checkbox" checked={setup} onChange={(e) => setSetup(e.target.checked)} />
              {ground ? 'Load departure gate' : 'Load departure runway'}
            </label>
          )}
          {initialize && <p role="alert">Starting replaces your current simulator flight.</p>}
          {issue && <p role="alert">{issue}</p>}
          <button
            className="xlf-start"
            disabled={
              !ready || !!issue || (ground && !canTaxi) || (fms && !canLoad) || (native && !(caps & 2))
            }
            onClick={() => {
              launch({ initialize, ground, native, fms });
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
      <div className="xlf-authority">
        <b>{p.guidance}</b>
        {p.gate && (
          <span>
            {p.gate} · {n(p.surfaceRemaining)} m remaining
          </span>
        )}
        {!!p.fmsCount && (
          <span>
            FMS · {t.routeLoaded ?? 0}/{p.fmsCount} fixes · Active leg {t.routeLeg || '—'}
          </span>
        )}
        {p.recovery && <span role="alert">Approach retry · {p.recovery}</span>}
      </div>
      <progress aria-label="Route progress" max={p.distanceM + p.remainingM} value={p.distanceM} />
      {(
        [
          [
            'Flight control',
            [
              ['LNAV', mode(1)],
              ['VNAV', mode(2)],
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
        Positive cross track is right of course. Positive vertical error means below guidance. The profile and
        landing review describe the archive.
      </footer>
    </div>
  );
}
