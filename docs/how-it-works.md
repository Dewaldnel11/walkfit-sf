# How Walkfit works

The detail behind the [README](../README.md): the ranking, the walk areas, the data pipeline, the design and the checks.

## The flow

1. **What do you do most?** Tap up to three activity bubbles: going out, eating out, coffee runs, working out, walks & parks, commuting, cooking at home, quick errands, pharmacy runs, laundry, doctor visits or school run. The map shades the whole city live as you pick.
2. **Your top 10 areas.** You get a ranked list of neighborhoods, each with a 0–100 match and the reasons ("34 bars within 10 min · nearest 1 min").
   - Every other block disappears from the map. The 10 that stay are solid teal and numbered to match the list.
   - Each is turned to its local street grid, so it lines up with the buildings it covers.
3. **Open an area.** Click any of the 10 (on the map or in the list).
   - The map zooms in to a 10-minute walk area, and the panel lists the top 10 spots for your picks.
   - Places carry letter codes (G groceries, F fitness, B bars…), explained by a map key.
   - Clicking a place shows walk, bike and drive times. It also greys out other types and links same-type places, so you can see how the bars or gyms spread around you.
4. **Homes.** The same area can list apartment buildings and leasing offices (Rent) or condo buildings and agents (Buy) from Overture places. Pre-filled Zillow and Craigslist links cover live inventory.
5. **Compare addresses.** Add up to five addresses by search or map click.
   - Each one gets a walk-fit score and a list of what's missing within your walking time.
   - The URL holds the whole comparison, so you can share it.

## The ranking

- **Blocks:** San Francisco is split into **652 blocks of about 400 × 400 m that people live in**, meaning each has at least 20 street addresses.
- **Pre-computed stats:** for each block, `scripts/areas.py` samples up to 40 real addresses. For every category it records:
  - the median walking time to the nearest place;
  - the median number of places within a 10-minute walk.
- **Access score:** in the browser, a block's access to a category is `log(1 + min(count, plenty))`, minus a penalty when the nearest place is more than 3 minutes away. "Plenty" caps the count (for example, 20 bars), because a 60th bar doesn't make a block better to live in.
- **Percentile:** access becomes a percentile against every SF block, so 90 means better than 90% of the city. Your picks count equally.
- **Residential weighting:** 80% of the match is access and 20% is how residential the block is (its address count). Without this, office districts with many bars and gyms (the Financial District, Rincon Hill) outranked the neighborhoods people actually live in.
- **One row per neighborhood:** each neighborhood appears once, represented by its best block.

**Sanity check from the committed data:**
- *Going out + working out* puts Duboce Triangle, Lower Haight, Hayes Valley and the Mission at the top.
- Adding *cooking at home* moves Nob Hill, North Beach and Chinatown to the front, because Overture lists many small grocers there.
- The top scores sit within a point or two of each other, so read the list as a shortlist, not a strict order.

**Address walk fit (compare step):** each category scores 100% if the nearest place is within 5 minutes and 0% at 20 minutes or more. Must-haves weigh 3×, nice-to-haves 1×.

## Block orientation

SF has several street grids:
- the main grid;
- SoMa's grid, parallel to Market Street, at about 45°;
- the Mission's grid, at about 4°;
- the Western Addition's grid, at about 9°;
- curving hill streets.

`scripts/orient.py` measures each block's grid from Overture addresses:
- The addresses along one street lie on a line, so the principal axis of each street's points gives that street's direction.
- Grid streets cross at right angles, so the directions are folded modulo 90° and averaged. Each street is weighted by its address count and by how straight it is.

## Walk areas and travel times

Every address and place near you is meshed with a Delaunay triangulation (d3-delaunay).
- **Gaps:** edges longer than 140 m are dropped, which cuts out the bay, large parks and empty lots.
- **Paths:** the remaining edges form a path network. A Dijkstra search from the block center or your address finds paths that go around those gaps.
- **Grid factor:** mesh edges still cut diagonally through city blocks, so distances are multiplied by 1.25.
- **The walk area** is every point reachable within your walking time along the network.
- **Travel times:** walk, bike and drive times use 4.8, 15 and 20 km/h along the same path.

