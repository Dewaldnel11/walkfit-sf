"""Add the local street-grid angle to each block in data/areas.json.

Run after areas.py (needs raw/addresses.parquet):
    .venv/bin/python scripts/orient.py

SF has several street grids (the main grid, SoMa's grid parallel to Market St, the Mission's
grid, and curving hill streets). The app draws each top block turned to match its grid, so the
block lines up with the buildings it covers.

How: addresses along one street lie on a line. For every street with at least 4 addresses in
the block, the principal axis of those points gives the street's direction. Grid streets cross
at right angles, so directions are folded modulo 90° (angle × 4 on the unit circle) and averaged,
weighted by address count and by how line-like the street is. The result "r" is in degrees,
counter-clockwise, in [-45, 45).
"""
import json, os
import duckdb
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT = os.path.join(ROOT, "raw"), os.path.join(ROOT, "data")
KX = 111_320 * np.cos(np.radians(37.77))
KY = 110_574
PAD = 0.0008  # include addresses just outside the block so edge streets count

rows = duckdb.connect().sql(f"""
    SELECT street, avg((bbox.xmin + bbox.xmax) / 2), avg((bbox.ymin + bbox.ymax) / 2)
    FROM '{RAW}/addresses.parquet' WHERE street IS NOT NULL AND number IS NOT NULL
    GROUP BY street, number""").fetchall()
street = np.array([r[0] for r in rows]); lon = np.array([r[1] for r in rows]); lat = np.array([r[2] for r in rows])

path = os.path.join(OUT, "areas.json")
A = json.load(open(path))
for cell in A["cells"]:
    x1, y1, x2, y2 = cell["b"]
    inside = (lon >= x1 - PAD) & (lon <= x2 + PAD) & (lat >= y1 - PAD) & (lat <= y2 + PAD)
    vx = vy = 0.0
    for s in np.unique(street[inside]):
        sel = inside & (street == s)
        if sel.sum() < 4:
            continue
        pts = np.column_stack([(lon[sel] - lon[sel].mean()) * KX, (lat[sel] - lat[sel].mean()) * KY])
        w, v = np.linalg.eigh(np.cov(pts.T))
        if w[1] <= 0:
            continue
        line = (w[1] - w[0]) / (w[1] + w[0])           # 1 = a straight street, 0 = a blob
        th = np.arctan2(v[1, 1], v[0, 1])              # principal axis
        wt = sel.sum() * line ** 2
        vx += wt * np.cos(4 * th); vy += wt * np.sin(4 * th)
    cell["r"] = round(float(np.degrees(np.arctan2(vy, vx) / 4)), 1) if (vx or vy) else 0.0

json.dump(A, open(path, "w"), separators=(",", ":"), ensure_ascii=False)
r = np.array([c["r"] for c in A["cells"]])
print("blocks", len(r), "angle histogram (deg):", np.histogram(r, bins=[-45, -30, -15, -5, 5, 15, 30, 45])[0].tolist())
