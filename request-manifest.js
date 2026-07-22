(function exposeRequestManifest(root) {
  function roundedRect(rect) {
    return Object.fromEntries(["x", "y", "width", "height"].map((key) => [key, Math.round(rect[key] * 10) / 10]));
  }

  function geometryChanged(item) {
    return item.hidden || Math.abs(item.x - item.original.x) > .5 || Math.abs(item.y - item.original.y) > .5 ||
      Math.abs(item.width - item.original.width) > .5 || Math.abs(item.height - item.original.height) > .5 ||
      Math.abs(item.rotation) > .5;
  }

  function isModified(item) {
    return item.isClone || geometryChanged(item) || Boolean(item.note);
  }

  function build(items, session) {
    const itemsById = new Map(items.map((item) => [item.id, item]));
    const changes = items.filter(isModified).map((item) => {
      const pointerTarget = itemsById.get(item.noteTargetId) || item;
      return ({
      id: item.id,
      selector: item.selector,
      selectorMatchCount: Number.isInteger(item.selectorMatchCount) ? item.selectorMatchCount : null,
      fallbackSelectors: item.fallbackSelectors || [],
      selectorHints: item.selectorHints || {
        preferred: item.accessibleName
          ? { strategy: "role-and-accessible-name", role: item.role, accessibleName: item.accessibleName, container: item.containerContext || null }
          : { strategy: "css", selector: item.selector },
        css: { selector: item.selector, matchCount: Number.isInteger(item.selectorMatchCount) ? item.selectorMatchCount : null },
        fallbacks: item.fallbackSelectors || []
      },
      accessibleName: item.accessibleName || null,
      containerContext: item.containerContext || null,
      label: item.label,
      role: item.role,
      action: item.isClone ? "duplicate" : item.hidden ? "hide" : geometryChanged(item) ? "move-resize" : "annotate",
      before: item.isClone ? null : roundedRect(item.original),
      after: item.hidden ? null : roundedRect(item),
      rotation: Math.round(item.rotation * 10) / 10,
      note: item.note || null,
      noteBox: item.note ? {
        x: Math.round(item.noteX),
        y: Math.round(item.noteY),
        pointer: {
          x: Math.round(Number.isFinite(item.noteTargetX) ? item.noteTargetX : item.x + item.width / 2),
          y: Math.round(Number.isFinite(item.noteTargetY) ? item.noteTargetY : item.y + item.height / 2),
          mode: "freeform",
          targetElement: {
            id: pointerTarget.id,
            label: pointerTarget.label,
            role: pointerTarget.role,
            accessibleName: pointerTarget.accessibleName || null,
            selector: pointerTarget.selector,
            selectorMatchCount: Number.isInteger(pointerTarget.selectorMatchCount) ? pointerTarget.selectorMatchCount : null,
            selectorHints: pointerTarget.selectorHints || null
          }
        },
        pointsTo: item.id
      } : null,
      sourceId: item.isClone ? item.sourceId : undefined
      });
    });

    return {
      schemaVersion: 2,
      source: { title: session.title, url: session.url, capturedAt: session.capturedAt },
      viewport: session.viewport,
      authority: {
        primary: "changes.json",
        precedence: ["changes.json", "annotated.png note instructions", "target.png visual preview", "before.png original reference"],
        noteOnlyChanges: "Written notes in changes.json and their arrows in annotated.png are authoritative even when target.png does not visibly depict the requested result.",
        targetPreview: "target.png previews direct geometric edits and may not show note-only instructions."
      },
      guidance: "Coordinates communicate visual intent. Implement with the app's existing responsive layout system; do not blindly use fixed positioning.",
      changes
    };
  }

  const api = { build, geometryChanged, isModified, roundedRect };
  root.LayoutLensRequestManifest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
