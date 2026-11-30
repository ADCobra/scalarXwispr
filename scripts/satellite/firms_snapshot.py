import argparse
import csv
import io
import os
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

API = 'https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/{source}/{area}/{days}'
SOURCES = ['VIIRS_SNPP_NRT', 'VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT']
PUBLIC = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/{path}'
PUBLIC_FILES = {
    'VIIRS_SNPP_NRT': 'suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_South_Asia_7d.csv',
    'VIIRS_NOAA20_NRT': 'noaa-20-viirs-c2/csv/J1_VIIRS_C2_South_Asia_7d.csv',
    'VIIRS_NOAA21_NRT': 'noaa-21-viirs-c2/csv/J2_VIIRS_C2_South_Asia_7d.csv'
}


def args():
    p = argparse.ArgumentParser(description='NASA FIRMS VIIRS active-fire snapshot for the Jharia AOI')
    p.add_argument('--days', type=int, default=10, help='1-10 days back from today (FIRMS area API limit)')
    p.add_argument('--out', default=os.path.join(common.LAYERS_DIR, 'firms.json'))
    p.add_argument('--dry-run', action='store_true', help='use tests/fixtures/satellite/firms_fixture.csv, no network')
    p.add_argument('--public', action='store_true', help='use the public 7-day South Asia files (no key needed); also used when FIRMS_MAP_KEY is not set')
    return p.parse_args()


def parse_csv(text, source):
    points = []
    for row in csv.DictReader(io.StringIO(text)):
        try:
            points.append({
                'lat': float(row['latitude']), 'lng': float(row['longitude']),
                'date': row['acq_date'], 'time': row.get('acq_time'),
                'confidence': row.get('confidence'), 'frp_mw': float(row['frp']) if row.get('frp') else None,
                'satellite': row.get('satellite') or source, 'daynight': row.get('daynight')
            })
        except (KeyError, ValueError):
            continue
    return points


def inside(grid, p):
    b = grid['bbox']
    return b['south'] <= p['lat'] < b['north'] and b['west'] <= p['lng'] < b['east']


def main():
    a = args()
    grid = common.load_grid()
    b = grid['bbox']
    points, scenes = [], []
    if a.dry_run:
        if os.path.abspath(a.out).startswith(os.path.abspath(common.LAYERS_DIR)):
            raise SystemExit('dry runs must not write into data/layers; pass --out somewhere else')
        path = os.path.join(common.ROOT, 'tests', 'fixtures', 'satellite', 'firms_fixture.csv')
        with open(path, encoding='utf-8') as f:
            points = parse_csv(f.read(), 'fixture')
        scenes = [{'id': 'firms_fixture.csv', 'date': min(p['date'] for p in points)}]
        source = common.FIXTURE_SOURCE
        method = 'fixture CSV, points outside the AOI box dropped'
    elif a.public or not os.environ.get('FIRMS_MAP_KEY'):
        print('FIRMS_MAP_KEY not set: using the public 7-day South Asia files (no key needed)')
        a.days = 7
        for src, path in PUBLIC_FILES.items():
            url = PUBLIC.format(path=path)
            with urllib.request.urlopen(url, timeout=180) as r:
                got = [p for p in parse_csv(r.read().decode('utf-8'), src) if inside(grid, p)]
            points += got
            scenes.append({'id': url, 'date': None, 'points': len(got)})
            print(f'{src}: {len(got)} points in the AOI')
        source = 'NASA FIRMS (VIIRS 375 m active fire, near real time, public 7-day regional files)'
        method = 'FIRMS public 7-day South Asia CSV files, points outside the AOI box dropped'
    else:
        key = os.environ.get('FIRMS_MAP_KEY')
        area = f"{b['west']},{b['south']},{b['east']},{b['north']}"
        for src in SOURCES:
            url = API.format(key=key, source=src, area=area, days=a.days)
            with urllib.request.urlopen(url, timeout=60) as r:
                text = r.read().decode('utf-8')
            if text.lower().startswith('invalid'):
                print(f'{src}: {text.strip()[:120]}')
                continue
            got = parse_csv(text, src)
            points += got
            scenes.append({'id': f'{src} area query, last {a.days} days', 'date': None, 'points': len(got)})
            print(f'{src}: {len(got)} points')
        source = 'NASA FIRMS (VIIRS 375 m active fire, near real time)'
        method = 'FIRMS area API CSV for the AOI bounding box, points outside the box dropped'
    points = [p for p in points if inside(grid, p)]
    dates = sorted(p['date'] for p in points)
    for s in scenes:
        s['date'] = s['date'] or (dates[0] if dates else None)
    layer = {
        'layer': 'firms',
        'period': {'start': dates[0] if dates else None, 'end': dates[-1] if dates else None, 'days': a.days},
        'provenance': common.provenance(
            source, 'VIIRS active fire / thermal anomaly points', scenes or [{'id': 'empty query', 'date': None}],
            method, 'scripts/satellite/firms_snapshot.py',
            notes='A dated snapshot. VIIRS pixels are 375 m and miss small or smouldering underground fires; an empty result does not mean no fire.'
        ),
        'points': points
    }
    common.write_layer(a.out, layer)
    print(f'wrote {a.out}: {len(points)} fire points')


if __name__ == '__main__':
    main()
