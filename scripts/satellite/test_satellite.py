import json
import math
import os
import subprocess
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

HERE = os.path.dirname(os.path.abspath(__file__))
GRID = common.load_grid()


def test_grid_cell_lookup_and_bounds():
    assert common.cell_of(GRID, 23.7392, 86.4178) == 'r30c23'
    assert common.cell_of(GRID, 23.67, 86.36) == 'r0c0'
    assert common.cell_of(GRID, 22.5, 88.3) is None
    s, w, n, e = common.cell_bounds(GRID, 'r30c23')
    assert s <= 23.7392 < n and w <= 86.4178 < e
    lat, lng = common.cell_center(GRID, 'r30c23')
    assert common.cell_of(GRID, lat, lng) == 'r30c23'


def test_st_b10_scale_and_qa_mask():
    assert common.st_b10_to_celsius(46562) == pytest.approx(35.0, abs=0.01)
    assert common.st_b10_to_celsius(0) is None
    assert common.qa_is_clear(21824)
    assert not common.qa_is_clear(22280)
    assert not common.qa_is_clear(1)


def test_lst_anomaly_against_area_median():
    per_cell = {'a': [35.0, 35.0], 'b': [35.0, None], 'c': [41.0, 42.0], 'd': [34.0]}
    cells, area = common.lst_cells(per_cell, threshold_c=4)
    assert area == 35.0
    assert cells['c']['anomaly_c'] == 6.5
    assert cells['c']['thermal_anomaly'] is True
    assert cells['a']['thermal_anomaly'] is False
    assert cells['b']['n_scenes'] == 1


def test_phase_to_los_mm():
    assert common.phase_to_los_mm(-2 * math.pi) == pytest.approx(27.73, abs=0.01)


def test_insar_velocity_fit_and_coherence_mask():
    assert common.fit_velocity([0, 365.25, 730.5], [0, -10, -20]) == pytest.approx(-10)
    assert common.fit_velocity([0, 10], [0, 1]) is None
    pairs = [('2026-01-01', '2026-01-13', -1.2), ('2026-01-13', '2026-01-25', -1.2), ('2026-01-25', '2026-02-06', -1.2)]
    out = common.insar_cell(pairs, [0.6, 0.7, 0.8], 0.4)
    assert out['velocity_mm_yr'] == pytest.approx(-36.5, abs=0.2)
    assert out['n_pairs'] == 3
    assert common.insar_cell(pairs, [0.1, 0.2, 0.3], 0.4) is None


def test_provenance_is_required():
    with pytest.raises(ValueError):
        common.check_provenance({'source': 'x'})
    with pytest.raises(ValueError):
        common.check_provenance(common.provenance('s', 'p', [], 'm', 'x'))
    assert common.check_provenance(common.provenance('s', 'p', [{'id': 'A', 'date': '2026-01-01'}], 'm', 'x'))


@pytest.mark.parametrize('script,name', [('landsat_lst.py', 'lst'), ('insar_subsidence.py', 'insar'), ('firms_snapshot.py', 'firms')])
def test_dry_runs_write_fixture_layers_with_provenance(tmp_path, script, name):
    out = tmp_path / f'{name}.json'
    subprocess.run([sys.executable, os.path.join(HERE, script), '--dry-run', '--out', str(out)], check=True, capture_output=True)
    layer = json.loads(out.read_text(encoding='utf-8'))
    assert layer['layer'] == name
    assert layer['provenance']['source'] == common.FIXTURE_SOURCE
    common.check_provenance(layer['provenance'])
    if name == 'lst':
        assert layer['cells']['r30c23']['thermal_anomaly'] is True
    if name == 'insar':
        assert layer['cells']['r30c23']['velocity_mm_yr'] < -10
        assert 'r12c40' not in layer['cells']
    if name == 'firms':
        assert len(layer['points']) == 2


def test_dry_run_refuses_to_write_into_app_layers():
    r = subprocess.run([sys.executable, os.path.join(HERE, 'landsat_lst.py'), '--dry-run'], capture_output=True, text=True)
    assert r.returncode != 0
    assert 'must not write into data/layers' in r.stderr
