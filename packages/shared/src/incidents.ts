import type { FlightTelemetry } from './index';
import { failures, maxEvents, failureDigest } from './failures';
export * from './failures';
export const triggerStages = [
  'Takeoff roll',
  'Rotation',
  'Initial climb',
  'Climb',
  'Cruise',
  'Descent',
  'Approach',
  'Final approach',
  'Flare',
  'Rollout',
  'Go-around',
] as const;
export const triggerRanges = {
  roll: ['Seconds from roll', 0, 86400],
  airborne: ['Seconds from liftoff', 0, 86400],
  above: ['Climb through MSL · ft', -1500, 50000],
  below: ['Descend through MSL · ft', -1500, 50000],
  progress: ['Route progress · %', 0, 100],
  wind: ['Wind at least · kt', 1, 200],
  ias: ['IAS at least · kt', 1, 400],
} as const;
export type Trigger =
  | { kind: keyof typeof triggerRanges; value: number }
  | { kind: 'after'; channel: number; delay: number; when: 'confirmed' | 'response' }
  | { kind: 'stage'; stage: string }
  | { kind: 'area'; lat: number; lon: number; radiusKm: number };
export interface IncidentEvent {
  channel: number;
  trigger: Trigger;
}
export interface CasePoint {
  second: number;
  text: string;
  approximate?: boolean;
  lat?: number;
  lon?: number;
  altitudeFt?: number;
  iasKt?: number;
  channel?: number;
}
export interface IncidentCase {
  id: string;
  date: string;
  registration: string;
  origin: string;
  destination: string;
  source: string;
  notes: string;
  points: CasePoint[];
}
export const incidentCases: IncidentCase[] = [
  {
    id: 'AO-2024-057',
    date: '2024-11-08',
    registration: 'VH-VYH',
    origin: 'YSSY',
    destination: 'YSSY',
    source: 'https://www.atsb.gov.au/investigations/ao-2024-057',
    notes:
      'Sydney to Brisbane, returned to Sydney. Local clock from 12:34:35. Simulation uses rotation as a proxy for the recorded decision-speed event. The selected leg determines the landing runway.',
    points: [
      { second: 0, text: 'Takeoff roll on Sydney 34R' },
      { second: 45, text: 'Right engine failure at the decision speed call', channel: 1 },
      { second: 48, text: 'Rotation. The crew continued the takeoff and subsequently declared PAN PAN.' },
      {
        second: 985,
        text: 'Holding south of Sydney. Crew briefing and passenger announcement.',
        approximate: true,
      },
      { second: 1585, text: 'Crew ready for approach to the longer runway', approximate: true },
      { second: 1875, text: 'Single-engine landing on Sydney 34L' },
    ],
  },
  {
    id: 'AO-2023-007',
    date: '2023-01-18',
    registration: 'VH-XZB',
    origin: 'NZAA',
    destination: 'YSSY',
    source: 'https://www.atsb.gov.au/investigations/ao-2023-007',
    notes:
      'Auckland to Sydney. Departure and landing clocks are local to different airports. Simulation uses liftoff as the departure clock. Reported flight levels are pressure levels.',
    points: [
      { second: 0, text: 'Departure from Auckland at 14:30 local', approximate: true },
      { second: 1200, text: 'Cruise at FL360', approximate: true },
      {
        second: 5040,
        text: 'Left engine shutdown. MAYDAY and request for descent to FL240.',
        approximate: true,
        channel: 0,
      },
      {
        second: 5100,
        text: 'Descent clearance. Restart was unsuccessful. Urgency was later downgraded to PAN PAN.',
        approximate: true,
      },
      { second: 10560, text: 'Single-engine landing at Sydney at 15:26 local', approximate: true },
    ],
  },
];
export type IncidentPlan =
  | { mode: 'scheduled'; events: IncidentEvent[]; automaticDiversion?: boolean }
  | { mode: 'historical'; caseId: string }
  | { mode: 'imported'; record: IncidentCase };
