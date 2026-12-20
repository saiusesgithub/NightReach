# Hyderabad geography and modeled inputs

The Hyderabad demo covers a small area around Hussain Sagar, from Begumpet to Secunderabad. The lake, roads, rail and parks come from geographic data. DEMO Zone 01–10 and DEMO Site A–J are hypothetical points, independent of named properties or services. All people, beds, facility status and activation cost units are simulated.

Both allocation strategies and every analysis use the same 100 zone-to-shelter connections. [The fixture generator](../tools/generate_hyderabad.py) computes each distance with the haversine formula on WGS84 coordinates and the IUGG mean Earth radius of 6,371,008.8 m, rounded to whole meters. The solver checks the supplied matrix against those coordinates when it loads the scenario. The default limit is 2,300 m. Connectors are straight-line estimates and may cross water or other barriers. The road and rail layers are visual context. This scenario has no street routing, walking-time, or accessibility validation.

## Map data

The workspace bundles a geographic extract from 20 OpenFreeMap zoom-14 tiles in the `20261214_190122_pt` snapshot. The map covers approximately 78.435–78.514°E and 17.397–17.456°N. It uses clipped and simplified OpenMapTiles features from the OpenStreetMap database. The distributed [basemap](../frontend/data/hyderabad-basemap.json) and [building extract](../frontend/public/maps/hyderabad-buildings.geojson) are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Map attribution stays visible in all modes. [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [© OpenMapTiles](https://openmaptiles.org/) · [OpenFreeMap download guidance](https://openfreemap.org/quick_start/)

MapLibre GL JS renders the pitched view. It extrudes 77 clipped building footprint pieces with render heights above the provider's common five-meter value. Source render heights are modeled and coverage is selective. The optional building asset can fail while the flat MapLibre map remains available. If WebGL or its worker is unavailable, a keyboard-operable SVG renders the bundled road, water, park and label geometry with the same solver data. Visitors only request assets from the NightReach host. The app needs no map account, key, or paid map requests. Regular hosting and data transfer charges can apply.

Run from the repository root to regenerate the synthetic scenario and the map extract. The map conversion dependency is only used by this generation tool. The extract script uses the pinned upstream snapshot and a bounded local cache in `.nightreach-aws/hyderabad`. The bundled extracts remain available independently of upstream snapshot retention.

```powershell
python tools/generate_hyderabad.py
python -m venv .venv
.venv\Scripts\python.exe -m pip install mapbox-vector-tile==2.3.0
.venv\Scripts\python.exe tools/extract_hyderabad_map.py
```

The solver accepts `{"scenario_id":"hyderabad"}` for the new demo. Calls without a selector still use Frostbridge, which also has its own browser workspace at `/frostbridge`. The public endpoint accepts only these two bundled datasets and validates override IDs against the chosen dataset.
