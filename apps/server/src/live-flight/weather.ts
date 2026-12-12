import type { HistoricalWeather } from '@xplane/shared';
import { boundedJson, type Leg } from './history';
import { reconstruct, shortest, wrap } from './trajectory';

const levels = ['10m', '850hPa', '500hPa', '250hPa'];
const fields = [
  'temperature_2m',
  'pressure_msl',
  'cloud_cover',
  'precipitation',
  ...levels.flatMap((l) => ['wind_speed_' + l, 'wind_direction_' + l]),
];
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
const missing = 'Historical weather coverage is incomplete. Retry or replay with simulator weather.';
export function mixWeather(a: HistoricalWeather, b: HistoricalWeather, at: number): HistoricalWeather {
  const f = a.at === b.at ? 0 : Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at)));
  const mix = (x: number, y: number) => x + (y - x) * f;
  return {
    at,
    qnh: mix(a.qnh, b.qnh),
    seaC: mix(a.seaC, b.seaC),
    cloud: mix(a.cloud, b.cloud),
    rain: mix(a.rain, b.rain),
    winds: a.winds.map((wind, i) => ({
      speed: mix(wind.speed, b.winds[i].speed),
      direction: wrap(wind.direction + f * shortest(b.winds[i].direction - wind.direction)),
    })),
  };
}
export function weatherAt(rows: HistoricalWeather[], at: number) {
  const i = rows.findIndex((r) => r.at >= at);
  return i <= 0 ? rows[i === 0 ? 0 : rows.length - 1] : mixWeather(rows[i - 1], rows[i], at);
}
export async function fetchWeather({ points, info: { start, end } }: Leg) {
  const n = Math.min(31, Math.ceil((end - start) / 900000));
  const fixes = Array.from({ length: n + 1 }, (_, i) =>
    reconstruct(points, Math.round(start + ((end - start) * i) / n)),
  );
  const query = new URLSearchParams({
    latitude: fixes.map((p) => p.lat.toFixed(4)).join(','),
    longitude: fixes.map((p) => p.lon.toFixed(4)).join(','),
    start_date: day(start),
    end_date: day(end + 3600000),
    hourly: fields.join(','),
    wind_speed_unit: 'ms',
    timeformat: 'unixtime',
  });
  const host = Date.now() - end < 7 * 86400000 ? 'api' : 'historical-forecast-api';
  const response = await fetch('https://' + host + '.open-meteo.com/v1/forecast?' + query, {
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  }).catch(() => {
    throw new Error('Open-Meteo timed out or is unavailable.');
  });
  const data = await boundedJson(response);
  if (!Array.isArray(data) || data.length !== fixes.length) throw new Error(missing);
  return fixes.map(({ at }, i) => {
    const row = data[i],
      h = row?.hourly;
    const hour = Math.floor(at / 3600000) * 3600;
    const k = h?.time?.indexOf(hour);
    if (
      !(k >= 0) ||
      h.time[k + 1] !== hour + 3600 ||
      !Number.isFinite(row.elevation) ||
      row.hourly_units?.wind_speed_10m !== 'm/s' ||
      row.hourly_units?.pressure_msl !== 'hPa'
    )
      throw new Error(missing);
    function read(j: number): HistoricalWeather {
      const value = (key: string, min: number, max: number) => {
        const x = h[key]?.[j];
        if (!Number.isFinite(x) || x < min || x > max) throw new Error(missing);
        return x as number;
      };
      return {
        at: h.time[j] * 1000,
        qnh: value('pressure_msl', 800, 1100),
        seaC: Math.min(65, Math.max(-90, value('temperature_2m', -100, 65) + 0.0065 * row.elevation)),
        cloud: value('cloud_cover', 0, 100) / 100,
        rain: Math.min(1, value('precipitation', 0, 1000) / 10),
        winds: levels.map((l) => ({
          speed: value('wind_speed_' + l, 0, 180),
          direction: value('wind_direction_' + l, 0, 360),
        })),
      };
    }
    return mixWeather(read(k), read(k + 1), at);
  });
}

// Derive nose direction from the horizontal air-relative velocity. Only
// estimate when the trace does not carry a measured true heading.
export function windHeading(track: number, speed: number, alt: number, wx: HistoricalWeather) {
  if (speed < 45) return track;
  const rad = Math.PI / 180,
    z = [0, 1450, 5575, 10360];
  let j = 0;
  while (j < 2 && alt > z[j + 1]) j++;
  const f = Math.min(1, Math.max(0, (alt - z[j]) / (z[j + 1] - z[j])));
  const component = (axis: (angle: number) => number) => {
    const a = wx.winds[j],
      b = wx.winds[j + 1];
    return (
      speed * axis(track * rad) +
      (1 - f) * a.speed * axis(a.direction * rad) +
      f * b.speed * axis(b.direction * rad)
    );
  };
  const heading = Math.atan2(component(Math.sin), component(Math.cos)) / rad;
  return wrap(track + Math.max(-30, Math.min(30, shortest(heading - track))));
}
