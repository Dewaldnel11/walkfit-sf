// Walkfit SF: compare addresses by what's within walking distance.
// Data: Overture Maps places + addresses (see scripts/extract.py).
(() => {
  "use strict";

  const WALK_M_PER_MIN = 80;   // 4.8 km/h
  const DETOUR = 1.3;          // street grid vs straight line
  const MAX_LOCS = 5;
  const COLORS = ["#1C2A2D", "#4F6D9A", "#A4531F", "#7A6B2E", "#6B4F7A"];
  const LETTERS = ["A", "B", "C", "D", "E"];
  // muted category colours (calm, distinguishable); also used as swatches on the activity tiles
  const CAT_COLOR = { grocery: "#5E9A6A", corner: "#A39A4A", pharmacy: "#C0605A", coffee: "#957055", food: "#D4874E", bar: "#8E6BA8",
    gym: "#4F7FB0", park: "#7AA35F", laundry: "#6F98A8", clinic: "#B86A8A", school: "#C9A23A", transit: "#5C6670" };
  // one/two-letter codes shown on map markers and in the key
  const CAT_CODE = { grocery: "G", corner: "Q", pharmacy: "Rx", coffee: "C", food: "R", bar: "B", gym: "F", park: "P", laundry: "L", clinic: "D", school: "S", transit: "T" };
  const CAT_KEY = { grocery: "Groceries", corner: "Quick errands", pharmacy: "Pharmacy", coffee: "Coffee", food: "Restaurants", bar: "Bars", gym: "Fitness", park: "Parks", laundry: "Laundry", clinic: "Doctor", school: "Schools", transit: "Transit" };
  const DEFAULT_W = { grocery: 2, pharmacy: 2, coffee: 1, food: 1, gym: 1, park: 1, laundry: 1, clinic: 1, transit: 1, corner: 1, bar: 0, school: 0 };
  const DEMOS = [
    { lat: 37.75962, lon: -122.42702, label: "Mission Dolores" },
    { lat: 37.76377, lon: -122.47943, label: "Inner Sunset" },
    { lat: 37.77841, lon: -122.40559, label: "SoMa" },
  ];

  // Step 1 bubbles: everyday activities, each backed by one Overture place category.
  const ACTIVITY = {
    bar: ["🍸", "Going out"], food: ["🍜", "Eating out"], coffee: ["☕", "Coffee runs"], gym: ["🏋️", "Working out"],
    park: ["🌳", "Walks & parks"], transit: ["🚇", "Commuting"], grocery: ["🛒", "Cooking at home"], corner: ["🥤", "Quick errands"],
    pharmacy: ["💊", "Pharmacy runs"], laundry: ["🧺", "Laundry"], clinic: ["🩺", "Doctor visits"], school: ["🎒", "School run"],
  };
  const ORDER = ["bar", "food", "coffee", "gym", "park", "transit", "grocery", "corner", "pharmacy", "laundry", "clinic", "school"];
  const NOUN = { grocery: "grocery stores", corner: "corner stores", pharmacy: "pharmacies", coffee: "coffee spots", food: "restaurants", bar: "bars",
    gym: "gyms & studios", park: "parks", laundry: "laundromats", clinic: "clinics", school: "schools", transit: "transit stops" };
  const MAX_PICKS = 3;

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const state = { view: "start", picks: [], t: 10, w: { ...DEFAULT_W }, locs: [], active: 0, focus: null, detail: null };
  let CATS = [], P = null, A = null, AR = null, H = null, map, mapReady = false, markers = [], areaMarkers = [], ranked = [];

  // ---------- geometry ----------
  const R = 6371000, rad = Math.PI / 180;
  function dist(lat1, lon1, lat2, lon2) {
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  const walkMin = (m) => (m * DETOUR) / WALK_M_PER_MIN;
  const radiusM = (t) => (t * WALK_M_PER_MIN) / DETOUR;
  function circle(lat, lon, m) {
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const b = (i / 64) * 2 * Math.PI;
      pts.push([lon + (m / (R * Math.cos(lat * rad))) * Math.sin(b) / rad, lat + (m / R) * Math.cos(b) / rad]);
    }
    return pts;
  }

  // ---------- analysis ----------
  // For one location: per category, nearest place and how many are within the walk time.
  function analyze(loc) {
    const per = CATS.map(() => ({ nearest: null, count: 0, inside: [] }));
    const p = P.p, lim = radiusM(state.t);
    // cheap bounding-box prefilter (~2.5 km) before haversine
    const dLat = 2500 / 111000, dLon = 2500 / (111000 * Math.cos(loc.lat * rad));
    for (let i = 0; i < p.length; i += 4) {
      const lon = p[i + 1] / 1e5, lat = p[i + 2] / 1e5;
      if (Math.abs(lat - loc.lat) > dLat || Math.abs(lon - loc.lon) > dLon) continue;
      const d = dist(loc.lat, loc.lon, lat, lon), c = per[p[i]];
      if (!c.nearest || d < c.nearest.d) c.nearest = { d, name: P.names[p[i + 3]], lat, lon };
      if (d <= lim) { c.count++; c.inside.push([lon, lat, p[i], p[i + 3]]); }
    }
    per.forEach((c) => { if (c.nearest) c.nearest.d = effD(loc, c.nearest.lon, c.nearest.lat, c.nearest.d); });
    return per;
  }
  // 100 if the nearest one is ≤ 5 min away, 0 if ≥ 20 min, linear in between.
  const catScore = WalkfitLib.catScore;
  function score(per) {
    let s = 0, tw = 0;
    CATS.forEach((c, i) => {
      const w = [0, 1, 3][state.w[c.id] || 0];
      if (!w) return;
      tw += w;
      s += w * catScore(per[i].nearest && walkMin(per[i].nearest.d));
    });
    return tw ? Math.round((100 * s) / tw) : 0;
  }
  const cls = (m) => (m == null ? "b" : m <= 7 ? "g" : m <= 15 ? "o" : "b");
  const fmtMin = (m) => (m == null ? "none nearby" : m < 1 ? "<1 min" : `${Math.round(m)} min`);

  // ---------- rendering ----------
  function render() {
    writeHash();
    document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + state.view));
    document.querySelectorAll(".steps button").forEach((b) => b.setAttribute("aria-current", b.dataset.go === state.view ? "step" : "false"));
    if (state.view === "start") renderStart();
    else if (state.view === "areas") renderAreas();
    else renderCompare();
    drawMap();
  }

  function renderCompare() {
    const box = $("#results");
    if (!state.locs.length) {
      box.innerHTML = `<div class="empty"><p><b>Start with an address you're considering.</b> Add up to five to compare side by side.</p>
        <p class="hint">Try: ${DEMOS.map((d, i) => `<a href="#" data-demo="${i}">${d.label}</a>`).join(" · ")}</p></div>`;
      return;
    }
    const res = state.locs.map((l) => { const per = analyze(l); return { per, s: score(per) }; });
    let html = "";
    if (state.locs.length > 1) html += compareTable(res);
    html += `<div class="actions"><button class="btn" id="share">Copy link to this comparison</button></div>`;
    html += state.locs.map((l, k) => card(l, k, res[k])).join("");
    box.innerHTML = html;
  }

  function card(l, k, { per, s }) {
    const must = CATS.filter((c, i) => state.w[c.id] === 2 && !(per[i].nearest && walkMin(per[i].nearest.d) <= state.t));
    const rows = CATS.map((c, i) => {
      const n = per[i].nearest, m = n && walkMin(n.d), w = state.w[c.id];
      return `<li class="${w ? "" : "off"}"><span>${c.icon}</span>
        <span>${c.label}${w === 2 ? " <small>★</small>" : ""}<span class="nm">${n ? esc(n.name) : ""}${per[i].count ? ` · ${per[i].count} within ${state.t} min` : ""}</span></span>
        <span class="min ${cls(m)}">${fmtMin(m)}</span></li>`;
    }).join("");
    const verdict = must.length
      ? `Missing within ${state.t} min: ${must.map((c) => c.label.toLowerCase()).join(", ")}.`
      : `All your must-haves are within ${state.t} min.`;
    return `<div class="card ${k === state.active ? "active" : ""}" data-k="${k}">
      <div class="card-h" data-focus="${k}">
        <span class="pin" style="background:${COLORS[k]}">${LETTERS[k]}</span>
        <span class="addr"><b>${esc(l.label)}</b><small>${l.lat.toFixed(4)}, ${l.lon.toFixed(4)}</small></span>
        <span class="score"><b>${s}</b><small>walk fit</small></span>
        <button class="x" data-rm="${k}" aria-label="Remove ${esc(l.label)}">×</button>
      </div>
      <p class="verdict">${verdict}</p>
      <ul class="rows">${rows}</ul></div>`;
  }

  function compareTable(res) {
    const head = state.locs.map((l, k) => `<th><span class="pin" style="background:${COLORS[k]};display:inline-grid;width:20px;height:20px;font-size:11px">${LETTERS[k]}</span></th>`).join("");
    const scoreRow = `<tr><td><b>Walk fit</b></td>${res.map((r) => `<td class="${r.s === Math.max(...res.map((x) => x.s)) ? "best" : ""}"><b>${r.s}</b></td>`).join("")}</tr>`;
    const rows = CATS.filter((c) => state.w[c.id]).map((c) => {
      const i = CATS.indexOf(c);
      const ms = res.map((r) => r.per[i].nearest ? walkMin(r.per[i].nearest.d) : null);
      const best = Math.min(...ms.filter((m) => m != null));
      return `<tr><td>${c.icon} ${c.label}${state.w[c.id] === 2 ? " ★" : ""}</td>${ms.map((m) => `<td class="${m != null && Math.round(m) === Math.round(best) && ms.length > 1 ? "best" : ""}">${m == null ? "–" : Math.round(m) + "′"}</td>`).join("")}</tr>`;
    }).join("");
    return `<table class="cmp"><caption>Side by side: minutes to the nearest one</caption><thead><tr><th></th>${head}</tr></thead><tbody>${scoreRow}${rows}</tbody></table>`;
  }

  // ---------- step 1: priorities ----------
  const catById = (id) => CATS.find((c) => c.id === id);
  const pickLabel = (ids) => ids.map((id) => ACTIVITY[id][1]).join(" · ");
  function renderStart() {
    $("#chips").innerHTML = ORDER.filter(catById).map((id) => {
      const on = state.picks.includes(id), full = !on && state.picks.length >= MAX_PICKS;
      const [icon, text] = ACTIVITY[id];
      return `<button class="chip" data-pick="${id}" aria-pressed="${on}" ${full ? 'aria-disabled="true"' : ""}>
        <span class="ic">${on ? state.picks.indexOf(id) + 1 : ""}</span>${text}<i class="sw" style="background:${CAT_COLOR[id]}"></i></button>`;
    }).join("");
    $("#go-areas").disabled = !state.picks.length;
    $("#go-areas").textContent = state.picks.length ? `Show my top 10 areas` : "Pick at least one";
    $("#understood").textContent = state.picks.length ? (state.picks.length < MAX_PICKS ? `${state.picks.length} of ${MAX_PICKS} · next: see your 10 best areas ↓` : "Next: see your 10 best areas ↓") : "";
  }
  function togglePick(id) {
    const i = state.picks.indexOf(id);
    if (i >= 0) state.picks.splice(i, 1);
    else if (state.picks.length < MAX_PICKS) state.picks.push(id);
    renderStart(); writeHash(); drawMap();
  }

  // ---------- step 2: rank areas ----------
  // Access for one category in one block = log(1 + places within 10 min) minus a penalty
  // when even the nearest one is more than 3 min away. Each block is then scored by its
  // percentile against all ~650 SF blocks, so "93" means better access than 93% of the city.
  // A block's match is the average percentile across the user's picks.
  // Past "plenty" (e.g. 20 bars) more doesn't make a block better to live in, so counts are capped.
  const PLENTY = { grocery: 8, corner: 6, pharmacy: 4, coffee: 12, food: 40, bar: 20, gym: 10, park: 6, laundry: 4, clinic: 6, school: 5, transit: 8 };
  const access = (cell, i) => Math.log1p(Math.min(cell.c[i], PLENTY[CATS[i].id] || 10)) - 0.15 * Math.max(0, cell.m[i] - 3);
  let sortedAccess = null, sortedHomes = null;
  const percentile = (i, x) => WalkfitLib.percentile(i < 0 ? sortedHomes : sortedAccess[i], x);
  function cellScore(cell, ids) {
    if (!ids.length) return 0;
    if (!sortedAccess) {
      sortedAccess = CATS.map((_, i) => AR.cells.map((c) => access(c, i)).sort((x, y) => x - y));
      sortedHomes = AR.cells.map((c) => c.n).sort((x, y) => x - y);
    }
    let s = 0;
    for (const id of ids) { const i = CATS.findIndex((c) => c.id === id); s += percentile(i, access(cell, i)); }
    // 80% access to your picks, 20% how residential the block is (street addresses),
    // so office districts with lots of bars don't outrank neighborhoods people live in.
    const homes = percentile(-1, cell.n);
    return Math.round(100 * (0.8 * (s / ids.length) + 0.2 * homes));
  }
  function rankAreas() {
    if (!AR || !state.picks.length) return [];
    const best = new Map();
    AR.cells.forEach((cell, k) => {
      const s = cellScore(cell, state.picks);
      const b = best.get(cell.h);
      if (!b || s > b.s || (s === b.s && cell.n > AR.cells[b.k].n)) best.set(cell.h, { h: cell.h, k, s });
    });
    return [...best.values()].sort((x, y) => y.s - x.s).slice(0, 10);
  }
  function reason(cell, id) {
    const i = CATS.findIndex((c) => c.id === id), c = CATS[i], n = cell.c[i], m = cell.m[i];
    const near = m < 1 ? "<1 min" : `${Math.round(m)} min`;
    return `<li>${c.icon} <b>${n}</b> ${NOUN[id]} within 10 min <span>· nearest ${near}</span></li>`;
  }
  function renderAreas() {
    $("#area-list").hidden = !!state.detail;
    $("#area-detail").hidden = !state.detail;
    if (state.detail) { renderDetail(); return; }
    $("#for-picks").innerHTML = state.picks.length ? `Best for <b>${pickLabel(state.picks)}</b> <button class="back share" data-share>Copy link</button>` : "Pick what matters first.";
    $("#areas-lead").textContent = "Click an area to see what's within a 10-minute walk.";
    ranked = rankAreas();
    $("#areas").innerHTML = ranked.map((r, n) => {
      const cell = AR.cells[r.k];
      return `<li class="area ${state.focus === n ? "active" : ""}" data-area="${n}" data-k="${r.k}" style="--i:${n}" role="button" tabindex="0" aria-label="${esc(AR.hoods[r.h])}, match ${r.s} of 100">
        <div class="area-h"><span class="rank">${n + 1}</span><b>${esc(AR.hoods[r.h])}</b><span class="match"><b>${r.s}</b><small>/ 100</small></span></div>
        <div class="bar"><i style="width:${r.s}%"></i></div>
        <ul class="why">${state.picks.map((id) => reason(cell, id)).join("")}</ul>
        <span class="more">Explore →</span>
      </li>`;
    }).join("");
  }

  // ---------- area detail: top spots, then homes ----------
  // Spots: the closest places for each of your picks within a 10-minute walk of the block,
  // interleaved so every pick is represented. Homes: Overture apartment buildings and leasing
  // offices (rent) or condo buildings and agents (buy), plus hand-off links to listing sites.
  function within(lat, lon, rM, rows, step, get) {
    const out = [], dLat = rM / 110574, dLon = rM / (111320 * Math.cos(lat * rad));
    for (let i = 0; i < rows.length; i += step) {
      const [x, y] = get(i);
      if (Math.abs(y - lat) > dLat || Math.abs(x - lon) > dLon) continue;
      const d = dist(lat, lon, y, x);
      if (d <= rM) out.push({ i, d, x, y });
    }
    return out.sort((p, q) => p.d - q.d);
  }
  function spotsFor(cell) {
    const ids = state.picks.length ? state.picks : ["grocery", "coffee", "park"];
    const o = { lat: cell.lat, lon: cell.lon };
    const near = within(cell.lat, cell.lon, radiusM(10), P.p, 4, (i) => [P.p[i + 1] / 1e5, P.p[i + 2] / 1e5])
      .filter((p) => reachable(o, p.x, p.y)).map((p) => ({ ...p, d: effD(o, p.x, p.y, p.d) })).sort((p, q) => p.d - q.d);
    const lists = ids.map((id) => near.filter((p) => CATS[P.p[p.i]].id === id));
    const out = [];
    for (let r = 0; out.length < 10 && lists.some((l) => l.length > r); r++)
      lists.forEach((l) => { if (l[r] && out.length < 10) out.push({ ...l[r], name: P.names[P.p[l[r].i + 3]], kind: CATS[P.p[l[r].i]].label }); });
    return out;
  }
  function homesFor(cell, tenure) {
    if (!H) return [];
    const kinds = tenure === "buy" ? [1, 3] : [0, 2];
    const o = { lat: cell.lat, lon: cell.lon };
    return within(cell.lat, cell.lon, radiusM(10), H.h, 1, (i) => [H.h[i][1] / 1e5, H.h[i][2] / 1e5])
      .filter((p) => kinds.includes(H.h[p.i][0])).map((p) => ({ ...p, d: effD(o, p.x, p.y, p.d) })).sort((p, q) => p.d - q.d).slice(0, 12)
      .map((p) => ({ ...p, name: H.h[p.i][3], kind: H.kinds[H.h[p.i][0]], web: webUrl(H.h[p.i][4]), phone: H.h[p.i][5] }));
  }
  const webUrl = (w) => { w = String(w || "").trim(); if (!w) return ""; if (/^https?:\/\//i.test(w)) return w; return /^[a-z][a-z0-9+.-]*:/i.test(w) ? "" : "http://" + w; };
  const fmtPhone = (p) => { const m = String(p).replace(/\D/g, "").match(/^1?(\d{3})(\d{3})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p; };
  let detailItems = [];
  function listingLinks(hood, tenure) {
    const q = `${hood}, San Francisco, CA`;
    const z = `https://www.zillow.com/homes/${tenure === "buy" ? "for_sale" : "for_rent"}/${encodeURIComponent(q).replace(/%20/g, "-")}_rb/`;
    const cl = `https://sfbay.craigslist.org/search/sfc/${tenure === "buy" ? "rea" : "apa"}?query=${encodeURIComponent(hood)}`;
    return `<div class="links"><a class="btn" href="${z}" target="_blank" rel="noopener">${tenure === "buy" ? "For sale" : "Rentals"} on Zillow ↗</a>
      <a class="btn" href="${cl}" target="_blank" rel="noopener">Craigslist ↗</a></div>`;
  }
  function renderDetail() {
    const d = state.detail, cell = AR.cells[d.k], hood = AR.hoods[cell.h], s = cellScore(cell, state.picks);
    let body;
    if (d.mode === "interests") {
      detailItems = spotsFor(cell);
      body = `<p class="lbl">Top spots within a 10-min walk</p>
        <ol class="spots">${detailItems.map((p, n) => `<li data-spot="${n}" role="button" tabindex="0"><span class="num" style="background:${CAT_COLOR[CATS[P.p[p.i]].id]}">${CAT_CODE[CATS[P.p[p.i]].id]}</span><span class="sn"><b>${esc(p.name)}</b><small>${esc(p.kind)}</small></span><span class="min">${fmtMin(walkMin(p.d))}</span></li>`).join("") || "<li class='none'>Nothing found nearby.</li>"}</ol>`;
    } else {
      detailItems = homesFor(cell, d.tenure);
      body = `<div class="seg tenure" role="radiogroup" aria-label="Rent or buy">
          <button role="radio" data-tenure="rent" aria-checked="${d.tenure === "rent"}">Rent</button><button role="radio" data-tenure="buy" aria-checked="${d.tenure === "buy"}">Buy</button></div>
        ${listingLinks(hood, d.tenure)}
        <p class="lbl">${d.tenure === "buy" ? "Condo buildings and agents" : "Apartment buildings and leasing offices"} within 10 min</p>
        <ol class="spots">${detailItems.map((p, n) => `<li data-spot="${n}" role="button" tabindex="0"><span class="num">H</span><span class="sn"><b>${esc(p.name)}</b><small>${esc(p.kind)}${p.phone ? " · " + esc(fmtPhone(p.phone)) : ""}</small></span>
          <span class="min">${fmtMin(walkMin(p.d))}${p.web ? `<a href="${esc(p.web)}" target="_blank" rel="noopener" class="web" aria-label="${esc(p.name)} website (opens in a new tab)">Site ↗</a>` : ""}</span></li>`).join("") || "<li class='none'>No buildings listed in Overture here. Try the links above.</li>"}</ol>
        <p class="hint">Live listings come from the sites above. Buildings and offices come from Overture Maps places.</p>`;
    }
    $("#area-detail").classList.toggle("homes", d.mode === "homes");
    $("#area-detail").innerHTML = `<div class="detail-top"><button class="back" data-back>← Top areas</button><button class="back share" data-share>Copy link</button></div>
      <div class="area-h"><b>${esc(hood)}</b><span class="match"><b>${s}</b><small>/ 100</small></span></div>
      <div class="bar"><i style="width:${s}%"></i></div>
      <div class="seg mode" role="radiogroup" aria-label="Show">
        <button role="radio" data-mode="interests" aria-checked="${d.mode === "interests"}">Your interests</button><button role="radio" data-mode="homes" aria-checked="${d.mode === "homes"}">Homes</button></div>
      ${body}
      <button class="primary" data-checkcell="${d.k}">Next: compare specific addresses here →</button>`;
  }
  // ---------- phone/tablet bottom sheet: peek (map first) · half · full ----------
  const SIZES = ["peek", "half", "full"];
  const isSheet = () => innerWidth <= 900;
  function panelSize(size) {
    const p = $("#panel");
    if (!isSheet()) { p.dataset.size = "half"; return; }
    p.dataset.size = size;
    $("#grip").setAttribute("aria-expanded", String(size !== "peek"));
    $("#grip-l").textContent = size === "peek" ? "Show list" : "Show map";
    if (size === "peek") p.scrollTop = 0;
  }
  function bindSheet() {
    const g = $("#grip"); let y0 = null, moved = 0;
    const step = (d) => panelSize(SIZES[Math.max(0, Math.min(2, SIZES.indexOf($("#panel").dataset.size) + d))]);
    g.addEventListener("pointerdown", (e) => { y0 = e.clientY; moved = 0; g.setPointerCapture(e.pointerId); });
    g.addEventListener("pointermove", (e) => { if (y0 != null) moved = e.clientY - y0; });
    g.addEventListener("pointerup", () => {
      if (y0 == null) return; y0 = null;
      if (moved < -30) step(1); else if (moved > 30) step(-1);              // swipe up = bigger, down = smaller
      else panelSize($("#panel").dataset.size === "peek" ? "half" : "peek");    // tap toggles list / map
    });
    g.addEventListener("keydown", (e) => { if (e.key === "ArrowUp") { e.preventDefault(); step(1); } if (e.key === "ArrowDown") { e.preventDefault(); step(-1); } });
    g.addEventListener("click", (e) => { if (e.detail === 0) panelSize($("#panel").dataset.size === "peek" ? "half" : "peek"); });  // keyboard Enter/Space
    addEventListener("resize", () => { if (!isSheet()) panelSize("half"); });
    // peek always shows the top of the current step (focus or row highlights can't scroll it away)
    $("#panel").addEventListener("scroll", (e) => { const p = e.currentTarget; if (p.dataset.size === "peek" && p.scrollTop) p.scrollTop = 0; });
  }

  function openDetail(k) {
    if (state.view !== "areas") state.view = "areas";
    state.detail = { k, mode: "interests", tenure: "rent" };
    state.focus = ranked.findIndex((r) => r.k === k);
    if (state.focus < 0) state.focus = null;
    panelSize("peek");                 // on a phone, show the area on the map first; the list is one tap away
    render();
    const cell = AR.cells[k];
    map && centerOn(cell.lon, cell.lat, 15.2, 900);
    $("#panel").scrollTop = 0;
  }
  function closeDetail() { state.detail = null; state.focus = null; render(); camera("areas"); }
  function checkCell(k) {
    const cell = AR.cells[k];
    CATS.forEach((c) => (state.w[c.id] = state.picks.includes(c.id) ? 2 : (c.id === "bar" || c.id === "school" ? 0 : 1)));
    renderPrios();
    state.view = "compare"; state.detail = null;
    const label = nearestAddress(cell.lat, cell.lon);
    addLoc(cell.lat, cell.lon, label ? `${label} (${AR.hoods[cell.h]})` : `Center of ${AR.hoods[cell.h]}`);
  }
  function cellPoly(cell, shrink = 1) {  // shrink < 1 leaves a gap between 3D columns
    let [x1, y1, x2, y2] = cell.b;
    const dx = ((x2 - x1) * (1 - shrink)) / 2, dy = ((y2 - y1) * (1 - shrink)) / 2;
    x1 += dx; x2 -= dx; y1 += dy; y2 -= dy;
    return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]];
  }
  // the same block turned to its local street grid (cell.r, from scripts/orient.py), so it lines up with the buildings
  function cellPolyAligned(cell) {
    const [x1, y1, x2, y2] = cell.b, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    const kx = Math.cos((cy * Math.PI) / 180), a = ((cell.r || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return cellPoly(cell).map(([x, y]) => {
      const mx = (x - cx) * kx, my = y - cy;                   // to a locally square frame
      return [cx + (mx * c - my * s) / kx, cy + mx * s + my * c];
    });
  }
  function renderPrios() {
    $("#prios").innerHTML = CATS.map((c) => {
      const w = state.w[c.id] || 0;
      return `<li><span>${c.icon} ${c.label}</span><span class="wt" role="group" aria-label="${c.label}">
        ${["Skip", "Nice", "Must"].map((t, v) => `<button data-c="${c.id}" data-v="${v}" aria-pressed="${w === v}">${t}</button>`).join("")}</span></li>`;
    }).join("");
  }

  // ---------- walk area: triangulated, not a circle ----------
  // Take every address and place within the walk radius, build a Delaunay triangle mesh,
  // and drop triangles with an edge longer than ALPHA_M. What's left is the area you can
  // actually walk to: it follows coastlines, big parks and the street pattern.
  const ALPHA_M = 140;
  const walkCache = new Map();
  // Routing on the mesh: the alpha-filtered Delaunay edges form a path network between real
  // addresses and places. Dijkstra from the origin across it gives a path that has to go around
  // water, parks and empty lots. Mesh edges still cut diagonally through city blocks, so a
  // modest grid factor is applied. The walk area = every node reachable within the walk time.
  const MESH_DETOUR = 1.25;
  const SPEED = { walk: 80, bike: 250, drive: 333 };   // metres per minute: 4.8, 15, 20 km/h
  const pkey = (x, y) => x.toFixed(5) + "," + y.toFixed(5);
  function walkArea(loc) {
    const key = `${loc.lat.toFixed(5)},${loc.lon.toFixed(5)},${state.t},${A ? 1 : 0}`;
    if (walkCache.has(key)) return walkCache.get(key);
    const budget = (state.t * WALK_M_PER_MIN) / MESH_DETOUR;   // max mesh-path length
    const r = budget, kx = 111320 * Math.cos(loc.lat * rad), ky = 110574;
    const pts = [];
    // Skip any point sitting exactly on the origin: a searched address IS one of the address points, and the
    // triangulation drops duplicates, which would leave the origin outside the mesh (empty walk area, no dots).
    const take = (lon, lat) => { if ((Math.abs(lon - loc.lon) > 1e-7 || Math.abs(lat - loc.lat) > 1e-7) && dist(loc.lat, loc.lon, lat, lon) <= r) pts.push([lon, lat]); };
    const dLat = r / ky, dLon = r / kx;
    if (A) for (let i = 0; i < A.a.length; i += 3) {
      const lon = A.a[i + 1] / 1e5, lat = A.a[i + 2] / 1e5;
      if (Math.abs(lat - loc.lat) <= dLat && Math.abs(lon - loc.lon) <= dLon) take(lon, lat);
    }
    for (let i = 0; i < P.p.length; i += 4) {
      const lon = P.p[i + 1] / 1e5, lat = P.p[i + 2] / 1e5;
      if (Math.abs(lat - loc.lat) <= dLat && Math.abs(lon - loc.lon) <= dLon) take(lon, lat);
    }
    pts.push([loc.lon, loc.lat]);
    const origin = pts.length - 1;
    let out;
    if (pts.length < 8 || typeof d3 === "undefined" || !d3.Delaunay) {
      out = { tris: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [circle(loc.lat, loc.lon, radiusM(state.t))] } }], edges: [], m: null };
    } else {
      const del = d3.Delaunay.from(pts), t = del.triangles, n = pts.length;
      const len = (i, j) => Math.hypot((pts[i][0] - pts[j][0]) * kx, (pts[i][1] - pts[j][1]) * ky);
      // graph from short Delaunay edges
      const adj = Array.from({ length: n }, () => []);
      const addE = (i, j) => { const w = len(i, j); adj[i].push(j, w); adj[j].push(i, w); };
      const seen = new Set();
      for (let q = 0; q < t.length; q++) {
        const i = t[q], j = t[q % 3 === 2 ? q - 2 : q + 1], k = i < j ? i * n + j : j * n + i;
        if (seen.has(k)) continue; seen.add(k);
        if (len(i, j) <= ALPHA_M) addE(i, j);
      }
      if (!adj[origin].length) for (const j of del.neighbors(origin)) addE(origin, j);  // origin in a park/lot: connect it
      const D = WalkfitLib.shortestPaths(n, adj, origin, budget);
      const ok = (i) => D[i] <= budget;
      const tris = [], edgeCount = new Map();
      for (let q = 0; q < t.length; q += 3) {
        const [a1, b1, c1] = [t[q], t[q + 1], t[q + 2]];
        if (!ok(a1) || !ok(b1) || !ok(c1)) continue;
        if (len(a1, b1) > ALPHA_M || len(b1, c1) > ALPHA_M || len(c1, a1) > ALPHA_M) continue;
        tris.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[pts[a1], pts[b1], pts[c1], pts[a1]]] } });
        for (const [u, v] of [[a1, b1], [b1, c1], [c1, a1]]) { const k = u < v ? u + "_" + v : v + "_" + u; edgeCount.set(k, (edgeCount.get(k) || 0) + 1); }
      }
      const edges = [];
      edgeCount.forEach((c, k) => { if (c === 1) { const [u, v] = k.split("_").map(Number); edges.push([pts[u], pts[v]]); } });
      const m = new Map();  // point -> estimated walking metres along the mesh
      for (let i = 0; i < n; i++) if (ok(i)) m.set(pkey(pts[i][0], pts[i][1]), D[i] * MESH_DETOUR);
      out = { tris, edges: [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: edges } }], ring: outerRing(edges), m };
    }
    walkCache.set(key, out);
    return out;
  }
  // effective distance: mesh walking metres expressed so walkMin() works unchanged (falls back to straight × 1.3)
  function effD(origin, x, y, d) {
    const wa = walkArea(origin), m = wa.m && wa.m.get(pkey(x, y));
    return m != null ? m / DETOUR : d;
  }
  const reachable = (origin, x, y) => { const wa = walkArea(origin); return !wa.m || wa.m.has(pkey(x, y)); };
  function travel(dEff) {
    const metres = dEff * DETOUR, f = (s) => { const v = metres / s; return v < 1 ? "<1" : Math.round(v); };
    return `Walk ${f(SPEED.walk)} · Bike ${f(SPEED.bike)} · Drive ${f(SPEED.drive)} min`;
  }

  // chain boundary edges into closed loops and keep the longest (the outer edge of the walk area)
  function outerRing(edges) {
    const key = (p) => p[0].toFixed(6) + "," + p[1].toFixed(6), adj = new Map();
    edges.forEach(([u, v]) => { [[u, v], [v, u]].forEach(([p, q]) => { const k = key(p); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(q); }); });
    const used = new Set(), ek = (p, q) => key(p) + "|" + key(q);
    let best = null;
    for (const [u, v] of edges) {
      if (used.has(ek(u, v))) continue;
      const ring = [u]; let prev = u, cur = v; used.add(ek(u, v)); used.add(ek(v, u));
      for (let guard = 0; guard < 20000 && key(cur) !== key(u); guard++) {
        ring.push(cur);
        const next = (adj.get(key(cur)) || []).find((q) => !used.has(ek(cur, q)));
        if (!next) break;
        used.add(ek(cur, next)); used.add(ek(next, cur)); prev = cur; cur = next;
      }
      if (key(cur) === key(u) && (!best || ring.length > best.length)) best = ring;
    }
    return best ? [...best, best[0]] : null;
  }
  function maskFor(ring) {
    if (!ring) return EMPTY;
    const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
    return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, ring.slice().reverse()] } }] };
  }
  // ---------- basemap: calm grey everywhere, colourful "Liberty" (Valid's look) inside an area ----------
  const BASE = { calm: "https://tiles.openfreemap.org/styles/positron", color: "https://tiles.openfreemap.org/styles/liberty" };
  const OUR_SRC = ["mask", "cells", "walk", "walk-edge", "links", "dots", "spots"];
  const UNDER = ["buildings-3d", "cells"];                                  // below basemap labels
  const OVER = ["mask", "walk", "walk-mesh", "walk-edge", "links-case", "links", "dots", "spots", "spot-num"];  // on top
  let base = "calm";
  // Liberty is warm (tan, yellow, pink); shift it cooler: slate roads, blue-grey buildings, sea-green parks
  function coolTones() {
    const set = (id, prop, v) => { if (map.getLayer(id)) try { map.setPaintProperty(id, prop, v); } catch {} };
    set("background", "background-color", "#F1F4F6");
    set("park", "fill-color", "#D2E6DF"); set("park", "fill-outline-color", "#9CC7B8"); set("park_outline", "line-color", "#DCEDE6");
    set("landuse_residential", "fill-color", "hsla(205,22%,90%,0.5)");
    set("landcover_grass", "fill-color", "#C3DDD1"); set("landcover_wood", "fill-color", "hsla(160,32%,74%,0.6)");
    set("landuse_school", "fill-color", "#E3EBEF"); set("landuse_hospital", "fill-color", "#E5E2EE");
    set("landuse_pitch", "fill-color", "#D9E6E2"); set("landcover_sand", "fill-color", "#E8ECEA");
    set("water", "fill-color", "#A8C8E0");
    for (const l of map.getStyle().layers) {
      if (l.type !== "line" || l.source !== "openmaptiles") continue;   // never our own layers ("links" matches /link/)
      if (/casing/.test(l.id) && /motorway|link|secondary|trunk|primary/.test(l.id)) set(l.id, "line-color", "#9FB5C5");
      else if (/motorway/.test(l.id)) set(l.id, "line-color", "#B9CCDA");
      else if (/link|secondary_tertiary|trunk_primary/.test(l.id)) set(l.id, "line-color", "#DCE6EE");
      else if (/street_casing|minor_casing|service_track_casing/.test(l.id)) set(l.id, "line-color", "#CBD3D9");
    }
    set("building", "fill-color", "hsl(205,12%,86%)");
  }
  function setBase(name) {
    if (base === name || !mapReady) return;
    base = name; mapReady = false;
    map.setStyle(BASE[name], { diff: false, transformStyle: (prev, next) => {
      const keep = (ids) => ids.map((id) => prev.layers.find((l) => l.id === id)).filter(Boolean);
      const layers = next.layers.filter((l) => l.id !== "building-3d");
      const sym = layers.findIndex((l) => l.type === "symbol");
      layers.splice(sym < 0 ? layers.length : sym, 0, ...keep(UNDER));
      const sources = { ...next.sources };
      OUR_SRC.forEach((s) => { if (prev.sources[s]) sources[s] = prev.sources[s]; });
      return { ...next, sources, layers: [...layers, ...keep(OVER)] };
    } });
    map.once("style.load", () => {
      mapReady = true;
      quietOn = null; quietOrig.clear(); cellsKey = null;
      map.setPaintProperty("buildings-3d", "fill-extrusion-color", name === "color" ? "hsl(205,12%,84%)" : "#dcdcd8");
      if (name === "color") coolTones();
      drawMap();
    });
  }
  // fade basemap labels and roads back while results are on screen
  let quietOn = null; const quietOrig = new Map();
  function quietBase(on) {
    if (quietOn === on) return; quietOn = on;
    for (const l of map.getStyle().layers) {
      if (l.source !== "openmaptiles") continue;
      const prop = l.type === "symbol" ? "text-opacity" : l.type === "line" && /road|highway|bridge|tunnel|rail|path/.test(l.id) ? "line-opacity" : null;
      if (!prop) continue;
      const k = l.id + "|" + prop;
      if (!quietOrig.has(k)) quietOrig.set(k, map.getPaintProperty(l.id, prop) ?? 1);
      try {
        map.setPaintProperty(l.id, prop + "-transition", { duration: 400 });
        map.setPaintProperty(l.id, prop, on ? (prop === "text-opacity" ? 0.55 : 0.6) : quietOrig.get(k));
      } catch {}
    }
  }

  // ---------- dot selection: grey out other types, link same-type places with a Delaunay mesh ----------
  const dotFeature = (cat, ni, x, y, d) => ({ type: "Feature", properties: { cat, c: CAT_COLOR[CATS[cat].id], name: P.names[ni], label: CATS[cat].label, mins: Math.round(walkMin(d)), d }, geometry: { type: "Point", coordinates: [x, y] } });
  let selCat = null, selPopup = null, selKey = null;
  const LINK_MAX_M = 450;
  function selectDot(f, toggle = true) {
    const p = f.properties, cat = +p.cat, [x, y] = f.geometry.coordinates;
    if (selKey === pkey(x, y)) { if (toggle) clearSel(); return; }   // click the same dot again to unselect
    selKey = pkey(x, y);
    markRow();
    if (isSheet() && $("#panel").dataset.size !== "peek") panelSize("peek");   // phone: drop the sheet so the place and its links show
    if (selPopup) { selPopup._wfSwap = true; selPopup.remove(); }
    const where = state.view === "compare" ? `from ${LETTERS[state.active]}` : "from the block center";
    selPopup = new maplibregl.Popup({ closeButton: true, offset: 10, className: "dotpop", maxWidth: "300px" }).setLngLat([x, y])
      .setHTML(`<i style="background:${esc(p.c)}"></i><b>${esc(p.name)}</b><small>${esc(p.label)} · ${where}</small><small class="modes">${travel(+p.d)}</small><small class="tip">${cat < 0 ? "Click again to close" : "Click again to show everything"}</small>`).addTo(map);
    selPopup.on("close", () => { if (selPopup && !selPopup._wfSwap) clearSel(); });
    if (cat < 0) return;  // homes: popup only
    selCat = cat;
    // all visible places of the same type, from both layers
    const pts = [], have = new Set();   // top spots are in both layers: count each place once
    for (const src of ["dots", "spots"]) (map.getSource(src)._data.features || []).forEach((g) => {
      const k = pkey(...g.geometry.coordinates);
      if (+g.properties.cat === cat && !have.has(k)) { have.add(k); pts.push(g.geometry.coordinates); }
    });
    const kx = 111320 * Math.cos(y * rad), ky = 110574, lines = [];
    if (pts.length >= 2 && typeof d3 !== "undefined") {
      const del = d3.Delaunay.from(pts), t = del.triangles, seen = new Set();
      for (let n = 0; n < t.length; n++) {
        const i = t[n], j = t[n % 3 === 2 ? n - 2 : n + 1], k = i < j ? i + "_" + j : j + "_" + i;
        if (seen.has(k)) continue; seen.add(k);
        if (Math.hypot((pts[i][0] - pts[j][0]) * kx, (pts[i][1] - pts[j][1]) * ky) <= LINK_MAX_M) lines.push([pts[i], pts[j]]);
      }
    }
    map.getSource("links").setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: { c: p.c }, geometry: { type: "MultiLineString", coordinates: lines } }] });
    const fade = ["case", ["==", ["get", "cat"], cat], 1, 0.12];
    map.setPaintProperty("dots", "circle-opacity", fade); map.setPaintProperty("dots", "circle-stroke-opacity", fade);
    map.setPaintProperty("spots", "circle-opacity", fade); map.setPaintProperty("spots", "circle-stroke-opacity", fade); map.setPaintProperty("spot-num", "text-opacity", fade);
    $("#legend-sel").innerHTML = `<i style="background:${esc(p.c)}"></i>${pts.length} ${esc(NOUN[CATS[cat].id] || p.label)} here, linked to their neighbours <button class="back" data-clearsel>Clear</button>`;
    $("#legend-sel").hidden = false;
    renderKey();
  }
  // ---------- map key: colour, letter and count per category on the map; click to highlight ----------
  function renderKey() {
    const key = $("#key");
    if (!mapReady) return;
    const counts = new Map();
    for (const src of ["dots", "spots"]) (map.getSource(src)._data.features || []).forEach((g) => { const c = +g.properties.cat; if (c >= 0) counts.set(c, (counts.get(c) || 0) + (src === "dots" ? 1 : 0)); });
    const homes = (map.getSource("spots")._data.features || []).some((g) => g.properties.home === 1);
    key.hidden = !counts.size && !homes;
    $("#key-list").innerHTML = [...counts].sort((x, y) => x[0] - y[0]).map(([c, n]) => { const id = CATS[c].id;
      return `<li><button data-keycat="${c}" aria-pressed="${selCat === c}"><span class="kc" style="background:${CAT_COLOR[id]}">${CAT_CODE[id]}</span>${CAT_KEY[id]}<small>${n || ""}</small></button></li>`; }).join("")
      + (homes ? `<li><span class="krow"><span class="kc" style="background:#F2A93B;color:#1C2A2D">H</span>Homes & leasing</span></li>` : "");
  }
  function selectCategory(c) {
    if (selCat === c) { clearSel(); return; }
    for (const src of ["spots", "dots"]) {
      const f = (map.getSource(src)._data.features || []).find((g) => +g.properties.cat === c);
      if (f) { selectDot(f); return; }
    }
  }
  // keep the list in step with the map: the selected place's row is highlighted
  function markRow() {
    const n = selKey == null ? -1 : detailItems.findIndex((p) => pkey(p.x, p.y) === selKey);
    document.querySelectorAll("#area-detail [data-spot]").forEach((li) => li.classList.toggle("hot", +li.dataset.spot === n));
  }
  function clearSel() {
    if (!mapReady) return;
    selCat = null; selKey = null; markRow();
    if (selPopup) { selPopup._wfSwap = true; selPopup.remove(); selPopup = null; }
    map.getSource("links").setData(EMPTY);
    for (const [l, props] of [["dots", ["circle-opacity", "circle-stroke-opacity"]], ["spots", ["circle-opacity", "circle-stroke-opacity"]], ["spot-num", ["text-opacity"]]])
      props.forEach((pr) => map.setPaintProperty(l, pr, 1));
    $("#legend-sel").hidden = true;
    renderKey();
  }

  // ---------- map ----------
  const EMPTY = { type: "FeatureCollection", features: [] };
  let cellsKey = null;
  function drawMap() {
    if (!mapReady) return;
    const cmp = state.view === "compare", ar = state.view === "areas";
    const heat = ar || (state.view === "start" && state.picks.length > 0); // live preview while picking
    const wantBase = ar && state.detail ? "color" : "calm";
    if (wantBase !== base) { setBase(wantBase); return; }   // drawMap runs again once the new style is in
    quietBase((ar && !state.detail) || cmp);
    clearSel();
    map.getSource("mask").setData(EMPTY);
    areaMarkers.forEach((m) => m.remove()); areaMarkers = [];
    map.setLayoutProperty("cells", "visibility", heat ? "visible" : "none");
    // only a handful of blocks in step 2, so they stay strong until you zoom right in
    map.setPaintProperty("cells", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 12.5, ar ? 0.95 : 0.85, 14, ar ? 0.8 : 0.45, 15, 0]);
    const lg = $("#legend");
    if (heat && AR) {
      const fk = ar && state.focus != null && ranked[state.focus] ? ranked[state.focus].k : -1;
      const dk = state.detail ? state.detail.k : fk;
      // step 1 previews the whole city; from step 2 on, only the ranked blocks stay on the map
      const only = ar ? new Set(ranked.map((r) => r.k).concat(state.detail ? [state.detail.k] : [])) : null;
      const ck = state.picks.join() + "|" + dk + "|" + (only ? [...only].join() : "all");
      if (ck !== cellsKey) {
        cellsKey = ck;
        const feats = [];
        AR.cells.forEach((c, k) => { if (!only || only.has(k)) feats.push({ type: "Feature", properties: { k, s: cellScore(c, state.picks), h: AR.hoods[c.h], f: k === dk ? 1 : 0, t: only ? 1 : 0 }, geometry: { type: "Polygon", coordinates: [only ? cellPolyAligned(c) : cellPoly(c, 0.92)] } }); });
        map.getSource("cells").setData({ type: "FeatureCollection", features: feats });
      }
      areaMarkers = !ar || state.detail ? [] : ranked.map((r, n) => {
        const el = document.createElement("div");
        el.className = "amk" + (state.focus === n ? " on" : "");
        el.dataset.k = r.k;
        el.textContent = n + 1; el.title = AR.hoods[r.h];
        el.addEventListener("click", (e) => { e.stopPropagation(); openDetail(r.k); });
        const c = AR.cells[r.k];
        return new maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
      });
      lg.hidden = !!(ar && state.detail);
      lg.innerHTML = ar ? `<b>Your top ${ranked.length}</b><div class="ramp-l"><span>Numbered blocks · click to explore</span></div>`
        : `<b>Match</b><div class="ramp"></div><div class="ramp-l"><span>0</span><span>100</span></div>`;
    } else lg.hidden = true;
    markers.forEach((m) => m.remove()); markers = [];
    map.getSource("spots").setData(EMPTY);
    if (!cmp) {
      map.getSource("dots").setData(EMPTY);
      if (ar && state.detail) {
        const cell = AR.cells[state.detail.k], wa = walkArea({ lat: cell.lat, lon: cell.lon });
        map.getSource("walk").setData({ type: "FeatureCollection", features: wa.tris });
        map.getSource("walk-edge").setData({ type: "FeatureCollection", features: wa.edges });
        map.getSource("mask").setData(maskFor(wa.ring));
        const homes = state.detail.mode === "homes";
        map.getSource("spots").setData({ type: "FeatureCollection", features: detailItems.map((p, n) => ({ type: "Feature",
          properties: { n: homes ? "H" : CAT_CODE[CATS[P.p[p.i]].id], idx: n, name: p.name, label: p.kind, home: homes ? 1 : 0, cat: homes ? -1 : P.p[p.i], c: homes ? "#F2A93B" : CAT_COLOR[CATS[P.p[p.i]].id], mins: Math.round(walkMin(p.d)), d: p.d },
          geometry: { type: "Point", coordinates: [p.x, p.y] } })) });
        if (!homes) {
          const ids = state.picks.length ? state.picks : ["grocery", "coffee", "park"];
          const near = within(cell.lat, cell.lon, radiusM(10), P.p, 4, (i) => [P.p[i + 1] / 1e5, P.p[i + 2] / 1e5]).filter((p) => ids.includes(CATS[P.p[p.i]].id));
          const o = { lat: cell.lat, lon: cell.lon };
          map.getSource("dots").setData({ type: "FeatureCollection", features: near.filter((p) => reachable(o, p.x, p.y)).map((p) => dotFeature(P.p[p.i], P.p[p.i + 3], p.x, p.y, effD(o, p.x, p.y, p.d))) });
        }
        const el = document.createElement("div"); el.className = "mk on"; el.textContent = "●"; el.title = "Block center";
        markers = [new maplibregl.Marker({ element: el }).setLngLat([cell.lon, cell.lat]).addTo(map)];
      } else { map.getSource("walk").setData(EMPTY); map.getSource("walk-edge").setData(EMPTY); }
      renderKey();
      return;
    }
    markers = state.locs.map((l, k) => {
      const el = document.createElement("div");
      el.className = "mk" + (k === state.active ? " on" : "");
      el.style.background = COLORS[k];   // same colour as the pin in the panel
      el.textContent = LETTERS[k];
      el.title = l.label;
      el.addEventListener("click", (e) => { e.stopPropagation(); state.active = k; render(); });
      return new maplibregl.Marker({ element: el }).setLngLat([l.lon, l.lat]).addTo(map);
    });
    const act = state.locs[state.active];
    const wa = act ? walkArea(act) : { tris: [], edges: [] };
    map.getSource("walk").setData({ type: "FeatureCollection", features: wa.tris });
    map.getSource("walk-edge").setData({ type: "FeatureCollection", features: wa.edges });
    map.getSource("mask").setData(maskFor(wa.ring));
    const dots = [];
    if (act) analyze(act).forEach((c, i) => { if (state.w[CATS[i].id]) c.inside.forEach(([lon, lat, cat, ni]) => { if (reachable(act, lon, lat)) dots.push(dotFeature(cat, ni, lon, lat, effD(act, lon, lat, dist(act.lat, act.lon, lat, lon)))); }); });
    map.getSource("dots").setData({ type: "FeatureCollection", features: dots });
    renderKey();
  }

  function fit() {
    if (!map || !state.locs.length) return;
    const b = new maplibregl.LngLatBounds();
    const r = radiusM(state.t);
    state.locs.forEach((l) => circle(l.lat, l.lon, r).forEach((p) => b.extend(p)));
    map.fitBounds(b, { padding: pad(), maxZoom: 16, duration: 900, ...flat() });
  }
  // keep the subject clear of the floating panel
  // Camera moves land flat (2D) unless the visitor has tilted or rotated the map themselves.
  // (A timer used to decide this; a click during the intro could leave the map stuck in 3D.)
  let userTilt = false;
  const flat = () => (userTilt ? {} : { pitch: 0, bearing: 0 });
  // Centre on a point in the part of the map the panel doesn't cover. Uses an offset, not easeTo's
  // `padding`: that one sticks to the map, and every later fitBounds would add its padding on top.
  function centerOn(lon, lat, zoom, duration, extra = {}) {
    const p = pad();
    map.easeTo({ center: [lon, lat], zoom, duration, offset: [(p.left - p.right) / 2, (p.top - p.bottom) / 2], ...flat(), ...extra });   // flat(): a click during the intro still lands in 2D
  }
  function pad() {
    const p = $("#panel").getBoundingClientRect(), w = innerWidth;
    if (w <= 900) return { top: 70, left: 30, right: 56, bottom: Math.min(innerHeight - p.top, innerHeight * 0.55) + 20 };
    return { top: 64, bottom: 40, right: 70, left: p.right + 30 };   // top clears the "Last viewed" button
  }

  function firstSymbolLayer() {
    const l = map.getStyle().layers.find((x) => x.type === "symbol");
    return l && l.id;
  }
  const SF = [[-122.515, 37.708], [-122.357, 37.812]];
  // camera per step; keeps whatever pitch/bearing the user has chosen
  function camera(view) {
    if (!map) return;
    if (view === "compare") { fit(); return; }
    if (view === "areas" && ranked.length) {
      const b = new maplibregl.LngLatBounds();
      ranked.forEach((r) => b.extend([AR.cells[r.k].lon, AR.cells[r.k].lat]));
      map.fitBounds(b, { padding: pad(), maxZoom: 14, duration: 900, ...flat() });
    } else map.fitBounds(SF, { padding: pad(), duration: 900, ...flat() });
  }
  function resetView() { userTilt = false; map.stop(); map.easeTo({ pitch: 0, bearing: 0, duration: 500 }); setTimeout(() => map.fitBounds(SF, { padding: pad(), duration: 700 }), 520); }
  function toggle3D(btn) {
    const flat = map.getPitch() < 5;
    userTilt = flat;
    map.easeTo({ pitch: flat ? 60 : 0, bearing: flat ? -25 : 0, duration: 800 });
    btn.textContent = flat ? "2D" : "3D";
    btn.setAttribute("aria-label", flat ? "Switch to flat 2D view" : "Switch to tilted 3D view");
  }
  // small control group under zoom: reset view, 2D/3D
  class ViewControl {
    onAdd() {
      const c = document.createElement("div");
      c.className = "maplibregl-ctrl maplibregl-ctrl-group viewctl";
      c.innerHTML = `<button type="button" title="Reset view" aria-label="Reset view" data-a="reset">⤢</button><button type="button" title="Tilt the map (3D) or flatten it (2D)" aria-label="Switch to tilted 3D view" data-a="tilt">3D</button>`;
      c.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.a === "reset") { resetView(); c.querySelector('[data-a="tilt"]').textContent = "3D"; }
        else toggle3D(b);
      });
      map.on("pitchend", () => (c.querySelector('[data-a="tilt"]').textContent = map.getPitch() < 5 ? "3D" : "2D"));
      return c;
    }
    onRemove() {}
  }

  function initMap() {
    // open on a tilted 3D city view, then settle to a flat top-down map
    map = new maplibregl.Map({
      container: "map",
      style: (base = state.view === "areas" && state.detail ? "color" : "calm", BASE[base]),
      center: [-122.418, 37.776], zoom: 14.2, pitch: 60, bearing: -38, maxPitch: 75, attributionControl: { compact: true },
    });
    window.walkfit = { get map() { return map; }, state };  // handy for debugging in the console
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new ViewControl(), "top-right");
    for (const ev of ["pitchstart", "rotatestart"]) map.on(ev, (e) => { if (e.originalEvent) userTilt = true; });   // dragged by hand
    // add our layers as soon as the style is ready (the "load" event waits for every tile in the tilted view)
    map.once("style.load", () => {
      mapReady = true;
      if (base === "color") coolTones();
      map.addLayer({ id: "buildings-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 12,
        // buildings grow out of the ground and fade in with zoom, so the 3D -> 2D intro (and zooming) is smooth, not a pop
        paint: { "fill-extrusion-color": base === "color" ? "hsl(205,12%,84%)" : "#dcdcd8",
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 12, 0, 14.5, ["coalesce", ["get", "render_height"], 8]],
          "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 12, 0, 14.5, ["coalesce", ["get", "render_min_height"], 0]],
          "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13.5, 0.9] } }, firstSymbolLayer());
      map.addSource("mask", { type: "geojson", data: EMPTY });
      // outside the working area fades to paper; zooming out brings the city back
      map.addLayer({ id: "mask", type: "fill", source: "mask", paint: { "fill-color": "#FBFAF7", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 12.8, 0, 14.2, 0.82] } });
      map.addSource("cells", { type: "geojson", data: EMPTY, promoteId: "k" });
      // single-hue teal columns: darker and taller = better match; the hovered or selected block is amber
      map.addLayer({ id: "cells", type: "fill-extrusion", source: "cells", paint: {
        "fill-extrusion-color": ["case", ["==", ["get", "f"], 1], "#F2A93B", ["boolean", ["feature-state", "hover"], false], "#F2A93B",
          ["==", ["get", "t"], 1], "#0E5A5C",                                  // step 2: the top blocks, one solid teal
          ["interpolate", ["linear"], ["get", "s"], 0, "#E3F0EE", 50, "#A9D3CE", 75, "#5FAFA6", 90, "#2A8079", 98, "#0E4B4C"]],
        "fill-extrusion-height": ["+", 6, ["*", 650, ["^", ["/", ["get", "s"], 100], 4]]],
        "fill-extrusion-base": 0,
        // blocks fade out as you zoom in, so streets and spots take over
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 12.5, 0.85, 14, 0.45, 15, 0] }, maxzoom: 15.2 }, firstSymbolLayer());
      map.on("click", "cells", (e) => {
        if (state.view === "compare" || map.getZoom() >= 15) return;
        openDetail(e.features[0].properties.k);
      });
      map.on("mousemove", "cells", (e) => {
        if (state.view === "compare" || map.getZoom() >= 15) return;
        map.getCanvas().style.cursor = "pointer";
        const k = e.features[0].properties.k; setHover(k);
        const li = document.querySelector(`.area[data-k="${k}"]`); li && li.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      map.on("mouseleave", "cells", () => { map.getCanvas().style.cursor = ""; setHover(null); });
      map.addSource("walk", { type: "geojson", data: EMPTY });
      map.addSource("walk-edge", { type: "geojson", data: EMPTY });
      map.addSource("dots", { type: "geojson", data: EMPTY });
      map.addLayer({ id: "walk", type: "fill", source: "walk", paint: { "fill-color": "#0E5A5C", "fill-opacity": 0.035, "fill-antialias": false } });
      map.addLayer({ id: "walk-mesh", type: "line", source: "walk", minzoom: 15, paint: { "line-color": "#0E5A5C", "line-opacity": 0.10, "line-width": 0.5 } });
      map.addLayer({ id: "walk-edge", type: "line", source: "walk-edge", paint: { "line-color": "#0E5A5C", "line-width": 1.5 } });
      map.addSource("links", { type: "geojson", data: EMPTY });
      // same-type web: exactly the dot colour at full opacity, on a thin white casing so it holds
      // against the walk-area tint and the basemap
      const round = { "line-cap": "round", "line-join": "round" };
      map.addLayer({ id: "links-case", type: "line", source: "links", layout: round, paint: { "line-color": "#FFFFFF", "line-width": 3.6, "line-opacity": 0.9 } });
      map.addLayer({ id: "links", type: "line", source: "links", layout: round, paint: { "line-color": ["get", "c"], "line-width": 1.8, "line-opacity": 1 } });
      map.addLayer({ id: "dots", type: "circle", source: "dots", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.5, 16, 5.5], "circle-color": ["get", "c"], "circle-stroke-color": "#fff", "circle-stroke-width": 1,
        "circle-opacity-transition": { duration: 250 }, "circle-stroke-opacity-transition": { duration: 250 } } });
      map.addSource("spots", { type: "geojson", data: EMPTY });
      map.addLayer({ id: "spots", type: "circle", source: "spots", paint: { "circle-radius": 9, "circle-color": ["get", "c"], "circle-opacity-transition": { duration: 250 },
        "circle-stroke-color": ["case", ["==", ["get", "home"], 1], "#1C2A2D", "#FFFFFF"], "circle-stroke-width": 1.5 } });
      map.addLayer({ id: "spot-num", type: "symbol", source: "spots", layout: { "text-field": ["get", "n"], "text-size": ["case", [">", ["length", ["get", "n"]], 1], 8.5, 10], "text-font": ["Noto Sans Regular"], "text-allow-overlap": true },
        paint: { "text-color": ["case", ["==", ["get", "home"], 1], "#1C2A2D", "#FFFFFF"] } });
      map.on("click", "spots", (e) => {
        const f = e.features[0];
        e.originalEvent._wfHandled = true;
        selectDot(f);
        const li = document.querySelector(`[data-spot="${f.properties.idx}"]`); li && li.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      map.on("click", "dots", (e) => { if (e.originalEvent._wfHandled) return; e.originalEvent._wfHandled = true; selectDot(e.features[0]); });
      map.on("mouseenter", "spots", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "spots", () => (map.getCanvas().style.cursor = ""));
      map.on("mouseenter", "dots", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "dots", () => (map.getCanvas().style.cursor = ""));
      map.on("click", (e) => {
        if (e.originalEvent._wfHandled) return;
        if (selCat != null || selPopup) { clearSel(); return; }   // first click on empty map just clears a selection
        if (state.view !== "compare") return;
        if (map.queryRenderedFeatures(e.point, { layers: ["dots", "spots"] }).length) return;
        addLoc(e.lngLat.lat, e.lngLat.lng, null);
      });
      render();
      // intro: hold the 3D view a moment, then fly down to the flat 2D map
      setTimeout(() => {
        if (state.view === "areas" && state.detail) { const c = AR.cells[state.detail.k]; centerOn(c.lon, c.lat, 15.2, 3000, { pitch: 0, bearing: 0 }); return; }
        if (state.view === "compare" && state.locs.length) { map.easeTo({ pitch: 0, bearing: 0, duration: 2200 }); setTimeout(fit, 2250); return; }
        const cam = map.cameraForBounds(state.view === "areas" && ranked.length ? ranked.reduce((b, r) => b.extend([AR.cells[r.k].lon, AR.cells[r.k].lat]), new maplibregl.LngLatBounds()) : SF, { padding: pad() });
        map.flyTo({ ...cam, pitch: 0, bearing: 0, duration: 4200, curve: 1.1, easing: (t) => 1 - Math.pow(1 - t, 3) });
      }, 700);
    });
  }

  // ---------- locations ----------
  function nearestAddress(lat, lon) {
    if (!A) return null;
    let best = null, bd = 60; // only label if an address is within 60 m
    const a = A.a, dLat = 0.001, dLon = 0.0013;
    for (let i = 0, j = 0; i < a.length; i += 3, j++) {
      const x = a[i + 1] / 1e5, y = a[i + 2] / 1e5;
      if (Math.abs(y - lat) > dLat || Math.abs(x - lon) > dLon) continue;
      const d = dist(lat, lon, y, x);
      if (d < bd) { bd = d; best = j; }
    }
    return best == null ? null : `${A.nums[best]} ${A.streets[A.a[best * 3]]}`;
  }
  // short message under the search box; returns to the resting text after a few seconds
  let restText = "Loading San Francisco addresses…", noteTimer;
  function note(msg) {
    const el = $("#loadmsg");
    el.textContent = msg; el.classList.remove("nudge"); void el.offsetWidth; el.classList.add("nudge");
    clearTimeout(noteTimer); noteTimer = setTimeout(() => { el.textContent = restText; el.classList.remove("nudge"); }, 4500);
  }
  function addLoc(lat, lon, label) {
    label = label || nearestAddress(lat, lon) || "Dropped pin";
    if (state.locs.length >= MAX_LOCS) { note(`${MAX_LOCS} addresses is the limit. Remove one (×) to add another.`); return; }
    state.locs.push({ lat, lon, label });
    state.active = state.locs.length - 1;
    render(); fit();
  }

  // ---------- address search ----------
  // Street-first search: "turk", "Turk Street", "500 turk", "500 Turk St".
  // No house number -> pick a street, then a block ("500 block of Turk St").
  const { norm } = WalkfitLib;  // shared with the tests (lib.js)
  let streetNorm = null, streetFlat = null, streetRange = null; // streetRange[s] = [firstAddrIndex, endIndex)
  function buildIndex() {
    streetNorm = A.streets.map(norm);
    streetFlat = streetNorm.map((s) => s.replace(/ /g, ""));
    streetRange = A.streets.map(() => [Infinity, -1]);
    for (let j = 0; j < A.nums.length; j++) {
      const r = streetRange[A.a[j * 3]];
      if (j < r[0]) r[0] = j;
      r[1] = j + 1;
    }
  }
  const numOf = (j) => parseInt(A.nums[j], 10) || 0;
  const label = (j) => `${A.nums[j]} ${A.streets[A.a[j * 3]]}`;
  function matchStreets(q) {
    if (!q) return [];
    const starts = [], words = [], contains = [], qf = q.replace(/ /g, "");
    streetNorm.forEach((s, i) => {
      if (s.startsWith(q) || streetFlat[i].startsWith(qf)) starts.push(i);
      else if (s.includes(" " + q)) words.push(i);
      else if (qf.length >= 3 && streetFlat[i].includes(qf)) contains.push(i);
    });
    const size = (i) => streetRange[i][1] - streetRange[i][0];
    return [...starts.sort((x, y) => size(y) - size(x)), ...words, ...contains];
  }
  function blocks(s) {
    const [lo, hi] = streetRange[s], out = new Map();
    for (let j = lo; j < hi; j++) {
      const b = Math.floor(numOf(j) / 100) * 100;
      if (!out.has(b)) out.set(b, []);
      out.get(b).push(j);
    }
    return [...out].sort((x, y) => x[0] - y[0]).map(([b, js]) => ({ type: "block", s, b, j: js[Math.floor(js.length / 2)], n: js.length }));
  }
  function search(raw) {
    if (!streetNorm) return [];
    const q = norm(raw);
    if (q.length < 2) return [];
    // "24th st" is a street; "500 24th st" / "500 turk" are a house number + street
    const ordinal = /^\d+(st|nd|rd|th)\b/.test(q);
    const m = ordinal ? null : q.match(/^(\d+[a-z]?)(?:\s+(.*))?$/);
    if (m) {
      const num = m[1], ss = m[2] ? matchStreets(m[2]).slice(0, 12) : [];
      const exact = [], near = [];
      for (const s of ss) {
        const [lo, hi] = streetRange[s];
        for (let j = lo; j < hi; j++) {
          const n = A.nums[j].toLowerCase();
          if (n === num) exact.push({ type: "addr", j });
          else if (n.startsWith(num) && near.length < 8) near.push({ type: "addr", j });
        }
      }
      const res = [...exact, ...near].slice(0, 8);
      if (!res.length && ss.length) return [{ type: "hint", s: ss[0], msg: `No ${num} on ${A.streets[ss[0]]}. Pick a block:` }, ...blocks(ss[0])];
      return res;
    }
    const ss = matchStreets(q);
    const one = ss.length === 1 || (ss.length && streetNorm[ss[0]] === q);
    if (one) return [{ type: "hint", s: ss[0] }, ...blocks(ss[0])];
    return ss.slice(0, 8).map((s) => ({ type: "street", s }));
  }
  function hitHtml(h) {
    if (h.type === "addr") return esc(label(h.j));
    if (h.type === "street") {
      const [lo, hi] = streetRange[h.s];
      return `<b>${esc(A.streets[h.s])}</b> <small>${numOf(lo)}–${numOf(hi - 1)} · pick a block</small>`;
    }
    if (h.type === "hint") return `<small>${esc(h.msg || A.streets[h.s] + ": pick a block, or type a house number")}</small>`;
    return `${h.b}–${h.b + 99} block of ${esc(A.streets[h.s])} <small>${h.n} address${h.n === 1 ? "" : "es"}</small>`;
  }
  // Wires one search box + suggestion list. onChoose(lat, lon, label) fires on an address or block.
  let searchSeq = 0;
  function attachSearch(input, ul, onChoose) {
    let sel = -1, hits = [], timer;
    if (!ul.id) ul.id = "suggest-" + ++searchSeq;
    input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", ul.id); input.setAttribute("aria-expanded", "false");
    const show = () => {
      input.setAttribute("aria-expanded", String(!!hits.length));
      if (sel >= 0 && hits.length) input.setAttribute("aria-activedescendant", `${ul.id}-${sel}`); else input.removeAttribute("aria-activedescendant");
      if (!hits.length) { ul.hidden = true; return; }
      ul.innerHTML = hits.map((h, n) => `<li role="option" id="${ul.id}-${n}" data-n="${n}" class="${h.type}" aria-selected="${n === sel}">${hitHtml(h)}</li>`).join("");
      ul.hidden = false;
      const on = ul.querySelector('[aria-selected="true"]');
      on && on.scrollIntoView({ block: "nearest" });
    };
    const pick = (h) => {
      if (!h || h.type === "hint") return;
      if (h.type === "street") { input.value = A.streets[h.s] + " "; hits = search(input.value); sel = -1; show(); input.focus(); return; }
      const j = h.j;
      onChoose(A.a[j * 3 + 2] / 1e5, A.a[j * 3 + 1] / 1e5, h.type === "block" ? `${h.b ? h.b : "0–99"} block of ${A.streets[h.s]}` : label(j));
      hits = []; sel = -1; show();
    };
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => {
      hits = search(input.value); sel = -1;
      if (!hits.length && norm(input.value).length >= 3) hits = [{ type: "hint", msg: "No San Francisco street matches that. Try just the street name, e.g. \u201cturk\u201d." }];
      show(); }, 120); });
    input.addEventListener("keydown", (e) => {
      if (!hits.length) return;
      if (e.key === "ArrowDown") { sel = (sel + 1) % hits.length; show(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = (sel - 1 + hits.length) % hits.length; show(); e.preventDefault(); }
      else if (e.key === "Enter") {
        e.preventDefault();
        const first = hits.findIndex((h) => h.type !== "hint");
        if (sel >= 0) pick(hits[sel]);
        else if (first >= 0 && hits[first].type === "block") { sel = first; show(); }   // don't guess a block: highlight the first, Enter again confirms
        else pick(hits[first]);
      }
      else if (e.key === "Escape") { hits = []; show(); e.stopPropagation(); }   // first Esc closes the list, not the sheet
    });
    ul.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) { e.preventDefault(); pick(hits[+li.dataset.n]); } });
    input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) { hits = []; show(); } }, 150));
    input.addEventListener("focus", () => { if (input.value.trim() && A) { hits = search(input.value); show(); } });
  }

  // ---------- "I already have addresses" sheet ----------
  let sheet = [];  // [{lat, lon, label} | null]
  function openSheet() {
    sheet = [null, null, null];
    renderSheet();
    const s = $("#addr-sheet");
    panelSize("full"); $("#panel").scrollTop = 0; $("#panel").classList.add("sheet-open");
    s.hidden = false;
    requestAnimationFrame(() => s.classList.add("open"));
    setTimeout(() => { const f = s.querySelector("input"); f && f.focus({ preventScroll: true }); }, 250);
  }
  function closeSheet() {
    const s = $("#addr-sheet");
    s.classList.remove("open");
    $("#panel").classList.remove("sheet-open"); if ($("#panel").dataset.size === "full") panelSize("half");
    setTimeout(() => (s.hidden = true), 220);
    if (state.view === "start") $("#open-addr").focus({ preventScroll: true });
  }
  function renderSheet() {
    const box = $("#addr-fields");
    box.innerHTML = sheet.map((v, i) => `<div class="field ${v ? "done" : ""}">
        <span class="pin" style="background:${COLORS[i]}">${LETTERS[i]}</span>
        <div class="searchbox"><input type="search" autocomplete="off" data-f="${i}" placeholder="${i === 0 ? "Street or address (required)" : "Street or address (optional)"}" value="${v ? esc(v.label) : ""}" ${A ? "" : "disabled"}>
        <ul class="suggest" role="listbox" hidden></ul></div>
        ${v ? `<button class="x" data-clear="${i}" aria-label="Clear">×</button>` : ""}
      </div>`).join("");
    box.querySelectorAll("input").forEach((inp) => {
      const i = +inp.dataset.f;
      attachSearch(inp, inp.nextElementSibling, (lat, lon, lbl) => {
        sheet[i] = { lat, lon, label: lbl };
        renderSheet();
        const next = $("#addr-fields").querySelector(`input[data-f="${i + 1}"]`);
        next && !sheet[i + 1] && next.focus({ preventScroll: true });
      });
      inp.addEventListener("input", () => { if (sheet[i]) { sheet[i] = null; inp.closest(".field").classList.remove("done"); syncSheetBtn(); } });
    });
    $("#add-field").hidden = sheet.length >= MAX_LOCS;
    $("#sheet-load").hidden = !!A;
    syncSheetBtn();
  }
  function syncSheetBtn() {
    const n = sheet.filter(Boolean).length;
    $("#addr-go").disabled = !n;
    $("#addr-go").textContent = n ? (n === 1 ? "Check this address" : `Compare ${n} addresses`) : "Add at least one address";
  }
  function submitSheet() {
    const chosen = sheet.filter(Boolean);
    if (!chosen.length) return;
    state.locs = chosen.slice(0, MAX_LOCS);
    state.active = 0;
    if (state.picks.length) CATS.forEach((c) => (state.w[c.id] = state.picks.includes(c.id) ? 2 : (c.id === "bar" || c.id === "school" ? 0 : 1)));
    renderPrios();
    closeSheet();
    state.view = "compare";
    render(); camera("compare");
  }

  // ---------- URL state (shareable comparisons) ----------
  function writeHash() {
    const w = CATS.map((c) => state.w[c.id] || 0).join("");
    const l = state.locs.map((x) => `${x.lat.toFixed(5)},${x.lon.toFixed(5)},${encodeURIComponent(x.label)}`).join(";");
    const dd = state.view === "areas" && state.detail ? `&d=${state.detail.k},${state.detail.mode},${state.detail.tenure}` : "";
    history.replaceState(null, "", `#v=${state.view}${state.picks.length ? "&p=" + state.picks.join(",") : ""}${dd}&t=${state.t}&w=${w}${l ? "&l=" + l : ""}`);
    clearTimeout(saveTimer); saveTimer = setTimeout(saveRecent, 900);
  }

  // ---------- "Last viewed": recent views kept in this browser only ----------
  // A refresh starts clean; shared links still open their view. Recent views live in
  // localStorage (per browser, never sent anywhere) and can be restored in one click.
  const RECENT_KEY = "walkfit.recent.v1", MAX_RECENT = 5;
  let saveTimer;
  function loadRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } }
  function storeRecent(list) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {} }
  function summarize() {
    const picks = state.picks.length ? pickLabel(state.picks) : "";
    if (state.view === "compare" && state.locs.length) return { title: state.locs.map((l) => l.label.replace(/ \(.*\)$/, "")).join(" · "), sub: `Compare · ${state.t} min walk` };
    if (state.view === "areas" && state.detail && AR) {
      const hood = AR.hoods[AR.cells[state.detail.k].h];
      return { title: hood, sub: state.detail.mode === "homes" ? `Homes · ${state.detail.tenure === "buy" ? "buy" : "rent"}` : `Top spots · ${picks}` };
    }
    if (state.view === "areas" && state.picks.length) return { title: "Top 10 areas", sub: picks };
    return null;
  }
  function saveRecent() {
    const s = summarize();
    if (!s) return;
    const list = loadRecent().filter((r) => r.title + r.sub !== s.title + s.sub);
    list.unshift({ ...s, hash: location.hash, at: Date.now() });
    storeRecent(list.slice(0, MAX_RECENT));
    renderRecent();
  }
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  function renderRecent() {
    const list = loadRecent(), box = $("#recent");
    box.hidden = !list.length;
    $("#recent-btn").textContent = `Last viewed (${list.length})`;
    $("#recent-list").innerHTML = list.map((r, i) => `<li><button data-recent="${i}"><b>${esc(r.title)}</b><small>${esc(r.sub)} · ${ago(r.at)}</small></button></li>`).join("");
  }
  function restoreRecent(i) {
    const r = loadRecent()[i];
    if (!r) return;
    Object.assign(state, { view: "start", picks: [], t: 10, w: { ...DEFAULT_W }, locs: [], active: 0, focus: null, detail: null });
    history.replaceState(null, "", r.hash);
    readHash(); syncSeg(); renderPrios();
    $("#recent-pop").hidden = true; $("#recent-btn").setAttribute("aria-expanded", "false");
    render();
    if (state.view === "areas" && state.detail) { const c = AR.cells[state.detail.k]; map && centerOn(c.lon, c.lat, 15.2, 900); }
    else camera(state.view);
  }
  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (["start", "areas", "compare"].includes(h.get("v"))) state.view = h.get("v");
    const pk = h.get("p");
    const dd = (h.get("d") || "").split(",");
    if (dd[0] !== "" && Number.isInteger(+dd[0]) && AR && AR.cells[+dd[0]]) state.detail = { k: +dd[0], mode: dd[1] === "homes" ? "homes" : "interests", tenure: dd[2] === "buy" ? "buy" : "rent" };
    if (pk) state.picks = pk.split(",").filter((id) => CATS.some((c) => c.id === id)).slice(0, MAX_PICKS);
    if ([5, 10, 15].includes(+h.get("t"))) state.t = +h.get("t");
    const w = h.get("w");
    if (w && w.length === CATS.length) CATS.forEach((c, i) => (state.w[c.id] = Math.min(2, +w[i] || 0)));
    const l = h.get("l");
    if (l && !h.get("v")) state.view = "compare";
    if (l) state.locs = l.split(";").slice(0, MAX_LOCS).map((s) => { const [a, b, ...n] = s.split(","); return { lat: +a, lon: +b, label: safeDecode(n.join(",")) || "Dropped pin" }; })
      .filter((x) => isFinite(x.lat) && isFinite(x.lon) && Math.abs(x.lat - 37.77) < 0.2 && Math.abs(x.lon + 122.44) < 0.2);   // SF only
    // a link that can't be shown as written falls back to the nearest step that can
    if (state.view === "areas" && !state.picks.length && !state.detail) state.view = "start";
    state.active = Math.min(state.active, Math.max(0, state.locs.length - 1));
  }
  const safeDecode = (t) => { try { return decodeURIComponent(t); } catch { return t; } };

  // ---------- events ----------
  function go(view) {
    if (view === "areas" && !state.picks.length) {
      view = "start";
      const u = $("#understood");
      u.textContent = "Pick at least one activity first ↑";
      u.classList.remove("nudge"); void u.offsetWidth; u.classList.add("nudge");
      $("#chips").classList.remove("nudge"); void $("#chips").offsetWidth; $("#chips").classList.add("nudge");
    }
    const changed = state.view !== view;
    state.view = view; state.focus = null; state.detail = null;
    panelSize("half");
    render();
    if (changed || view !== "start") camera(view);
    if (view === "start" && !state.picks.length) $("#understood").textContent = "Pick at least one activity first ↑";
    $("#panel").scrollTop = 0;
  }
  let hoverK = null;
  function setHover(k) {
    if (!mapReady || hoverK === k) return;
    if (hoverK != null) map.setFeatureState({ source: "cells", id: hoverK }, { hover: false });
    hoverK = k;
    if (k != null) map.setFeatureState({ source: "cells", id: k }, { hover: true });
    document.querySelectorAll(".amk").forEach((el) => el.classList.toggle("hot", k != null && +el.dataset.k === k));
    document.body.classList.toggle("dim-pins", k != null && state.view === "areas" && !state.detail);
    document.querySelectorAll(".area").forEach((el) => el.classList.toggle("hot", k != null && +el.dataset.k === k));
  }
  function copyLink(btn) {
    const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
    const done = () => { btn.textContent = "Link copied ✓"; setTimeout(() => (btn.textContent = label), 1800); };
    const manual = () => prompt("Copy this link:", location.href);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(done, manual); else manual();
  }
  function showHint() {
    try { if (localStorage.getItem("walkfit.hint")) return; localStorage.setItem("walkfit.hint", "1"); } catch { return; }
    const h = document.createElement("div");
    h.id = "hint"; h.setAttribute("role", "status");
    h.innerHTML = "Drag to move · scroll to zoom · <b>3D</b> to tilt · <b>⤢</b> resets the view";
    document.body.appendChild(h);
    const go = () => { h.classList.add("out"); setTimeout(() => h.remove(), 400); };
    h.addEventListener("click", go); setTimeout(go, 7000);
  }
  function bind() {
    // keyboard: Enter / Space activate list rows that act as buttons
    document.addEventListener("keydown", (e) => {
      const el = e.target.closest && e.target.closest('[role="button"][tabindex]');
      if (el && el === e.target && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); el.click(); }   // not when focus is on a link inside the row
    });
    document.addEventListener("click", (e) => { const s = e.target.closest("[data-share]"); if (s) { e.stopPropagation(); copyLink(s); } }, true);
    $("#legend-sel").addEventListener("click", (e) => { if (e.target.closest("[data-clearsel]")) clearSel(); });
    $("#key-list").addEventListener("click", (e) => { const b = e.target.closest("[data-keycat]"); if (b) selectCategory(+b.dataset.keycat); });
    bindSheet();
    if (innerWidth <= 900) { $("#key").classList.add("closed"); $("#key-btn").setAttribute("aria-expanded", "false"); }
    $("#key-btn").addEventListener("click", () => { const k = $("#key"); k.classList.toggle("closed"); $("#key-btn").setAttribute("aria-expanded", String(!k.classList.contains("closed"))); });
    $("#areas").addEventListener("mouseover", (e) => { const li = e.target.closest(".area"); setHover(li ? +li.dataset.k : null); });
    $("#areas").addEventListener("mouseleave", () => setHover(null));
    document.addEventListener("click", (e) => {
      const g = e.target.closest("[data-go]");
      if (g) { e.preventDefault(); go(g.dataset.go); }
    });
    $("#chips").addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) togglePick(b.dataset.pick); });
    $("#go-areas").addEventListener("click", () => go("areas"));
    $("#areas").addEventListener("click", (e) => {
      const o = e.target.closest("[data-open]");
      if (o) { openDetail(+o.dataset.open); return; }
      const a = e.target.closest("[data-area]");
      if (a) openDetail(ranked[+a.dataset.area].k);
    });
    $("#area-detail").addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      const t = (sel) => e.target.closest(sel);
      if (t("[data-back]")) { closeDetail(); return; }
      if (t("[data-mode]")) { state.detail.mode = t("[data-mode]").dataset.mode; render(); return; }
      if (t("[data-tenure]")) { state.detail.tenure = t("[data-tenure]").dataset.tenure; render(); return; }
      if (t("[data-checkcell]")) { checkCell(+t("[data-checkcell]").dataset.checkcell); return; }
      const sp = t("[data-spot]");
      if (sp && detailItems[+sp.dataset.spot] && mapReady) {
        const p = detailItems[+sp.dataset.spot];
        centerOn(p.x, p.y, Math.max(map.getZoom(), 15.8), 600);
        const f = (map.getSource("spots")._data.features || [])[+sp.dataset.spot];
        if (f) selectDot(f, false);
      }
    });
    document.querySelectorAll(".seg button[data-t]").forEach((b) => b.addEventListener("click", () => { state.t = +b.dataset.t; syncSeg(); render(); fit(); }));
    $("#prios").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; state.w[b.dataset.c] = +b.dataset.v; renderPrios(); render(); });
    $("#results").addEventListener("click", (e) => {
      const d = e.target.closest("[data-demo]");
      if (d) { e.preventDefault(); const x = DEMOS[+d.dataset.demo]; addLoc(x.lat, x.lon, nearestAddress(x.lat, x.lon) || x.label); return; }
      const rm = e.target.closest("[data-rm]");
      if (rm) { state.locs.splice(+rm.dataset.rm, 1); state.active = Math.max(0, Math.min(state.active, state.locs.length - 1)); render(); return; }
      const f = e.target.closest("[data-focus]");
      if (f) { state.active = +f.dataset.focus; render(); const l = state.locs[state.active]; map && centerOn(l.lon, l.lat, 15, 700); return; }
      if (e.target.id === "share") copyLink(e.target);
    });
    $("#recent-btn").addEventListener("click", () => { const p = $("#recent-pop"); p.hidden = !p.hidden; $("#recent-btn").setAttribute("aria-expanded", String(!p.hidden)); });
    $("#recent-list").addEventListener("click", (e) => { const b = e.target.closest("[data-recent]"); if (b) restoreRecent(+b.dataset.recent); });
    $("#recent-clear").addEventListener("click", () => { storeRecent([]); renderRecent(); $("#recent-pop").hidden = true; });
    document.addEventListener("click", (e) => { if (!e.target.closest("#recent")) $("#recent-pop").hidden = true; });
    attachSearch($("#q"), $("#suggest"), (lat, lon, lbl) => { addLoc(lat, lon, lbl); $("#q").value = ""; });
    $("#open-addr").addEventListener("click", openSheet);
    $("#close-addr").addEventListener("click", closeSheet);
    $("#add-field").addEventListener("click", () => { if (sheet.length < MAX_LOCS) { sheet.push(null); renderSheet(); $("#addr-fields").querySelector(`input[data-f="${sheet.length - 1}"]`).focus(); } });
    $("#addr-fields").addEventListener("click", (e) => { const c = e.target.closest("[data-clear]"); if (c) { sheet[+c.dataset.clear] = null; renderSheet(); } });
    $("#addr-go").addEventListener("click", submitSheet);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#addr-sheet").hidden) closeSheet(); });
  }
  function syncSeg() { document.querySelectorAll(".seg button[data-t]").forEach((b) => b.setAttribute("aria-checked", +b.dataset.t === state.t)); }

  // ---------- boot ----------
  async function boot() {
    const NOCACHE = { cache: "no-cache" };   // revalidate data (cheap 304s) so a rebuilt file is never stale
    [P, AR] = await Promise.all([fetch("data/places.json", NOCACHE).then((r) => r.json()), fetch("data/areas.json", NOCACHE).then((r) => r.json())]);
    fetch("data/homes.json", NOCACHE).then((r) => r.json()).then((h) => { H = h; if (state.detail && state.detail.mode === "homes") render(); }).catch(() => {});
    CATS = P.cats;
    CATS.forEach((c) => (c.icon = ""));  // typographic UI: no emoji
    $("#rel").textContent = P.release;
    // a refresh starts clean (the view is still in "Last viewed"); an opened link restores its view
    const nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if (nav && nav.type === "reload") history.replaceState(null, "", location.pathname + location.search);
    readHash(); syncSeg(); renderPrios(); bind(); renderRecent(); showHint();
    if (typeof maplibregl !== "undefined") initMap();
    render();
    try {
      A = await fetch("data/addresses.json", NOCACHE).then((r) => r.json());
      buildIndex();
      $("#q").disabled = false;
      if (!$("#addr-sheet").hidden) renderSheet();
      $("#loadmsg").textContent = restText = `${A.nums.length.toLocaleString()} San Francisco addresses`;
      // relabel dropped pins now that addresses are available
      state.locs.forEach((l) => { if (l.label === "Dropped pin") l.label = nearestAddress(l.lat, l.lon) || l.label; });
      render();
    } catch (e) {
      $("#loadmsg").textContent = restText = "Address search failed to load. You can still click the map.";
      $("#sheet-load").textContent = "Address search failed to load. Close this and click the map in step 3 instead.";
    }
  }
  boot().catch((e) => {
    // shown in place of step 1, where the visitor actually is
    document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-start"));
    $("#view-start").innerHTML = `<div class="empty" role="alert"><p><b>Couldn't load the map data.</b> Check your connection and refresh the page.</p><p class="hint">${esc(e.message)}</p></div>`;
    console.error(e);
  });
})();
