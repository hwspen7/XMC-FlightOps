import { useMemo, useState } from 'react';
import { compareRoutes, type RouteComparison } from '../../telemetry/routeComparison';
import {
  compareReviews,
  defaults,
  reviewCsv,
  reviewFlight,
  type Review,
  type ReviewLimits,
  type RunwayRef,
} from '../../telemetry/engineering';
import { finite, importFlightFile, type FlightPackage } from '../../telemetry/flightPackage';
import '../../styles/engineering.css';

const fmt = (v: unknown, n = 2) => (finite(v) ? v.toFixed(n) : '—');
const pct = (n: number, d: number) => (d ? fmt((n * 100) / d, 1) + '%' : '—');
const stamp = (ms: number) =>
  Math.abs(ms) <= 8.64e15
    ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    : 'Unknown time';
const clock = (duration: number) => {
  const seconds = Math.round(duration * 1000) / 1000;
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
};
function save(name: string, text: string, type: string) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function Profile({ r, cursor, pick }: { r: Review; cursor: number; pick: (i: number) => void }) {
  const keys = r.driven ? (['error'] as const) : (['alt', 'energy'] as const);
  const values = r.profile.flatMap((p) => keys.map((key) => p[key])).filter(finite);
  if (!values.length) return <p>Profile unavailable for this recording.</p>;
  const low = Math.min(...values),
    high = Math.max(...values),
    span = Math.max(high - low, 1);
  const x = (at: number) => 58 + ((at - r.start) * 896) / Math.max(1, r.end - r.start);
  const y = (v: number) => 145 - ((v - low) * 120) / span;
  return (
    <article className="eng-profile">
      <div className="eng-line">
        <h3>{r.driven ? 'Horizontal tracking error · m' : 'Altitude and specific energy height · ft'}</h3>
        <span>
          <b>{r.driven ? 'Horizontal error' : 'MSL altitude'}</b>
          {!r.driven && <em>Energy height</em>}
        </span>
      </div>
      <svg
        viewBox="0 0 980 176"
        role="img"
        aria-label="Flight profile with linked time cursor"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect(),
            px = ((e.clientX - box.left) * 980) / box.width;
          pick(r.profile.reduce((a, b) => (Math.abs(x(a.at) - px) < Math.abs(x(b.at) - px) ? a : b)).index);
        }}
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line stroke="#294459" x1="58" x2="954" y1={y(low + f * span)} y2={y(low + f * span)} />
            <text x="50" y={y(low + f * span) + 4} textAnchor="end">
              {fmt(low + f * span, span < 10 ? 2 : 0)}
            </text>
            <text x={58 + 896 * f} y="167" textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}>
              {clock(((r.end - r.start) * f) / 1000)}
            </text>
          </g>
        ))}
        {keys.map((key, j) => {
          let line = '',
            join = false;
          for (const p of r.profile) {
            const v = p[key];
            if (!finite(v)) {
              join = false;
              continue;
            }
            line += (join && !p.breakBefore ? 'L' : 'M') + x(p.at).toFixed(2) + ' ' + y(v).toFixed(2) + ' ';
            join = true;
          }
          return <path d={line} key={key} stroke={j ? '#efb866' : '#62dbec'} strokeWidth="2" fill="none" />;
        })}
        <line x1={x(cursor)} x2={x(cursor)} y1="10" y2="150" stroke="white" strokeDasharray="4 3" />
      </svg>
      <small>
        Click to inspect a time. Display sampled for readability. Calculations use every valid observation.
      </small>
    </article>
  );
}

function Settings({ value, onChange }: { value: ReviewLimits; onChange: (v: ReviewLimits) => void }) {
  const [error, setError] = useState('');
  return (
    <form
      className="eng-limits"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const next = {
          sink: Number(data.get('sink')),
          bank: Number(data.get('bank')),
          tolerance: Number(data.get('tolerance')),
          target: data.get('target') ? Number(data.get('target')) : null,
          gear: data.has('gear'),
        };
        if (next.target != null && next.target <= next.tolerance) {
          setError('Choose an IAS target above the tolerance.');
          return;
        }
        setError('');
        onChange(next);
      }}
    >
      {(
        [
          ['sink', 'Sink · ft/min', 1, 10000],
          ['bank', 'Bank · °', 1, 90],
          ['target', 'Target IAS · kt', 1, 500],
          ['tolerance', 'IAS ± kt', 0, 100],
        ] as const
      ).map(([field, label, min, max]) => (
        <label key={field}>
          {label}
          <input
            type="number"
            name={field}
            min={min}
            max={max}
            required={field !== 'target'}
            placeholder="Optional"
            defaultValue={value[field] ?? ''}
          />
        </label>
      ))}
      <label>
        <input type="checkbox" name="gear" defaultChecked={value.gear} /> Check gear
      </label>
      <button>Apply settings</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}

