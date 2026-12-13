import { isDriven } from '../../telemetry/flightPackage';
import { Lab, Navigation, type AirportTools } from './AnalysisTools';
import { useState, useMemo, memo, useEffect } from 'react';
import { study, settings, panels, type Track, type Options, type Study } from '../../telemetry/flightStudy';
import { baseline, compareHistory, report, studyCsv, type Comparison } from '../../telemetry/studyReport';
import { compareReviews, reviewFlight, type RunwayRef } from '../../telemetry/engineering';
import { finite, importFlightFile, type FlightPackage } from '../../telemetry/flightPackage';
import { compareRoutes } from '../../telemetry/routeComparison';
import '../../styles/studies.css';

const fmt = (x: number | null | undefined, d = 2) =>
  finite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: d }) : '—';
const time = (ms: number) =>
  [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':') +
  '.' +
  String(Math.floor(ms % 1000)).padStart(3, '0');
const notes = [
  'Select a time to inspect the same sample in every panel and replay. Statistics use all valid samples, plots retain bucket extrema. Gaps break integration.',
  'Reference speeds come from the aircraft. These margins describe the recorded envelope. They do not predict a stall or account for every configuration.',
  'Local X, Y and Z use simulator coordinates. Moment slopes are observational. Mode estimates require a contiguous airborne window with servos off, steady cadence, at least 64 samples and two oscillations. Select a short maneuver.',
  'Second-order rate models use two past rates and a previous input when excited. Fit is in-sample. Step response describes native command to joystick readback. See Flight Control Engineering in replay for spectra.',
  'Energy height uses true airspeed. Approach reference uses runway geometry, AGL and target IAS scaled by the local TAS/IAS ratio. Terrain affects the residual. Climb power share is a proxy affected by kinetic energy and wind.',
  'Distances span observed ground movement above 5 kt through liftoff. Rotation is estimated from pitch rate. Select a departure window to isolate acceleration.',
  'Final descent from 1,000 ft AGL to the selected threshold height. Short level-offs are included. Only valid NAV1 signals enter dot statistics. Verify the tuned aid before interpreting guidance. Missing guidance is excluded.',
  'Gear slots are zero-based. Automatic selection uses the outermost wheels on each side. Confirm the main gear slots for this model. Contact delays resolve only to the sampling interval. Runway measurements use the aircraft reference point.',
  'Only installed engines are counted when metadata is present. Confirm engine channel applicability for this model. Zero may be a simulator default. Thrust response requires a sustained throttle step.',
  'Shear uses the horizontal wind vector change over at least 50 ft. Gust residual and load variability use 3–10 s windows. Maneuvers can also change load. These proxies cannot establish a weather hazard.',
  'Compare similar segments using A minus B, align paths by distance, or select at least two earlier archives for a historical baseline. One observation per flight. Confidence intervals describe the mean.',
  'Select an event time to investigate the underlying samples. A gap or the end of the recording can leave clearance unconfirmed. Advisory rules are simulator heuristics.',
  'Exports include settings, coverage, event evidence and results across all panels. Retain the source recording with the report. Use print preview to save the charts as PDF.',
];
function download(name: string, data: string, mime: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type: mime }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
const Line = memo(function Line({ track, archive }: { track: Track; archive: FlightPackage }) {
  const s = archive.samples,
    span = s.at(-1)!.at - s[0].at || 1;
  const lo = track.low!.v,
    hi = track.high!.v;
  const path = track.points
    .map(
      (p) =>
        (p.breakBefore ? 'M' : 'L') +
        (8 + (484 * (s[p.i].at - s[0].at)) / span).toFixed(2) +
        ' ' +
        (hi === lo ? 60 : 108 - (96 * (p.v - lo)) / (hi - lo)).toFixed(2) +
        (p.breakBefore ? 'h0.4' : ''),
    )
    .join(' ');
  return (
    <path
      d={path}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  );
});
function Chart({
  track,
  archive,
  index,
  pick,
}: {
  track: Track;
  archive: FlightPackage;
  index: number;
  pick: (i: number) => void;
}) {
  const s = archive.samples,
    start = s[0].at,
    span = s.at(-1)!.at - start || 1;
  if (!track.count) return null;
  return (
    <article className="fs-trace">
      <header>
        <b>{track.name}</b>
        <small>
          {track.unit} · {track.count.toLocaleString()} samples
        </small>
      </header>
      <svg
        viewBox="0 0 500 120"
        role="img"
        aria-label={track.name + ' over time'}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect(),
            t = start + (span * (((e.clientX - box.left) / box.width) * 500 - 8)) / 484;
          let a = 0,
            b = s.length - 1;
          while (a < b) {
            const m = (a + b) >> 1;
            if (s[m].at < t) a = m + 1;
            else b = m;
          }
          pick(a);
        }}
      >
        {[12, 60, 108].map((y) => (
          <line
            key={y}
            x1="8"
            x2="492"
            y1={y}
            y2={y}
            stroke="#345064"
            strokeDasharray={y === 60 ? '4 4' : ''}
          />
        ))}
        <Line track={track} archive={archive} />
        <path
          d={'M' + (8 + (484 * (s[index].at - start)) / span) + ' 4v110'}
          stroke="#e9ba78"
          strokeWidth="2"
        />
      </svg>
      <div className="fs-axis">
        <span>0 s</span>
        <span>{fmt((s[index].at - start) / 1000, 2)} s at cursor</span>
        <span>{fmt((s.at(-1)!.at - start) / 1000, 2)} s</span>
      </div>
      <footer>
        <button onClick={() => pick(track.low!.i)}>Min {fmt(track.low?.v, 3)}</button>
        <span>Mean {fmt(track.mean, 3)}</span>
        <button onClick={() => pick(track.high!.i)}>Max {fmt(track.high?.v, 3)}</button>
      </footer>
    </article>
  );
}
function Configure({ value, apply }: { value: Options; apply: (v: Options) => void }) {
  const [error, setError] = useState('');
  return (
    <details className="fs-settings">
      <summary>Review settings · approach, profile and gear slots</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const next = { ...value, gear: f.has('gear') };
          for (const k of [
            'sink',
            'bank',
            'target',
            'tolerance',
            'glide',
            'threshold',
            'dots',
            'left',
            'right',
          ] as const)
            Object.assign(next, { [k]: f.get(k) === '' ? null : Number(f.get(k)) });
          if (
            (next.left != null && next.left === next.right) ||
            (next.target != null && next.target <= next.tolerance)
          ) {
            setError('Use different gear slots and a target above the IAS tolerance.');
            return;
          }
          setError('');
          apply(next);
        }}
      >
        {(
          [
            ['target', 'Target IAS · kt', 1, 1000],
            ['tolerance', 'IAS ± kt', 1, 100],
            ['sink', 'Sink · ft/min', 1, 10000],
            ['bank', 'Bank · °', 1, 90],
            ['dots', 'NAV1 ± dots', 0.1, 10],
            ['glide', 'Path angle · °', 0.1, 15],
            ['threshold', 'Threshold · ft', 0, 200],
            ['left', 'Left gear slot', 0, 9],
            ['right', 'Right gear slot', 0, 9],
          ] as const
        ).map(([k, label, min, max]) => (
          <label key={k}>
            {label}
            <input
              type="number"
              min={min}
              max={max}
              step={k === 'left' || k === 'right' ? 1 : 'any'}
              required={!['target', 'left', 'right'].includes(k)}
              name={k}
              placeholder={k === 'target' ? 'Optional' : 'Auto'}
              defaultValue={value[k] ?? ''}
            />
          </label>
        ))}
        <label>
          <input type="checkbox" name="gear" defaultChecked={value.gear} /> Check retractable gear
        </label>
        <button>Apply review</button>
        {error && <span role="alert">{error}</span>}
      </form>
    </details>
  );
}
type Context = {
  airports: AirportTools;
  archive: FlightPackage;
  index: number;
  pick: (i: number) => void;
  runway: RunwayRef | null;
  openReplay: (runway: boolean) => void;
};
export function FlightStudies({ archive, index, pick, runway, openReplay, airports }: Context) {
  const [tool, setTool] = useState('');
  const [visited, visit] = useState<string[]>([]);
  const tools = ['Navigation & Airport', 'Engineering Lab'];
  const [section, setSection] = useState(0),
    [limits, setLimits] = useState(settings);
  const [bounds, setBounds] = useState([0, archive.samples.length - 1]);
  const [from, to] = bounds;
  const windowed = useMemo(
    () =>
      from === 0 && to === archive.samples.length - 1
        ? archive
        : { ...archive, segment: true, samples: archive.samples.slice(from, to + 1) },
    [archive, from, to],
  );
  const result = useMemo(() => study(windowed, limits, runway), [windowed, limits, runway]);
  const [compare, setCompare] = useState<Comparison>({});
  const [mode, setMode] = useState('metrics'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const data = useMemo(() => report(result, compare), [result, compare]);
  const { review: r, groups, engineCount, slots } = result;
  const s = windowed.samples,
    cursor = Math.min(to, Math.max(from, index)) - from;
  const at = (i: number) => time(s[i].at - archive.samples[0].at);
  const go = (i: number) => pick(i + from);
  const jump = (i: number | null) =>
    i == null ? (
      '—'
    ) : (
      <button className="fs-time" onClick={() => go(i)}>
        {at(i)}
      </button>
    );
  const clear = () => {
    setCompare({});
    setOffset(0);
    setError('');
  };
  const select = (a: number, b: number) => {
    if (a > b || busy) return;
    clear();
    if (archive.samples.slice(a, b + 1).some(isDriven)) {
      setTool('');
      setSection(0);
    }
    setBounds([a, b]);
    pick(Math.min(b, Math.max(a, index)));
  };
  const stem = 'XMC-' + r.aircraft + '-' + r.start;
  const exports = (
    <div className="fs-actions">
      <button onClick={() => download(stem + '.json', JSON.stringify(data, null, 2), 'application/json')}>
        Study JSON
      </button>
      <button onClick={() => download(stem + '.csv', studyCsv(data), 'text/csv;charset=utf-8')}>
        Study CSV
      </button>
      <button
        onClick={() => {
          setPrinting(true);
          setPrintNow(true);
        }}
      >
        Print / PDF
      </button>
    </div>
  );
  const allowed = (k: number) => !r.driven || [0, 10, 11, 12].includes(k);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    setOffset(0);
  }, [result]);
  const panel = groups[section];
  const { trends, delta, route, list, second } = data.comparison;
  const [printing, setPrinting] = useState(false);
  const [printNow, setPrintNow] = useState(false);
  useEffect(() => {
    if (printNow) {
      window.print();
      setPrintNow(false);
    }
  }, [printNow]);
  const views = printing ? groups.map((_, i) => i).filter(allowed) : [section];
  return (
    <div className="fs">
      <aside>
        <small>ANALYSIS</small>
        {panels.map((name, k) => (
          <button
            key={name}
            disabled={!allowed(k)}
            title={allowed(k) ? name : 'Unavailable during path override'}
            aria-pressed={!tool && section === k}
            onClick={() => {
              setPrinting(false);
              setTool('');
              setSection(k);
              setOffset(0);
            }}
          >
            {name}
          </button>
        ))}
        {tools.map((name) => (
          <button
            key={name}
            aria-pressed={tool === name}
            disabled={r.driven}
            onClick={() => {
              setTool(name);
              setPrinting(false);
              if (!visited.includes(name)) visit([...visited, name]);
            }}
          >
            {name}
          </button>
        ))}
        <hr />
        <button onClick={() => openReplay(false)}>Inspect in replay</button>
        {!r.driven && <button onClick={() => openReplay(true)}>Set runway</button>}
      </aside>
      <div className="fs-main">
        <header>
          <div>
            <small>
              {r.aircraft}{r.playerModel && ' · ' + r.playerModel} · {r.modes.join(' / ')} · {new Date(r.start).toISOString()} · {r.integrity}
            </small>
            <h2>{tool || (printing ? 'Flight engineering report' : panels[section])}</h2>
          </div>
          {!tool && exports}
        </header>
        <div className="fs-kpi">
          {[
            ['Selected samples', s.length.toLocaleString()],
            ['Covered time', fmt(r.quality.seconds, 1) + ' s'],
            ['Engine count', engineCount ?? 'Unknown'],
            ['Gear slots L / R', slots.map((x) => x ?? '—').join(' / ')],
            ['Continuity breaks', r.quality.gaps],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{v}</b>
            </div>
          ))}
        </div>
        <div className="fs-tools">
          <span>
            {at(0)} – {at(s.length - 1)}
          </span>
          <button disabled={busy || index > to} onClick={() => select(index, to)}>
            Start at cursor
          </button>
          <button disabled={busy || index < from} onClick={() => select(from, index)}>
            End at cursor
          </button>
          <button disabled={busy} onClick={() => select(0, archive.samples.length - 1)}>
            Full range
          </button>
          {!tool && (
            <button onClick={() => setPrinting(!printing)}>
              {printing ? 'Single panel' : 'Report preview'}
            </button>
          )}
        </div>
        {(index < from || index > to) && <p role="alert">Replay cursor outside selection. {jump(cursor)}</p>}
        {r.driven ? (
          <p className="fs-warn">
            External path override · only reproduced geometry, command errors, integrity and comparisons are
            available.
          </p>
        ) : (
          <>
            <div className="fs-tools">
              <span>
                {runway?.name ?? 'No runway selected'} · {limits.target ?? 'No target'} kt · {limits.glide}° ·{' '}
                {limits.threshold} ft · ±{limits.dots} dots · {limits.sink} ft/min · {limits.bank}° bank
              </span>
            </div>
            <fieldset disabled={busy}>
              <Configure
                value={limits}
                apply={(v) => {
                  setLimits(v);
                  clear();
                }}
              />
            </fieldset>
          </>
        )}
        {(r.unmarked || r.integrity !== 'verified' || r.segment || engineCount == null || !r.complete) && (
          <p className="fs-warn">
            {r.unmarked && 'Confirm legacy source before interpreting dynamics. '}
            {r.integrity !== 'verified' && 'Unverified or incomplete archive. '}
            {r.segment && 'Selected interval only. '}
            {engineCount == null &&
              'Engine layout unknown. Legacy fuel totals require both recorded channels. '}
          </p>
        )}
        {!r.driven && visited.includes(tools[0]) && (
          <div hidden={tool !== tools[0]}>
            <Navigation archive={windowed} pick={go} {...airports} />
          </div>
        )}
        {!r.driven && visited.includes(tools[1]) && (
          <div hidden={tool !== tools[1]}>
            <Lab archive={windowed} pick={go} />
          </div>
        )}
        {!tool &&
          views.map((k) => {
            const g = groups[k],
              missing = g.traces.filter((t) => !t.count);
            return (
              <section key={k}>
                {printing && <h3>{panels[k]}</h3>}
                <p>{notes[k]}</p>
                {k === 0 && <Segments result={result} jump={jump} printing={printing} />}
                {k === 10 && (
                  <>
                    <div className="fs-actions">
                      <select
                        aria-label="Analysis comparison"
                        value={mode}
                        disabled={busy}
                        onChange={(e) => {
                          setMode(e.target.value);
                          clear();
                        }}
                      >
                        <option value="metrics">Flight metrics</option>
                        <option value="route">Route alignment</option>
                        <option value="history">Historical baseline</option>
                      </select>
                      <label>
                        Load {mode === 'history' ? 'flights' : 'flight'}{' '}
                        <input
                          type="file"
                          aria-label="Analysis baseline"
                          multiple={mode === 'history'}
                          accept=".jsonl,.partial,.gz"
                          disabled={busy}
                          onChange={async (e) => {
                            const files = Array.from(e.target.files ?? []);
                            e.target.value = '';
                            if (!files.length) return;
                            try {
                              setBusy(true);
                              clear();
                              if (mode === 'history') {
                                if (files.length < 2) throw Error('Select two or more historical flights.');
                                const list = [];
                                for (const file of files)
                                  list.push(
                                    baseline(reviewFlight(await importFlightFile(file), limits, runway)),
                                  );
                                if (!compareHistory(r, list).length)
                                  throw Error('No comparable metrics with sufficient coverage.');
                                setCompare({ list });
                              } else {
                                const other = await importFlightFile(files[0]),
                                  second = reviewFlight(other, limits, runway);
                                if (mode === 'route')
                                  setCompare({ second, route: compareRoutes(windowed, other) });
                                else {
                                  compareReviews(r, second);
                                  setCompare({ second });
                                }
                              }
                            } catch (ex) {
                              setError(String(ex));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        />
                      </label>
                      <button disabled={busy} onClick={clear}>
                        Clear
                      </button>
                    </div>
                    {busy && <p>Reading recordings…</p>}
                    {error && <p role="alert">{error}</p>}
                    {second && (
                      <p>
                        B · {second.aircraft} · {new Date(second.start).toISOString()} · {second.integrity} ·{' '}
                        {second.quality.gaps} breaks
                      </p>
                    )}
                    {delta.length > 0 && (
                      <article>
                        <table>
                          <thead>
                            <tr>
                              <th>Measurement</th>
                              <th>Unit</th>
                              <th>A</th>
                              <th>B</th>
                              <th>A − B</th>
                            </tr>
                          </thead>
                          <tbody>
                            {delta.map((m) => (
                              <tr key={m.name}>
                                <td>{m.name}</td>
                                <td>{m.unit}</td>
                                <td>{fmt(m.primary, 4)}</td>
                                <td>{fmt(m.baseline, 4)}</td>
                                <td>{fmt(m.delta, 4)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </article>
                    )}
                    {route && (
                      <article>
                        <b>Route separation · 101 stations</b>
                        <p>
                          Ground speed RMS difference {fmt(route.groundSpeedRmsKt)} kt · Elapsed RMS
                          difference {fmt(route.elapsedRmsS)} s · End time difference{' '}
                          {fmt(route.arrivalDeltaS)} s (A − B, relative to start)
                        </p>
                        <p>
                          {route.sourceA} / {route.sourceB} · Horizontal RMS {fmt(route.horizontalRmsM)} m ·
                          Vertical RMS {fmt(route.verticalRmsFt)} ft · {route.verticalPairs} altitude pairs ·
                          Peak {fmt(route.peak.horizontalM)} m {jump(route.peak.index)}
                        </p>
                        <svg viewBox="0 0 800 120" aria-label="Separation by distance">
                          <path
                            d={route.rows
                              .map(
                                (p, j) =>
                                  (j ? 'L' : 'M') +
                                  (j * 7.8 + 10) +
                                  ' ' +
                                  (100 - (90 * p.horizontalM) / Math.max(0.01, route.peak.horizontalM)),
                              )
                              .join(' ')}
                            fill="none"
                            stroke="#6ad7e7"
                            strokeWidth="2"
                          />
                        </svg>
                        <table>
                          <thead>
                            <tr>
                              <th>Progress</th>
                              <th>A</th>
                              <th>Horizontal · m</th>
                              <th>Vertical · ft</th>
                            </tr>
                          </thead>
                          <tbody>
                            {route.rows.map((p) => (
                              <tr key={p.percent}>
                                <td>{p.percent}%</td>
                                <td>{jump(p.index)}</td>
                                <td>{fmt(p.horizontalM)}</td>
                                <td>{fmt(p.verticalFt)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </article>
                    )}
                    {trends.length > 0 && (
                      <article>
                        <b>{list.length} flights · 95% confidence intervals</b>
                        <p>
                          Ordered by capture time. Trend per valid flight. Amber indicates a deviation of at
                          least two historical standard deviations. Intervals assume independent comparable
                          flights.
                        </p>
                        <table>
                          <thead>
                            <tr>
                              <th>Metric</th>
                              <th>Unit</th>
                              <th>n</th>
                              <th>Current</th>
                              <th>Mean</th>
                              <th>95% CI</th>
                              <th>Trend</th>
                              <th>z</th>
                            </tr>
                          </thead>
                          <tbody>
                            {trends.map((m) => (
                              <tr key={m.name}>
                                <td>{m.name}</td>
                                <td>{m.unit}</td>
                                <td>{m.n}</td>
                                <td>{fmt(m.current)}</td>
                                <td>{fmt(m.mean)}</td>
                                <td>
                                  {fmt(m.low)} … {fmt(m.high)}
                                </td>
                                <td>{fmt(m.slope, 4)}</td>
                                <td className={Math.abs(m.z ?? 0) >= 2 ? 'fs-warn' : ''}>{fmt(m.z)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </article>
                    )}
                  </>
                )}
                {k === 12 && (
                  <>
                    <p>
                      Simulator analysis only. Fuel and rate estimates assume normal simulator speed. A dash
                      indicates missing evidence. Plot times use the capture clock. Review settings have no
                      operational approval.
                    </p>
                    <article>
                      <table>
                        <thead>
                          <tr>
                            <th>Section</th>
                            <th>Available traces</th>
                            <th>Measurements</th>
                          </tr>
                        </thead>
                        <tbody>
                          {groups.slice(0, 12).map((x, i) => (
                            <tr key={i}>
                              <td>{panels[i]}</td>
                              <td>
                                {allowed(i)
                                  ? x.traces.filter((t) => t.count).length + ' / ' + x.traces.length
                                  : 'Suppressed'}
                              </td>
                              <td>
                                {i === 10
                                  ? delta.length + trends.length + (route?.rows.length ?? 0)
                                  : x.measures.filter((m) => m.value != null).length}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </article>
                    {!tool && exports}
                  </>
                )}
                {g.measures.length > 0 && (
                  <article>
                    <table>
                      <thead>
                        <tr>
                          <th>Measurement</th>
                          <th>Value</th>
                          <th>Unit</th>
                          <th>Inspect</th>
                          <th>Evidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.measures
                          .slice(printing ? 0 : offset, printing ? undefined : offset + 40)
                          .map((m, j) => (
                            <tr key={j}>
                              <td>{m.name}</td>
                              <td>{fmt(m.value, 4)}</td>
                              <td>{m.unit}</td>
                              <td>{jump(m.index)}</td>
                              <td>{m.note}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {!printing && panel.measures.length > 40 && (
                      <footer>
                        <button disabled={!offset} onClick={() => setOffset(offset - 40)}>
                          Previous
                        </button>
                        {offset + 1} / {panel.measures.length}
                        <button
                          disabled={offset + 40 >= panel.measures.length}
                          onClick={() => setOffset(offset + 40)}
                        >
                          Next
                        </button>
                      </footer>
                    )}
                  </article>
                )}
                {k === 1 && <Envelope archive={windowed} pick={go} />}
                <div className="fs-charts">
                  {g.traces
                    .filter((t) => t.count)
                    .map((t) => (
                      <Chart key={t.name} track={t} archive={windowed} index={cursor} pick={go} />
                    ))}
                </div>
                {g.traces.length > 0 && (
                  <article>
                    <table>
                      <thead>
                        <tr>
                          <th>Channel</th>
                          <th>Unit</th>
                          <th>Min</th>
                          <th>Mean</th>
                          <th>Max</th>
                          <th>RMS</th>
                          <th>Coverage</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.traces.map((t) => (
                          <tr key={t.name}>
                            <td>{t.name}</td>
                            <td>{t.unit}</td>
                            <td>{fmt(t.low?.v, 4)}</td>
                            <td>{fmt(t.mean, 4)}</td>
                            <td>{fmt(t.high?.v, 4)}</td>
                            <td>{fmt(t.rms, 4)}</td>
                            <td>{fmt((100 * t.count) / s.length, 1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </article>
                )}
                {missing.length > 0 && (
                  <p>
                    {missing.length} channels unavailable. Check the aircraft, recording window and applicable
                    inputs.{' '}
                    {k === 6 || k === 4
                      ? 'Supply a target speed and runway. NAV1 also needs a valid signal.'
                      : k === 3
                        ? 'Native commands are present only with controller input.'
                        : 'Use an updated plugin to record extended channels.'}
                  </p>
                )}
              </section>
            );
          })}
      </div>
    </div>
  );
}
function Segments({
  result,
  jump,
  printing,
}: {
  printing: boolean;
  result: Study;
  jump: (i: number) => React.ReactNode;
}) {
  const [page, setPage] = useState(0);
  const phases = result.review.phases;
  const start = page * 30 < phases.length ? page * 30 : 0;
  return (
    <article>
      <h3>Flight segments</h3>
      <table>
        <thead>
          <tr>
            <th>State</th>
            <th>From</th>
            <th>To</th>
            <th>Time · s</th>
            <th>Path · NM</th>
            <th>Fuel · kg</th>
          </tr>
        </thead>
        <tbody>
          {phases.slice(printing ? 0 : start, printing ? undefined : start + 30).map((p, j) => (
            <tr key={j}>
              <td>{p.label}</td>
              <td>{jump(p.start)}</td>
              <td>{jump(p.end)}</td>
              <td>{fmt(p.seconds)}</td>
              <td>{p.positionSeconds ? fmt(p.distanceNm) : '—'}</td>
              <td>{p.fuelSeconds ? fmt(p.fuelKg) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!printing && phases.length > 30 && (
        <footer>
          <button disabled={!start} onClick={() => setPage(start / 30 - 1)}>
            Previous
          </button>
          {start + 1} / {phases.length}
          <button disabled={start + 30 >= phases.length} onClick={() => setPage(start / 30 + 1)}>
            Next
          </button>
        </footer>
      )}
    </article>
  );
}

function Envelope({ archive, pick }: { archive: FlightPackage; pick: (i: number) => void }) {
  const data = useMemo(() => {
    const bands = new Map<number, { low: number; hi: number; min: number; max: number }>();
    for (let i = 0; i < archive.samples.length; i++) {
      const { indicatedAirspeedKnots: v, normalLoadG: g, onGround } = archive.samples[i].telemetry;
      if (onGround !== 0 || !finite(v) || v < 0 || v > 3000 || !finite(g)) continue;
      const key = Math.floor(v / 5) * 5;
      const b = bands.get(key) ?? { min: i, max: i, low: g, hi: g };
      if (g < b.low) {
        b.low = g;
        b.min = i;
      }
      if (g > b.hi) {
        b.hi = g;
        b.max = i;
      }
      bands.set(key, b);
    }
    return [...bands.entries()].sort(([a], [b]) => a - b);
  }, [archive]);
  if (!data.length) return null;
  const max = data.at(-1)![0] + 5,
    lo = Math.min(0, ...data.map(([, p]) => p.low)),
    hi = Math.max(1, ...data.map(([, p]) => p.hi));
  const x = (v: number) => 52 + (v / max) * 692,
    y = (g: number) => 10 + (140 * (hi - g)) / (hi - lo);
  return (
    <article>
      <h3>Observed flight envelope · normal load by indicated speed</h3>
      <svg viewBox="0 0 780 190" role="img" aria-label="Observed load against airspeed">
        {[lo, (hi + lo) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={52} y1={y(v)} x2={744} y2={y(v)} stroke="#3c5668" />
            <text x={48} y={y(v) + 4} textAnchor="end" fill="currentColor" fontSize="11">
              {fmt(v)} g
            </text>
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <text key={f} x={x(f * max)} y="174" textAnchor="middle" fontSize="11" fill="currentColor">
            {fmt(f * max)} kt
          </text>
        ))}
        {data.map(([v, b]) => (
          <g key={v}>
            <line
              x1={x(v + 2.5)}
              x2={x(v + 2.5)}
              y1={y(b.low)}
              y2={y(b.hi)}
              stroke="#39a6ba"
              strokeWidth={3}
            />
            {(
              [
                ['min', 'low'],
                ['max', 'hi'],
              ] as const
            ).map(([k, key]) => (
              <circle
                key={k}
                cx={x(v + 2.5)}
                cy={y(b[key])}
                r={3}
                fill={k === 'min' ? '#63d8e8' : '#edbc76'}
                onClick={() => pick(b[k])}
              >
                <title>
                  {v}–{v + 5} kt · {fmt(b[key])} g
                </title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <small>
        Select the minimum or maximum in each 5 kt band to inspect a sample. Actual operating limits require
        aircraft-specific data.
      </small>
    </article>
  );
}
