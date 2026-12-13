import { useMemo, useRef, useState, useId } from 'react';
import { analyzeSignals, labDefaults, type LabConfig, type LabResult } from '../../telemetry/engineeringLab';
import { airportEvents, navigation, parseFms, type Plan } from '../../telemetry/navigationStudy';
import {
  displacement,
  finite,
  importFlightFile,
  importAirportRunways,
  type FlightPackage,
  type AirportRunway,
} from '../../telemetry/flightPackage';
import './analysisTools.css';

const fmt = (n?: number | null, d = 2) =>
  finite(n) ? Number(n.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d }) : '—';
const message = (e: unknown) => (e instanceof Error ? e.message : 'Unable to process this recording.');
function save(name: string, value: string, mime: string) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(new Blob([value], { type: mime }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function csv(rows: unknown[][]) {
  return rows
    .map((row) =>
      row
        .map((v) =>
          v == null
            ? ''
            : '"' +
              (typeof v === 'string' && /^\s*[-+=@]/.test(v) ? "'" : '') +
              String(v).replaceAll('"', '""') +
              '"',
        )
        .join(','),
    )
    .join('\r\n');
}
type Mark = { x: number; y: number; gap?: boolean; index?: number };
const colors = ['#46daba', '#f5b762'];
function Graph({
  title,
  xLabel,
  yLabel,
  lines,
  pick,
  scatter = false,
  fit,
  equalScale = false,
}: {
  title: string;
  xLabel: string;
  yLabel: string;
  lines: { label: string; points: Mark[] }[];
  pick?: (i: number) => void;
  equalScale?: boolean;
  scatter?: boolean;
  fit?: { slope: number; intercept: number };
}) {
  const clip = useId().replace(/[^a-z0-9]/gi, '');
  const ref = useRef<SVGSVGElement>(null);
  let left = Infinity,
    right = -Infinity,
    lo = Infinity,
    hi = -Infinity;
  for (const l of lines)
    for (const p of l.points) {
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      lo = Math.min(lo, p.y);
      hi = Math.max(hi, p.y);
    }
  if (!finite(left)) return <p>No paired observations for {title}.</p>;
  if (equalScale) {
    const step = Math.max((right - left) / 702, (hi - lo) / 222, 0.000001) * 1.04;
    const cx = (right + left) / 2,
      cy = (hi + lo) / 2;
    left = cx - step * 351;
    right = cx + step * 351;
    lo = cy - step * 111;
    hi = cy + step * 111;
  } else {
    if (right === left) {
      const pad = Math.max(1, Math.abs(left) * 0.01);
      left -= pad;
      right += pad;
    }
    if (lo === hi) {
      const pad = Math.max(1, Math.abs(lo) * 0.01);
      lo -= pad;
      hi += pad;
    }
  }
  const x = (v: number) => 74 + (702 * (v - left)) / (right - left),
    y = (v: number) => 295 - (222 * (v - lo)) / (hi - lo);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const tick = (v: number) =>
    Math.abs(v) >= 10000 || (v !== 0 && Math.abs(v) < 0.01) ? v.toExponential(1) : fmt(v);
  const plot = (points: Mark[]) => {
    const stride = Math.max(1, Math.ceil(points.length / 1100));
    let path = '';
    const mark = (p: Mark) => x(p.x).toFixed(2) + ' ' + y(p.y).toFixed(2);
    for (let i = 0; i < points.length;) {
      if (scatter) {
        path += 'M' + mark(points[i]) + 'h.2';
        i += stride;
        continue;
      }
      let min = i,
        max = i,
        end = i + 1;
      while (end < Math.min(i + stride, points.length) && !points[end].gap) {
        if (points[end].y < points[min].y) min = end;
        if (points[end].y > points[max].y) max = end;
        end++;
      }
      for (const j of new Set([i, Math.min(min, max), Math.max(min, max), end - 1])) {
        const p = points[j];
        path += (!j || p.gap ? 'M' : 'L') + mark(p);
        if ((!j || p.gap) && (j + 1 === points.length || points[j + 1].gap)) path += 'h.2';
      }
      i = end;
    }
    return path;
  };
  return (
    <article className="xt-plot">
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 820 355"
        role="img"
        aria-label={title}
        onClick={(e) => {
          if (!pick) return;
          const node = e.currentTarget,
            ctm = node.getScreenCTM();
          if (!ctm) return;
          const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
          let best = Infinity,
            j = -1;
          for (const p of lines[0].points) {
            if (p.index == null) continue;
            const d = Math.hypot(at.x - x(p.x), at.y - y(p.y));
            if (d < best) {
              j = p.index;
              best = d;
            }
          }
          if (j >= 0) pick(j);
        }}
        fontFamily="Arial, sans-serif"
        fontSize="12"
        fill="#ccdeec"
      >
        <rect width="820" height="355" fill="#0a1b2a" />
        <text x="18" y="24" fontSize="16" fontWeight="bold">
          {title}
        </text>
        {lines.map((l, i) => (
          <g key={i}>
            <line x1={78 + i * 310} x2={102 + i * 310} y1="47" y2="47" stroke={colors[i]} strokeWidth="3" />
            <text x={111 + i * 310} y="51">
              {l.label.slice(0, 40)}
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <g key={t}>
            <path
              d={'M74 ' + (295 - 222 * t) + 'h702M' + (74 + 702 * t) + ' 73v222'}
              stroke="#2a4256"
              fill="none"
            />
            <text x="67" y={299 - 222 * t} textAnchor="end">
              {tick(lo + t * (hi - lo))}
            </text>
            <text x={74 + 702 * t} y="313" textAnchor="middle">
              {tick(left + t * (right - left))}
            </text>
          </g>
        ))}
        <text x="425" y="339" textAnchor="middle">
          {xLabel}
        </text>
        <text transform="translate(13 183) rotate(-90)" textAnchor="middle">
          {yLabel}
        </text>
        {lines.map((l, i) => (
          <path
            key={i}
            d={plot(l.points)}
            fill="none"
            stroke={colors[i]}
            strokeWidth={scatter ? 3 : 1.6}
            strokeLinecap="round"
            opacity={scatter ? 0.72 : 1}
          />
        ))}
        <defs>
          <clipPath id={clip}>
            <rect x="74" y="73" width="702" height="222" />
          </clipPath>
        </defs>
        {fit && (
          <line
            clipPath={'url(#' + clip + ')'}
            x1={x(left)}
            y1={y(fit.intercept + fit.slope * left)}
            x2={x(right)}
            y2={y(fit.intercept + fit.slope * right)}
            stroke="white"
            strokeDasharray="5 4"
          />
        )}
      </svg>
      <footer>
        <span>
          {scatter
            ? 'Display subsampled · fit uses all A pairs'
            : pick
              ? 'Select a point to move the replay cursor'
              : 'Frequency domain'}
        </span>
        <button
          onClick={() =>
            ref.current &&
            save(
              'XMC-' + title.replace(/[^a-z0-9]/gi, '-') + '.svg',
              new XMLSerializer().serializeToString(ref.current),
              'image/svg+xml',
            )
          }
        >
          Save SVG
        </button>
      </footer>
    </article>
  );
}
type Props = { archive: FlightPackage; pick: (i: number) => void };
function tryResult<T>(work: () => T) {
  try {
    return { value: work(), error: '' };
  } catch (e) {
    return { value: null, error: message(e) };
  }
}
function charts(r: LabResult) {
  return {
    time: r.samples.map((p) => ({ x: p.seconds, y: p.value, index: p.index, gap: p.gap })),
    spectrum: r.spectrum.map((p) => ({ x: p.hz, y: p.value })),
    scatter: r.samples.map((p) => ({ x: p.x, y: p.value, index: p.index })),
  };
}
export function Lab({ archive, pick }: Props) {
  const channels = useMemo(() => {
    const keys = new Set<string>();
    for (const p of archive.samples)
      for (const key in p.telemetry)
        if (!keys.has(key) && finite(p.telemetry[key as keyof typeof p.telemetry])) keys.add(key);
    return [...keys].sort();
  }, [archive]);
  const [edit, setEdit] = useState<LabConfig>(labDefaults),
    [cfg, setCfg] = useState(edit);
  const [second, setSecond] = useState<FlightPackage>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const a = useMemo(() => tryResult(() => analyzeSignals(archive, cfg)), [archive, cfg]);
  const b = useMemo(() => second && tryResult(() => analyzeSignals(second, cfg)), [second, cfg]);
  const result = a.value,
    other = b?.value;
  const data = useMemo(
    () =>
      [result, other].flatMap((r, i) =>
        r ? [{ label: (i ? 'B' : 'A') + ' · ' + r.aircraft, ...charts(r) }] : [],
      ),
    [result, other],
  );
  const unit = cfg.unit.trim() || 'User units';
  return (
    <section className="xt">
      <p>
        Choose two telemetry channels. Use x and y in a derived expression. Filters restart at each data gap.
        Units are user supplied.
      </p>
      <form
        className="fs-tools"
        onSubmit={(e) => {
          e.preventDefault();
          setCfg({ ...edit });
        }}
      >
        {(['x', 'y'] as const).map((k) => (
          <label key={k}>
            {k.toUpperCase()} channel
            <select
              aria-label={k.toUpperCase() + ' channel'}
              value={edit[k]}
              onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
            >
              {!channels.includes(edit[k]) && <option value={edit[k]}>{edit[k]} · missing</option>}
              {channels.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Expression
          <input
            maxLength={120}
            value={edit.formula}
            onChange={(e) => setEdit({ ...edit, formula: e.target.value })}
          />
        </label>
        <label>
          Output unit
          <input
            maxLength={20}
            value={edit.unit}
            onChange={(e) => setEdit({ ...edit, unit: e.target.value })}
          />
        </label>
        <label>
          Filter
          <select
            value={edit.filter}
            onChange={(e) => setEdit({ ...edit, filter: e.target.value as LabConfig['filter'] })}
          >
            <option value="none">Unfiltered</option>
            <option value="low">Low-pass</option>
            <option value="high">High-pass</option>
          </select>
        </label>
        {edit.filter !== 'none' && (
          <label>
            Cutoff · Hz
            <input
              type="number"
              min=".000001"
              step="any"
              required
              value={edit.cutoff}
              onChange={(e) => setEdit({ ...edit, cutoff: Number(e.target.value) })}
            />
          </label>
        )}
        <button>Run analysis</button>
      </form>
      <div className="fs-tools">
        <label>
          Compare recording
          <input
            type="file"
            accept=".jsonl,.gz"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = '';
              setBusy(true);
              setSecond(undefined);
              setError('');
              try {
                const v = await importFlightFile(file);
                if (v.aircraft !== archive.aircraft || v.aircraft === 'UNKNOWN')
                  throw Error('Choose a recording of the same known aircraft type.');
                setSecond(v);
              } catch (err) {
                setError(message(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {second && <button onClick={() => setSecond(undefined)}>Remove comparison</button>}
      </div>
      {busy && <p role="status">Reading recording…</p>}
      {[error, a.error, b?.error === a.error ? '' : b?.error].map(
        (v, i) =>
          v && (
            <p key={i} role="alert">
              {i === 2 ? 'B · ' : ''}
              {v}
            </p>
          ),
      )}
      {result && (
        <>
          <h3>
            {cfg.formula} · {unit} ·{' '}
            {cfg.filter === 'none' ? 'Unfiltered' : cfg.filter + '-pass ' + cfg.cutoff + ' Hz'}
          </h3>
          <p>
            X = {cfg.x} · Y = {cfg.y}. Regression fits the derived signal against X. Shared inputs can create
            correlation. {other && 'B uses its full recording. Each trace starts at its own elapsed zero.'}
          </p>
          <div className="xt-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    'Run',
                    'Pairs',
                    'Segments',
                    'Mean',
                    'RMS',
                    'Std dev',
                    'Pearson r',
                    'Slope',
                    'Intercept',
                    'R²',
                    'FFT peak · Hz',
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[result, other].map(
                  (r, i) =>
                    r && (
                      <tr key={i}>
                        <td>
                          {i ? 'B' : 'A'} · {r.aircraft} · {r.integrity ?? 'legacy'}
                        </td>
                        <td>
                          {r.count}/{r.total}
                        </td>
                        <td>{r.segments}</td>
                        {[
                          r.mean,
                          r.rms,
                          r.sd,
                          r.correlation,
                          r.slope,
                          r.intercept,
                          r.r2,
                          r.fft?.peak?.hz,
                        ].map((x, j) => (
                          <td key={j}>{fmt(x, 5)}</td>
                        ))}
                      </tr>
                    ),
                )}
              </tbody>
            </table>
          </div>
          <div className="fs-tools">
            <button
              onClick={() =>
                save(
                  'XMC-signals.json',
                  JSON.stringify({ primary: result, comparison: other }),
                  'application/json',
                )
              }
            >
              Lab JSON
            </button>
            <button
              onClick={() =>
                save(
                  'XMC-signals.csv',
                  csv([
                    ['run', 'index', 'seconds', cfg.x, cfg.y, cfg.formula, 'unit', 'gap_before'],
                    ...[result, other].flatMap((r, i) =>
                      r
                        ? r.samples.map((p) => [
                            i ? 'B' : 'A',
                            p.index,
                            p.seconds,
                            p.x,
                            p.y,
                            p.value,
                            unit,
                            p.gap,
                          ])
                        : [],
                    ),
                  ]),
                  'text/csv',
                )
              }
            >
              Signals CSV
            </button>
            {(result.fft || other?.fft) && (
              <button
                onClick={() =>
                  save(
                    'XMC-spectrum.csv',
                    csv([
                      ['run', 'Hz', 'amplitude', 'unit'],
                      ...[result, other].flatMap((r, i) =>
                        r ? r.spectrum.map((p) => [i ? 'B' : 'A', p.hz, p.value, unit]) : [],
                      ),
                    ]),
                    'text/csv',
                  )
                }
              >
                Spectrum CSV
              </button>
            )}
          </div>
          <Graph
            title="Derived signal"
            xLabel="Elapsed seconds"
            yLabel={unit}
            pick={pick}
            lines={data.map((v) => ({ label: v.label, points: v.time }))}
          />
          <Graph
            title="Regression against X"
            scatter
            fit={result.slope == null ? undefined : { slope: result.slope, intercept: result.intercept! }}
            xLabel={cfg.x}
            yLabel={unit}
            pick={pick}
            lines={data.map((v) => ({ label: v.label, points: v.scatter }))}
          />
          <p>
            FFT uses a Hann window after mean removal. The first power-of-two block of the longest continuous
            segment is used, up to 65,536 pairs. Sampling intervals must stay within 5% of their mean.
          </p>
          {[result, other].map(
            (r, i) =>
              r && (
                <p key={i}>
                  {i ? 'B' : 'A'} ·{' '}
                  {r.fft
                    ? r.fft.n +
                      ' samples from index ' +
                      r.fft.start +
                      ' · ' +
                      fmt(r.fft.hz, 4) +
                      ' Hz · ' +
                      fmt(r.fft.resolution, 5) +
                      ' Hz per bin'
                    : 'FFT unavailable. Select at least 32 regular, continuous samples.'}
                </p>
              ),
          )}
          {(result.fft || other?.fft) && (
            <Graph
              title="Single-sided amplitude"
              xLabel="Frequency · Hz"
              yLabel={unit}
              lines={data.map((v) => ({ label: v.label, points: v.spectrum }))}
            />
          )}
        </>
      )}
    </section>
  );
}

export type AirportTools = {
  runways: AirportRunway[];
  setRunways: (r: AirportRunway[]) => void;
  chooseRunway: (r: AirportRunway) => void;
};
export function Navigation({ archive, pick, runways, setRunways, chooseRunway }: Props & AirportTools) {
  const [plan, setPlan] = useState<Plan>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const calc = useMemo(() => tryResult(() => navigation(archive, plan)), [archive, plan]);
  const events = useMemo(() => airportEvents(archive, runways), [archive, runways]);
  const result = calc.value;
  const overlay = useMemo(() => {
    const origin = result?.rows[0];
    if (!origin) return [];
    const en = (lat: number, lon: number) => {
      const d = displacement(
        {
          latitudeDegrees: origin.lat,
          longitudeDegrees: origin.lon,
        } as (typeof archive.samples)[number]['telemetry'],
        { latitudeDegrees: lat, longitudeDegrees: lon } as (typeof archive.samples)[number]['telemetry'],
      )!;
      return { x: d[0] / 1852, y: d[1] / 1852 };
    };
    const tracks = [
      {
        label: 'Recorded position',
        points: result.rows.map((p) => ({ ...en(p.lat, p.lon), index: p.index, gap: p.gap })),
      },
    ];
    if (plan)
      tracks.push({
        label: 'Listed fixes',
        points: plan.fixes.map((p, i) => ({
          ...en(p.latitudeDegrees, p.longitudeDegrees),
          gap: i === 0,
          index: i,
        })),
      });
    return tracks;
  }, [result, plan]);
  const elapsed = (i: number) => fmt((archive.samples[i].at - archive.samples[0].at) / 1000, 1) + ' s';
  return (
    <section className="xt">
      <p>
        Load a flight plan to compare airborne samples with planned legs. Add airport data for independent
        runway matching at each recorded takeoff and landing.
      </p>
      <div className="fs-tools">
        <label>
          X-Plane flight plan
          <input
            type="file"
            disabled={busy}
            accept=".fms"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = '';
              setBusy(true);
              setError('');
              setPlan(undefined);
              try {
                if (file.size > 1024 * 1024) throw Error('Choose a plan under 1 MiB.');
                setPlan(parseFms(await file.text()));
              } catch (err) {
                setError(message(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {plan && <button onClick={() => setPlan(undefined)}>Remove plan</button>}
        <label>
          Airport data
          <input
            type="file"
            disabled={busy}
            accept=".dat,.gz"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = '';
              setError('');
              setBusy(true);
              setRunways([]);
              try {
                setRunways(await importAirportRunways(file));
              } catch (err) {
                setError(message(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        <span>{runways.length.toLocaleString()} runway ends</span>
      </div>
      {busy && <p role="status">Reading data…</p>}
      {(error || calc.error) && <p role="alert">{error || calc.error}</p>}
      {result && (
        <>
          <div className="fs-tools">
            <button
              onClick={() =>
                save(
                  'XMC-navigation.json',
                  JSON.stringify({
                    aircraft: archive.aircraft,
                    started: archive.samples[0].at,
                    integrity: archive.integrity,
                    complete: archive.complete,
                    segment: !!archive.segment,
                    plan,
                    events,
                    ...result,
                  }),
                  'application/json',
                )
              }
            >
              Navigation JSON
            </button>
            <button
              onClick={() =>
                save(
                  'XMC-track.csv',
                  csv([
                    [
                      'sample',
                      'elapsed_s',
                      'latitude',
                      'longitude',
                      'ground',
                      'gap',
                      'leg',
                      'distance_to_leg_m',
                      'signed_cross_track_m',
                    ],
                    ...result.rows.map((p) => [
                      p.index,
                      p.seconds,
                      p.lat,
                      p.lon,
                      p.ground,
                      p.gap,
                      p.leg,
                      p.error,
                      p.cross,
                    ]),
                  ]),
                  'text/csv',
                )
              }
            >
              Track CSV
            </button>
          </div>
          <div className="fs-kpi">
            {[
              ['Observed path', fmt(result.total / 1852) + ' NM'],
              ['Covered time', fmt(result.cover) + ' s'],
              ['Track breaks', result.breaks],
              ['Ground segments', result.taxi.length],
              ['Runway events', events.length],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b>{value}</b>
              </div>
            ))}
          </div>
          {overlay.length > 0 && (
            <>
              <Graph
                equalScale
                title="Recorded track and waypoint sequence"
                xLabel="East · NM"
                yLabel="North · NM"
                lines={overlay}
                pick={pick}
              />
              <p>
                Local projection from the first valid position. Axes use the same distance scale. Straight
                chart segments connect plan fixes. Distance statistics use great-circle geometry.
              </p>
            </>
          )}
          {plan && (
            <>
              <h3>
                {plan.origin} → {plan.destination} · Cycle {plan.cycle}
              </h3>
              <p>
                {fmt((result.plannedM ?? 0) / 1852)} NM between listed fixes · {result.pairs} airborne
                comparisons · RMS {fmt(result.rmsM)} m ·{' '}
                {result.worst != null && (
                  <button onClick={() => pick(result.worst!)}>Peak {fmt(result.peakM)} m</button>
                )}
              </p>
              <p>
                Great-circle distances to ordered plan legs. One point per {result.skip} samples. Altitude
                differences use the nearest assigned observation within 1 NM. Zero plan altitudes are treated
                as unspecified. Check that the plan matches this recording.
              </p>
              {plan.procedures.length > 0 && (
                <p className="fs-warn">
                  Procedure labels only · {plan.procedures.join(' · ')}. Geometry between listed fixes omits
                  procedure turns and restrictions.
                </p>
              )}
              {result.pairs > 0 && (
                <Graph
                  title="Distance to planned leg"
                  xLabel="Elapsed seconds"
                  yLabel="Metres"
                  pick={pick}
                  lines={[
                    {
                      label: 'Airborne samples',
                      points: result.rows.flatMap((p, i) =>
                        p.error == null
                          ? []
                          : [
                              {
                                x: p.seconds,
                                y: p.error,
                                index: p.index,
                                gap: p.gap || result.rows[i - 1]?.error == null,
                              },
                            ],
                      ),
                    },
                  ]}
                />
              )}
              <article>
                <h3>Flight plan · {result.points.length} fixes</h3>
                <div className="xt-scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          'Fix',
                          'Via',
                          'Latitude',
                          'Longitude',
                          'Plan ft',
                          'Nearest m',
                          'Δ ft',
                          'Sample',
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.points.map((p, i) => (
                        <tr key={i}>
                          <td>{p.name}</td>
                          <td>{p.via}</td>
                          <td>{fmt(p.latitudeDegrees, 5)}</td>
                          <td>{fmt(p.longitudeDegrees, 5)}</td>
                          <td>{fmt(p.altitudeFt)}</td>
                          <td>{fmt(p.nearestM)}</td>
                          <td>{fmt(p.altitudeDeltaFt)}</td>
                          <td>
                            {p.index == null ? (
                              '—'
                            ) : (
                              <button onClick={() => pick(p.index!)}>{elapsed(p.index)}</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            </>
          )}
          <article>
            <h3>Airport and runway events</h3>
            <p>
              Choose a matched runway to apply it to the analysis panels. Station starts at the displaced
              threshold. Positive offset is right of course.
            </p>
            {events.length ? (
              <div className="xt-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Event',
                        'Elapsed',
                        'Runway',
                        'Station m',
                        'Offset m',
                        'Remaining m',
                        'Roll m',
                        'IAS kt',
                        'Bracket ms',
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e) => (
                      <tr key={e.index}>
                        <td>
                          {e.label} · {e.classification}
                        </td>
                        <td>
                          <button onClick={() => pick(e.index)}>{elapsed(e.index)}</button>
                        </td>
                        <td>
                          {e.runway ? (
                            <button
                              onClick={() => {
                                chooseRunway(e.runway!);
                                pick(e.index);
                              }}
                            >
                              {e.runway.airport} {e.runway.ident}
                            </button>
                          ) : runways.length ? (
                            'Unresolved'
                          ) : (
                            'Load apt.dat'
                          )}
                        </td>
                        {[e.station, e.offset, e.remaining, e.rollM, e.ias, e.bracketMs].map((v, i) => (
                          <td key={i}>{fmt(v, 1)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No continuous weight-on-wheels transitions.</p>
            )}
          </article>
          <article>
            <h3>Taxi movement</h3>
            <p>
              Contiguous ground movement between 1 and 30 kt. Includes slow runway movement and possible
              pushback. Stationary time and gaps are excluded.
            </p>
            {result.taxi.length ? (
              <div className="xt-scroll">
                <table>
                  <thead>
                    <tr>
                      {['Segment', 'Start', 'End', 'Time s', 'Distance m', 'Peak kt'].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.taxi.map((t) => (
                      <tr key={t.start}>
                        <td>{t.kind}</td>
                        <td>
                          <button onClick={() => pick(t.start)}>{elapsed(t.start)}</button>
                        </td>
                        <td>
                          <button onClick={() => pick(t.end)}>{elapsed(t.end)}</button>
                        </td>
                        <td>{fmt(t.seconds)}</td>
                        <td>{fmt(t.distance)}</td>
                        <td>{fmt(t.peakKt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No qualifying ground movement.</p>
            )}
          </article>
        </>
      )}
    </section>
  );
}
