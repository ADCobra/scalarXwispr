import argparse
import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

STAC_URL = 'https://planetarycomputer.microsoft.com/api/stac/v1'
COLLECTION = 'landsat-c2-l2'
HALF_WINDOW_PX = 4
MIN_CLEAR_SHARE = 0.25
MIN_SCENE_COVERAGE = 0.5


def args():
    p = argparse.ArgumentParser(description='Landsat 8/9 Collection 2 Level-2 surface temperature per grid cell')
    p.add_argument('--start', default=(date.today() - timedelta(days=180)).isoformat())
    p.add_argument('--end', default=date.today().isoformat())
    p.add_argument('--max-cloud', type=float, default=20)
    p.add_argument('--max-scenes', type=int, default=6)
    p.add_argument('--threshold', type=float, default=4.0, help='anomaly in deg C above the area median that flags a thermal anomaly')
    p.add_argument('--out', default=os.path.join(common.LAYERS_DIR, 'lst.json'))
    p.add_argument('--dry-run', action='store_true', help='use tests/fixtures/satellite/lst_fixture.json, no network')
    return p.parse_args()


def from_fixture(threshold):
    fx = common.read_fixture('lst_fixture.json')
    per_cell = {}
    for scene in fx['scenes']:
        for cid, dn in scene['dn'].items():
            qa = scene['qa'].get(cid, 0)
            per_cell.setdefault(cid, []).append(common.st_b10_to_celsius(dn) if common.qa_is_clear(qa) else None)
    scenes = [{'id': s['id'], 'date': s['date'], 'cloud_cover': s.get('cloud_cover')} for s in fx['scenes']]
    return per_cell, scenes


def from_planetary_computer(grid, start, end, max_cloud, max_scenes):
    import numpy as np
    import planetary_computer
    import pystac_client
    import rasterio
    from rasterio.warp import transform, transform_bounds
    from rasterio.windows import from_bounds

    b = grid['bbox']
    bbox = [b['west'], b['south'], b['east'], b['north']]
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)
    search = catalog.search(
        collections=[COLLECTION], bbox=bbox, datetime=f'{start}/{end}',
        query={'eo:cloud_cover': {'lt': max_cloud}, 'platform': {'in': ['landsat-8', 'landsat-9']}}
    )
    items = sorted(search.items(), key=lambda i: i.properties.get('eo:cloud_cover', 100))
    print(f'found {len(items)} scenes under {max_cloud}% cloud')
    cells = list(common.all_cells(grid))
    centers = [common.cell_center(grid, c) for c in cells]
    per_cell = {c: [] for c in cells}
    scenes = []
    for item in items:
        if len(scenes) >= max_scenes:
            break
        with rasterio.open(item.assets['lwir11'].href) as st, rasterio.open(item.assets['qa_pixel'].href) as qa:
            win = from_bounds(*transform_bounds('EPSG:4326', st.crs, *bbox), transform=st.transform).round_offsets().round_lengths()
            st_arr = st.read(1, window=win)
            qa_arr = qa.read(1, window=win)
            wt = st.window_transform(win)
            xs, ys = transform('EPSG:4326', st.crs, [c[1] for c in centers], [c[0] for c in centers])
            values = {}
            for cid, x, y in zip(cells, xs, ys):
                col, row = ~wt * (x, y)
                r, c = int(row), int(col)
                r0, r1 = max(r - HALF_WINDOW_PX, 0), min(r + HALF_WINDOW_PX, st_arr.shape[0])
                c0, c1 = max(c - HALF_WINDOW_PX, 0), min(c + HALF_WINDOW_PX, st_arr.shape[1])
                if r0 >= r1 or c0 >= c1:
                    values[cid] = None
                    continue
                dn = st_arr[r0:r1, c0:c1].astype('float64')
                q = qa_arr[r0:r1, c0:c1]
                mask = (dn > 0)
                for bit in common.QA_EXCLUDE_BITS:
                    mask &= (q & (1 << bit)) == 0
                if mask.mean() < MIN_CLEAR_SHARE:
                    values[cid] = None
                    continue
                values[cid] = float(np.median(dn[mask] * common.LST_SCALE + common.LST_OFFSET - 273.15))
        covered = sum(v is not None for v in values.values()) / len(cells)
        if covered < MIN_SCENE_COVERAGE:
            print(f'skip {item.id}: only {covered:.0%} of cells clear')
            continue
        for cid, v in values.items():
            per_cell[cid].append(v)
        scenes.append({'id': item.id, 'date': item.datetime.date().isoformat(), 'cloud_cover': item.properties.get('eo:cloud_cover')})
        print(f'used {item.id} ({covered:.0%} of cells clear)')
    if not scenes:
        raise SystemExit('no usable scenes; widen --start/--end or raise --max-cloud')
    return per_cell, scenes


def main():
    a = args()
    grid = common.load_grid()
    if a.dry_run:
        if os.path.abspath(a.out).startswith(os.path.abspath(common.LAYERS_DIR)):
            raise SystemExit('dry runs must not write into data/layers; pass --out somewhere else')
        per_cell, scenes = from_fixture(a.threshold)
        source = common.FIXTURE_SOURCE
    else:
        per_cell, scenes = from_planetary_computer(grid, a.start, a.end, a.max_cloud, a.max_scenes)
        source = 'Microsoft Planetary Computer (USGS Landsat Collection 2 Level-2)'
    cells, area = common.lst_cells(per_cell, a.threshold)
    layer = {
        'layer': 'lst',
        'units': 'degC',
        'threshold_c': a.threshold,
        'area_median_c': area,
        'provenance': common.provenance(
            source, 'Landsat 8/9 C2 L2 surface temperature (ST_B10)', scenes,
            f'QA_PIXEL mask (fill, dilated cloud, cirrus, cloud, shadow removed); DN*{common.LST_SCALE}+{common.LST_OFFSET}-273.15; '
            f'per-cell median of a {2 * HALF_WINDOW_PX}x{2 * HALF_WINDOW_PX} pixel (30 m) window per scene, then median across scenes; anomaly = cell median - area median',
            'scripts/satellite/landsat_lst.py',
            notes='Land surface temperature, not underground fire temperature. Daytime overpass only.'
        ),
        'cells': cells
    }
    common.write_layer(a.out, layer)
    flagged = sum(c['thermal_anomaly'] for c in cells.values())
    print(f'wrote {a.out}: {len(cells)} cells, {flagged} thermal anomalies (>= {a.threshold} degC), {len(scenes)} scenes')


if __name__ == '__main__':
    main()
