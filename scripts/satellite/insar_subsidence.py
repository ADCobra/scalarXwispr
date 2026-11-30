import argparse
import glob
import json
import os
import sys
import tempfile
import zipfile
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

HALF_WINDOW_PX = 3
STORAGE = os.path.join(common.ROOT, 'storage')


def args():
    p = argparse.ArgumentParser(description='Sentinel-1 InSAR ground movement per grid cell via ASF HyP3 (INSAR_GAMMA)')
    p.add_argument('--start', default=(date.today() - timedelta(days=200)).isoformat())
    p.add_argument('--end', default=date.today().isoformat())
    p.add_argument('--pairs', type=int, default=8, help='number of consecutive pairs (short time series)')
    p.add_argument('--coherence', type=float, default=0.4, help='minimum coherence kept per cell and pair')
    p.add_argument('--ref-lat', type=float, help='centre of a stable reference area; default is the AOI median')
    p.add_argument('--ref-lng', type=float)
    p.add_argument('--ref-radius-m', type=float, default=1000)
    p.add_argument('--state', default=os.path.join(STORAGE, 'insar-state.json'))
    p.add_argument('--work', default=os.path.join(tempfile.gettempdir(), 'jharia-bol-insar'), help='download folder; kept short because Windows paths are limited to 260 characters')
    p.add_argument('--timeout-hours', type=float, default=6)
    p.add_argument('--resume', action='store_true', help='skip search/submit and continue the jobs listed in --state')
    p.add_argument('--out', default=os.path.join(common.LAYERS_DIR, 'insar.json'))
    p.add_argument('--dry-run', action='store_true', help='use tests/fixtures/satellite/insar_fixture.json, no network')
    return p.parse_args()


def hyp3_client():
    user, password = os.environ.get('EARTHDATA_USERNAME'), os.environ.get('EARTHDATA_PASSWORD')
    if not user or not password:
        raise SystemExit('set EARTHDATA_USERNAME and EARTHDATA_PASSWORD (free NASA Earthdata account) in the environment')
    from hyp3_sdk import HyP3
    return HyP3(username=user, password=password)


def search_pairs(grid, start, end, n_pairs):
    import asf_search as asf
    b = grid['bbox']
    wkt = f"POLYGON(({b['west']} {b['south']},{b['east']} {b['south']},{b['east']} {b['north']},{b['west']} {b['north']},{b['west']} {b['south']}))"
    results = asf.geo_search(platform=asf.PLATFORM.SENTINEL1, processingLevel=asf.PRODUCT_TYPE.SLC, beamMode='IW',
                             intersectsWith=wkt, start=start, end=end)
    groups = {}
    for r in results:
        key = (r.properties['pathNumber'], r.properties['frameNumber'])
        groups.setdefault(key, []).append(r)
    if not groups:
        raise SystemExit('no Sentinel-1 SLC scenes found; widen --start/--end')
    track = max(groups.values(), key=len)
    track.sort(key=lambda r: r.properties['startTime'])
    scenes = track[-(n_pairs + 1):]
    print(f"track path {scenes[0].properties['pathNumber']} frame {scenes[0].properties['frameNumber']}: {len(scenes)} scenes")
    return [(scenes[i].properties['sceneName'], scenes[i + 1].properties['sceneName']) for i in range(len(scenes) - 1)]


def submit(hyp3, pairs, state_path):
    jobs = []
    for ref, sec in pairs:
        try:
            batch = hyp3.submit_insar_job(ref, sec, name='jharia-bol', include_displacement_maps=True)
        except TypeError:
            batch = hyp3.submit_insar_job(ref, sec, name='jharia-bol', include_los_displacement=True)
        jobs.extend(j.job_id for j in batch)
        print(f'submitted {ref[17:25]} -> {sec[17:25]}')
    os.makedirs(os.path.dirname(state_path), exist_ok=True)
    with open(state_path, 'w', encoding='utf-8') as f:
        json.dump({'pairs': pairs, 'jobs': jobs}, f, indent=1)
    print(f'saved job ids to {state_path}; each job takes roughly 1-2 hours. Re-run with --resume to continue.')
    return jobs


def wait_and_download(hyp3, job_ids, work, timeout_hours):
    from hyp3_sdk import Batch
    batch = Batch([hyp3.get_job_by_id(j) for j in job_ids])
    batch = hyp3.watch(batch, timeout=int(timeout_hours * 3600), interval=120)
    failed = [j for j in batch if not j.succeeded()]
    if failed:
        print(f'{len(failed)} job(s) failed and are skipped')
    os.makedirs(work, exist_ok=True)
    folders = []
    for job in batch:
        if not job.succeeded():
            continue
        for path in job.download_files(work):
            path = str(path)
            if path.endswith('.zip'):
                with zipfile.ZipFile(path) as z:
                    z.extractall(work)
                folders.append(path[:-4])
    return folders


