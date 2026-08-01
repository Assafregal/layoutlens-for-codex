const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("../request-manifest.js");

const session = {
  title: "Test dashboard",
  url: "https://example.com/dashboard",
  capturedAt: "2026-07-20T18:00:00.000Z",
  viewport: { width: 1280, height: 720, devicePixelRatio: 1 }
};

function item(overrides = {}) {
  return {
    id: "item-1",
    selector: ".card",
    xpath: "/html/body/div[1]",
    xpathMatchCount: 1,
    label: "Card",
    role: "component",
    original: { x: 10, y: 20, width: 100, height: 60 },
    x: 10,
    y: 20,
    width: 100,
    height: 60,
    rotation: 0,
    hidden: false,
    isClone: false,
    sourceId: "item-1",
    note: "",
    noteX: null,
    noteY: null,
    ...overrides
  };
}

test("final manifest records movement without inventing a duplicate", () => {
  const manifest = build([item({ x: 42, y: 36 })], session);
  assert.equal(manifest.changes.length, 1);
  assert.equal(manifest.changes[0].id, "item-1");
  assert.equal(manifest.changes[0].selector, ".card");
  assert.equal(manifest.changes[0].xpath, "/html/body/div[1]");
  assert.equal(manifest.changes[0].xpathMatchCount, 1);
  assert.equal(manifest.changes[0].action, "move-resize");
  assert.deepEqual(manifest.changes[0].before, { x: 10, y: 20, width: 100, height: 60 });
  assert.deepEqual(manifest.changes[0].after, { x: 42, y: 36, width: 100, height: 60 });
  assert.equal(manifest.changes[0].selectorHints.preferred.strategy, "css");
});

test("only the explicit duplicate action emits a duplicate", () => {
  const clone = item({
    id: "clone-1",
    x: 26,
    y: 36,
    isClone: true,
    sourceId: "item-1",
    label: "Card copy"
  });
  const manifest = build([item(), clone], session);
  assert.equal(manifest.changes.length, 1);
  assert.equal(manifest.changes[0].action, "duplicate");
  assert.equal(manifest.changes[0].sourceId, "item-1");
  assert.equal(manifest.changes[0].before, null);
});

test("hidden and annotated states remain explicit with a free-form note pointer", () => {
  const hidden = item({ id: "hidden", hidden: true });
  const annotated = item({ id: "note", note: "Keep this visible", noteX: 160, noteY: 80, noteTargetX: 314, noteTargetY: 126 });
  const manifest = build([hidden, annotated], session);
  assert.deepEqual(manifest.changes.map((change) => change.action), ["hide", "annotate"]);
  assert.equal(manifest.changes[0].after, null);
  assert.equal(manifest.changes[1].noteBox.x, 160);
  assert.equal(manifest.changes[1].noteBox.y, 80);
  assert.equal(manifest.changes[1].noteBox.pointsTo, "note");
  assert.equal(manifest.changes[1].noteBox.pointer.x, 314);
  assert.equal(manifest.changes[1].noteBox.pointer.y, 126);
  assert.equal(manifest.changes[1].noteBox.pointer.mode, "freeform");
  assert.equal(manifest.changes[1].noteBox.pointer.targetElement.id, "note");
});

test("untouched components are omitted from the final request", () => {
  assert.deepEqual(build([item()], session).changes, []);
});

test("manifest declares its authority hierarchy and preserves semantic selector hints", () => {
  const selectorHints = {
    preferred: {
      strategy: "role-and-accessible-name",
      role: "button",
      accessibleName: "Full calendar",
      container: { role: "region", accessibleName: "Upcoming lessons" }
    },
    css: { selector: "button.quiet-button", matchCount: 3 },
    fallbacks: [{ selector: ".upcoming-lessons button.quiet-button", matchCount: 1 }]
  };
  const manifest = build([item({
    note: "Open the complete calendar",
    role: "button",
    accessibleName: "Full calendar",
    selector: "button.quiet-button",
    selectorMatchCount: 3,
    fallbackSelectors: selectorHints.fallbacks,
    containerContext: selectorHints.preferred.container,
    selectorHints
  })], session);

  assert.equal(manifest.schemaVersion, 3);
  assert.equal(manifest.authority.primary, "changes.json");
  assert.match(manifest.authority.noteOnlyChanges, /authoritative/);
  assert.equal(manifest.changes[0].selectorMatchCount, 3);
  assert.deepEqual(manifest.changes[0].selectorHints, selectorHints);
});

test("a free-form note pointer identifies the smallest child selected at its endpoint", () => {
  const parent = item({
    id: "card",
    note: "Make this action more prominent",
    noteX: 220,
    noteY: 40,
    noteTargetX: 92,
    noteTargetY: 48,
    noteTargetId: "calendar-button"
  });
  const child = item({
    id: "calendar-button",
    role: "button",
    label: "Full calendar",
    accessibleName: "Full calendar",
    selector: "button.quiet-button",
    selectorMatchCount: 2
  });
  const manifest = build([parent, child], session);
  const target = manifest.changes[0].noteBox.pointer.targetElement;
  assert.equal(target.id, "calendar-button");
  assert.equal(target.role, "button");
  assert.equal(target.accessibleName, "Full calendar");
  assert.equal(target.selectorMatchCount, 2);
  assert.equal(target.xpath, "/html/body/div[1]");
  assert.equal(target.xpathMatchCount, 1);
});

test("multiple notes and arrows are preserved in the manifest", () => {
  const annotated = item({
    id: "annotated-card",
    notes: [
      {
        id: "note-a",
        text: "Use this treatment in both places",
        x: 240,
        y: 100,
        pointers: [
          { id: "pointer-a", x: 80, y: 60, targetId: "annotated-card" },
          { id: "pointer-b", x: 120, y: 160, targetId: "second-target" }
        ]
      },
      {
        id: "note-b",
        text: "Copied note",
        x: 440,
        y: 220,
        pointers: [{ id: "pointer-c", x: 280, y: 180, targetId: "annotated-card" }]
      }
    ]
  });
  const secondTarget = item({ id: "second-target", label: "Second target", role: "button" });
  const manifest = build([annotated, secondTarget], session);
  const change = manifest.changes[0];

  assert.equal(change.notes.length, 2);
  assert.equal(change.notes[0].box.pointers.length, 2);
  assert.equal(change.notes[0].box.pointers[1].targetElement.id, "second-target");
  assert.deepEqual(change.noteBox, change.notes[0].box);
});
