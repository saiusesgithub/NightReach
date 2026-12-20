"""Build a small offline Hyderabad basemap from the pinned OpenFreeMap vector tiles.

Install mapbox-vector-tile==2.3.0 in an isolated environment for this build tool.
The generated datasets are ODbL and credit OpenStreetMap, OpenMapTiles and OpenFreeMap.
"""

from collections import Counter
import gzip
import json
from math import asinh, atan, degrees, pi, radians, sinh, tan
from pathlib import Path
from urllib.request import Request, urlopen

import mapbox_vector_tile
from shapely.geometry import box, mapping, shape
from shapely.ops import transform

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".nightreach-aws" / "hyderabad"
BASE = ROOT / "frontend" / "data" / "hyderabad-basemap.json"
BUILDINGS = ROOT / "frontend" / "public" / "maps" / "hyderabad-buildings.geojson"
SOURCE = "https://tiles.openfreemap.org/planet/20261214_190122_pt/{z}/{x}/{y}.pbf"
ZOOM = 14
BOUNDS = (78.435, 17.397, 78.514, 17.456)
ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "minor", "rail", "transit"}
DISTRICTS = {"Begumpet", "Secunderabad", "Panjagutta", "Somajiguda", "Khairatabad", "Bansilalpet",
             "Kavadiguda", "Bhoiguda", "Ranigunj"}


def tile_index(lon, lat):
    scale = 2 ** ZOOM
    return int((lon + 180) / 360 * scale), int((1 - asinh(tan(radians(lat))) / pi) / 2 * scale)


def geodetic(x, y):
    scale = 2 ** ZOOM
    return x / scale * 360 - 180, degrees(atan(sinh(pi * (1 - 2 * y / scale))))


def tile_bytes(x, y):
    path = CACHE / f"{ZOOM}-{x}-{y}.pbf"
    if path.is_file():
        return path.read_bytes()
    headers = {"User-Agent": "NightReach-Hyderabad-GIS-demo/1.0 (bounded ODbL map extract)"}
    request = Request(SOURCE.format(z=ZOOM, x=x, y=y), headers=headers)
    with urlopen(request, timeout=25) as response:
        data = response.read()
    if data.startswith(b"\x1f\x8b"):
        data = gzip.decompress(data)
    path.write_bytes(data)
    return data


def round_coords(coords):
    if isinstance(coords[0], (float, int)):
        return [round(value, 6) for value in coords]
    return [round_coords(item) for item in coords]


def layer_properties(layer, tags):
    kind = tags.get("class")
    name = tags.get("name:en") or tags.get("name_en") or tags.get("name")
    if layer == "water":
        return {"kind": "water"}
    if layer == "landcover" and kind in {"grass", "wood", "farmland"}:
        return {"kind": "green"}
    if layer == "park":
        return {"kind": "green"}
    if layer == "transportation" and kind in ROADS:
        return {"kind": "rail" if kind in {"rail", "transit"} else "road", "class": kind}
    if layer == "building" and not tags.get("hide_3d"):
        height = tags.get("render_height", 0)
        if height <= 5:
            return None
        return {"kind": "building", "height": height,
                "base": min(max(0, tags.get("render_min_height", 0)), height)}
    if (layer == "water_name" and name == "Hussain Sagar") or (layer == "place" and name in DISTRICTS):
        return {"kind": "label", "name": name, "class": "water" if layer == "water_name" else "district"}
    return None


def components(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "GeometryCollection":
        for part in geometry.geoms:
            yield from components(part)
    else:
        yield geometry


def collect():
    west, south, east, north = BOUNDS
    min_x, min_y = tile_index(west, north)
    max_x, max_y = tile_index(east, south)
    context, buildings, labels = [], [], set()
    region = box(*BOUNDS)
    for x in range(min_x, max_x + 1):
        for y in range(min_y, max_y + 1):
            left, top = geodetic(x, y)
            right, bottom = geodetic(x + 1, y + 1)
            clip = region.intersection(box(left, bottom, right, top))
            layers = mapbox_vector_tile.decode(tile_bytes(x, y), default_options={"y_coord_down": True})
            for layer, content in layers.items():
                extent = content["extent"]
                for item in content["features"]:
                    properties = layer_properties(layer, item["properties"])
                    if not properties:
                        continue
                    item_shape = shape(item["geometry"])
                    geometry = transform(lambda dx, dy: geodetic(x + dx / extent, y + dy / extent), item_shape)
                    if properties["kind"] == "label" and geometry.geom_type == "LineString":
                        geometry = geometry.interpolate(0.5, normalized=True)
                    if not geometry.is_valid:
                        geometry = geometry.buffer(0)
                    for part in components(geometry.intersection(clip)):
                        kind = properties["kind"]
                        if kind == "label":
                            if part.geom_type != "Point" or properties["name"] in labels:
                                continue
                            labels.add(properties["name"])
                        elif kind in ("water", "green", "building"):
                            if part.area < (0.000000003 if kind == "building" else 0.00000002):
                                continue
                        elif part.length < 0.00015:
                            continue
                        if kind != "building":
                            part = part.simplify(0.000025, preserve_topology=True)
                        geom = mapping(part)
                        feature = {"type": "Feature", "properties": properties,
                                   "geometry": {"type": geom["type"], "coordinates": round_coords(geom["coordinates"])}}
                        (buildings if kind == "building" else context).append(feature)
    return context, buildings


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    for output, features in zip((BASE, BUILDINGS), collect()):
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                                     separators=(",", ":")) + "\n", encoding="utf-8")
        print(output.relative_to(ROOT), Counter(item["properties"]["kind"] for item in features))
