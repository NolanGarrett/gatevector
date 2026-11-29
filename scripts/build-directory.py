#!/usr/bin/env python3
"""Compile the pinned OurAirports public-domain files into a compact offline index."""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('snapshot', help='directory containing airports.csv and runways.csv')
p.add_argument('revision', help='OurAirports source commit SHA')
p.add_argument('date', help='snapshot date, YYYY-MM-DD')
a = p.parse_args()


def records(name):
    with (Path(a.snapshot) / f'{name}.csv').open(encoding='utf-8', newline='') as stream:
        yield from csv.DictReader(stream)


def num(value, digits=5):
    return round(float(value), digits) if value else None


runways = defaultdict(list)
for r in records('runways'):
    if r['closed'] != '0' or not r['length_ft'] or 'WATER' in r['surface'].upper():
        continue
    ends = [num(r[f'{end}_{axis}_deg']) for end in ('le', 'he') for axis in ('latitude', 'longitude')]
    runways[r['airport_ref']].append([('/'.join(filter(None, [r['le_ident'], r['he_ident']])) or None),
                                    int(r['length_ft']), r['surface'] or None, *ends])

airports = []
for x in records('airports'):
    kind = {'large_airport': 2, 'medium_airport': 1, 'small_airport': 0}.get(x['type'])
    if kind is None or not (kind or x['scheduled_service'] == 'yes' or x['iata_code']):
        continue
    lat, lon = num(x['latitude_deg']), num(x['longitude_deg'])
    if lat is None or lon is None or abs(lat) >= 90 or abs(lon) > 180 or (lat == lon == 0):
        continue
    elevation = num(x['elevation_ft'], 0)
    rr = sorted(runways[x['id']], key=lambda r: (-r[1], r[0] or ''))[:10]
    airports.append([x['ident'], x['iata_code'] or None, x['icao_code'] or None, x['name'],
                     x['municipality'] or None, x['iso_country'], lat, lon,
                     round(elevation * .3048) if elevation is not None else None,
                     kind, x['scheduled_service'] == 'yes', rr])

output = Path(__file__).resolve().parents[1] / 'src/data/airports.json'
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps({'revision': a.revision, 'date': a.date, 'rows': sorted(airports)}, separators=(',', ':'), ensure_ascii=False)+'\n', encoding='utf-8')
print(f'{len(airports)} airports; {sum(len(x[-1]) for x in airports)} runway records; {output.stat().st_size} bytes')
