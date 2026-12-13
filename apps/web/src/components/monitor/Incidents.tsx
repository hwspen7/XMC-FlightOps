import { useEffect, useState } from 'react';
import {
  failureNames,
  incidentCases,
  parseCase,
  resolvePlan,
  triggerRanges,
  triggerStages,
  type FlightLeg,
  type FlightTelemetry,
  type IncidentCase,
  type IncidentPlan,
  type IncidentReport,
  type Trigger,
} from '@xplane/shared';
import './incidents.css';

function clock(v: number) {
  return new Date(Math.floor(v) * 1000).toISOString().slice(11, 19).replace(/^00:/, '');
}
function source(c: IncidentCase) {
  return (
    <a href={c.source} target="_blank" rel="noreferrer">
      {incidentCases.some((v) => v.id === c.id) ? 'ATSB investigation' : 'User-supplied evidence'} · {c.id} ↗
    </a>
  );
}
export function IncidentArchive({
  record,
  select,
  loadRoute,
}: {
  loadRoute?: () => void;
  record: IncidentCase;
  select: (r: IncidentCase) => void;
}) {
  const [at, seek] = useState(0),
    [playing, play] = useState(false),
    [rate, speed] = useState(30),
    [error, setError] = useState('');
  const end = record.points.at(-1)!.second;
  useEffect(() => {
    if (!playing) return;
    const start = performance.now(),
      base = at;
    const timer = setInterval(() => {
      const current = base + ((performance.now() - start) * rate) / 1000;
      seek(Math.min(end, current));
      if (current >= end) play(false);
    }, 100);
    return () => clearInterval(timer);
  }, [playing, rate, end]);
  const point = record.points.filter((p) => p.second <= at).at(-1)!;
  function load(next: IncidentCase) {
    play(false);
    seek(0);
    select(next);
    setError('');
  }
  const builtIn = incidentCases.includes(record);
  return (
    <details
      className="xinc xinc-archive"
      onToggle={(e) => {
        if (!e.currentTarget.open) play(false);
      }}
    >
      <summary>Accident reconstruction · B738</summary>
      <div className="xinc-layout">
        <div>
          <small>INVESTIGATION TIMELINE · READ ONLY</small>
          <select
            aria-label="Investigation record"
            value={record.id}
            onChange={(e) => load(incidentCases.find((c) => c.id === e.target.value)!)}
          >
            {(!builtIn ? [record, ...incidentCases] : incidentCases).map((c) => (
              <option key={c.id} value={c.id}>
                {c.date} · {c.registration} · {c.origin} → {c.destination}
              </option>
            ))}
          </select>
          {source(record)}
          <p>{record.notes}</p>
          <p>
            ~ denotes an approximate time. Only documented events are shown. Playback here never controls
            X-Plane.
          </p>
          <label>
            Import JSON
            <input
              type="file"
              accept=".json"
              aria-label="Import incident evidence"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  if (file.size > 500000) throw Error('Maximum 500 KB');
                  load(parseCase(JSON.parse(await file.text())));
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <a
            download="incident-evidence.json"
            href={
              'data:application/json;charset=utf-8,' +
              encodeURIComponent(
                JSON.stringify(builtIn ? { ...record, id: 'Imported ' + record.id } : record, null, 2),
              )
            }
          >
            Download editable JSON
          </a>
        </div>
        <div>
          <small>
            LAST DOCUMENTED EVENT · T+{clock(at)} / {clock(end)}
          </small>
          <h3>{point.text}</h3>
          <p>
            {point.lat != null && point.lat + '°, ' + point.lon + '° · '}
            {point.altitudeFt != null && point.altitudeFt + ' ft · '}
            {point.iasKt != null && point.iasKt + ' kt'}
          </p>
          <input
            type="range"
            min={0}
            max={end}
            step="any"
            aria-label="Investigation time"
            value={at}
            onChange={(e) => {
              play(false);
              seek(+e.target.value);
            }}
          />
          <div className="xinc-controls">
            <button
              onClick={() => {
                if (at >= end) seek(0);
                play(!playing);
              }}
            >
              {playing ? 'Pause timeline' : 'Play timeline'}
            </button>
            <select aria-label="Timeline speed" value={rate} onChange={(e) => speed(+e.target.value)}>
              {[1, 10, 30, 120, 600].map((k) => (
                <option key={k} value={k}>
                  {k}×
                </option>
              ))}
            </select>
          </div>
          <div className="xinc-events">
            {record.points.map((p) => (
              <button
                key={p.second}
                aria-pressed={p === point}
                onClick={() => {
                  seek(p.second);
                  play(false);
                }}
              >
                <strong>
                  {p.approximate ? '~' : ''}
                  {clock(p.second)}
                </strong>
                {p.text}
              </button>
            ))}
          </div>
          {builtIn && (
            <button disabled={!loadRoute} onClick={loadRoute}>
              Load simulated case route
            </button>
          )}
          <p>
            {builtIn ? 'Enter the pairing code below to load a modeled route. ' : ''}For a different route,
            select a B738 leg and choose Historical reconstruction under Physics flight.
          </p>
        </div>
      </div>
    </details>
  );
}
export function incidentIssue(plan: IncidentPlan | undefined, t: FlightTelemetry) {
  if (!plan) return '';
  try {
    const { allowed } = resolvePlan(plan);
    if (t.incidentAvailable == null || t.incidentApplied !== 0 || t.incidentDirty !== 0)
      return 'Check native failure support and reset any unresolved session.';
    if ((t.incidentAvailable & allowed) !== allowed)
      return 'Selected failures are unavailable or already configured in X-Plane.';
  } catch {
    return 'Select distinct failures with valid triggers. Imported timelines need at least one channel.';
  }
  return '';
}
const defaultTrigger: Trigger = { kind: 'stage', stage: 'Cruise' };
function TriggerField({ trigger: t, change }: { trigger: Trigger; change: (v: Trigger) => void }) {
  const num = (name: string, value: number, min: number, max: number, update: (v: number) => void) => (
    <label key={name}>
      {name}
      <input
        type="number"
        aria-label={name}
        min={min}
        max={max}
        step="any"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => update(e.target.valueAsNumber)}
      />
    </label>
  );
  return (
    <>
      <select
        aria-label="Trigger type"
        value={t.kind}
        onChange={(e) => {
          const kind = e.target.value as Trigger['kind'];
          change(
            kind === 'stage'
              ? defaultTrigger
              : kind === 'area'
                ? { kind, lat: 0, lon: 0, radiusKm: 5 }
                : { kind, value: Math.min(triggerRanges[kind][2], 60) },
          );
        }}
      >
        <option value="stage">Flight stage</option>
        <option value="area">Geographic radius</option>
        {Object.entries(triggerRanges).map(([key, [label]]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      {t.kind === 'stage' ? (
        <select
          aria-label="Flight stage"
          value={t.stage}
          onChange={(e) => change({ ...t, stage: e.target.value })}
        >
          {triggerStages.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      ) : t.kind === 'area' ? (
        <>
          {num('Latitude', t.lat, -85, 85, (lat) => change({ ...t, lat }))}
          {num('Longitude', t.lon, -180, 180, (lon) => change({ ...t, lon }))}
          {num('Radius · km', t.radiusKm, 0.1, 500, (radiusKm) => change({ ...t, radiusKm }))}
        </>
      ) : (
        num(triggerRanges[t.kind][0], t.value, triggerRanges[t.kind][1], triggerRanges[t.kind][2], (value) =>
          change({ ...t, value }),
        )
      )}
    </>
  );
}
export function IncidentEditor({
  plan,
  change,
  record,
  leg,
  t,
  armed,
  arm,
}: {
  plan?: IncidentPlan;
  change: (v?: IncidentPlan) => void;
  record: IncidentCase;
  leg: FlightLeg;
  t: FlightTelemetry;
  armed: boolean;
  arm: (v: boolean) => void;
}) {
  const events = plan?.mode === 'scheduled' ? plan.events : [];
  const next = failureNames.findIndex((_, i) => !events.some((e) => e.channel === i));
  return (
    <div className="xinc">
      <small>FLIGHT SCENARIO</small>
      <select
        disabled={!!leg.scenarioId}
        aria-label="Flight scenario"
        value={!plan ? 'off' : plan.mode === 'scheduled' ? 'scheduled' : 'historical'}
        onChange={(e) => {
          change(
            e.target.value === 'off'
              ? undefined
              : e.target.value === 'scheduled'
                ? { mode: 'scheduled', events: [{ channel: 0, trigger: defaultTrigger }] }
                : incidentCases.includes(record)
                  ? { mode: 'historical', caseId: record.id }
                  : { mode: 'imported', record },
          );
        }}
      >
        <option value="off">Normal flight</option>
        <option value="scheduled">Scheduled failures</option>
        <option value="historical">Historical reconstruction</option>
      </select>
      {plan && (
        <>
          {plan.mode === 'scheduled' ? (
            <>
              {events.map((ev, i) => {
                const patch = (value: Partial<typeof ev>) =>
                  change({ ...plan, events: events.map((v, j) => (i === j ? { ...v, ...value } : v)) });
                return (
                  <div className="xinc-event" key={i}>
                    <select
                      aria-label="Failure channel"
                      value={ev.channel}
                      onChange={(e) => patch({ channel: +e.target.value })}
                    >
                      {failureNames.map((name, ch) => (
                        <option
                          key={name}
                          value={ch}
                          disabled={events.some((v, j) => i !== j && v.channel === ch)}
                        >
                          {name}
                          {(t.incidentAvailable ?? 0) & (1 << ch) ? '' : ' · unavailable'}
                        </option>
                      ))}
                    </select>
                    <TriggerField trigger={ev.trigger} change={(trigger) => patch({ trigger })} />
                    {events.length > 1 && (
                      <button onClick={() => change({ ...plan, events: events.filter((_, j) => j !== i) })}>
                        Remove event
                      </button>
                    )}
                  </div>
                );
              })}
              {next >= 0 && (
                <button
                  onClick={() =>
                    change({ ...plan, events: [...events, { channel: next, trigger: defaultTrigger }] })
                  }
                >
                  Add failure
                </button>
              )}
            </>
          ) : (
            <>
              {source(record)}
              <p>{record.notes}</p>
              {record.points
                .filter((v) => v.channel != null)
                .map((v) => (
                  <b key={v.second}>
                    {failureNames[v.channel!]} ·{' '}
                    {plan.mode === 'imported'
                      ? clock(v.second) + ' after roll'
                      : v.channel === 1
                        ? 'Rotation'
                        : clock(v.second) + ' after liftoff'}
                  </b>
                ))}
              <p role="alert">
                {leg.route?.origin.split(' ')[0] !== record.origin ||
                leg.route?.destination.split(' ')[0] !== record.destination
                  ? 'Different route. '
                  : ''}
                Hypothetical run on {leg.route?.origin} → {leg.route?.destination}. The selected route
                determines the destination. Events beyond landing will remain pending.
              </p>
            </>
          )}
          <p>
            Triggers start at takeoff roll and stay active until stop. Guidance uses simulator feedback. Arrival
            taxi and native AP are disabled.
          </p>
          <label>
            <input type="checkbox" checked={armed} onChange={(e) => arm(e.target.checked)} />
            Arm simulator failures for this flight
          </label>
        </>
      )}
    </div>
  );
}
export function IncidentStatus({ report: r }: { report: IncidentReport }) {
  const max = Math.max(1, ...r.trace.map((p) => p.altitudeFt)),
    end = r.elapsed || 1;
  return (
    <div className="xinc">
      <small>
        SIMULATED · {r.route} · T+{clock(r.elapsed)}
      </small>
      {r.syntheticRoute && <p>Synthetic guidance route</p>}
      {r.reference && source(r.reference)}
      {r.events.map((e) => (
        <div key={e.channel} className="xinc-event">
          <b>{failureNames[e.channel]}</b>
          {e.referenceSecond != null && (
            <p>
              Reported T+{clock(e.referenceSecond)}{' '}
              {e.requested &&
                ' · trigger offset ' +
                  (
                    e.requested.seconds -
                    (r.liftoff && e.trigger.kind === 'airborne' ? r.liftoff : 0) -
                    e.referenceSecond
                  ).toFixed(1) +
                  ' s'}
            </p>
          )}
          <p>
            {e.requested
              ? e.requested.stage +
                ' · ' +
                e.requested.altitudeFt.toFixed(0) +
                ' ft · ' +
                e.requested.iasKt.toFixed(0) +
                ' kt · T+' +
                clock(e.requested.seconds)
              : 'Waiting for trigger'}
          </p>
          <p>
            {e.confirmed
              ? 'Failure selector verified at T+' + clock(e.confirmed.seconds)
              : 'Selector unconfirmed'}
          </p>
          <p>
            {e.response ? 'Signal change at T+' + clock(e.response.seconds) : 'No independent signal change'} ·{' '}
            {e.channel < 2 ? 'Running' : e.channel < 4 ? 'Switch' : 'Pressure (raw)'}{' '}
            {e.requested?.signal ?? '—'} → {e.latestSignal ?? '—'}
          </p>
        </div>
      ))}
      <p>
        After trigger · peak bank {r.maxBank.toFixed(1)}° · peak slip {r.maxSlip?.toFixed(1) ?? '—'}° · min
        airborne IAS {r.minIas?.toFixed(0) ?? '—'} kt · peak lateral error {r.peakLateralM.toFixed(0)} m
      </p>
      {r.trace.length > 1 && (
        <>
          <small>SIMULATED ALTITUDE · FT · PEAK {max.toFixed(0)}</small>
          <svg viewBox="0 0 300 85" role="img" aria-label="Simulated altitude and failure markers">
            <polyline
              points={r.trace
                .map((p) => [(p.seconds / end) * 300, 80 - (Math.max(0, p.altitudeFt) / max) * 75].join(','))
                .join(' ')}
              stroke="#62dcef"
              fill="none"
              strokeWidth="2"
            />
            {r.events.map(
              (e) =>
                e.requested && (
                  <path
                    key={e.channel}
                    d={'M' + (e.requested.seconds / end) * 300 + ' 0v85'}
                    stroke="#f6b76a"
                  />
                ),
            )}
          </svg>
        </>
      )}
      {r.release != null && (
        <b>{r.release ? 'Failure selectors released' : 'Cleanup unverified · inspect X-Plane'}</b>
      )}
    </div>
  );
}
