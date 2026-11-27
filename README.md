# Walkfit SF

**Pitch:** Moving to San Francisco? Tell Walkfit what you do day to day (going out, working out, commuting…) and it ranks the 10 neighborhoods where those things are a short walk away. Then you can compare the specific addresses you're considering.

Live: _(deployed URL goes here)_

## Why this

_(Dewald: rewrite this in your own words.)_ I'm planning a move to San Francisco. Listing sites describe the apartment, not the block around it. Walk Score gives one number but doesn't ask what *you* do, and it doesn't say what's missing. Someone who goes out and lifts five days a week needs a different neighborhood from a parent doing a school run. The question I wanted answered was "where should I even look?", and then "which of these three apartments fits my week?"

## How it works

**1. What do you do most?** Tap up to three activity bubbles: going out, eating out, coffee runs, working out, walks & parks, commuting, cooking at home, quick errands, pharmacy runs, laundry, doctor visits, school run. The map shades the city live as you pick.

**2. Your top 10 areas.** A ranked list of neighborhoods, each with a 0–100 match and the reasons ("34 bars within 10 min · nearest 1 min"). While you pick, the heat map shades every block. Once the list appears, every other block disappears and only the top 10 stay on the map: solid teal, numbered to match the list, and turned to their local street grid (SoMa's blocks sit at 45°, the Western Addition's at about 9°), so each one lines up with the buildings it covers.

**Click any of the top 10.** The map zooms in, and the colour blocks fade so the streets take over. The panel lists the **top 10 spots for your picks within a 10-minute walk**, marked on the map with letter codes inside the triangulated walk area. Clicking a row selects the same place on the map, and the reverse.

**Then switch to Homes.** The same area now lists **apartment buildings and leasing offices (Rent)** or **condo buildings and agents (Buy)** from Overture places, with phone numbers and websites. One-tap **Zillow and Craigslist** searches are pre-filled for that neighborhood. Overture has no live listings, and listing sites don't allow scraping, so this hands off to them instead.

**3. Check addresses.** "Check addresses here" drops a pin in that neighborhood and carries your picks over as must-haves. Search by street or address: typing just "turk" lets you pick a block. Compare up to five places side by side. The URL holds the whole comparison, so you can send it to a partner or roommate.

### The ranking

- San Francisco is split into **652 blocks of about 400 × 400 m that people live in** (at least 20 street addresses each).
- For each block, up to 40 real addresses are sampled. For every category we record the **median walking time to the nearest place** and the **median number within a 10-minute walk**. This is pre-computed in `scripts/areas.py`.
- In the browser, a block's access to a category is `log(1 + min(count, plenty))`, minus a penalty when the nearest place is more than 3 minutes away. "Plenty" caps the count (for example 20 bars), because a 60th bar doesn't make a block better to live in.
- Each block's access is turned into a **percentile against every SF block**, so 90 means better than 90% of the city. Picks count equally.
- **80% of the match is access, 20% is how residential the block is** (address count). Without that, office districts with lots of bars and gyms (the Financial District, Rincon Hill) outranked the neighborhoods people actually live in.
- Each neighborhood appears once, shown by its best block.

Sanity check, from the committed data: *going out + working out* gives Duboce Triangle, Lower Haight, Hayes Valley and the Mission at the top. Adding *cooking at home* moves Nob Hill, North Beach and Chinatown to the front, because Overture lists many small grocers there. *School run + walks & parks* leads with the Mission, North Beach, Chinatown, Russian Hill and Potrero Hill. The top scores sit within a point or two of each other, so read the list as a shortlist, not a strict order.

**Address walk fit (step 3):** each category scores 100% if the nearest one is ≤5 min away and 0% at ≥20 min. Must-haves weigh 3×, nice-to-haves 1×.

### Design

- **Palette:** "bay teal + fog + one amber". Deep teal marks the next step and the current focus. Amber means your selection and homes. Warm off-white panels sit on a neutral map, and heat runs from pale to deep teal: single hue, lightness-ordered, colour-blind safe. Places use muted category colours, matched by swatches on the activity tiles.
- **Focus:** each step has one focal point and everything else recedes.
  - Basemap labels and roads fade back while results are on screen.
  - In an area, everything outside the triangulated walk area is dimmed with a world-minus-area mask.
  - Hovering a ranked area lights up its block and pin, and the reverse.
  - Clicking a place greys out the other types and links places of the same type with a Delaunay mesh, so you can see how the bars, gyms or groceries spread around you.
- **Working area:** opening an area switches the inside of the walk area to a colourful (cooled) Liberty basemap. Outside, the map fades to paper; zooming out brings the city back. Places carry letter codes (G groceries, F fitness, B bars…), with a map key that also highlights a category.
- **Memory:** a refresh starts clean. "Last viewed" keeps your last five views in this browser only (localStorage) and restores any of them in one click. Shared links still open the exact view.

## Data (Overture Maps, release 2026-11-18)

| File | Overture theme | Contents | Size |
|---|---|---|---|
| `data/places.json` | `places` | 10.5k open places with confidence ≥ 0.6, in 12 everyday categories | 0.5 MB |
| `data/addresses.json` | `addresses` | 225k street addresses (units collapsed) for search and pin labels | 6.5 MB (≈1.3 MB gzipped) |
| `data/homes.json` | `places` | 1.2k apartment and condo buildings, leasing offices and agents, with website and phone | 0.1 MB |
| `data/areas.json` | `places` + `addresses` + `divisions` | 652 blocks with access stats, labeled by the nearest Overture neighborhood | 0.1 MB |