export interface IncidentSample {
  seconds: number;
  stage: string;
  lat: number;
  lon: number;
  altitudeFt: number;
  iasKt: number;
  bank: number;
  slip?: number | null;
  signal?: number | null;
  propulsion?: string;
}
export interface IncidentEntry extends IncidentEvent {
  referenceSecond?: number;
  requested?: IncidentSample;
  confirmed?: IncidentSample;
  response?: IncidentSample;
  selector?: string;
  signalLabel?: string;
  latestSignal?: number | null;
}
export interface RecoveryDecision {
  action: 'Continue' | 'Return' | 'Divert' | 'Hold route' | 'Glide';
  reason: string;
  at: number;
  selected?: string;
  candidates: {
    runway: string;
    distanceKm: number;
    lengthM: number;
    crosswindKt?: number;
    tailwindKt?: number;
    score: number;
  }[];
  track?: { lat: number; lon: number }[];
}
export interface IncidentReport {
  startClock?:number;
  automaticDiversion?: boolean;
  decisions?: RecoveryDecision[];
  checklist?: { name: string; status: 'verified' | 'pending' | 'warning' | 'unavailable'; detail: string }[];
  catalog?: string;
  syntheticRoute?: boolean;
  mode: IncidentPlan['mode'];
  reference?: IncidentCase;
  route: string;
  events: IncidentEntry[];
  elapsed: number;
  release?: boolean;
  maxBank: number;
  maxSlip?: number;
  minIas?: number;
  peakLateralM: number;
  trace: IncidentSample[];
  liftoff?: number;
}
const bounded = (n: unknown, lo: number, hi: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid incident plan or evidence. Check channels, limits, source URL and time order.');
}
export function parseCase(data: unknown): IncidentCase {
  const c = data as IncidentCase;
  check(
    c &&
      typeof c.id === 'string' &&
      /^[a-z0-9 -]{1,48}$/i.test(c.id) &&
      !incidentCases.some((v) => v.id === c.id),
  );
  check(
    typeof c.date === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(c.date) &&
      Number.isFinite(Date.parse(c.date)) &&
      new Date(c.date).toISOString().slice(0, 10) === c.date,
  );
  check(
    [c.origin, c.destination].every((v) => typeof v === 'string' && /^[A-Z0-9]{4}$/.test(v)) &&
      typeof c.registration === 'string' &&
      /^[A-Z0-9-]{2,16}$/.test(c.registration),
  );
  check(
    typeof c.source === 'string' &&
      c.source.length <= 500 &&
      /^https:\/\//.test(c.source) &&
      !new URL(c.source).username &&
      typeof c.notes === 'string' &&
      c.notes.length <= 600,
  );
  check(Array.isArray(c.points) && c.points.length >= 2 && c.points.length <= 512 && c.points[0]?.second === 0);
  const points = c.points.map((p, i) => {
    check(
      p &&
        bounded(p.second, 0, 86400) &&
        (!i || p.second > c.points[i - 1].second) &&
        typeof p.text === 'string' &&
        p.text.length > 0 &&
        p.text.length <= 240,
    );
    check(
      (p.lat === undefined && p.lon === undefined) || (bounded(p.lat, -90, 90) && bounded(p.lon, -180, 180)),
    );
    check(
      (p.altitudeFt === undefined || bounded(p.altitudeFt, -1500, 50000)) &&
        (p.iasKt === undefined || bounded(p.iasKt, 0, 500)),
    );
    check(
      p.channel === undefined || (Number.isInteger(p.channel) && bounded(p.channel, 0, failures.length - 1)),
    );
    const { second, text, lat, lon, altitudeFt, iasKt, channel } = p;
    return { second, text, lat, lon, altitudeFt, iasKt, channel, approximate: p.approximate === true };
  });
  const { id, date, origin, destination, registration, source, notes } = c;
  return { id, date, origin, destination, registration, source, notes, points };
}
export function resolvePlan(plan: IncidentPlan) {
  check(plan && ['historical', 'scheduled', 'imported'].includes(plan.mode));
  const reference =
    plan.mode === 'imported'
      ? parseCase(plan.record)
      : plan.mode === 'historical'
        ? incidentCases.find((c) => c.id === plan.caseId)
        : undefined;
  const events: IncidentEntry[] =
    plan.mode === 'scheduled'
      ? plan.events
      : (reference?.points.flatMap((p) =>
          p.channel === undefined
            ? []
            : [
                {
                  channel: p.channel,
                  referenceSecond: p.second,
                  trigger:
                    plan.mode === 'imported'
                      ? { kind: 'roll', value: p.second }
                      : p.channel === 1
                        ? { kind: 'stage', stage: 'Rotation' }
                        : { kind: 'airborne', value: p.second },
                },
              ],
        ) ?? []);
  check(Array.isArray(events) && events.length > 0 && events.length <= maxEvents);
  if (plan.mode === 'scheduled')
    check(plan.automaticDiversion === undefined || typeof plan.automaticDiversion === 'boolean');
  const seen = new Set<number>();
  const entries = events.map((e) => {
    check(
      e && Number.isInteger(e.channel) && bounded(e.channel, 0, failures.length - 1) && !seen.has(e.channel),
    );

    const t = e.trigger;
    check(t && typeof t.kind === 'string');
    let trigger: Trigger;
    if (t.kind === 'after') {
      check(
        seen.has(t.channel) && bounded(t.delay, 0, 86400) && (t.when === 'confirmed' || t.when === 'response'),
      );
      trigger = { kind: t.kind, channel: t.channel, delay: t.delay, when: t.when };
    } else if (t.kind === 'stage') {
      check(triggerStages.some((s) => t.stage === s));
      trigger = { kind: t.kind, stage: t.stage };
    } else if (t.kind === 'area') {
      check(bounded(t.lat, -85, 85) && bounded(t.lon, -180, 180) && bounded(t.radiusKm, 0.1, 500));
      trigger = { kind: t.kind, lat: t.lat, lon: t.lon, radiusKm: t.radiusKm };
    } else {
      check(Object.prototype.hasOwnProperty.call(triggerRanges, t.kind));
      const [, min, max] = triggerRanges[t.kind];
      check(bounded(t.value, min, max));
      trigger = { kind: t.kind, value: t.value };
    }
    seen.add(e.channel);
    return {
      channel: e.channel,
      selector: failures[e.channel][0],
      trigger,
      referenceSecond: reference ? e.referenceSecond : undefined,
    };
  });
  const ids = [...seen].sort((a, b) => a - b);
  const slots = ids.some((i) => i >= 6) ? ids : undefined;
  const allowed = slots ? 2 ** ids.length - 1 : ids.reduce((mask, i) => mask | (1 << i), 0);
  return { reference, entries, allowed, slots };
}

