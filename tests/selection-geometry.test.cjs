const test = require("node:test");
const assert = require("node:assert/strict");

require("../selection-geometry.js");
const { fullyEncloses, rectanglesTouch } = globalThis.LayoutLensSelectionGeometry;

const windowBox = { x: 10, y: 10, width: 100, height: 100 };

test("left-to-right selection requires full enclosure", () => {
  assert.equal(fullyEncloses(windowBox, { x: 20, y: 20, width: 30, height: 30 }), true);
  assert.equal(fullyEncloses(windowBox, { x: 90, y: 90, width: 30, height: 30 }), false);
  assert.equal(fullyEncloses(windowBox, { x: 0, y: 20, width: 30, height: 30 }), false);
});

test("right-to-left selection includes every touched item", () => {
  assert.equal(rectanglesTouch(windowBox, { x: 90, y: 90, width: 30, height: 30 }), true);
  assert.equal(rectanglesTouch(windowBox, { x: 110, y: 40, width: 20, height: 20 }), true);
  assert.equal(rectanglesTouch(windowBox, { x: 131, y: 40, width: 20, height: 20 }), false);
});
