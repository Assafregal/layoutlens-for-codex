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
    return item.isClone || geometryChanged(item) || notesForItem(item).length > 0;
  }

  function notesForItem(item) {
    const notes = Array.isArray(item.notes)
      ? item.notes.filter((note) => note.text && note.text.trim())
      : [];
    if (notes.length) return notes;
    if (!item.note) return [];
    return [{
      id: `legacy-${item.id}`,
      text: item.note,
      x: item.noteX,
      y: item.noteY,
      pointers: [{ x: item.noteTargetX, y: item.noteTargetY, targetId: item.noteTargetId }]
    }];
  }

  function pointerManifest(pointer, item, itemsById) {
    const pointerTarget = itemsById.get(pointer.targetId) || item;
    return {
      x: Math.round(Number.isFinite(pointer.x) ? pointer.x : item.x + item.width / 2),
      y: Math.round(Number.isFinite(pointer.y) ? pointer.y : item.y + item.height / 2),
      mode: "freeform",
      targetElement: {
        id: pointerTarget.id,
        label: pointerTarget.label,
        role: pointerTarget.role,
        accessibleName: pointerTarget.accessibleName || null,
        selector: pointerTarget.selector,
        selectorMatchCount: Number.isInteger(pointerTarget.selectorMatchCount) ? pointerTarget.selectorMatchCount : null,
        xpath: pointerTarget.xpath || null,
        xpathMatchCount: Number.isInteger(pointerTarget.xpathMatchCount) ? pointerTarget.xpathMatchCount : null,
        selectorHints: pointerTarget.selectorHints || null
      }
    };
  }

  function noteManifest(note, item, itemsById) {
    const pointers = (Array.isArray(note.pointers) && note.pointers.length ? note.pointers : [{}])
      .map((pointer) => pointerManifest(pointer, item, itemsById));
    return {
      id: note.id,
      text: note.text,
      box: {
        x: Math.round(Number.isFinite(note.x) ? note.x : item.x),
        y: Math.round(Number.isFinite(note.y) ? note.y : item.y),
        pointer: pointers[0],
        pointers,
        pointsTo: item.id
      }
    };
  }

  function build(items, session) {
    const itemsById = new Map(items.map((item) => [item.id, item]));
    const changes = items.filter(isModified).map((item) => {
      const notes = notesForItem(item).map((note) => noteManifest(note, item, itemsById));
      const firstNote = notes[0] || null;
      return ({
      id: item.id,
      selector: item.selector,
      selectorMatchCount: Number.isInteger(item.selectorMatchCount) ? item.selectorMatchCount : null,
      xpath: item.xpath || null,
      xpathMatchCount: Number.isInteger(item.xpathMatchCount) ? item.xpathMatchCount : null,
      fallbackSelectors: item.fallbackSelectors || [],
      selectorHints: item.selectorHints || {
        preferred: item.accessibleName
          ? { strategy: "role-and-accessible-name", role: item.role, accessibleName: item.accessibleName, container: item.containerContext || null }
          : { strategy: "css", selector: item.selector },
        css: { selector: item.selector, matchCount: Number.isInteger(item.selectorMatchCount) ? item.selectorMatchCount : null },
        xpath: { selector: item.xpath || null, matchCount: Number.isInteger(item.xpathMatchCount) ? item.xpathMatchCount : null },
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
      note: firstNote?.text || null,
      noteBox: firstNote?.box || null,
      notes,
      sourceId: item.isClone ? item.sourceId : undefined
      });
    });

    return {
      schemaVersion: 3,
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

  const api = { build, geometryChanged, isModified, roundedRect, notesForItem };
  root.LayoutLensRequestManifest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
