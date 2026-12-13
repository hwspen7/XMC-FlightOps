"""Build airport and operator references from OurAirports and OpenFlights."""
import csv
import gzip
import json
import re
import sys
from pathlib import Path

src = Path(sys.argv[1])
out = Path(__file__).resolve().parents[1] / 'apps/server/data'


def write(name, obj):
    raw = json.dumps(obj, separators=(',', ':'), ensure_ascii=False).encode()
    (out / (name + '.json.gz')).write_bytes(gzip.compress(raw, mtime=0))
    print(name, len(obj))


def rows(name):
    with (src / (name + '.csv')).open(encoding='utf-8-sig') as f:
        yield from csv.DictReader(f)


def number(s):
    return round(float(s), 6) if s else None


ends = {}
for r in rows('runways'):
    if r['closed'] == '1' or float(r['length_ft'] or 0) < 2500:
        continue
    for a, b in [('le_', 'he_'), ('he_', 'le_')]:
        coords = [number(r[p + k + '_deg']) for p in [a, b] for k in ['latitude', 'longitude']]
        if None in coords or not r[a + 'ident']:
            continue
        ends.setdefault(r['airport_ident'], []).append([
            r[a + 'ident'], *coords, number(r[a + 'elevation_ft']),
            number(r[a + 'displaced_threshold_ft']) or 0, number(r['width_ft'])])

fields = []
for a in rows('airports'):
    if a['type'] not in ('large_airport', 'medium_airport', 'small_airport'):
        continue
    strips = ends.get(a['ident'], [])
    if a['type'] == 'small_airport' and a['scheduled_service'] != 'yes' and not (
            strips and (a['iata_code'] or a['icao_code'])):
        continue
    fields.append([a['icao_code'] or a['ident'], a['iata_code'], a['municipality'],
                   number(a['latitude_deg']), number(a['longitude_deg']),
                   number(a['elevation_ft']), strips])
write('airfields', fields)
airlines = {}
with (src / 'airlines.dat').open(encoding='utf8') as f:
    for _, name, _, iata, icao, _, _, active in csv.reader(f):
        if re.fullmatch('[A-Z]{3}', icao) and active == 'Y':
            airlines[icao] = [iata if re.fullmatch('[A-Z0-9]{2}', iata) else '', name]
write('airlines', airlines)