function Pages<T>({ rows, render }: { rows: T[]; render: (row: T, i: number) => React.ReactNode }) {
  const [page, setPage] = useState(0);
  const start = Math.min(page, Math.max(0, Math.ceil(rows.length / 40) - 1)) * 40;
  return (
    <>
      {rows.slice(start, start + 40).map((r, i) => render(r, start + i))}
      {rows.length > 40 && (
        <tr>
          <td colSpan={12}>
            <button disabled={!start} onClick={() => setPage(start / 40 - 1)}>
              Previous
            </button>{' '}
            {start + 1}–{Math.min(rows.length, start + 40)} of {rows.length}{' '}
            <button disabled={start + 40 >= rows.length} onClick={() => setPage(start / 40 + 1)}>
              Next
            </button>
          </td>
        </tr>
      )}
    </>
  );
}

export function EngineeringReview({
  archive,
  runway,
  index,
  pick,
}: {
  archive: FlightPackage;
  runway: RunwayRef | null;
  index: number;
  pick: (i: number) => void;
}) {
  const [limits, setLimits] = useState(defaults);
  const [baseline, setBaseline] = useState<FlightPackage | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [geometry, setGeometry] = useState<RouteComparison | null>(null);
  const [routeMode, setRouteMode] = useState(false);
  const [filter, setFilter] = useState('All');
  const r = useMemo(() => reviewFlight(archive, limits, runway), [archive, limits, runway]);
  const b = useMemo(
    () => (baseline ? reviewFlight(baseline, limits, runway) : undefined),
    [baseline, limits, runway],
  );
  const diff = b && !geometry ? compareReviews(r, b) : undefined;
  const q = r.quality,
    stem = 'XMC-Review-' + r.start;
  const jump = (i: number | null, label?: string) =>
    i == null ? (
      '—'
    ) : (
      <button className="eng-time" onClick={() => pick(i)}>
        {label ?? clock((archive.samples[i].at - r.start) / 1000)}
      </button>
    );
  const sections = ['All', ...new Set(r.metrics.map((m) => m.group))];
  return (
    <div className="eng">
      <div className="eng-line">
        <div>
          <small>
            {r.driven ? 'PATH REPRODUCTION' : 'SIMULATOR FLIGHT'} · {r.aircraft} ·{' '}
            {r.modes.join(' / ').toUpperCase()}
          </small>
          <h2>Engineering review</h2>
          <span>
            {stamp(r.start)} · {r.samples.toLocaleString()} samples · {r.integrity ?? 'unverified'}
            {r.segment ? ' · Segment' : ''}
          </span>
        </div>
        <div className="eng-actions">
          <button
            onClick={() =>
              save(
                stem + '.json',
                JSON.stringify({ primary: r, baseline: b, comparison: diff, route: geometry }, null, 2),
                'application/json',
              )
            }
          >
            Export JSON
          </button>
          <button onClick={() => save(stem + '.csv', reviewCsv(r, b, geometry), 'text/csv;charset=utf-8')}>
            Export CSV
          </button>
        </div>
      </div>
      {(r.unmarked || !r.complete || r.integrity !== 'verified' || r.segment) && (
        <p className="eng-warn">
          {r.unmarked
            ? 'Legacy archive. Verify manually that external path control was off before interpreting sensor values. '
            : ''}
          {!r.complete ? 'Recording is incomplete. ' : ''}
          {r.integrity !== 'verified' ? 'Checksum unverified. ' : ''}
          {r.segment ? 'Only the selected time interval is included. ' : ''}
        </p>
      )}
      {!r.driven && r.modes.includes('physics') && (
        <p>
          {r.identity?.callsign} · Physics flight · {pct(q.paired, r.samples)} of samples match a route
          reference. Flight vs route compares positions at the same route progress. Flight performance comes
          from X-Plane.
        </p>
      )}
      {r.driven && (
        <p className="eng-warn">
          {r.identity?.callsign} · Comparing acknowledged commands with simulator readback. Time between
          frames can contribute to the error. Air data, load, fuel and landing assessments are suppressed.
        </p>
      )}
      <div className="eng-summary">
        {[
          ['Covered time', clock(q.seconds)],
          ['Position samples', pct(q.validPositions, r.samples)],
          ['Continuity breaks', q.gaps],
          [
            r.driven ? 'Paired commands' : 'Fuel time',
            r.driven ? pct(q.paired, r.samples) : pct(q.fuelTime, q.seconds),
          ],
          [
            r.driven ? 'Path segments' : 'Advisory episodes',
            r.driven ? r.phases.length : q.flagSamples ? r.episodes.length : '—',
          ],
        ].map(([k, v]) => (
          <article key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </article>
        ))}
      </div>
      <Profile r={r} cursor={archive.samples[index].at} pick={pick} />
      <article>
        <div className="eng-line">
          <h3>Coverage and continuity</h3>
          <span>{q.sourceIntervals.toLocaleString()} native clock intervals</span>
        </div>
        <p>
          Position time {fmt(q.posTime, 1)} s · Longest excluded interval {fmt(q.longestGap)} s · Skipped
          sequence numbers {q.missingPackets} (including pauses) · Position jumps {q.implausible} · Advisory
          coverage {pct(q.flagSamples, r.samples)}
        </p>
        <small>
          A dash means insufficient evidence. Statistics use available samples. Distance and fuel are partial
          totals across continuous intervals only. Times use the capture clock. Fuel and rate estimates assume
          normal simulator speed.
        </small>
      </article>
      <article>
        <div className="eng-line">
          <h3>Flight metrics</h3>
          <div className="eng-actions">
            <select
              aria-label="Comparison method"
              disabled={busy}
              value={routeMode ? 'route' : 'metrics'}
              onChange={(e) => {
                setRouteMode(e.target.value === 'route');
                setGeometry(null);
                setBaseline(null);
                setError('');
              }}
            >
              <option value="metrics">Flight metrics</option>
              <option value="route">Route alignment</option>
            </select>
            <label>
              Compare flight{' '}
              <input
                aria-label="Comparison archive"
                type="file"
                accept=".jsonl,.partial,.gz"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    setBusy(true);
                    setError('');
                    const second = await importFlightFile(file);
                    if (routeMode) setGeometry(compareRoutes(archive, second));
                    else compareReviews(r, reviewFlight(second, limits, runway));
                    setBaseline(second);
                  } catch (err) {
                    setBaseline(null);
                    setGeometry(null);
                    setError(String(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
            {b && (
              <button
                onClick={() => {
                  setBaseline(null);
                  setGeometry(null);
                }}
              >
                Clear comparison
              </button>
            )}
          </div>
        </div>
        {busy && <p role="status">Checking baseline…</p>}
        {error && <p role="alert">{error}</p>}
        {b && (
          <p className="eng-warn">
            B · {stamp(b.start)} · {b.aircraft} · {b.integrity} · {clock(b.quality.seconds)} covered ·{' '}
            {b.quality.gaps} breaks.{' '}
            {geometry
              ? 'Matched by distance flown.'
              : 'Compare like flight segments. Differences are unnormalized A − B.'}
          </p>
        )}
        {routeMode && !geometry && (
          <p>
            Choose another continuous flight on the same route. This method accepts a simulator recording and
            a synchronized external path. It requires complete positions over at least 1 km.
          </p>
        )}
        {geometry && (
          <>
            <h3>
              Route alignment · {geometry.sourceA} / {geometry.sourceB}
            </h3>
            <p>
              Ground speed RMS difference {fmt(geometry.groundSpeedRmsKt)} kt · Elapsed RMS difference{' '}
              {fmt(geometry.elapsedRmsS)} s · End time difference {fmt(geometry.arrivalDeltaS)} s (A − B,
              relative to start).
            </p>
            <p>
              101 stations at equal fractions of path length. Horizontal RMS {fmt(geometry.horizontalRmsM)} m
              · Vertical RMS {fmt(geometry.verticalRmsFt)} ft ({geometry.verticalPairs} pairs) · Largest
              separation{' '}
              {jump(
                geometry.peak.index,
                fmt(geometry.peak.horizontalM) + ' m at ' + geometry.peak.percent + '%',
              )}
            </p>
            <svg viewBox="0 0 980 120" role="img" aria-label="Horizontal separation over normalized distance">
              <path
                stroke="#63d7ea"
                strokeWidth="2"
                fill="none"
                d={geometry.rows
                  .map(
                    (p) =>
                      (p.percent ? 'L' : 'M') +
                      (20 + p.percent * 9.4) +
                      ' ' +
                      (92 - (82 * p.horizontalM) / Math.max(1, geometry.peak.horizontalM)),
                  )
                  .join(' ')}
              />
              {[0, 25, 50, 75, 100].map((n) => (
                <text x={20 + n * 9.4} y="110" fontSize="12" fill="#9cc1db" textAnchor="middle" key={n}>
                  {n}%
                </text>
              ))}
            </svg>
            <table>
              <thead>
                <tr>
                  <th>Path</th>
                  <th>Inspect A</th>
                  <th>Separation m</th>
                  <th>A · ft MSL</th>
                  <th>B · ft MSL</th>
                  <th>Δ ft</th>
                </tr>
              </thead>
              <tbody>
                {geometry.rows
                  .filter((x) => x.percent % 10 === 0)
                  .map((x) => (
                    <tr key={x.percent}>
                      <td>{x.percent}%</td>
                      <td>{jump(x.index)}</td>
                      <td>{fmt(x.horizontalM)}</td>
                      <td>{fmt(x.altA, 1)}</td>
                      <td>{fmt(x.altB, 1)}</td>
                      <td>{fmt(x.verticalFt, 1)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p>
              Route distances A {fmt(geometry.lengthA / 1852)} NM · B {fmt(geometry.lengthB / 1852)} NM.
              Separation at equal progress is descriptive and can include different route lengths.
            </p>
          </>
        )}
        <div className="eng-actions">
          {sections.map((name) => (
            <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>
              {name}
            </button>
          ))}
        </div>
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Measurement</th>
              <th>Unit</th>
              <th>Flight A</th>
              {diff && (
                <>
                  <th>Flight B</th>
                  <th>Δ A − B</th>
                </>
              )}
              <th>Samples A</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody>
            {r.metrics.map((m, i) =>
              filter !== 'All' && m.group !== filter ? null : (
                <tr key={m.name}>
                  <td>{m.group}</td>
                  <td>{m.name}</td>
                  <td>{m.unit}</td>
                  <td>{fmt(m.value, m.unit === 'ratio' ? 4 : 2)}</td>
                  {diff && (
                    <>
                      <td>{fmt(diff[i].baseline, m.unit === 'ratio' ? 4 : 2)}</td>
                      <td>{fmt(diff[i].delta, m.unit === 'ratio' ? 4 : 2)}</td>
                    </>
                  )}
                  <td>{m.count}</td>
                  <td>{jump(m.index)}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
        <small>
          Specific energy uses true airspeed and MSL altitude. Control errors compare joystick readback with
          native commands. Rates from successive samples are sensitive to noise.
        </small>
      </article>
      <article>
        <h3>Segments</h3>
        <table>
          <thead>
            <tr>
              <th>State</th>
              <th>Start</th>
              <th>End</th>
              <th>Time · s</th>
              <th>Path · NM</th>
              <th>Fuel · kg</th>
              <th>Fuel coverage</th>
            </tr>
          </thead>
          <tbody>
            <Pages
              rows={r.phases}
              render={(p, i) => (
                <tr key={i}>
                  <td>{p.label}</td>
                  <td>{jump(p.start)}</td>
                  <td>{jump(p.end)}</td>
                  <td>{fmt(p.seconds, 1)}</td>
                  <td>{p.positionSeconds ? fmt(p.distanceNm) : '—'}</td>
                  <td>{p.fuelSeconds ? fmt(p.fuelKg) : '—'}</td>
                  <td>{pct(p.fuelSeconds, p.seconds)}</td>
                </tr>
              )}
            />
          </tbody>
        </table>
      </article>
      {!r.driven && (
        <>
          <article>
            <h3>Approach review · 1,000 and 500 ft AGL</h3>
            <Settings value={limits} onChange={setLimits} />
            <p>
              First observed sample after each downward crossing. Review settings are adjustable simulator
              heuristics. A missing IAS target gives a partial result. NAV1 indications require separate
              signal validation.
            </p>
            {r.gates.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Gate / actual ft</th>
                    <th>IAS kt</th>
                    <th>VS ft/min</th>
                    <th>Bank °</th>
                    <th>Gear min</th>
                    <th>NAV / GS dots</th>
                    <th>Review</th>
                    <th>Missing</th>
                  </tr>
                </thead>
                <tbody>
                  <Pages
                    rows={r.gates}
                    render={(e, i) => (
                      <tr key={i}>
                        <td>{jump(e.index)}</td>
                        <td>
                          {e.gate} / {fmt(e.agl, 1)}
                        </td>
                        <td>{fmt(e.ias, 1)}</td>
                        <td>{fmt(e.vertical, 0)}</td>
                        <td>{fmt(e.bank, 1)}</td>
                        <td>{fmt(e.minGear)}</td>
                        <td>
                          {fmt(e.navDots)} / {fmt(e.gsDots)}
                        </td>
                        <td className={e.issues.length ? 'eng-warn' : ''}>
                          {[e.state, ...e.issues].join(' · ')}
                        </td>
                        <td>{e.missing.join(', ') || '—'}</td>
                      </tr>
                    )}
                  />
                </tbody>
              </table>
            ) : (
              <p>No continuous airborne crossing observed.</p>
            )}
          </article>
          <article>
            <h3>Departure and touchdown · {runway?.name || 'Runway not selected'}</h3>
            <p>
              Set runway geometry in Takeoff &amp; Landing. Distances use the aircraft reference point.
              Positive crosswind comes from the right. Pitch onset is an estimated rotation or flare cue.
            </p>
            {r.contacts.length ? (
              <>
                <table>
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Time</th>
                      <th>Bracket ms</th>
                      <th>IAS kt</th>
                      <th>Pre-contact ft/min</th>
                      <th>Pitch / bank °</th>
                      <th>Peak g</th>
                      <th>Onset ft / s before</th>
                      <th>Head / cross kt</th>
                    </tr>
                  </thead>
                  <tbody>
                    <Pages
                      rows={r.contacts}
                      render={(e, i) => (
                        <tr key={i}>
                          <td>
                            {e.label} · {e.classification}
                          </td>
                          <td>{jump(e.index)}</td>
                          <td>{fmt(e.bracketMs, 1)}</td>
                          <td>{fmt(e.ias, 1)}</td>
                          <td>{fmt(e.preContactVS, 0)}</td>
                          <td>
                            {fmt(e.pitch)} / {fmt(e.bank)}
                          </td>
                          <td>{fmt(e.peakG)}</td>
                          <td>{jump(e.onsetIndex, fmt(e.onsetAgl, 1) + ' / ' + fmt(e.onsetSeconds))}</td>
                          <td>
                            {fmt(e.headwindKt, 1)} / {fmt(e.crosswindKt, 1)}
                          </td>
                        </tr>
                      )}
                    />
                  </tbody>
                </table>
                {runway && (
                  <table>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Threshold m</th>
                        <th>Right m</th>
                        <th>Remaining m</th>
                        <th>Heading Δ °</th>
                        <th>Roll m / s</th>
                        <th>Peak offset m</th>
                        <th>Max brake</th>
                        <th>Reverse after s</th>
                      </tr>
                    </thead>
                    <tbody>
                      <Pages
                        rows={r.contacts}
                        render={(e, i) => (
                          <tr key={i}>
                            <td>{jump(e.index)}</td>
                            <td>{fmt(e.thresholdM, 1)}</td>
                            <td>{fmt(e.rightM, 1)}</td>
                            <td>{fmt(e.remainingM, 1)}</td>
                            <td>{fmt(e.headingError)}</td>
                            <td>
                              {fmt(e.rollM, 1)} / {fmt(e.rollSeconds, 1)}
                            </td>
                            <td>{fmt(e.maxOffset, 1)}</td>
                            <td>{fmt(e.braking)}</td>
                            <td>{fmt(e.reverseSeconds)}</td>
                          </tr>
                        )}
                      />
                    </tbody>
                  </table>
                )}
              </>
            ) : (
              <p>No continuous ground contact transition observed.</p>
            )}
          </article>
          <article>
            <h3>Native advisory episodes</h3>
            {r.episodes.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Rule</th>
                    <th>First sample</th>
                    <th>Last active</th>
                    <th>Observed s</th>
                    <th>Resolution</th>
                  </tr>
                </thead>
                <tbody>
                  <Pages
                    rows={r.episodes}
                    render={(e, i) => (
                      <tr key={i}>
                        <td>{e.name}</td>
                        <td>{jump(e.start)}</td>
                        <td>{jump(e.end)}</td>
                        <td>{fmt(e.seconds)}</td>
                        <td>{e.open ? 'Unconfirmed' : 'Cleared'}</td>
                      </tr>
                    )}
                  />
                </tbody>
              </table>
            ) : (
              <p>
                {q.flagSamples ? 'No active flags in available samples.' : 'Native flag data unavailable.'}
              </p>
            )}
          </article>
        </>
      )}
    </div>
  );
}