These are honest estimates, not turn-by-turn routing: hills, one-way streets, traffic and parking aren't modelled.

## Data (Overture Maps, release 2026-11-18)

| File | Overture theme | Contents | Size |
|---|---|---|---|
| `data/places.json` | `places` | 10.5k open places with confidence ≥ 0.6, in 12 everyday categories | 0.5 MB |
| `data/addresses.json` | `addresses` | 225k street addresses (units collapsed) for search and pin labels | 6.5 MB (≈1.3 MB gzipped) |
| `data/homes.json` | `places` | 1.2k apartment and condo buildings, leasing offices and agents, with website and phone | 0.1 MB |
| `data/areas.json` | `places` + `addresses` + `divisions` | 652 blocks with access stats, street-grid angle and the nearest Overture neighborhood | 0.1 MB |

**Categories:**
- They map from Overture's `basic_category`.
- Groceries also use `taxonomy.primary`, because `food_and_beverage_store` alone includes liquor and tobacco shops.
- Groceries need confidence ≥ 0.8.
- Known mis-tags are filtered out, such as distribution centers, wholesale, HQs and software companies tagged as shops.

**Neighborhood names** come from Overture `divisions` points (neighborhood, microhood and macrohood), with plazas filtered out.

**Rebuild:**

```bash
python -m venv .venv && .venv/bin/pip install overturemaps duckdb numpy
BBOX=-122.517,37.707,-122.355,37.833
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t place    -o raw/places.parquet
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t address  -o raw/addresses.parquet
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t division -o raw/division.parquet
.venv/bin/python scripts/extract.py   # places, addresses, homes
.venv/bin/python scripts/areas.py     # block grid + access stats
.venv/bin/python scripts/orient.py    # street-grid angle per block
```

## Design

- **Palette: "bay teal + fog + one amber."**
  - Deep teal marks the next step and the current focus.
  - Amber means your selection.
  - Warm off-white panels sit on a neutral map.
  - The heat map is single-hue and lightness-ordered, so it's colour-blind safe.
  - Place categories use muted colours, matched by swatches on the activity bubbles.
- **One focal point per step.**
  - Basemap labels and roads fade while results are on screen.
  - Step 2 hides every block except the top 10.
  - Inside an area, the walk area switches to a cooled colour basemap, and everything outside fades to paper.
  - Hovering a row lights its block, and the reverse.
- **Brutalist, minimal structure:** a floating panel over a full-screen map. The opening camera moves from 3D to 2D, and there are Reset view and 2D/3D controls.
- **Phones and tablets:**
  - The panel becomes a bottom sheet with three sizes: peek, half and full. Tap or swipe the handle to change size.
  - Opening an area or tapping a place drops the sheet to peek, so the map leads; the list is one tap away.
  - On tablets the sheet is a card at the bottom-left, so the map stays wide.
- **Memory:**
  - A refresh starts clean.
  - "Last viewed" keeps your last five views in this browser only (localStorage).
  - Shared links open the exact view.

## Quality

- **Unit tests:** `node --test tests/` covers search parsing, percentile ranking, mesh shortest paths and walk-fit scoring. These live in `lib.js`, which the app shares.
- **Data checks:** `python3 tests/test_data.py` checks invariants on the generated data: coordinates inside SF, category counts, known neighborhoods present and known mis-tags filtered out.
- **Checked by hand in a browser** (desktop, tablet and phone widths): the map layers and the walk-area mesh construction in `app.js`.
- **Third-party requests:** map libraries are vendored in `vendor/`. At runtime the only third-party requests are OpenFreeMap tiles and two Google Fonts, which fall back to system fonts. There's no tracking or analytics.
- **Accessibility:**
  - List rows are keyboard-operable, and the address search is an ARIA combobox.
  - Focus is visible and text contrast meets AA.
  - The sheet handle responds to arrow keys.
  - `prefers-reduced-motion` is respected.
  - Everything on the map also has a list equivalent.
