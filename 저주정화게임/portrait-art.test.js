import { test } from "node:test";
import assert from "node:assert/strict";
import { doll } from "./public/art.js";

// No user image is used. The game normally passes a cropped canvas export.
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const draw = (d, photo = null, blue = false) =>
  doll(d, blue, "play", 0.04, [1, 2, 1], photo);

test("a portrait is opt-in and cannot be supplied by saved game data", () => {
  const d = { m: 0, n: [{ t: 0, h: 100 }] };
  const ordinary = draw(d);
  assert.match(ordinary, /class="expression"/);
  assert.doesNotMatch(ordinary, /portrait|data:image/);
  assert.equal(draw({ ...d, portrait: png }), ordinary);
  for (const invalid of [
    "https://example.org/face.jpg",
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,YWJjZA==",
    png + '" onload="alert(1)',
    "data:image/jpeg;base64,/9j/" + "x".repeat(524288),
    [png],
  ])
    assert.equal(draw(d, invalid), ordinary);
  assert.match(draw(d, png), /class="portrait-photo"/);
  assert.equal(draw(d), ordinary);
});

test("all three materials frame only the cropped photo, leaving five nails unmoved", () => {
  const borders = new Set();
  for (const m of [0, 1, 2]) {
    const d = { m, n: Array.from({ length: 5 }, () => ({ h: 100, t: 0 })) };
    const wearing = draw(d, png);
    assert.equal(wearing.split(png).length, 2);
    assert.match(wearing, /class="portrait"[^>]+--head-angle/);
    assert.match(wearing, /clip-path="url\(#playred-patch\)"/);
    assert.doesNotMatch(wearing, /class="expression"/);
    borders.add(
      wearing
        .split('class="portrait-frame"')[1]
        .split('class="portrait-reaction"')[0],
    );
    const nails = (svg) =>
      svg.slice(svg.indexOf('transform="translate(0 147) rotate(42)"'));
    assert.equal(nails(wearing), nails(draw(d)));
    assert.equal(nails(wearing).match(/data-head=/g).length, 5);
  }
  assert.equal(borders.size, 3);
});

test("comic accents follow hits, then reverse on extraction and end in a heart", () => {
  const mood = (n, blue = false) =>
    draw({ m: 1, n: [n] }, png, blue).match(/data-mood="([^"]+)"/)[1];
  for (const [h, expected] of [
    [9, "ready"],
    [10, "surprise"],
    [50, "sweat"],
    [100, "pout"],
    [500, "stars"],
    [1000, "spirit"],
  ])
    assert.equal(mood({ h, t: 0 }), expected);
  assert.equal(mood({ t: 2, h: 1000 }), "joy");
  const copy = { t: 0, h: 1000, total: 20 };
  assert.equal(mood({ ...copy, left: 10 }, true), "stars");
  assert.equal(mood({ ...copy, left: 1 }, true), "sweat");
  assert.equal(mood({ ...copy, left: 0 }, true), "joy");
});

test("the next player starts with a calm patch and the same nail depth", () => {
  const d = { m: 2, n: [{ t: 0, h: 500 }] };
  const render = (turn) => doll(d, false, "play", 0.04, [1, 2, 1], png, turn);
  assert.match(render(0), /data-mood="ready"/);
  assert.match(render(10), /data-mood="surprise"/);
  const head = (svg) => svg.match(/data-head="0" transform="([^"]+)"/)[1];
  assert.equal(head(render(0)), head(draw(d)));
});
