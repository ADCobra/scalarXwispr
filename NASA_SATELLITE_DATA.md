# NASA satellite data in Jharia Bol

Jharia Bol checks what residents report against real satellite data from NASA and its partners. Nothing here is simulated. Every file records which scenes it came from, their dates, how it was processed and when it was generated.

## What is in this folder

| File | What it shows | Mission and data source | Real data in this build |
|---|---|---|---|
| [`data/layers/firms.json`](data/layers/firms.json) | Active fires burning at the surface | **NASA FIRMS** (Fire Information for Resource Management System). VIIRS sensor on the NOAA-20 and NOAA-21 satellites, a joint NASA/NOAA programme. Downloaded from `firms.modaps.eosdis.nasa.gov` | 678 fire detections, 23–29 Nov 2026 |
| [`data/layers/lst.json`](data/layers/lst.json) | Ground hotter than the surrounding area | **Landsat 8 and 9**, joint NASA/USGS missions. USGS Collection 2 Level-2 surface temperature, read from Microsoft Planetary Computer | 6 cloud-free scenes, 14 Dec 2025 – 13 Apr 2026. 208 of 2,842 cells are 4 °C or more above the area median |
| [`data/layers/insar.json`](data/layers/insar.json) | Ground sinking, in mm per year | **Sentinel-1** radar from the European Space Agency, processed by **ASF HyP3**. ASF is NASA's archive for radar data and needs a NASA Earthdata login | 8 image pairs, 17 Jan – 23 Apr 2026. 50 cells are sinking faster than −37.7 mm/yr, which is beyond the ±18.8 mm/yr noise level |
| [`data/layers/fire_zones.json`](data/layers/fire_zones.json) | Mapped underground fire boundaries | None yet | **Empty on purpose.** The app never invents fire zones |
| [`data/layers/grid.json`](data/layers/grid.json) | The 250 m grid over the coalfield that all layers share | — | 58 × 49 cells |

Every scene ID is in the `provenance` block at the top of each file:

- **FIRMS:** the exact NASA download URLs.
- **Landsat:** IDs such as `LC09_L2SP_140044_20260413_02_T1`. You can search for these on USGS EarthExplorer.
- **Sentinel-1:** HyP3 product IDs such as `S1AA_20260411T122103_20260423T122103_...`.

## Where to see it in the app

- **Officer map** (`/officer`). Use the layer button at the top right to switch on **NASA FIRMS fire detections**, **NASA/USGS Landsat surface heat** or **Sentinel-1 ground movement (NASA ASF)**. Click any cell or dot to see its source, scenes and dates.
- **Ticket drawer.** Each report lists the satellite signals within 300 m that match what the resident described. For example: "NASA FIRMS: 3 active-fire detections within 300 m". When residents and satellites agree, the report gets a higher priority.
- **How it works** (`/how`). Section 3 shows each source with a live **Real data** badge, and the last section lists the dates and counts.
- **Risk map.** The risk index combines resident reports with all three satellite layers to suggest where officers should inspect first.

## The scripts that made these files

They are in `scripts/satellite/`:

- `firms_snapshot.py` — NASA FIRMS. No key needed.
- `landsat_lst.py` — Landsat. No account needed.
- `insar_subsidence.py` — Sentinel-1 via ASF HyP3. Needs a free NASA Earthdata login, which is read from the environment and never saved to a file.
- `convert_fire_zones.py` — turns real georeferenced polygons into the fire-zone layer.

The README section **Satellite evidence** has the exact commands to rebuild each layer. The files in `tests/fixtures/` are small, clearly labelled test data used only by the automated tests. The app tags any layer built from them as **TEST DATA**.

## Limits

- **Landsat** measures daytime surface heat, not underground fire.
- **FIRMS** pixels are 375 m wide and miss small or smouldering fires.
- **Sentinel-1** measures movement along the satellite's line of sight, not straight down, and it is not checked against GPS.

The app shows the date of every layer next to its data.