// Indicate a measured change only. A simulator selector and the physical effect
// are separate evidence, particularly on redundant systems and instrument faults.
export function observeFailure(key: string, t: Partial<FlightTelemetry>) {
  const drop = (a: number, b: number) => a > 0 && b >= 0 && b < 0.8 * a;
  const off = (a: number, b: number) => a === 1 && b === 0;
  const read = (label: string, value: number | null | undefined, changed = drop) => ({ label, value, changed });
  const left = key.endsWith('0');
  if (/^rel_(engfai|engfla|seize_|engsep)[01]$/.test(key))
    return read('Running', left ? t.engineRunningLeft : t.engineRunningRight, off);
  if (/^rel_genera[01]$/.test(key)) return read('Switch', left ? t.generatorLeftOn : t.generatorRightOn, off);
  if (/^rel_hyd(pmp|leak|overp|sys)/.test(key))
    return read(
      'Pressure (raw)',
      key.endsWith('2') ? t.hydraulicPressure2Raw : t.hydraulicPressure1Raw,
      key.includes('overp') ? (a, b) => a > 0 && b > 1.2 * a : drop,
    );
  if (/^rel_oilpmp/.test(key))
    return read('Oil pressure (psi)', left ? t.oilPressureLeftPsi : t.oilPressureRightPsi);
  if (/^rel_(eng_lo|.*fuepmp|fuelfl)/.test(key))
    return read('Fuel flow (kg/s)', left ? t.fuelFlowLeftKgS : t.fuelFlowRightKgS);
  if (/^rel_(airres|comsta|fadec_)/.test(key)) return read('N1 (%)', left ? t.n1LeftPercent : t.n1RightPercent);
  if (/^rel_(gen_esys|esys|invert|gen[01]_lo)/.test(key)) return read('Bus voltage', t.electricalBusVolts);
  if (/^rel_e_bus[01]_/.test(key))
    return read(
      'Bus voltage',
      t.electricalBusVolts,
      key.endsWith('_hi') ? (a, b) => a > 0 && b > a * 1.15 : drop,
    );
  if (/^rel_(bat|lobatt)/.test(key))
    return read(
      'Battery voltage',
      t.batteryVolts,
      key.endsWith('_hi') ? (a, b) => a > 0 && b > 1.15 * a : drop,
    );
  if (/^rel_(depres|bleed_air)/.test(key)) return read('Cabin differential (psi)', t.cabinDifferentialPsi);
  if (/^rel_ice_surf/.test(key)) return read('Wing ice fraction', t.wingIceRatio, (a, b) => b - a > 0.02);
  // Residual against two mutually consistent independent instruments,
  // not a change in the aircraft's actual airspeed or altitude.
  const sensorIndex=(m:string)=>m.endsWith('_stby')||m.endsWith('_stby_err')?2:m.endsWith('2')||m.endsWith('2_err')?1:0;
  const residual=(values:(number|null|undefined)[],index:number,tolerance:number)=>{const other=values.filter((_,i)=>i!==index),v=values[index];return typeof v==='number'&&Number.isFinite(v)&&other.every(x=>typeof x==='number'&&Number.isFinite(x))&&Math.abs(other[0]!-other[1]!)<=tolerance?Math.abs(v-(other[0]!+other[1]!)/2):null;};
  if(/^rel_pitot(2|_stby)?$/.test(key))return read('IAS instrument disagreement (kt)',residual([t.pilotIasKt,t.copilotIasKt,t.standbyIasKt],sensorIndex(key),8),(a,b)=>a<=8&&b>12);
  if(/^rel_static(1|2|_stby)?(_err)?$/.test(key)){
   const settings=[t.pilotBaroInHg,t.copilotBaroInHg,t.standbyBaroInHg],same=settings.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=25&&x<=35)&&Math.max(...settings as number[])-Math.min(...settings as number[])<=.02;
   return read('Barometric altitude disagreement (ft)',same?residual([t.pilotAltitudeFt,t.copilotAltitudeFt,t.standbyAltitudeFt],sensorIndex(key),150):null,(a,b)=>a<=150&&b>200);
  }
  if (key === 'rel_wind_shear') return read('Wind (kt)', t.windSpeedKnots, (a, b) => Math.abs(a - b) > 10);
  if (key.startsWith('rel_bird_strike'))
    return read('Load factor', t.normalLoadG, (a, b) => Math.abs(a - b) > 0.5);
  if (key === 'rel_loc') return read('Localizer signal', t.navLateralValid, off);
  if (key === 'rel_gls') return read('Vertical signal', t.navVerticalValid, off);
  return undefined;
}

