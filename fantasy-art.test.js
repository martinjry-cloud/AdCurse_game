import { test } from "node:test";
import assert from "node:assert/strict";
import { ID } from "./markets.js";

// Load exactly as the /id entry page does, scoped to this test process.
globalThis.document = { documentElement: { lang: ID.locale } };
const { doll, landscape } = await import("./public/art.js");
delete globalThis.document;

function figure(tag, hits = 0, left, t = 0, m = 0) {
  const blue = left !== undefined;
  const nail = { h: hits, t, ...(blue && { left, total: 20 }) };
  return doll(
    { m, n: [nail], tags: [tag, 0, 0, 0] },
    blue,
    "play",
    0.045,
    ID.rules.power,
    "data:image/jpeg;base64,/9j/AA==",
  );
}

test("ID art replaces both landscapes and all photo input with distinct topic badges", () => {
  for (const blue of [false, true]) {
    const scene = landscape(blue);
    assert.match(scene, /class="scene bay /);
    assert.match(scene, /class="paper-plane"/);
    assert.doesNotMatch(scene, /altar|votive|pond/);
  }
  const icons = new Set();
  for (const tag of ID.rules.tags[0].keys()) {
    const svg = figure(tag);
    assert.match(svg, new RegExp('data-topic="' + tag + '"'));
    assert.doesNotMatch(svg, /portrait|data:image|undefined|NaN/);
    icons.add(
      svg.split('class="topic"')[1].split("</g>")[0].split('<path d="').at(-1),
    );
  }
  assert.equal(icons.size, ID.rules.tags[0].length);
  assert.equal(figure('"><script>'), figure(0));
});

test("ink and expressions change with depth and disappear as the copy recovers", () => {
  for (const m of [0, 1, 2]) {
    const sprite = (h, left, type) => figure(5, h, left, type, m);
    assert.doesNotMatch(sprite(999), /class="ink"/);
    assert.match(sprite(1000), /class="ink"/);
    assert.doesNotMatch(sprite(1999), /class="ink-mask"/);
    assert.match(sprite(2000), /class="ink-mask"/);
    assert.match(sprite(3000), /#261544/);
    assert.doesNotMatch(sprite(2000, 19), /class="ink-mask"/);
    assert.doesNotMatch(sprite(2000, 9), /class="ink"/);
    const clean = sprite(2000, 0);
    assert.match(clean, /class="purified"/);
    assert.doesNotMatch(clean, /class="ink|class="wear"|data-head=/);
    assert.equal(clean, sprite(0, 0));
    const face = (svg) =>
      svg.split('class="expression"')[1].split('class="violet"')[0];
    assert.notEqual(face(sprite(100)), face(sprite(100, undefined, 2)));
  }
});

test("ID milestones use the same counts and Indonesian dialogue for every material", async (t) => {
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.document = {
    createElement: () => ({ style: {}, animate: () => ({}) }),
  };
  t.after(() => {
    delete globalThis.matchMedia;
    delete globalThis.document;
  });
  const { confirmed, nextReaction } = await import("./public/feedback.js");
  let quote;
  const layer = {
    querySelector: () => null,
    append: (el) => {
      quote = el;
    },
  };
  const button = { parentElement: { querySelector: () => layer } };
  let previous = 0;
  for (const h of [
    10, 30, 50, 100, 300, 500, 777, 1000, 1250, 1500, 1750, 2000, 2100,
  ]) {
    assert.equal(nextReaction(previous), h);
    previous = h;
    for (const m of [0, 1, 2]) {
      quote = null;
      confirmed(button, { m, n: [{ t: 0, h }] }, false, 1, false, 0);
      assert.match(quote.textContent, /[a-z]+/);
      assert.doesNotMatch(quote.textContent, /[가-힣]/);
    }
  }
});
