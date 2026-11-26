// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../lib.js");

test("norm: street suffixes, apostrophes, spacing", () => {
  assert.equal(L.norm("Turk Street"), "turk st");
  assert.equal(L.norm("  19th   Avenue "), "19th ave");
  assert.equal(L.norm("O'Farrell St."), "ofarrell st");
});

test("parseQuery: house number vs numbered street", () => {
  assert.deepEqual(L.parseQuery("500 Turk"), { num: "500", street: "turk" });
  assert.deepEqual(L.parseQuery("24th St"), { num: null, street: "24th st" });
  assert.deepEqual(L.parseQuery("500 24th st"), { num: "500", street: "24th st" });
  assert.deepEqual(L.parseQuery("turk"), { num: null, street: "turk" });
});

test("percentile: ties count half, bounds", () => {
  const s = [1, 2, 2, 3, 4];
  assert.equal(L.percentile(s, 0), 0);
  assert.equal(L.percentile(s, 2), (1 + 1) / 5);   // 1 below, 2 equal -> 1 + 2/2
  assert.equal(L.percentile(s, 9), 1);
  assert.equal(L.percentile([], 1), 0);
});

test("shortestPaths: goes around a gap instead of through it", () => {
  // 0 -- 1 -- 2 with a long direct edge 0-2 that is more expensive than the detour
  const adj = [[1, 100, 2, 500], [0, 100, 2, 100], [1, 100, 0, 500]];
  const D = L.shortestPaths(3, adj, 0);
  assert.deepEqual([...D], [0, 100, 200]);
});

test("shortestPaths: budget cuts off unreachable nodes", () => {
  const adj = [[1, 300], [0, 300, 2, 300], [1, 300]];
  const D = L.shortestPaths(3, adj, 0, 400);
  assert.equal(D[1], 300);
  assert.equal(D[2], Infinity);
});

test("walkFit: must-haves weigh 3x, skip ignored", () => {
  assert.equal(L.catScore(3), 1);
  assert.equal(L.catScore(20), 0);
  assert.equal(L.walkFit({ grocery: 2, bar: 30 }, { grocery: 2, bar: 1 }), 75);  // (3*1 + 1*0) / 4
  assert.equal(L.walkFit({ grocery: 2 }, { grocery: 0 }), 0);
});