type Schedule = Extract<IncidentPlan, { mode: 'scheduled' }>;
const idOf = (key: string) => failures.findIndex((f) => f[0] === key);
const atStage = (key: string, stage: (typeof triggerStages)[number]): IncidentEvent => ({
  channel: idOf(key),
  trigger: { kind: 'stage', stage },
});
const after = (
  key: string,
  parent: string,
  delay: number,
  when: 'confirmed' | 'response' = 'confirmed',
): IncidentEvent => ({
  channel: idOf(key),
  trigger: { kind: 'after', channel: idOf(parent), when, delay },
});
// Editable simulated events. No action is armed by loading a template.
export const failureTemplates: { title: string; events: IncidentEvent[] }[] = [
  {
    title: 'Engine loss during takeoff roll',
    events: [{ channel: idOf('rel_engfai0'), trigger: { kind: 'ias', value: 70 } }],
  },
  {
    title: 'Single engine after departure',
    events: [{ channel: idOf('rel_engfai1'), trigger: { kind: 'airborne', value: 180 } }],
  },
  {
    title: 'Dual engine loss in cruise',
    events: [atStage('rel_engfai0', 'Cruise'), after('rel_engfai1', 'rel_engfai0', 20, 'response')],
  },
  {
    title: 'Generators in sequence',
    events: [atStage('rel_genera0', 'Climb'), after('rel_genera1', 'rel_genera0', 60)],
  },
  {
    title: 'Hydraulic leak and secondary pump loss',
    events: [atStage('rel_hydleak', 'Cruise'), after('rel_hydpmp_el2', 'rel_hydleak', 45, 'response')],
  },
  {
    title: 'Progressive depressurization',
    events: [atStage('rel_depres_slow', 'Cruise'), after('rel_depres_fast', 'rel_depres_slow', 90)],
  },
  {
    title: 'Air data disagreement',
    events: [atStage('rel_pitot', 'Climb'), after('rel_static2', 'rel_pitot', 30)],
  },
  {
    title: 'Wing anti-ice unavailable',
    events: [atStage('rel_ice_surf_heat', 'Climb'), atStage('rel_ice_surf_heat2', 'Climb')],
  },
  { title: 'Flap drive on descent', events: [atStage('rel_flap_act', 'Descent')] },
  { title: 'Landing gear actuation', events: [atStage('rel_gear_act', 'Approach')] },
  {
    title: 'Localizer and glide signal loss',
    events: [atStage('rel_loc', 'Approach'), after('rel_gls', 'rel_loc', 10)],
  },
  { title: 'Asymmetric braking on rollout', events: [atStage('rel_lbrakes', 'Rollout')] },
];
export function readSchedule(data: unknown): Schedule {
  const body = data as { catalog?: unknown; events?: IncidentEvent[] };
  if (body?.catalog !== failureDigest || !Array.isArray(body.events))
    throw Error('Choose a matching exported schedule.');
  const { entries } = resolvePlan({ mode: 'scheduled', events: body.events });
  return { mode: 'scheduled', events: entries.map(({ channel, trigger }) => ({ channel, trigger })) };
}
