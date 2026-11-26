"""Data invariants for the generated files. Run: python3 tests/test_data.py"""
import json, os
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
BBOX = (-122.52, 37.70, -122.35, 37.84)

def inside(x, y):
    return BBOX[0] <= x <= BBOX[2] and BBOX[1] <= y <= BBOX[3]

P = json.load(open(f"{D}/places.json"))
assert len(P["cats"]) == 12 and len(P["p"]) % 4 == 0
for i in range(0, len(P["p"]), 4):
    c, x, y, n = P["p"][i:i + 4]
    assert 0 <= c < 12 and 0 <= n < len(P["names"]) and inside(x / 1e5, y / 1e5), (c, x, y)
assert not any("System2" in n for n in P["names"]), "known mis-tag should be filtered"

A = json.load(open(f"{D}/addresses.json"))
assert len(A["a"]) == 3 * len(A["nums"]) > 200_000
assert all(0 <= A["a"][i] < len(A["streets"]) for i in range(0, len(A["a"]), 3))

AR = json.load(open(f"{D}/areas.json"))
assert 600 <= len(AR["cells"]) <= 700
for c in AR["cells"]:
    assert len(c["m"]) == len(c["c"]) == 12 and c["n"] >= 20 and inside(c["lon"], c["lat"])
names = {AR["hoods"][c["h"]] for c in AR["cells"]}
for must in ("Mission", "Castro District", "Noe Valley", "Inner Sunset", "North Beach"):
    assert must in names, must

H = json.load(open(f"{D}/homes.json"))
assert all(h[0] in (0, 1, 2, 3) and inside(h[1] / 1e5, h[2] / 1e5) for h in H["h"])
print("data ok:", len(P["p"]) // 4, "places,", len(A["nums"]), "addresses,", len(AR["cells"]), "blocks,", len(H["h"]), "homes")