def sample_products(grid, folders, coherence_min, ref):
    import numpy as np
    import rasterio
    from rasterio.warp import transform

    cells = list(common.all_cells(grid))
    centers = [common.cell_center(grid, c) for c in cells]
    pairs, values, cohs = [], {c: [] for c in cells}, {c: [] for c in cells}
    for folder in sorted(folders):
        name = os.path.basename(folder)
        parts = name.split('_')
        ref_date, sec_date = parts[1][:8], parts[2][:8]
        disp = glob.glob(os.path.join(folder, '*_los_disp.tif'))
        unw = glob.glob(os.path.join(folder, '*_unw_phase.tif'))
        corr = glob.glob(os.path.join(folder, '*_corr.tif'))
        if not corr or not (disp or unw):
            print(f'skip {name}: missing displacement or coherence raster')
            continue
        with rasterio.open(disp[0] if disp else unw[0]) as src, rasterio.open(corr[0]) as cs:
            arr = src.read(1).astype('float64')
            arr = arr * 1000 if disp else np.vectorize(common.phase_to_los_mm)(arr)
            carr = cs.read(1).astype('float64')
            xs, ys = transform('EPSG:4326', src.crs, [c[1] for c in centers], [c[0] for c in centers])
            pair_vals, pair_cohs = {}, {}
            for cid, x, y in zip(cells, xs, ys):
                row, col = src.index(x, y)
                r0, r1 = max(row - HALF_WINDOW_PX, 0), min(row + HALF_WINDOW_PX, arr.shape[0])
                c0, c1 = max(col - HALF_WINDOW_PX, 0), min(col + HALF_WINDOW_PX, arr.shape[1])
                if r0 >= r1 or c0 >= c1:
                    pair_vals[cid], pair_cohs[cid] = None, None
                    continue
                win, cw = arr[r0:r1, c0:c1], carr[r0:r1, c0:c1]
                ok = (cw >= coherence_min) & np.isfinite(win) & (win != 0)
                pair_cohs[cid] = float(np.nanmean(cw)) if cw.size else None
                pair_vals[cid] = float(np.median(win[ok])) if ok.any() else None
        ref_cells = [c for c in cells if ref is None or common_distance(common.cell_center(grid, c), ref[:2]) <= ref[2]]
        offset = common.median([pair_vals[c] for c in ref_cells])
        if offset is None:
            print(f'skip {name}: reference area has no coherent pixels')
            continue
        iso = lambda d: f'{d[:4]}-{d[4:6]}-{d[6:]}'
        pairs.append((iso(ref_date), iso(sec_date), name))
        for c in cells:
            v = pair_vals[c]
            values[c].append(None if v is None else v - offset)
            cohs[c].append(pair_cohs[c])
    return pairs, values, cohs


def common_distance(a, b):
    import math
    rad = math.pi / 180
    dlat, dlng = (b[0] - a[0]) * rad, (b[1] - a[1]) * rad
    h = math.sin(dlat / 2) ** 2 + math.cos(a[0] * rad) * math.cos(b[0] * rad) * math.sin(dlng / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def from_fixture():
    fx = common.read_fixture('insar_fixture.json')
    pairs = [(p['ref'], p['sec'], p['id']) for p in fx['pairs']]
    values = {c: v['mm'] for c, v in fx['cells'].items()}
    cohs = {c: v['coherence'] for c, v in fx['cells'].items()}
    return pairs, values, cohs


def main():
    a = args()
    grid = common.load_grid()
    if a.dry_run:
        if os.path.abspath(a.out).startswith(os.path.abspath(common.LAYERS_DIR)):
            raise SystemExit('dry runs must not write into data/layers; pass --out somewhere else')
        pairs, values, cohs = from_fixture()
        source = common.FIXTURE_SOURCE
    else:
        hyp3 = hyp3_client()
        if a.resume:
            with open(a.state, encoding='utf-8') as f:
                job_ids = json.load(f)['jobs']
        else:
            job_ids = submit(hyp3, search_pairs(grid, a.start, a.end, a.pairs), a.state)
        folders = wait_and_download(hyp3, job_ids, a.work, a.timeout_hours)
        ref = (a.ref_lat, a.ref_lng, a.ref_radius_m) if a.ref_lat is not None else None
        pairs, values, cohs = sample_products(grid, folders, a.coherence, ref)
        source = 'Alaska Satellite Facility HyP3 (ESA Copernicus Sentinel-1)'
    cells = {}
    for cid, vals in values.items():
        out = common.insar_cell([(p[0], p[1], v) for p, v in zip(pairs, vals)], cohs[cid], a.coherence)
        if out:
            cells[cid] = out
    first, last = min(p[0] for p in pairs), max(p[1] for p in pairs)
    layer = {
        'layer': 'insar',
        'units': 'mm/yr (line of sight)',
        'period': {'start': first, 'end': last, 'pairs': len(pairs)},
        'min_coherence': a.coherence,
        'reference': 'AOI median' if a.ref_lat is None else {'lat': a.ref_lat, 'lng': a.ref_lng, 'radius_m': a.ref_radius_m},
        'provenance': common.provenance(
            source, 'Sentinel-1 IW SLC, HyP3 INSAR_GAMMA unwrapped LOS displacement',
            [{'id': p[2], 'date': p[0], 'secondary_date': p[1]} for p in pairs],
            'Per pair: median LOS displacement in a 6x6 pixel window per cell, pixels below the coherence threshold masked, '
            'reference-area median subtracted; pairs chained into a cumulative series; velocity = least-squares slope (mm/yr).',
            'scripts/satellite/insar_subsidence.py',
            notes='Line-of-sight movement relative to the reference area, not vertical and not GPS-validated. Negative = moving away from the satellite (often subsidence).'
        ),
        'cells': cells
    }
    common.write_layer(a.out, layer)
    sinking = sum(1 for c in cells.values() if c['velocity_mm_yr'] <= -10)
    print(f'wrote {a.out}: {len(cells)} coherent cells, {sinking} moving <= -10 mm/yr, {len(pairs)} pairs {first}..{last}')


if __name__ == '__main__':
    main()
