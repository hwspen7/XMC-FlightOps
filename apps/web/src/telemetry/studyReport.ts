import { compareReviews, reviewCsv, type Review } from './engineering';
import { panels, type Study } from './flightStudy';
import { finite } from './flightPackage';
import { history } from './identification';
import type { RouteComparison } from './routeComparison';

export function baseline(summary: Review) {
  const { aircraft, start, end, modes, integrity, complete, segment, quality } = summary;
  return {
    aircraft,
    start,
    end,
    modes,
    integrity,
    complete,
    segment,
    quality,
    metrics: [
      ...summary.metrics,
      {
        group: 'Events',
        name: 'Advisories per captured hour',
        unit: '/h',
        value:
          quality.seconds && quality.flagSamples === summary.samples
            ? (3600 * summary.episodes.length) / quality.seconds
            : null,
        count: summary.episodes.length,
        index: null,
      },
    ],
  };
}
export type Baseline = ReturnType<typeof baseline>;
export function compareHistory(primary: Review, list: Baseline[]) {
  if (!list.length) return [];
  const flights = list.slice().sort((a, b) => a.start - b.start);
  const startTimes = new Set<number>([primary.start]);
  for (const b of flights) {
    if (startTimes.has(b.start)) throw Error('Duplicate flight start time. Choose distinct recordings.');
    startTimes.add(b.start);
    if (
      !b.complete ||
      b.integrity !== 'verified' ||
      b.segment ||
      b.aircraft !== primary.aircraft ||
      b.aircraft === 'UNKNOWN' ||
      [...b.modes].sort().join() !== [...primary.modes].sort().join() ||
      b.modes.includes('unmarked')
    )
      throw Error(
        'Historical baselines require complete, verified archives with a matching aircraft and source mode.',
      );
  }
  return baseline(primary).metrics.flatMap((m) => {
    const values = flights
      .map((b) => b.metrics.find((x) => x.name === m.name && x.unit === m.unit)?.value)
      .filter(finite);
    const h = history(values, m.value);
    return h ? [{ name: m.name, unit: m.unit, current: m.value, ...h }] : [];
  });
}
export type Comparison = { route?: RouteComparison; second?: Review; list?: Baseline[] };
export function report(study: Study, comparison: Comparison) {
  const { second, list = [], route } = comparison;
  const delta = second && !route ? compareReviews(study.review, second) : [];
  const trends = compareHistory(study.review, list);
  return { ...study, panels, comparison: { second, route, list, trends, delta } };
}
export function studyCsv(data: ReturnType<typeof report>) {
  const { second, route, trends, list } = data.comparison;
  const rows: unknown[][] = [];
  data.groups.forEach((g, k) => {
    for (const m of g.measures) rows.push(['A', panels[k], m.note, m.name, m.value, m.unit, m.index]);
    for (const v of g.traces)
      for (const key of ['low', 'high', 'mean', 'rms'] as const) {
        const item = v[key];
        rows.push([
          'A',
          panels[k],
          key,
          v.name,
          typeof item === 'object' ? item?.v : item,
          v.unit,
          typeof item === 'object' ? item?.i : null,
          null,
          v.count,
        ]);
      }
  });
  for (const f of list)
    for (const m of f.metrics)
      rows.push(['History', f.aircraft, m.group, m.name, m.value, m.unit, null, f.start, m.count]);
  for (const m of trends)
    for (const k of ['mean', 'sd', 'low', 'high', 'slope', 'z'] as const)
      rows.push(['History', 'Baseline', k, m.name, m[k], k === 'z' ? 'σ' : m.unit, null, null, m.n]);
  return (
    reviewCsv(data.review, second, route) +
    rows
      .map((row) =>
        row
          .map((x) =>
            x == null
              ? ''
              : '"' +
                (typeof x === 'string' && /^\s*[-+=@]/.test(x) ? "'" : '') +
                String(x).replaceAll('"', '""') +
                '"',
          )
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  );
}
