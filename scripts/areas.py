"""Pre-compute walking access for a ~400 m grid over San Francisco.

Run after extract.py (needs data/places.json and raw/addresses.parquet, raw/division.parquet):
  overturemaps download --bbox=$BBOX -f geoparquet -t division -o raw/division.parquet
  python scripts/areas.py

For every grid cell that people actually live in (>= 20 street addresses), we sample up
to 40 of its addresses and measure, per category:
  m = median walking minutes to the nearest place
  c = median number of places within a 10-minute walk
Each cell is labelled with the nearest Overture neighborhood. The browser then ranks
cells for the user's priorities in a few milliseconds (see rankAreas in app.js).
"""
import json
import os
import re

import duckdb
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT = os.path.join(ROOT, "raw"), os.path.join(ROOT, "data")
CELL_M, MIN_ADDR, SAMPLE = 400, 20, 40
WALK_M_PER_MIN, DETOUR, TEN_MIN_M = 80, 1.3, 10 * 80 / 1.3

rng = np.random.default_rng(7)
con = duckdb.connect()
P = json.load(open(os.path.join(OUT, "places.json")))
p = np.array(P["p"], dtype=np.int64).reshape(-1, 4)
pcat, plon, plat = p[:, 0], p[:, 1] / 1e5, p[:, 2] / 1e5
ncat = len(P["cats"])

addr = np.array(con.sql(f"""
    SELECT avg((bbox.xmin + bbox.xmax) / 2), avg((bbox.ymin + bbox.ymax) / 2)
    FROM '{RAW}/addresses.parquet' WHERE street IS NOT NULL AND number IS NOT NULL
    GROUP BY street, number""").fetchall())
alon, alat = addr[:, 0], addr[:, 1]

LAT0 = 37.77
KX = 111_320 * np.cos(np.radians(LAT0))  # metres per degree lon
KY = 110_574                              # metres per degree lat
x0, y0 = alon.min(), alat.min()
cx = ((alon - x0) * KX // CELL_M).astype(int)
cy = ((alat - y0) * KY // CELL_M).astype(int)
key = cx * 10_000 + cy

hoods = con.sql(f"""
    SELECT names.primary, (bbox.xmin + bbox.xmax) / 2, (bbox.ymin + bbox.ymax) / 2
    FROM '{RAW}/division.parquet'
    WHERE subtype IN ('neighborhood', 'microhood', 'macrohood') AND names.primary IS NOT NULL""").fetchall()
SKIP = re.compile(r"plaza|courtyard|piazza|mini park|portsmouth square|foundry square|public square|pier 70", re.I)
seen, keep = set(), []
for h in sorted(hoods):  # one point per name (macrohoods like "Mission" fill gaps)
    if not SKIP.search(h[0]) and h[0] not in seen:
        seen.add(h[0]); keep.append(h)
hoods = keep
hname = [h[0] for h in hoods]
hx = np.array([h[1] for h in hoods]); hy = np.array([h[2] for h in hoods])

cells = []
for k in np.unique(key):
    idx = np.where(key == k)[0]
    if len(idx) < MIN_ADDR:
        continue
    s = rng.choice(idx, size=min(SAMPLE, len(idx)), replace=False)
    sx, sy = alon[s][:, None], alat[s][:, None]
    m, c = [], []
    for ci in range(ncat):
        sel = pcat == ci
        d = np.hypot((plon[sel] - sx) * KX, (plat[sel] - sy) * KY)  # samples x places
        nearest = d.min(axis=1) * DETOUR / WALK_M_PER_MIN
        m.append(round(float(np.median(nearest)), 1))
        c.append(int(np.median((d <= TEN_MIN_M).sum(axis=1))))
    lon, lat = float(alon[idx].mean()), float(alat[idx].mean())
    h = int(np.argmin(np.hypot((hx - lon) * KX, (hy - lat) * KY)))
    gx, gy = divmod(int(k), 10_000)
    cells.append({
        "lat": round(lat, 5), "lon": round(lon, 5), "h": h, "n": int(len(idx)),
        "b": [round(x0 + gx * CELL_M / KX, 5), round(y0 + gy * CELL_M / KY, 5),
              round(x0 + (gx + 1) * CELL_M / KX, 5), round(y0 + (gy + 1) * CELL_M / KY, 5)],
        "m": m, "c": c,
    })

json.dump({"hoods": hname, "cellM": CELL_M, "cells": cells},
          open(os.path.join(OUT, "areas.json"), "w"), separators=(",", ":"), ensure_ascii=False)
used = {c["h"] for c in cells}
print("cells", len(cells), "neighborhoods used", len(used), "of", len(hname))
print("size", round(os.path.getsize(os.path.join(OUT, "areas.json")) / 1e6, 2), "MB")
