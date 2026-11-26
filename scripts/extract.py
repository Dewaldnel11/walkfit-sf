"""Build the app's two data files from Overture Maps.

Usage:
  pip install overturemaps duckdb
  BBOX=-122.517,37.707,-122.355,37.833   # San Francisco
  overturemaps download --bbox=$BBOX -f geoparquet -t place   -o raw/places.parquet
  overturemaps download --bbox=$BBOX -f geoparquet -t address -o raw/addresses.parquet
  python scripts/extract.py

Writes data/places.json and data/addresses.json, packed as flat integer arrays
(coordinates x 1e5) so the browser downloads a few MB instead of ~40 MB of parquet.
"""
import json
import os
import duckdb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "data")
os.makedirs(OUT, exist_ok=True)

# Daily-life categories a renter actually checks, mapped from Overture's
# basic_category (and taxonomy.primary where basic_category is too broad).
CATS = [
    ("grocery", "Groceries", "🛒", "basic_category IN ('warehouse_club_store','farmers_market') OR taxonomy.primary IN ('supermarket','grocery_store','organic_grocery_store','asian_grocery_store','international_grocery_store','health_food_store','produce_store','health_market')"),
    ("corner", "Corner store", "🥤", "basic_category = 'convenience_store'"),
    ("pharmacy", "Pharmacy", "💊", "basic_category = 'pharmacy_and_drug_store'"),
    ("coffee", "Coffee", "☕", "basic_category IN ('coffee_shop','cafe')"),
    ("food", "Restaurants", "🍜", "basic_category IN ('restaurant','casual_eatery','fast_food_restaurant')"),
    ("bar", "Bars", "🍺", "basic_category IN ('bar','lounge','brewery')"),
    ("gym", "Gym / fitness", "🏋️", "basic_category IN ('gym','fitness_studio')"),
    ("park", "Parks", "🌳", "basic_category IN ('park','playground','dog_park','garden','beach')"),
    ("laundry", "Laundry", "🧺", "basic_category = 'laundry_service'"),
    ("clinic", "Doctor / urgent care", "🩺", "basic_category IN ('primary_care_or_general_clinic','urgent_care_clinic','hospital','emergency_or_urgent_care_facility','pediatric_clinic')"),
    ("school", "Schools", "🏫", "basic_category IN ('preschool','elementary_school','middle_school','high_school')"),
    ("transit", "Transit (Muni/BART)", "🚉", "basic_category IN ('train_station','public_transit_facility_or_service')"),
]

con = duckdb.connect()
release = json.load(open(os.path.join(RAW, "places.parquet.state")))["last_release"]

case = "CASE " + " ".join(f"WHEN {cond} THEN {i}" for i, (_, _, _, cond) in enumerate(CATS)) + " END"
rows = con.sql(f"""
    SELECT cat, name, x, y FROM (
      SELECT {case} AS cat,
             names.primary AS name,
             CAST(round(((bbox.xmin + bbox.xmax) / 2) * 1e5) AS INTEGER) AS x,
             CAST(round(((bbox.ymin + bbox.ymax) / 2) * 1e5) AS INTEGER) AS y
      FROM '{RAW}/places.parquet'
      WHERE coalesce(operating_status, 'open') = 'open'
        AND confidence >= 0.6
        AND names.primary IS NOT NULL
        AND (basic_category <> 'food_and_beverage_store' OR confidence >= 0.8)   -- stricter for groceries
    ) WHERE cat IS NOT NULL
    ORDER BY cat, name
""").fetchall()

