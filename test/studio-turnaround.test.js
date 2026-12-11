"use strict";
const test = require("node:test"), assert = require("node:assert");
const T = require("../lib/studio/turnaround");

test("turnaround: eight views, and a face only on the side that faces us", () => {
  assert.equal(T.VIEWS.length, 8);
  const eyes = (yaw) => (T.figure(yaw).match(/<ellipse[^>]*ry="7"/g) || []).length;
  assert.equal(eyes(0), 2); assert.equal(eyes(180), 0); assert.equal(eyes(90), 1);
});

test("turnaround: the sheet is one valid svg with eight labelled views", () => {
  const s = T.sheet();
  assert.ok(s.startsWith("<svg") && s.endsWith("</svg>"));
  for (const [, label] of T.VIEWS) assert.ok(s.includes(label));
});
