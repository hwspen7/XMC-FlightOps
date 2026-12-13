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
  launch: (initialize: boolean) => void;
}) {
  const [setup, setSetup] = useState(false);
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
          <p>
            X-Plane flies the route at normal speed. Start at the runway threshold with engines running,
            autopilot and autothrottle off.
          </p>
          {t.routeCapability === 2 && (
            <label>
              <input type="checkbox" checked={setup} onChange={(e) => setSetup(e.target.checked)} />
              Load departure runway
            </label>
          )}
          {initialize && <p role="alert">Starting replaces your current simulator flight.</p>}
          {issue && <p role="alert">{issue}</p>}
          <button
            className="xlf-start"
            disabled={!ready || !!issue}
            onClick={() => {
              launch(initialize);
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
  return (
    <div className="xlf-physics">
      <div className="xlf-heading">
        <h2>{p.stage}</h2>
        <small>
          PHYSICS FLIGHT · {Math.floor(p.elapsed / 60)} MIN{' '}
          {String(Math.floor(p.elapsed % 60)).padStart(2, '0')} S
        </small>
      </div>
      <progress aria-label="Route progress" max={p.distanceM + p.remainingM} value={p.distanceM} />
      {(
        [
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
            'Commanded inputs',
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
