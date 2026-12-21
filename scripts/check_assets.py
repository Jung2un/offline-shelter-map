import json
from pathlib import Path
root = Path(__file__).resolve().parents[1] / "www"
index = json.loads((root / "data/tile-index.json").read_text(encoding="utf-8-sig"))
required = ["data/" + name for name in ["land.geojson", "places.json", "stations.json", "transit.json", "labels.json", "manifest.json"]]
required += ["ui.js", "offline-core.js", "sw.js", "fonts/PretendardVariable.woff2", "vendor/leaflet.js", "vendor/leaflet.css"]
required += ["data/tiles/" + key + ".json" for key in index]
missing = [name for name in required if not (root / name).is_file()]
if missing:
    print("FAIL: Missing", len(missing), "assets:", *missing[:10], sep="\n")
    raise SystemExit(1)
print("PASS:", len(index), "map tiles and required offline assets present.")

def read_data(name):
    return json.loads((root / "data" / (name + ".json")).read_text(encoding="utf8"))

metadata = read_data("manifest")
places = read_data("places")
records = places + metadata.get("retired", [])
assert len({p["id"] for p in records}) == len(records), "Duplicate facility ID"
for kind in ("shelter", "mart"):
    assert sum(p["kind"] == kind for p in places) == metadata["counts"][kind]
assert len(places) == sum(metadata["counts"].values())
for p in places:
    lat, lon = p["lat"], p["lon"]
    assert (lat is None and lon is None) or (36 < lat < 39 and 125 < lon < 129), p["id"]
assert sum(p["lat"] is not None for p in places) == metadata["report"]["mappedCount"]
transit = read_data("transit")
lines = {line["id"] for line in transit["lines"] if line["paths"]}
assert len(lines) == len(transit["lines"]) == 24
assert all(set(s[5]) <= lines for s in read_data("stations"))
print("PASS: facility IDs, totals, coordinates and station line references.")
