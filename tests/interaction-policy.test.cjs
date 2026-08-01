const test = require("node:test");
const assert = require("node:assert/strict");
const {
  dragThreshold,
  hasCrossedDragThreshold,
  normalizeToolMode,
  pointerIntent
} = require("../interaction-policy.js");

test("mouse and pen movement wait for a manageable five-pixel drag", () => {
  const start = { x: 100, y: 100 };
  assert.equal(dragThreshold("mouse"), 5);
  assert.equal(hasCrossedDragThreshold(start, { x: 103, y: 103 }, "mouse"), false);
  assert.equal(hasCrossedDragThreshold(start, { x: 104, y: 103 }, "mouse"), true);
  assert.equal(hasCrossedDragThreshold(start, { x: 105, y: 100 }, "pen"), true);
});

test("touch requires a larger threshold to absorb finger jitter", () => {
  const start = { x: 20, y: 20 };
  assert.equal(dragThreshold("touch"), 8);
  assert.equal(hasCrossedDragThreshold(start, { x: 27, y: 20 }, "touch"), false);
  assert.equal(hasCrossedDragThreshold(start, { x: 28, y: 20 }, "touch"), true);
});

test("Smart tool selects new objects and moves selected objects", () => {
  assert.equal(pointerIntent("smart", "object", false), "select");
  assert.equal(pointerIntent("smart", "object", true), "move");
  assert.equal(pointerIntent("smart", "background"), "box-select");
  assert.equal(pointerIntent("smart", "resize", true), "resize");
  assert.equal(pointerIntent("smart", "rotate", true), "rotate");
});

test("Select and Move remain distinct manual overrides", () => {
  assert.equal(pointerIntent("select", "object"), "select");
  assert.equal(pointerIntent("select", "object", true), "select");
  assert.equal(pointerIntent("select", "background"), "box-select");
  assert.equal(pointerIntent("move", "object"), "move");
  assert.equal(pointerIntent("move", "background"), "clear");
  assert.equal(pointerIntent("box", "object"), "box-select");
  assert.equal(pointerIntent("select", "resize"), "resize");
  assert.equal(pointerIntent("move", "rotate"), "rotate");
});

test("unknown tools safely fall back to Smart", () => {
  assert.equal(normalizeToolMode("paint"), "smart");
  assert.equal(pointerIntent("paint", "object"), "select");
  assert.equal(pointerIntent("paint", "object", true), "move");
});
