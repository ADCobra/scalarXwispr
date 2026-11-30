import json
import math
import os
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
LAYERS_DIR = os.path.join(ROOT, 'data', 'layers')
GRID_FILE = os.path.join(LAYERS_DIR, 'grid.json')
FIXTURE_SOURCE = 'TEST FIXTURE - not real data'

LST_SCALE = 0.00341802
LST_OFFSET = 149.0
SENTINEL1_WAVELENGTH_M = 0.05546576
QA_EXCLUDE_BITS = (0, 1, 2, 3, 4)


def load_grid(path=GRID_FILE):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def cell_of(grid, lat, lng):
    b = grid['bbox']
    if not (b['south'] <= lat < b['north'] and b['west'] <= lng < b['east']):
        return None
    row = int((lat - b['south']) // grid['dlat'])
    col = int((lng - b['west']) // grid['dlng'])
    if row >= grid['rows'] or col >= grid['cols']:
        return None
    return f'r{row}c{col}'


def cell_center(grid, cell_id):
    row, col = (int(x) for x in cell_id[1:].split('c'))
    b = grid['bbox']
    return b['south'] + (row + 0.5) * grid['dlat'], b['west'] + (col + 0.5) * grid['dlng']


def cell_bounds(grid, cell_id):
    row, col = (int(x) for x in cell_id[1:].split('c'))
    b = grid['bbox']
    s = b['south'] + row * grid['dlat']
    w = b['west'] + col * grid['dlng']
    return s, w, s + grid['dlat'], w + grid['dlng']


def all_cells(grid):
    for r in range(grid['rows']):
        for c in range(grid['cols']):
            yield f'r{r}c{c}'


def median(values):
    vals = sorted(v for v in values if v is not None and not math.isnan(v))
    if not vals:
        return None
    mid = len(vals) // 2
    return vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2


def st_b10_to_celsius(dn):
    if dn is None or dn == 0:
        return None
    return dn * LST_SCALE + LST_OFFSET - 273.15


def qa_is_clear(qa):
    if qa is None:
        return False
    return not any(int(qa) & (1 << bit) for bit in QA_EXCLUDE_BITS)


def lst_cells(per_cell_scene_values, threshold_c):
    medians = {cid: median(vals) for cid, vals in per_cell_scene_values.items()}
    medians = {cid: m for cid, m in medians.items() if m is not None}
    area = median(list(medians.values()))
    cells = {}
    for cid, m in medians.items():
        anomaly = m - area
        cells[cid] = {
            'lst_c': round(m, 2),
            'anomaly_c': round(anomaly, 2),
            'n_scenes': sum(1 for v in per_cell_scene_values[cid] if v is not None),
            'thermal_anomaly': anomaly >= threshold_c
        }
    return cells, (round(area, 2) if area is not None else None)


def phase_to_los_mm(unwrapped_phase_rad):
    return -unwrapped_phase_rad * SENTINEL1_WAVELENGTH_M / (4 * math.pi) * 1000


def fit_velocity(days, values_mm):
    pts = [(d, v) for d, v in zip(days, values_mm) if v is not None and not math.isnan(v)]
    if len(pts) < 3:
        return None
    n = len(pts)
    mx = sum(d for d, _ in pts) / n
    my = sum(v for _, v in pts) / n
    sxx = sum((d - mx) ** 2 for d, _ in pts)
    if sxx == 0:
        return None
    slope_per_day = sum((d - mx) * (v - my) for d, v in pts) / sxx
    return slope_per_day * 365.25


def cumulative(pair_values):
    total, out = 0.0, []
    for v in pair_values:
        if v is None:
            out.append(None)
            continue
        total += v
        out.append(total)
    return out


def pair_series(pairs):
    pairs = sorted(pairs, key=lambda p: p[1])
    if not pairs:
        return [], []
    t0 = datetime.fromisoformat(pairs[0][0])
    days, values, total = [0.0], [0.0], 0.0
    for _ref, sec, value in pairs:
        if value is None or math.isnan(value):
            continue
        total += value
        days.append((datetime.fromisoformat(sec) - t0).days)
        values.append(total)
    return days, values


def insar_cell(pairs, coherences, min_coherence):
    kept = [p for p, coh in zip(pairs, coherences) if coh is not None and coh >= min_coherence]
    if len(kept) < 2:
        return None
    days, values = pair_series(kept)
    velocity = fit_velocity(days, values)
    if velocity is None:
        return None
    good = [c for c in coherences if c is not None]
    return {
        'velocity_mm_yr': round(velocity, 1),
        'cumulative_mm': round(values[-1], 1),
        'mean_coherence': round(sum(good) / len(good), 2),
        'n_pairs': len(kept)
    }


def provenance(source, product, scenes, processing, script, **extra):
    p = {
        'source': source,
        'product': product,
        'scenes': scenes,
        'processing': processing,
        'script': script,
        'generated_at': datetime.now(timezone.utc).isoformat(timespec='seconds')
    }
    p.update(extra)
    return p


REQUIRED = ('source', 'product', 'scenes', 'processing', 'generated_at')


def check_provenance(p):
    missing = [k for k in REQUIRED if not p.get(k) and p.get(k) != []]
    if missing:
        raise ValueError(f'provenance missing: {", ".join(missing)}')
    if not p['scenes']:
        raise ValueError('provenance must list at least one scene or granule')
    return True


def write_layer(path, layer):
    check_provenance(layer['provenance'])
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(layer, f, indent=1, ensure_ascii=False)
    return path


def read_fixture(name):
    path = os.path.join(ROOT, 'tests', 'fixtures', 'satellite', name)
    with open(path, encoding='utf-8') as f:
        return json.load(f)
