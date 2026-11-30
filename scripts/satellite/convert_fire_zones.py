import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common


def args():
    p = argparse.ArgumentParser(description='Convert georeferenced fire-zone polygons (GeoJSON, EPSG:4326) into data/layers/fire_zones.json')
    p.add_argument('geojson', help='input GeoJSON FeatureCollection, e.g. exported from the OpenCV coal-fire detection project')
    p.add_argument('--source', required=True, help='who produced the polygons, e.g. "OpenCV Jharia coal-fire project"')
    p.add_argument('--product', required=True, help='what imagery they came from, e.g. "Landsat 8 TIRS thermal mask"')
    p.add_argument('--scene', action='append', required=True, help='scene id:date, repeatable, e.g. LC08_L2SP_140044_20240305:2024-03-05')
    p.add_argument('--method', required=True, help='how the polygons were detected')
    p.add_argument('--out', default=os.path.join(common.LAYERS_DIR, 'fire_zones.json'))
    return p.parse_args()


def clean(fc):
    out = []
    for f in fc.get('features', []):
        g = f.get('geometry') or {}
        if g.get('type') not in ('Polygon', 'MultiPolygon'):
            continue
        out.append({'type': 'Feature', 'geometry': g, 'properties': {k: v for k, v in (f.get('properties') or {}).items() if k in ('name', 'detected_on', 'confidence', 'area_m2')}})
    return out


def main():
    a = args()
    with open(a.geojson, encoding='utf-8') as f:
        fc = json.load(f)
    scenes = []
    for s in a.scene:
        sid, _, d = s.rpartition(':')
        scenes.append({'id': sid or s, 'date': d if sid else None})
    features = clean(fc)
    if not features:
        raise SystemExit('no Polygon/MultiPolygon features found; masks must be vectorised and georeferenced (EPSG:4326) first')
    layer = {
        'layer': 'fire_zones',
        'provenance': common.provenance(a.source, a.product, scenes, a.method, 'scripts/satellite/convert_fire_zones.py'),
        'features': features
    }
    common.write_layer(a.out, layer)
    print(f'wrote {a.out}: {len(features)} zones')


if __name__ == '__main__':
    main()
