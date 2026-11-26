# Walkfit SF

**Pitch:** Before you sign a lease in San Francisco, see what you can actually walk to from each address you're considering: groceries, pharmacy, gym, parks, transit. Then compare up to three addresses side by side.

Live: _(deployed URL goes here)_

## Why this

I'm planning a move to San Francisco. Listing sites tell you about the apartment, not the block. "Walk Score" gives one number but hides *what's missing*, and it doesn't let you say "a pharmacy matters to me, bars don't."

The real question when choosing between two or three places is: **what's missing within 10 minutes?** Walkfit answers that directly and lets you weight what matters to you.

## How it works

- **Search by street or address** (225,716 addresses from Overture's `addresses` theme), or click the map. Typing just a street ("turk", "19th avenue") lets you pick a block, since you often know the block before the exact address.
- **Choose a walking time** (5 / 10 / 15 min) and **mark each category** Must / Nice / Skip.
- For each address you get:
  - the nearest place in each category, with its walking time;
  - how many are within your walking time;
  - a plain verdict ("Missing within 10 min: pharmacy");
  - a 0–100 **walk fit** score.
- With 2–3 addresses, a **side-by-side table** highlights the closest option per category.
- The URL holds the whole comparison, so you can **send it to a partner or roommate**.

**Walk fit:** each category scores 100% if the nearest one is ≤5 min away and 0% at ≥20 min, linear in between. Must-haves weigh 3×, nice-to-haves 1×, skipped categories 0. The score is meant for comparing addresses, not as an absolute grade.

## Data (Overture Maps, release 2026-11-18)

`scripts/extract.py` turns Overture GeoParquet into two compact JSON files the browser loads:

| File | Source | Contents | Size |
|---|---|---|---|
| `data/places.json` | `places` theme | 10.5k places in 12 everyday categories | 0.5 MB |
| `data/addresses.json` | `addresses` theme | 225k street addresses (units collapsed) | 6.5 MB (≈1.3 MB gzipped) |

Places are filtered to `operating_status = open` (or unknown) and `confidence ≥ 0.6`. Categories map from Overture's `basic_category`, plus `taxonomy.primary` for groceries, where `food_and_beverage_store` is too broad (it includes liquor and tobacco shops).

To rebuild:

```bash
python -m venv .venv && .venv/bin/pip install overturemaps duckdb
BBOX=-122.517,37.707,-122.355,37.833
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t place   -o raw/places.parquet
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t address -o raw/addresses.parquet
.venv/bin/python scripts/extract.py
```

## Stack

A static site: plain HTML/CSS/JS with MapLibre GL and OpenFreeMap tiles. There's no build step, no backend and no API keys. All analysis runs in the browser: a bounding-box prefilter, then haversine over about 10k points, which takes a few milliseconds per address.

Run locally: `python3 -m http.server` and open http://localhost:8000.

## Trade-offs and cuts

- **Walking time is estimated**: straight-line distance × 1.3 (a typical street-grid detour) at 4.8 km/h. SF hills, freeways and the Presidio break that assumption. True isochrones on Overture's `transportation` segments are the obvious next step. I cut them because shipping a routable graph to the browser, or running a routing server, was a much bigger build than the core idea needed.
- **Parks are points.** Overture places mark a park by one point, so a large park like Golden Gate Park reads as farther away than its edge really is. Next step: use park polygons from Overture `base/land_use` and measure distance to the edge.
- **Data quality varies.** Some Overture places are mislocated or miscategorized, and confidence filtering removes most but not all of them. With more time I'd add a "report wrong place" link and drop categories where one bad point can swing the result.
- **San Francisco only.** The extraction script takes any bounding box, so other cities are a data job, not a code job. I kept one city so it loads fast and I could check results by hand.
- **No hours or ratings.** Overture places don't carry opening hours, so "open late" isn't possible yet.
- **No accounts or backend.** Saved comparisons live in the URL. That's simpler, private by default and easy to share.

## Files

- `index.html`, `style.css`, `app.js`: the app
- `scripts/extract.py`: Overture → JSON extraction
- `data/`: generated data files (committed so the site works without a build)