# Clean-up: drop obvious mis-tags (e.g. a tech company tagged "grocery_store") and
# de-duplicate the same business listed twice within ~40 m by different sources.
import re
BAD = re.compile(r"distribution cent|technolog|wholesale|headquarters|corporate office|consulting|software", re.I)
GROCERY, kept, seen = [c[0] for c in CATS].index("grocery"), [], {}
for cat, name, x, y in rows:
    if BAD.search(name):
        continue
    k = (cat, re.sub(r"[^a-z0-9]", "", name.lower()), x // 40, y // 40)   # ~40 m buckets (1e-5 deg units)
    if k in seen:
        continue
    seen[k] = 1
    kept.append((cat, name, x, y))
print("cleanup: kept", len(kept), "of", len(rows))
rows = kept
names, name_idx, flat = [], {}, []
for cat, name, x, y in rows:
    if name not in name_idx:
        name_idx[name] = len(names)
        names.append(name)
    flat += [cat, x, y, name_idx[name]]

places = {
    "release": release,
    "cats": [{"id": c, "label": l, "icon": i} for c, l, i, _ in CATS],
    "names": names,
    "p": flat,  # [cat, lon*1e5, lat*1e5, nameIndex] repeated
}
json.dump(places, open(os.path.join(OUT, "places.json"), "w"), separators=(",", ":"), ensure_ascii=False)

# Addresses: one row per street number (units collapsed), for search and pin labels.
arows = con.sql(f"""
    SELECT street, number,
           CAST(round(avg(((bbox.xmin + bbox.xmax) / 2)) * 1e5) AS INTEGER) AS x,
           CAST(round(avg(((bbox.ymin + bbox.ymax) / 2)) * 1e5) AS INTEGER) AS y
    FROM '{RAW}/addresses.parquet'
    WHERE street IS NOT NULL AND number IS NOT NULL
    GROUP BY street, number
    ORDER BY street, try_cast(regexp_extract(number, '^[0-9]+') AS INTEGER), number
""").fetchall()

def title(s):
    out = []
    for w in s.split():
        if w[:1].isdigit():  # 43RD -> 43rd
            out.append(w.lower())
        else:
            out.append(w.capitalize())
    return " ".join(out)

streets, sidx, aflat, nums = [], {}, [], []
for street, number, x, y in arows:
    street = title(street)
    if street not in sidx:
        sidx[street] = len(streets)
        streets.append(street)
    aflat += [sidx[street], x, y]
    nums.append(number)

json.dump({"streets": streets, "nums": nums, "a": aflat},
          open(os.path.join(OUT, "addresses.json"), "w"), separators=(",", ":"), ensure_ascii=False)

per_cat = {}
for i in range(0, len(flat), 4):
    per_cat[CATS[flat[i]][0]] = per_cat.get(CATS[flat[i]][0], 0) + 1
print("release", release)
print("places", len(rows), per_cat)
print("addresses", len(nums), "streets", len(streets))
for f in ("places.json", "addresses.json"):
    print(f, round(os.path.getsize(os.path.join(OUT, f)) / 1e6, 2), "MB")

# Housing from Overture places, for the "Homes" toggle: apartment buildings, leasing and
# property managers (renting), and real-estate agents and condo buildings (buying).
hrows = con.sql(f"""
    SELECT CASE
             WHEN basic_category IN ('apartment') OR taxonomy.primary IN ('service_apartment','university_housing','housing_cooperative') THEN 0
             WHEN basic_category = 'condominium' THEN 1
             WHEN taxonomy.primary IN ('property_management','apartment_agent') THEN 2
             WHEN taxonomy.primary = 'real_estate_agent' AND confidence >= 0.75 THEN 3
           END AS kind,
           names.primary AS name,
           CAST(round(((bbox.xmin + bbox.xmax) / 2) * 1e5) AS INTEGER) AS x,
           CAST(round(((bbox.ymin + bbox.ymax) / 2) * 1e5) AS INTEGER) AS y,
           coalesce(websites[1], '') AS web,
           coalesce(phones[1], '') AS phone
    FROM '{RAW}/places.parquet'
    WHERE coalesce(operating_status, 'open') = 'open' AND confidence >= 0.6 AND names.primary IS NOT NULL
""").fetchall()
homes = [[k, x, y, n, w, ph] for k, n, x, y, w, ph in hrows if k is not None]
json.dump({"kinds": ["Apartment building", "Condo building", "Leasing / property manager", "Real-estate agent"], "h": homes},
          open(os.path.join(OUT, "homes.json"), "w"), separators=(",", ":"), ensure_ascii=False)
from collections import Counter
print("homes", len(homes), Counter(h[0] for h in homes), round(os.path.getsize(os.path.join(OUT, "homes.json")) / 1e6, 2), "MB")
