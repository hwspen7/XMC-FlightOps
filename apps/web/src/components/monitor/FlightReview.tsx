import type { LivePoint, FlightLeg, SimulatorStatus, HistoricalWeather } from '@xplane/shared';
const fmt = (v: number | undefined, n = 1, unit = '') => (v == null ? '—' : v.toFixed(n) + unit);
const percent = (v: number) => fmt(v * 100, 0, '%');
function Metrics({ rows }: { rows: string[][] }) {
  return (
    <dl className="xc-metrics">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function SystemsPanel({
  point,
  sim,
  active,
}: {
  point?: LivePoint | null;
  sim: SimulatorStatus;
  active: boolean;
}) {
  const s = point?.systems;
  if (!s) return null;
  const mask =
    active && sim.telemetryFresh && sim.livePlugin?.state === 'tracking'
      ? sim.telemetry.systemsApplied
      : null;
  const groups = [
    ['Gear', 0, 2],
    ['Flaps', 2, 3],
    ['Spoilers', 5, 2],
    ['Lights', 7, 5],
    ['Engines', 12, 5],
    ['Gauges', 17, 5],
  ] as const;
  return (
    <div className="xc-panel">
      <div className="xlf-heading">
        <h2>Aircraft systems</h2>
        <small>MODEL ESTIMATES · {s.stage.toUpperCase()}</small>
      </div>
      <Metrics
        rows={[
          ['N1 / N2 · each', fmt(s.n1, 1, '%') + ' / ' + fmt(s.n2, 1, '%')],
          ['Thrust · each', fmt(s.thrustKN, 1, ' kN')],
          ['Throttle', percent(s.throttle)],
          ['IAS proxy', fmt(s.iasKt, 0, ' kt')],
          ['Gear', s.gear === 1 ? 'Down' : s.gear === 0 ? 'Up' : percent(s.gear)],
          ['Flap travel', percent(s.flap)],
          ['Speedbrake', percent(s.brake)],
          ['Spoilers', percent(s.spoiler)],
          ['Fuel flow · total', fmt(s.flowKgS * 3600, 0, ' kg/h')],
          ['Fuel used', fmt(s.burnedKg, 1, ' kg')],
          ['Fuel left', fmt(s.fuelKg, 0, ' kg')],
          ['Gross mass', fmt(s.massKg, 0, ' kg')],
          ['AP mode inferred', s.guidance],
          ['Lights on', ['NAV', 'BCN', 'STR', 'LDG', 'TAXI'].filter((_, i) => s.lights & (1 << i)).join(' ')],
        ]}
      />
      <footer>
        Estimated from motion. Equal engines, assumed zero-fuel mass 57,000 kg. No recorded cockpit settings.
        Guidance and fuel are display only.
      </footer>
      {sim.livePlugin?.ziboAutomation != null ? (
        <footer>Zibo cockpit estimates are display only. The aircraft manages its own instruments.</footer>
      ) : mask == null ? (
        <footer>Simulator readback unavailable during preview or without a compatible plugin.</footer>
      ) : (
        <div className="xc-read">
          <small>SIMULATOR · MATCHING DATAREFS</small>
          {groups.map(([name, bit, n]) => {
            const hits = Array.from({ length: n }, (_, i) => (mask >> (bit + i)) & 1).reduce(
              (a, b) => a + b,
              0,
            );
            return (
              <span key={name} className={hits === n ? 'xlf-confirmed' : ''}>
                {name} {hits}/{n}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
export function FlightReview({
  leg,
  weather,
  jump,
}: {
  leg: FlightLeg;
  weather?: HistoricalWeather[];
  jump?: (at: number) => void;
}) {
  const r = leg.route,
    l = leg.landing;
  if (!r) return null;
  const wind =
    l && weather?.length
      ? weather.reduce((a, b) => (Math.abs(a.at - l.at) < Math.abs(b.at - l.at) ? a : b)).winds[0]
      : undefined;
  const crosswind =
    l?.crosswind ??
    (wind && l?.bearing != null
      ? wind.speed * 1.943844 * Math.sin(((wind.direction - l.bearing) * Math.PI) / 180)
      : undefined);
  return (
    <div className="xc-panel">
      <div className="xlf-heading">
        <h2>Approach & landing</h2>
        <small>
          {r.aircraft} · {r.airline || 'UNKNOWN OPERATOR'}
        </small>
      </div>
      <b>
        {r.origin || 'Unknown departure'} → {r.destination || 'Unknown arrival'}
      </b>
      <footer>
        {r.departure
          ? 'Takeoff observed'
          : r.departureGap != null
            ? 'Takeoff uncertain (' + fmt(r.departureGap, 2, ' s') + ')'
            : 'Takeoff unconfirmed'}{' '}
        ·{' '}
        {r.arrival
          ? 'Landing observed'
          : r.arrivalGap != null
            ? 'Landing uncertain (' + fmt(r.arrivalGap, 2, ' s') + ')'
            : 'Landing unconfirmed'}{' '}
        · Largest gap {fmt(r.maxGap, 1, ' s')} · Airport and runway estimates
      </footer>
      {!l ? (
        <p>No usable air-to-ground transition. Contact and runway metrics withheld.</p>
      ) : (
        <>
          <Metrics
            rows={[
              ['Runway', l.runway ?? 'Unresolved'],
              ['Contact interval', fmt(l.bracket, 2, ' s')],
              ['Station from threshold', fmt(l.station, 0, ' m')],
              ['Centerline · +right', fmt(l.lateral, 1, ' m')],
              ['Station span', fmt(l.spread, 0, ' m')],
              ['Last airborne VS', fmt(l.sink, 0, ' fpm')],
              ['Flare candidate', fmt(l.flareSeconds, 1, ' s')],
              ['Flare height', fmt(l.flareHeight, 0, ' ft')],
              ['Deceleration', fmt(l.deceleration, 2, ' m/s²')],
              ['Roll sample', fmt(l.rollSeconds, 0, ' s')],
              ['Crosswind · +right', fmt(crosswind, 1, ' kt')],
              ['Energy loss proxy', fmt(l.energyLoss, 0, ' J/kg')],
            ]}
          />
          {l.station != null && (
            <footer>
              Estimated contact midpoint {fmt(l.lat, 5)}°, {fmt(l.lon, 5)}°
            </footer>
          )}
          {l.gates.length ? (
            <div className="xc-table">
              <table>
                <thead>
                  <tr>
                    {[
                      'Gate',
                      'Glide Δ',
                      'Lateral Δ',
                      'Axis Δ',
                      'Track Δ',
                      'GS',
                      'VS',
                      'Stability checks',
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {l.gates.map((g) => (
                    <tr key={g.height}>
                      <td>
                        {jump ? <button onClick={() => jump(g.at)}>{g.height} ft</button> : g.height + ' ft'}
                      </td>
                      <td>{fmt(g.vertical, 0, ' ft')}</td>
                      <td>{fmt(g.lateral, 0, ' m')}</td>
                      <td>{fmt(g.angle, 2, '°')}</td>
                      <td>{fmt(g.trackError, 1, '°')}</td>
                      <td>{fmt(g.speed, 0, ' kt')}</td>
                      <td>{fmt(g.sink, 0, ' fpm')}</td>
                      <td className={g.flags.length ? '' : 'xlf-confirmed'}>
                        {g.flags.join(', ') || 'Within limits'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No usable approach gates. Runway geometry or sampling is insufficient.</p>
          )}
          <footer>
            Geometric 3° path at 50 ft over threshold and runway axis, independent of ILS. Energy uses ground
            speed from highest available gate.{' '}
            {l.crosswind != null ? 'Trace wind' : wind ? 'Modeled surface wind' : 'Wind unavailable'}.
            Touchdown load unavailable. Dashes indicate insufficient evidence.
          </footer>
        </>
      )}
    </div>
  );
}

export function RouteProfile({ leg, at }: { leg: FlightLeg; at: number }) {
  const top = Math.max(100, ...leg.preview.map((p) => p.mslM));
  const base = Math.min(0, ...leg.preview.map((p) => p.mslM));
  const x = (t: number) => (600 * (t - leg.start)) / (leg.end - leg.start);
  const y = (p: LivePoint) => 53 - (48 * (p.mslM - base)) / (top - base);
  const profile = leg.preview.map((p) => x(p.at) + ',' + y(p)).join(' ');
  return (
    <>
      <div className="xc-scale">
        <small>MSL PROFILE · {Math.round(top / 0.3048).toLocaleString()} FT SCALE</small>
        <small>
          {Math.ceil((leg.end - leg.start) / 60000)} MIN · {leg.count.toLocaleString()} FIXES
        </small>
      </div>
      <svg
        role="img"
        aria-label="Altitude profile and replay cursor"
        viewBox="0 0 600 58"
        preserveAspectRatio="none"
        className="xc-profile"
      >
        <path d="M0 5H600 M0 29H600 M0 53H600" stroke="#204159" strokeDasharray="3 4" />
        <polygon points={'0,54 ' + profile + ' 600,54'} fill="#1d9fb629" />
        <polyline points={profile} stroke="#63d8e9" strokeWidth="1.6" fill="none" />
        {leg.landing?.gates.map((g) => (
          <circle
            key={g.height}
            cx={x(g.at)}
            cy={y(leg.preview.reduce((a, b) => (Math.abs(a.at - g.at) < Math.abs(b.at - g.at) ? a : b)))}
            r="2.5"
            fill="#68e8bd"
          >
            <title>{g.height} ft approach gate</title>
          </circle>
        ))}
        <line x1={x(at)} x2={x(at)} y1="0" y2="57" stroke="#ffcb77" strokeWidth="2" />
      </svg>
    </>
  );
}
