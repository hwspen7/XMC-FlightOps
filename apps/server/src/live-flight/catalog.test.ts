import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LivePoint } from '@xplane/shared';
import { Catalog, validDay } from './catalog';
import { indexDay, unpack } from './daily';
import { onlineSearch, onlineTrack } from './flight-provider';
import { parseTrace } from './history';
import { route, landing } from './review';
import { configure } from './systems';
import { reconstruct } from './trajectory';

const day = '2025-04-14',
  timestamp = Date.parse(day) / 1000;
const raw = {
  icao: 'ABC012',
  r: 'EI-XYZ',
  t: 'B738',
  timestamp,
  trace: [
    [1, 51.15, -0.18, 'ground', 55, 90, 0, null, { flight: 'RYR321' }],
    [11, 51.15, -0.17, 350, 145, 90, 0, 1600],
    [25, 51.15, -0.15, 770, 155, 90, 0, 1700],
  ],
};
const tmp: string[] = [];
function folder() {
  const f = mkdtempSync(join(tmpdir(), 'xmc-'));
  tmp.push(f);
  return f;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  while (tmp.length) rmSync(tmp.pop()!, { recursive: true, force: true });
});
function tar(data: Buffer) {
  const header = Buffer.alloc(512);
  header.write('./traces/12/trace_full_abc012.json');
  header.write(data.length.toString(8).padStart(11, '0'), 124);
  header.fill(32, 148, 156);
  header.write(
    header
      .reduce((n, x) => n + x, 0)
      .toString(8)
      .padStart(6, '0') + '\0 ',
    148,
  );
  return Buffer.concat([header, data, Buffer.alloc(((512 - (data.length % 512)) % 512) + 1024)]);
}
describe('Worldwide flight catalog', () => {
  it('streams across arbitrary part boundaries, persists searchable legs and reopens the selected key', async () => {
    const dir = folder(),
      file = tar(gzipSync(JSON.stringify(raw)));
    const parts = [file.subarray(0, 551), file.subarray(551)];
    const fetcher = vi.fn(async (url: string) =>
      url.includes('api.github.com')
        ? Response.json({
            assets: parts.map((p, i) => ({
              name: 'v2025.04.14-planes-readsb-prod-0.tar.a' + (i ? 'b' : 'a'),
              size: p.length,
            })),
          })
        : new Response(url.endsWith('aa') ? parts[0] : parts[1]),
    );
    vi.stubGlobal('fetch', fetcher);
    let state = '';
    await indexDay(day, dir, new AbortController().signal, (p) => (state = p.state));
    expect(state).toBe('finished');
    expect(fetcher).toHaveBeenCalledTimes(3);
    const db = new Catalog(dir);
    try {
      const result = db.query({
        flight: 'FR321',
        airline: 'Ryanair',
        registration: 'EI XYZ',
        aircraft: '737-800',
        origin: 'LGW',
        day,
      });
      expect(result.count).toBe(1);
      expect(db.open(result.rows[0].key)[0].info).toMatchObject({
        callsign: 'RYR321',
        registration: 'EI-XYZ',
        count: 3,
      });
      for (const q of [
        { complete: true },
        { destination: 'LAX' },
        { aircraft: 'A320' },
        { flight: "' OR 1=1" },
      ])
        expect(db.query(q).count).toBe(0);
      expect(() => db.open('../invalid')).toThrow();
      expect(() => db.query({ day: '2025-02-29' })).toThrow();
    } finally {
      db.close();
    }
  });
  it('rejects truncated or corrupt headers and invalid dates', async () => {
    const b = tar(Buffer.from('test'));
    async function* stream() {
      for (let i = 0; i < b.length - 512; i += 3) yield b.subarray(i, Math.min(i + 3, b.length - 512));
    }
    await expect(unpack(stream(), () => {})).rejects.toThrow(/Truncated/);
    b[0] = 0;
    await expect(unpack(stream(), () => {})).rejects.toThrow(/Invalid/);
    expect(validDay('../../')).toBe(false);
  });
  it('indexes other aircraft for analysis without enabling the stock player model', () => {
    const input = { ...raw, t: 'A359' };
    expect(() => parseTrace(input)).toThrow(/B738/);
    const db = new Catalog(folder());
    try {
      db.save(input, parseTrace(input, day, 'index'), day);
      const result = db.query({ aircraft: 'A359' });
      const leg = db.open(result.rows[0].key)[0];
      expect(leg.info.route?.aircraft).toBe('A359');
      expect(leg.points[0].systems).toBeUndefined();
    } finally {
      db.close();
    }
  });
  it('resolves a commercial flight independently of its callsign and keeps the token on the server', async () => {
    vi.stubEnv('FR24_API_TOKEN', 'test-only');
    const fetcher = vi.fn(async (url: string) =>
      url.includes('summary')
        ? Response.json({
            data: [
              {
                fr24_id: '1234abcd',
                flight: 'FR321',
                callsign: 'RYR4TH',
                reg: 'EI-XYZ',
                type: 'B738',
                hex: 'ABC012',
                first_seen: day + 'T00:00:00',
                last_seen: day + 'T00:12:00',
                orig_icao: 'EGKK',
                dest_icao: 'EIDW',
              },
            ],
          })
        : Response.json([
            {
              fr24_id: '1234abcd',
              tracks: [0, 10].map((i) => ({
                timestamp: day + 'T00:00:' + ('0' + i).slice(-2),
                alt: 5000,
                gspeed: 190,
                track: 30,
                vspeed: 700,
                lat: 50 + i * 0.0005,
                lon: 0,
              })),
            },
          ]),
    );
    vi.stubGlobal('fetch', fetcher);
    const results = await onlineSearch({ day, origin: 'LGW', destination: 'DUB', flight: 'FR321' });
    expect(fetcher.mock.calls[0][0]).toContain('routes=LGW-DUB');
    expect(JSON.stringify(results)).not.toContain('test-only');
    const [leg] = await onlineTrack(results[0]);
    expect(leg.info.callsign).toBe('RYR4TH');
    expect(leg.info.route?.number).toBe('FR321');
    expect(leg.info.landing).toBeUndefined();
  });
});
const fix = (at: number, ground: boolean, speedMps = 70): LivePoint => ({
  at: 1000 * at,
  lat: 0,
  lon: 0,
  speedMps,
  track: 90,
  mslM: ground ? 0 : 500,
  climbMps: ground ? 0 : -3,
  ground,
});
describe('Source-time reconstruction', () => {
  it('keeps fuel, gear and engine estimates consistent across seeks and responds to rollout', () => {
    const path = [
      fix(0, true),
      fix(5, false),
      fix(25, false),
      fix(300, false),
      fix(310, true),
      fix(330, true, 15),
    ];
    path[1].climbMps = 8;
    path[2].climbMps = 9;
    configure(path);
    const early = reconstruct(path, 23000).systems!;
    const late = reconstruct(path, 310000).systems!;
    expect(late.burnedKg).toBeGreaterThan(early.burnedKg);
    expect(early.massKg - late.massKg).toBeCloseTo(late.burnedKg - early.burnedKg);
    expect(early.gear).toBeCloseTo(0.1);
    expect(reconstruct(path, 25000).systems!.gear).toBe(0);
    expect(late.gear).toBe(1);
    expect(late.spoiler).toBe(1);
    expect(reconstruct(path, 23000).systems).toEqual(early);
  });
  it('does not combine a landing and a one-point air flag into a complete flight', () => {
    const path = [
      fix(0, false),
      fix(160, false),
      fix(162, true),
      fix(163, false),
      fix(164, true),
      fix(174, true, 30),
    ];
    expect(route(path, 'B738', '')).toMatchObject({ departure: false, arrival: true });
    expect(landing(path)?.bracket).toBe(2);
    const uncertain = [fix(0, true), fix(31, false), fix(50, false), fix(55, true), fix(60, true, 40)];
    expect(route(uncertain, 'B738', '')).toMatchObject({ departure: false, departureGap: 31, arrival: true });
    expect(landing(uncertain)?.deceleration).toBe(6);
    expect(landing(uncertain)?.flareSeconds).toBeUndefined();
    expect(landing(uncertain)?.station).toBeUndefined();
  });
});