Categories map from Overture's `basic_category`, plus `taxonomy.primary` for groceries: `food_and_beverage_store` alone is too broad, since it includes liquor and tobacco shops. Neighborhood names come from Overture `divisions` points (neighborhood, microhood and macrohood), with plazas filtered out.

Rebuild:

```bash
python -m venv .venv && .venv/bin/pip install overturemaps duckdb numpy
BBOX=-122.517,37.707,-122.355,37.833
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t place    -o raw/places.parquet
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t address  -o raw/addresses.parquet
.venv/bin/overturemaps download --bbox=$BBOX -f geoparquet -t division -o raw/division.parquet
.venv/bin/python scripts/extract.py
.venv/bin/python scripts/areas.py
.venv/bin/python scripts/orient.py
```

## Stack

A static site: plain HTML/CSS/JS, MapLibre GL, OpenFreeMap tiles and d3-delaunay. Brutalist, minimal UI: a floating panel over a full-screen map that opens with a 3D-to-2D camera move, with Reset view and 2D/3D controls. There's no build step, backend or API keys, and everything runs in the browser. It's designed for desktop browsers and adapts to iPad and phone, with the map on top and the panel below.

Run locally: `python3 -m http.server`, then open http://localhost:8000.

## Trade-offs and cuts

- **Access, not ratings.** I considered Google Places ratings. Its terms don't allow storing ratings or showing them on a non-Google map, it needs a billing account, and it would have pushed Overture into the background. "How many good options are within a short walk" is the honest proxy, and every number can be traced back to the data.
- **Bubbles, not free text.** An early version parsed typed phrases ("I like to go out") with a synonym list. Bubbles are faster, show what's possible, and can't misread you.
- **Walk times come from the triangulation, not a circle.** Every address and place near you is meshed with a Delaunay triangulation (d3-delaunay), and edges longer than 140 m are dropped. That cuts out the bay, large parks and empty lots. The remaining edges act as a path network: a Dijkstra search from your starting point gives a path that has to go *around* those gaps. Because mesh edges still cut diagonally through city blocks, a modest grid factor (×1.25) is applied.
  - The **walk area** is every point reachable within your walking time along that network.
  - Clicking a place shows **Walk / Bike / Drive** estimates at 4.8, 15 and 20 km/h along the same path.
  - These are honest estimates, not turn-by-turn routing. Hills, one-way streets, traffic and parking aren't modelled. The next step is routing on Overture `transportation` segments, possibly in Rust compiled to WebAssembly.
- **Neighborhood labels are approximate.** Blocks take the name of the nearest Overture neighborhood point, because Overture has polygons for only a few SF neighborhoods. Near a boundary a block can carry the neighbor's name.
- **Parks are points**, so a large park reads as farther away than its edge. Next step: park polygons from `base/land_use`.
- **Homes are buildings and contacts, not live listings.** No free listing feed allows reuse, so the app shows what Overture knows (buildings, managers, agents) and links out to Zillow and Craigslist for live inventory. Homes aren't nodes in the walking mesh, so their walk times are straight-line distance × 1.3, and Overture's building/agent tags are sometimes wrong.
- **No rent, safety or noise.** Those matter, but they aren't in Overture and I didn't want to mix in sources I couldn't verify. The ranking says what it measures.
- **Data quality varies.** A few places are mislocated. Filtering on confidence removes most of them; a "report a wrong place" link would be next.
- **San Francisco only.** Both scripts take a bounding box, so another city is a data job, not a code job.

## Quality

- `node --test tests/` runs unit tests for search parsing, percentile ranking, mesh shortest paths and walk-fit scoring. These live in `lib.js`, which the app shares.
- `python3 tests/test_data.py` checks invariants on the generated data: coordinates inside SF, category counts, known neighborhoods present, and known mis-tags filtered out.
- Map libraries are hosted with the app (`vendor/`). The remaining third-party requests at runtime are the OpenFreeMap basemap tiles and two Google Fonts (Inter, IBM Plex Mono), which fall back to system fonts. The app has no tracking or analytics. Recent views stay in your browser.
- Not covered by automated tests: the map layer and the walk-area mesh construction in `app.js` (checked by hand in the browser).
- Accessibility: list rows are keyboard-operable (Enter/Space), the address search is an ARIA combobox, focus is visible, text contrast is AA, and `prefers-reduced-motion` is respected (including the opening camera move). The ranked areas, top spots and addresses all have list equivalents; the map pins themselves are mouse/touch only.

## How I'd extend it

1. **Commute filter:** add a work address and rank areas by commute time as well.
2. **True routing** on Overture `transportation` segments (Rust to WebAssembly) to replace mesh estimates.
3. **More cities:** the scripts take any bounding box.
4. **Rent context** from an open source, if one with a usable licence exists.

## Files

- `index.html`, `style.css`, `app.js`: the app; `lib.js`: pure logic shared with tests; `vendor/`: MapLibre GL 4.7.1 and d3-delaunay 6.0.4
- `scripts/extract.py`: Overture → places and addresses JSON
- `scripts/areas.py`: block grid and access pre-computation
- `scripts/orient.py`: street-grid angle per block (principal axis of each street's addresses, folded modulo 90°)
- `data/`: generated files, committed so the site works without a build
