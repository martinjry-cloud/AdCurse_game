import { test } from "node:test";
import assert from "node:assert/strict";
import { doll } from "./public/art.js";
import { rules } from "./rules.js";

function sprite(m, nails, blue = false) {
  return doll(
    { m, n: nails },
    blue,
    "play",
    rules.depthRate / rules.difficulty[m],
    rules.power,
  );
}

// Only .details changes when outstanding strikes are acknowledged.
function details(svg) {
  return svg.split('<g class="details">')[1];
}

function marks(svg) {
  return Array.from(
    details(svg).matchAll(
      /class="wear" opacity="([.\d]+)" transform="translate\(([^)]+)\)[^"]*"><g transform="scale\(([^)]+)\)"/g,
    ),
    ([, opacity, position, size]) => ({
      opacity: Number(opacity),
      position,
      size: Number(size),
    }),
  );
}

for (const [m, name] of rules.materials.entries()) {
  test(`${name} wear grows with hits and fades on every pull`, () => {
    const art = (h) => sprite(m, [{ t: 0, h }]);
    assert.deepEqual(marks(art(0)), []);
    let last = 0;
    for (const h of [1, 10, 50, 100, 500]) {
      const [wear] = marks(art(h));
      assert.equal(wear.opacity, 1);
      assert.ok(wear.size > last);
      last = wear.size;
    }
    for (const h of [1, 500, 100000]) {
      const copy = (left) => sprite(m, [{ t: 0, h, left, total: 64 }], true);
      let [previous] = marks(art(h));
      assert.deepEqual(marks(copy(64)), [previous]);
      for (let left = 63; left > 0; left--) {
        const [wear] = marks(copy(left));
        assert.ok(wear.opacity < previous.opacity);
        assert.ok(wear.size <= previous.size);
        previous = wear;
      }
      assert.equal(
        copy(0),
        sprite(m, [{ t: 0, h: 0, left: 0, total: 1 }], true),
      );
      assert.doesNotMatch(copy(0), /class="wear"|data-head=|#120d18/);
    }
  });
}

test("material marks differ and persist on the correct remaining limbs", () => {
  const nails = Array.from({ length: 5 }, () => ({
    t: 0,
    h: 100,
    total: 16,
    left: 16,
  }));
  const all = ["0 147", "-63 132", "63 132", "-20 207", "20 207"];
  for (const [m, marker] of [
    /\#ffd575/,
    /\#ffe49e/,
    /url\(#playblue-heat\)/,
  ].entries()) {
    const art = sprite(m, nails, true);
    assert.match(details(art), marker);
    assert.deepEqual(
      marks(art).map(({ position }) => position),
      all,
    );
    const remaining = nails.map((n, i) => (i % 2 ? { ...n, left: 0 } : n));
    const copy = sprite(m, remaining, true);
    assert.deepEqual(
      marks(copy).map(({ position }) => position),
      [all[0], all[2], all[4]],
    );
    assert.doesNotMatch(copy, /data-head="[13]"/);
  }
});

test("100 and 500 strike expressions give way to the existing late stages", () => {
  const art = (hits, t = 0) => sprite(1, [{ t, h: hits }]);
  const face = (hits) => art(hits).match(/class="expression".+?<\/g>/)?.[0];
  assert.equal(face(99), undefined);
  assert.ok(face(100));
  assert.equal(face(100), face(499));
  assert.notEqual(face(100), face(500));
  assert.ok(face(500));
  assert.match(art(1000), /#120d18/);
  assert.notEqual(face(500), face(2000));
  assert.match(art(3000), /#181014/);
  for (const h of [1, 100, 500, 2000]) assert.match(art(h, 2), /q13 18/);
});

test("fully worn art stays deterministic and has bounded element count", () => {
  for (const m of [0, 1, 2]) {
    const render = (h) =>
      sprite(
        m,
        Array.from({ length: 5 }, () => ({ t: 0, h })),
      );
    const max = render(1e6);
    assert.equal(max, render(1e6));
    assert.doesNotMatch(max, /NaN|Infinity|undefined/);
    assert.equal(max.split("<").length, render(1e4).split("<").length);
  }
});
