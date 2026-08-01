const test = require("node:test");
const assert = require("node:assert/strict");

require("../selection-geometry.js");
const { fullyEncloses, rectanglesTouch, resizeRect, nextOverlappingId } = globalThis.LayoutLensSelectionGeometry;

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

test("resize geometry preserves the opposite edge and optional aspect ratio", () => {
  const start = { x: 100, y: 50, width: 80, height: 40 };
  assert.deepEqual(resizeRect(start, "w", 20, 0), { x: 120, y: 50, width: 60, height: 40 });
  assert.deepEqual(resizeRect(start, "se", 40, 5, true), { x: 100, y: 50, width: 120, height: 60 });
});

test("overlap cycling advances through every layer and wraps", () => {
  const items = [
    { id: "back", x: 0, y: 0, width: 200, height: 200 },
    { id: "middle", x: 20, y: 20, width: 120, height: 120 },
    { id: "front", x: 40, y: 40, width: 60, height: 60 },
    { id: "hidden", x: 45, y: 45, width: 20, height: 20, hidden: true }
  ];
  const point = { x: 50, y: 50 };
  assert.equal(nextOverlappingId(items, point, "front"), "middle");
  assert.equal(nextOverlappingId(items, point, "middle"), "back");
  assert.equal(nextOverlappingId(items, point, "back"), "front");
});
