# Walkfit SF

**Moving to San Francisco? Tell Walkfit what you do day to day, and it shows the 10 neighborhoods where those things are a short walk away, then lets you check the actual addresses you're considering.**

**Live:** https://dewaldnel11.github.io/walkfit-sf/ · **Code:** https://github.com/Dewaldnel11/walkfit-sf

Printable versions: [docs/README.pdf](docs/README.pdf) and [docs/how-it-works.pdf](docs/how-it-works.pdf).

![Top areas for "working out + going out"](docs/top-areas.jpg)

## Why this

When you move to a new city, the hardest question comes before the apartment search: *where should I even look?*
- **Listing sites** describe the apartment, not the blocks around it.
- **Walk Score** gives one number without asking what *you* actually do.
- Someone who goes out and lifts five days a week needs a different neighborhood from a parent doing the school run.

Overture has exactly the data to answer this honestly for each person. It covers every open place (gyms, bars, grocers, pharmacies, schools, laundromats), every street address and every neighborhood, all under open licences.

## How to use it

1. **Pick what you do most:** up to three activity bubbles. The map lights up live.
2. **See your top 10 areas.**
   - The list gives each area a 0–100 match and the reasons ("22 gyms within 10 min · nearest 2 min").
   - Only those 10 blocks stay on the map, numbered and aligned to their street grid.
3. **Open an area.**
   - You get a real 10-minute walk area, the top spots for your picks, and walk, bike and drive times.
   - A Homes tab lists apartment buildings, condo buildings and agents from Overture, with Zillow and Craigslist hand-off links.
4. **Compare addresses.** Score up to five specific places side by side, then share the link with a partner or roommate.

It's built for desktop browsers. On phones and tablets the panel becomes a bottom sheet you can tap or swipe, and the map always stays visible.

![An area: walk area, top spots and linked bars](docs/area.jpg)

## Key trade-offs and cuts

- **Access, not ratings.** I considered Google ratings. Their terms don't allow storing them or showing them on a non-Google map, they need billing, and they would have pushed Overture into the background. "How many good options are within a short walk" is an honest proxy, and every number traces back to the data.
- **Bubbles, not free text.** An early version parsed typed phrases with a synonym list. Bubbles are faster, show what's possible, and can't misread you.
- **The ranking corrects for offices.** Raw access put the Financial District first. A count cap ("plenty": a 60th bar doesn't help) and a 20% weight for how residential a block is fixed that.
- **Mesh estimates, not turn-by-turn routing.** Walk areas and times come from a Delaunay mesh of nearby addresses and places, with long edges cut so paths go *around* the bay and big parks. That's far better than a circle and runs in the browser with no routing server. Hills, one-way streets and traffic aren't modelled.
- **Homes are buildings and contacts, not listings.** No free listing feed allows reuse, so the app shows what Overture knows and links out for live inventory. Homes use straight-line distance × 1.3, not the mesh.
- **Left out: rent, safety and noise.** They matter, but they aren't in Overture, and I didn't want to mix in sources I couldn't verify. The app says what it measures.
- **Known data limits:**
  - Neighborhood names come from the nearest Overture neighborhood point, so a block near a boundary can carry the neighbor's name.
  - Parks are points, so a large park reads as farther away than its edge.
  - A few places are mis-tagged; confidence filters remove most of them.
- **San Francisco only.** The scripts take any bounding box, so another city is a data job, not a code job.

## Stack and running it

- **App:** a static site in plain HTML, CSS and JS, with MapLibre GL, OpenFreeMap tiles and d3-delaunay. There's no build step, backend or API keys.
- **Data:** Python, DuckDB and the `overturemaps` CLI turn Overture GeoParquet into four small JSON files (Overture release 2026-11-18).

```bash
python3 -m http.server        # then open http://localhost:8000
node --test tests/            # logic tests
python3 tests/test_data.py    # data invariants
```

[docs/how-it-works.pdf](docs/how-it-works.pdf) covers the ranking maths, the walk-area mesh, block orientation, the data pipeline and rebuild steps, design decisions and accessibility.

## Next

1. A commute filter: add a work address and rank areas by commute too.
2. True routing on Overture `transportation` segments, to replace the mesh estimates.
3. Park polygons from `base/land_use`, so parks count from their edge.
4. More cities.

## Files

- **App:** `index.html`, `style.css`, `app.js`. `lib.js` holds the pure logic shared with the tests, and `vendor/` holds MapLibre GL 4.7.1 and d3-delaunay 6.0.4.
- **Data scripts:**
  - `scripts/extract.py`: Overture to places, addresses and homes.
  - `scripts/areas.py`: the block grid and access stats.
  - `scripts/orient.py`: each block's street-grid angle.
- **Data:** `data/` holds the generated files, committed so the site runs without a build.
- **Docs:** `docs/` holds the screenshots and the PDF versions of this README and how-it-works.

Data © Overture Maps Foundation:
- places: CDLA-Permissive-2.0, Apache-2.0 and CC0;
- addresses: OpenAddresses / City of SF, public domain;
- neighborhoods: ODbL © OpenStreetMap contributors, and CC-BY-4.0.

Basemap © OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors.
