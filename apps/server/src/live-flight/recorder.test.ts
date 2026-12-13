import { it, expect } from 'vitest';
import { readRecorder } from './recorder';
import { loadHistory } from './history';
import { reconstruct } from './trajectory';
const day = '2024-01-10';
const header = 'time_s,lat,lon,altitude_ft,heading_deg,pitch_deg,roll_deg,load_g,ground';
const csv = header + '\n0,51,1,50,359,1,2,1.03,1\n0.25,51.0001,1,50,1,3,4,1.1,1';
it('uses recorded attitude on the ground, keeps nearest original channel values and bypasses indexing', async () => {
  const [leg] = await loadHistory({ recorder: 'csv', day, file: Buffer.from(csv).toString('base64') }, () => {
    throw Error('Should not index private samples');
  });
  expect(leg.info.recorder?.maxGapSec).toBe(0.25);
  const p = reconstruct(leg.points, Date.parse(day) + 125);
  expect(p.pitch).toBeCloseTo(2);
  expect(p.roll).toBeCloseTo(3);
  expect(p.heading! % 360).toBeCloseTo(0);
  expect(p.recorded?.load_g).toBe(1.1);
});
it('reads DATA with a UTC base, ignores sound directives and checks the aircraft', () => {
  const body =
    'I\n1 Version\nACFT,b738.acf\nTAIL,N100\nTIME,01:02:03\nSOUN,sound.wav\nDATA,0,12,1,51,500,400,0,0,0,3,-2,11,100,0\nDATA,1,12,1,51.0005,500,400,0,0,0,4,-1,12,100,0';
  const leg = readRecorder(body, day, 'fdr');
  expect(leg.points[0]).toMatchObject({
    at: Date.parse(day + 'T01:02:03Z'),
    lat: 51,
    lon: 1,
    pitch: 3,
    roll: -2,
    heading: 11,
  });
  expect(leg.info.registration).toBe('N100');
  expect(() => readRecorder(body.replace('b738', 'other'), day, 'fdr')).toThrow();
});
it('rejects bad dates, invalid bounds, clock jumps and malformed samples', () => {
  for (const body of [
    '   ',
    '\0',
    csv.replace('0.25', '0'),
    csv.replace('0.25', '6'),
    csv.replace('51.0001', '52'),
    csv.replace('1.03', 'NaN'),
    csv.replace('load_g', 'roll_deg'),
    csv.replace('1.03,1', '1.03,0.1'),
  ])
    expect(() => readRecorder(body, day, 'csv')).toThrow();
  expect(() => readRecorder(csv, '2024-02-30', 'csv')).toThrow();
});
