const SESSION_KEY = "layoutlensCurrentSession";
const HANDLE_NAMES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const NOTE_WIDTH = 210;
const NOTE_HEIGHT = 92;
const state = {
  session: null,
  image: null,
  items: new Map(),
  selection: new Set(),
  primaryId: null,
  scale: 1,
  interaction: null,
  history: [],
  historyIndex: -1,
  objectEls: new Map(),
  backgroundCache: new Map(),
  pixelContext: null,
  lastCycle: null,
  toolMode: "smart",
  previousToolMode: "smart",
  controlPressed: false,
  activeNoteId: null,
  noteClipboard: null,
  pastePoint: null,
  search: ""
};

const ui = Object.fromEntries([
  "component-count", "layer-search", "layers", "canvas-area",
  "slide-shell", "slide", "base-canvas", "masks", "objects", "zoom", "zoom-label",
  "fit-slide", "no-selection", "format-form", "field-label", "field-x", "field-y",
  "field-width", "field-height", "field-rotation", "field-note", "field-selector",
  "hide-selected", "toast", "empty-state", "export-dialog", "export-message",
  "export-prompt", "close-dialog", "done-dialog", "copy-again", "export-codex", "export-codex-label",
  "annotation-arrows", "annotation-lines", "annotations", "selection-toolbar",
  "workspace-dialog", "close-workspace-dialog", "cancel-workspace", "choose-workspace", "workspace-zip",
  "guide-toggle", "quick-guide", "mode-hud", "mode-help", "mode-status"
].map((id) => [id, document.getElementById(id)]));

init().catch((error) => {
  console.error(error);
  ui["empty-state"].hidden = false;
  showToast(error.message || "Could not open the capture.");
});

async function init() {
  const demoMode = new URLSearchParams(location.search).has("demo");
  const stored = demoMode ? { [SESSION_KEY]: makeDemoSession() } : await chrome.storage.local.get(SESSION_KEY);
  const session = stored[SESSION_KEY];
  if (!session?.screenshot) {
    ui["empty-state"].hidden = false;
    return;
  }
  if (session.error) throw new Error(session.error);
  state.session = session;
  state.image = await loadImage(session.screenshot);
  const pixelCanvas = document.createElement("canvas");
  pixelCanvas.width = state.image.naturalWidth;
  pixelCanvas.height = state.image.naturalHeight;
  state.pixelContext = pixelCanvas.getContext("2d", { willReadFrequently: true });
  state.pixelContext.drawImage(state.image, 0, 0);

  for (const element of session.elements || []) {
    const rect = element.rect;
    state.items.set(element.id, {
      ...element,
      original: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      rotation: 0,
      hidden: false,
      note: "",
      noteOpen: false,
      noteX: null,
      noteY: null,
      noteTargetX: null,
      noteTargetY: null,
      noteTargetId: null,
      notes: [],
      isClone: false,
      sourceId: element.id
    });
  }

  configureSlide();
  bindEvents();
  commitHistory(true);
  render();
  requestAnimationFrame(fitSlide);
}

function configureSlide() {
  const { width, height } = state.session.viewport;
  ui.slide.style.setProperty("--capture-image", `url("${state.session.screenshot}")`);
  ui.slide.style.width = `${width}px`;
  ui.slide.style.height = `${height}px`;
  ui["slide-shell"].style.width = `${width}px`;
  ui["slide-shell"].style.height = `${height}px`;
}

function bindEvents() {
  document.querySelector(".ribbon").addEventListener("click", (event) => {
    const button = event.target.closest("[data-command]");
    if (button) runCommand(button.dataset.command);
  });
  ui["layer-search"].addEventListener("input", () => {
    state.search = ui["layer-search"].value.trim().toLowerCase();
    renderLayers();
  });
  ui.zoom.addEventListener("input", () => setScale(Number(ui.zoom.value) / 100));
  ui["fit-slide"].addEventListener("click", fitSlide);
  window.addEventListener("resize", () => state.scale < 1 && fitSlide());
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", cancelInteraction);
  document.addEventListener("pointerleave", hideEdgeOverlays);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("copy", onCopyNote);
  document.addEventListener("paste", onPasteNote);
  ui.slide.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("#selection-toolbar, .annotation-card, .annotation-pointer-handle")) return;
    state.pastePoint = slidePoint(event);
    state.activeNoteId = null;
  }, true);
  ui["mode-hud"].addEventListener("click", (event) => {
    const button = event.target.closest("[data-tool-mode]");
    if (button) setToolMode(button.dataset.toolMode);
  });
  for (const handle of document.querySelectorAll(".edge-handle")) {
    const showPanel = () => showEdgeOverlay(handle.dataset.edge);
    handle.addEventListener("focus", showPanel);
    handle.addEventListener("click", showPanel);
  }
  document.addEventListener("keyup", (event) => {
    if (event.key === "Control") state.controlPressed = false;
    if (event.key.toLowerCase() === "s" && state.toolMode === "box") setToolMode(state.previousToolMode, false);
    if (event.key.toLowerCase() === "b") {
      document.body.classList.remove("show-before");
      renderMasks();
    }
  });
  window.addEventListener("blur", () => {
    state.controlPressed = false;
    cancelInteraction();
    if (state.toolMode === "box") setToolMode(state.previousToolMode, false);
    document.body.classList.remove("show-before");
    if (state.session) renderMasks();
  });
  ui.slide.addEventListener("pointerdown", (event) => {
    if (state.toolMode !== "box" || event.button !== 0 || event.target.closest("#selection-toolbar, .annotation-card, .annotation-pointer-handle")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    startMarquee(event);
  }, true);
  ui.slide.addEventListener("pointerdown", (event) => {
    if (event.target === ui.slide || event.target === ui["base-canvas"] || event.target === ui.objects) {
      const intent = LayoutLensInteractionPolicy.pointerIntent(state.toolMode, "background");
      if (intent === "box-select") startMarquee(event);
      else if (intent === "clear") clearSelection();
    }
  });
  ui.layers.addEventListener("click", (event) => {
    const row = event.target.closest(".layer");
    if (!row) return;
    selectItem(row.dataset.id, isAdditiveSelection(event));
    state.objectEls.get(row.dataset.id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  ui["selection-toolbar"].addEventListener("pointerdown", (event) => event.stopPropagation());
  ui["selection-toolbar"].addEventListener("click", (event) => {
    const button = event.target.closest("[data-selection-command]");
    if (!button) return;
    const command = button.dataset.selectionCommand;
    if (command === "note") addNoteToSelection();
    else if (command === "parent") selectParent();
    else runCommand(command);
  });
  bindFormatFields();
  ui["hide-selected"].addEventListener("click", () => runCommand("hide"));
  ui["export-codex"].addEventListener("click", openWorkspaceDialog);
  ui["guide-toggle"].addEventListener("click", (event) => {
    event.stopPropagation();
    toggleQuickGuide();
  });
  ui["quick-guide"].addEventListener("pointerdown", (event) => event.stopPropagation());
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".codex-actions")) closeQuickGuide();
  });
  ui["close-workspace-dialog"].addEventListener("click", closeWorkspaceDialog);
  ui["cancel-workspace"].addEventListener("click", closeWorkspaceDialog);
  ui["choose-workspace"].addEventListener("click", () => {
    closeWorkspaceDialog();
    exportToCodex("folder");
  });
  ui["workspace-zip"].addEventListener("click", () => {
    closeWorkspaceDialog();
    exportToCodex("zip");
  });
  ui["close-dialog"].addEventListener("click", closeDialog);
  ui["done-dialog"].addEventListener("click", closeDialog);
  ui["copy-again"].addEventListener("click", async () => {
    await navigator.clipboard.writeText(ui["export-prompt"].value);
    showToast("Prompt copied");
  });
  setToolMode("smart", false);
}

function bindFormatFields() {
  const numeric = {
    "field-x": "x",
    "field-y": "y",
    "field-width": "width",
    "field-height": "height",
    "field-rotation": "rotation"
  };
  for (const [id, property] of Object.entries(numeric)) {
    ui[id].addEventListener("change", () => {
      const item = primaryItem();
      if (!item) return;
      const value = Number(ui[id].value);
      if (!Number.isFinite(value)) return;
      if (property === "x") setItemPosition(item, value, item.y);
      else if (property === "y") setItemPosition(item, item.x, value);
      else item[property] = property === "width" || property === "height" ? Math.max(8, value) : value;
      commitHistory();
      render();
    });
  }
  ui["field-note"].addEventListener("change", () => {
    const item = primaryItem();
    if (!item) return;
    const value = ui["field-note"].value.trim();
    let note = primaryNoteForItem(item);
    if (!note && value) note = createNote(item);
    if (note) {
      note.text = value;
      note.open = Boolean(value);
      if (!value) removeNote(item, note.id);
      else state.activeNoteId = note.id;
    }
    commitHistory();
    render();
  });
}

function render() {
  renderObjects();
  renderMasks();
  renderAnnotations();
  renderSelectionToolbar();
  renderLayers();
  renderFormatPanel();
  renderCommandStates();
  ui["component-count"].textContent = `${state.items.size} found`;
}

function renderCommandStates() {
  const selectedCount = state.selection.size;
  for (const button of document.querySelectorAll("[data-command]")) {
    const command = button.dataset.command;
    if (command === "undo") button.disabled = state.historyIndex <= 0;
    else if (command === "redo") button.disabled = state.historyIndex >= state.history.length - 1;
    else if (command.startsWith("distribute-")) button.disabled = selectedCount < 3;
    else if (command.startsWith("align-")) button.disabled = selectedCount < 2;
    else button.disabled = selectedCount === 0;
  }
}

function renderObjects() {
  for (const [id, element] of state.objectEls) {
    if (!state.items.has(id)) {
      element.remove();
      state.objectEls.delete(id);
    }
  }
  for (const item of state.items.values()) {
    let element = state.objectEls.get(item.id);
    if (!element) {
      element = createObjectElement(item);
      state.objectEls.set(item.id, element);
      ui.objects.append(element);
    }
    element.style.left = `${item.x}px`;
    element.style.top = `${item.y}px`;
    element.style.width = `${item.width}px`;
    element.style.height = `${item.height}px`;
    element.style.transform = `rotate(${item.rotation}deg)`;
    const source = sourceItem(item);
    const scaleX = item.width / source.original.width;
    const scaleY = item.height / source.original.height;
    element.style.backgroundImage = needsOriginMask(item) || item.isClone ? "var(--capture-image)" : "none";
    element.style.backgroundSize = `${state.session.viewport.width * scaleX}px ${state.session.viewport.height * scaleY}px`;
    element.style.backgroundPosition = `${-source.original.x * scaleX}px ${-source.original.y * scaleY}px`;
    element.style.backgroundRepeat = "no-repeat";
    element.classList.toggle("hidden", item.hidden);
    element.classList.toggle("clone", item.isClone);
    element.classList.toggle("selected", state.primaryId === item.id);
    element.classList.toggle("secondary-selected", state.selection.has(item.id) && state.primaryId !== item.id);
    element.classList.toggle("moving", state.interaction?.type === "move" && state.interaction.active && state.selection.has(item.id));
    element.querySelectorAll(".resize-handle,.rotation-stem,.rotate-handle").forEach((handle) => handle.remove());
    if (state.selection.has(item.id) && !item.hidden && state.interaction?.type !== "marquee") {
      addHandles(element, state.primaryId === item.id);
    }
  }
}

function createObjectElement(item) {
  const element = document.createElement("div");
  element.className = "object";
  element.dataset.id = item.id;
  element.title = item.label;
  element.addEventListener("pointerdown", onObjectPointerDown);
  element.addEventListener("dblclick", onObjectDoubleClick);
  return element;
}

function addHandles(element, includeRotation = false) {
  for (const name of HANDLE_NAMES) {
    const handle = document.createElement("span");
    handle.className = "resize-handle";
    handle.dataset.handle = name;
    element.append(handle);
  }
  if (!includeRotation) return;
  const stem = document.createElement("span");
  stem.className = "rotation-stem";
  const rotate = document.createElement("span");
  rotate.className = "rotate-handle";
  rotate.dataset.rotate = "true";
  element.append(stem, rotate);
}

function renderMasks() {
  ui.masks.replaceChildren();
  renderBaseCanvas(false);
}

function renderBaseCanvas(originalOnly = false) {
  const canvas = ui["base-canvas"];
  const viewport = state.session.viewport;
  const density = Math.min(2, Math.max(1, state.session.viewport.devicePixelRatio || 1));
  const width = Math.round(viewport.width * density);
  const height = Math.round(viewport.height * density);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, width, height);
  context.drawImage(state.image, 0, 0, width, height);
  if (originalOnly) return;
  for (const item of state.items.values()) {
    if (item.isClone || !needsOriginMask(item)) continue;
    const padding = density * 2;
    const patch = createRemovalPatch(item.original);
    context.drawImage(
      patch,
      item.original.x * density - padding,
      item.original.y * density - padding,
      item.original.width * density + padding * 2,
      item.original.height * density + padding * 2
    );
  }
}

function renderAnnotations() {
  ui.annotations.replaceChildren();
  ui["annotation-lines"].replaceChildren();
  for (const item of state.items.values()) {
    if (item.hidden) continue;
    for (const note of notesForItem(item)) {
      if (!note.open && !note.text) continue;
      ensureNotePosition(item, note);
      ensureNotePointers(item, note);

      const noteRect = { x: note.x, y: note.y, width: NOTE_WIDTH, height: NOTE_HEIGHT };
      for (const notePointer of note.pointers) {
        const target = { x: notePointer.x, y: notePointer.y };
        const start = pointOnRectToward(noteRect, target);
        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute("x1", start.x);
        line.setAttribute("y1", start.y);
        line.setAttribute("x2", target.x);
        line.setAttribute("y2", target.y);
        ui["annotation-lines"].append(line);

        const pointer = document.createElement("button");
        pointer.type = "button";
        pointer.className = "annotation-pointer-handle";
        pointer.dataset.noteId = note.id;
        pointer.dataset.pointerId = notePointer.id;
        pointer.style.left = `${target.x}px`;
        pointer.style.top = `${target.y}px`;
        const targetItem = state.items.get(notePointer.targetId);
        pointer.title = targetItem
          ? `Drag arrow · Ctrl-drag to add another · targeting ${targetItem.label}`
          : "Drag arrow · Ctrl-drag to add another arrow";
        pointer.setAttribute("aria-label", `Move arrow for note on ${item.label}; Control-drag to add another arrow`);
        pointer.addEventListener("pointerdown", (event) => startNoteTargetMove(event, item, note, notePointer));
        ui.annotations.append(pointer);
      }

      const card = document.createElement("div");
      card.className = `annotation-card${state.activeNoteId === note.id ? " active" : ""}`;
      card.dataset.id = item.id;
      card.dataset.noteId = note.id;
      card.style.left = `${note.x}px`;
      card.style.top = `${note.y}px`;
      const header = document.createElement("div");
      header.className = "annotation-header";
      header.tabIndex = 0;
      header.innerHTML = `<span>NOTE</span><button class="annotation-remove" type="button" title="Remove note">×</button>`;
      const textarea = document.createElement("textarea");
      textarea.placeholder = "Describe what Codex should change…";
      textarea.value = note.text || "";
      textarea.addEventListener("pointerdown", (event) => {
        state.activeNoteId = note.id;
        event.stopPropagation();
      });
      textarea.addEventListener("input", () => { note.text = textarea.value; });
      textarea.addEventListener("change", () => { note.text = textarea.value.trim(); commitHistory(); renderLayers(); });
      header.addEventListener("pointerdown", (event) => startNoteMove(event, item, note));
      header.querySelector(".annotation-remove").addEventListener("pointerdown", (event) => event.stopPropagation());
      header.querySelector(".annotation-remove").addEventListener("click", () => {
        removeNote(item, note.id);
        commitHistory();
        render();
      });
      card.append(header, textarea);
      ui.annotations.append(card);
    }
  }
}

function renderSelectionToolbar() {
  const toolbar = ui["selection-toolbar"];
  const item = primaryItem();
  if (!item || item.hidden || state.interaction?.type === "marquee") {
    toolbar.hidden = true;
    return;
  }
  toolbar.hidden = false;
  if (state.selection.size > 1) toolbar.dataset.count = `${state.selection.size} selected`;
  else delete toolbar.dataset.count;
  const gap = 10;
  const width = toolbar.offsetWidth || 286;
  const height = toolbar.offsetHeight || 40;
  const x = Math.max(6, Math.min(state.session.viewport.width - width - 6, item.x));
  const below = item.y + item.height + gap;
  const y = item.y >= height + gap + 6
    ? item.y - height - gap
    : Math.min(state.session.viewport.height - height - 6, below);
  toolbar.style.left = `${x}px`;
  toolbar.style.top = `${y}px`;
  const noteButton = toolbar.querySelector('[data-selection-command="note"]');
  noteButton.textContent = notesForItem(item).length ? "Edit note" : "Add note";
}

function addNoteToSelection() {
  const item = primaryItem();
  if (!item) return;
  let note = primaryNoteForItem(item);
  if (!note) note = createNote(item);
  note.open = true;
  state.activeNoteId = note.id;
  commitHistory();
  render();
  requestAnimationFrame(() => {
    const textarea = ui.annotations.querySelector(`.annotation-card[data-note-id="${CSS.escape(note.id)}"] textarea`);
    textarea?.focus();
  });
}

function createNote(item, values = {}) {
  const preferredRight = item.x + item.width + 26;
  const x = preferredRight + NOTE_WIDTH <= state.session.viewport.width
    ? preferredRight
    : Math.max(8, item.x - NOTE_WIDTH - 26);
  const y = Math.max(8, Math.min(state.session.viewport.height - NOTE_HEIGHT - 8, item.y));
  const note = {
    id: values.id || `note-${crypto.randomUUID()}`,
    text: values.text || "",
    open: values.open ?? true,
    x: Number.isFinite(values.x) ? values.x : x,
    y: Number.isFinite(values.y) ? values.y : y,
    pointers: Array.isArray(values.pointers) ? values.pointers : []
  };
  item.notes ||= [];
  item.notes.push(note);
  ensureNotePointers(item, note);
  return note;
}

function ensureNotePosition(item, note) {
  if (Number.isFinite(note.x) && Number.isFinite(note.y)) return;
  const preferredRight = item.x + item.width + 26;
  note.x = preferredRight + NOTE_WIDTH <= state.session.viewport.width
    ? preferredRight
    : Math.max(8, item.x - NOTE_WIDTH - 26);
  note.y = Math.max(8, Math.min(state.session.viewport.height - NOTE_HEIGHT - 8, item.y));
}

function ensureNotePointers(item, note) {
  note.pointers ||= [];
  if (note.pointers.length) return;
  note.pointers.push({
    id: `pointer-${crypto.randomUUID()}`,
    x: item.x + item.width / 2,
    y: item.y + item.height / 2,
    targetId: item.id
  });
}

function startNoteMove(event, item, note) {
  if (event.target.closest("button")) return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.focus();
  selectItem(item.id, false);
  state.activeNoteId = note.id;
  state.interaction = {
    type: "note-move",
    id: item.id,
    noteId: note.id,
    start: slidePoint(event),
    initial: { x: note.x, y: note.y },
    changed: false
  };
  renderAnnotations();
}

function startNoteTargetMove(event, item, note, pointer) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  state.activeNoteId = note.id;
  const createPointer = event.ctrlKey || event.metaKey;
  const movingPointer = createPointer
    ? { ...pointer, id: `pointer-${crypto.randomUUID()}` }
    : pointer;
  if (createPointer) note.pointers.push(movingPointer);
  state.interaction = {
    type: "note-target-move",
    id: item.id,
    noteId: note.id,
    pointerId: movingPointer.id,
    created: createPointer,
    initial: { x: movingPointer.x, y: movingPointer.y, targetId: movingPointer.targetId },
    changed: createPointer
  };
  renderAnnotations();
}

function pointOnRectToward(rect, target) {
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  if (!dx && !dy) return center;
  const scale = 1 / Math.max(Math.abs(dx) / (rect.width / 2), Math.abs(dy) / (rect.height / 2));
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

function renderLayers() {
  const fragment = document.createDocumentFragment();
  const items = [...state.items.values()].filter((item) => {
    if (!state.search) return true;
    return `${item.label} ${item.tag} ${item.selector}`.toLowerCase().includes(state.search);
  });
  for (const item of items) {
    const button = document.createElement("button");
    button.className = `layer${state.selection.has(item.id) ? " selected" : ""}${item.hidden ? " layer-hidden" : ""}`;
    button.dataset.id = item.id;
    const noteCount = notesForItem(item).filter((note) => note.text).length;
    button.innerHTML = `<span class="layer-icon">${escapeHtml(item.tag.slice(0, 3))}</span><span class="layer-text"><strong>${escapeHtml(item.label)}</strong><span>${escapeHtml(item.role || item.tag)}${noteCount ? ` · ${noteCount} ${noteCount === 1 ? "note" : "notes"}` : ""}</span></span><span>${item.hidden ? "◉" : ""}</span>`;
    fragment.append(button);
  }
  ui.layers.replaceChildren(fragment);
}

function renderFormatPanel() {
  const item = primaryItem();
  ui["no-selection"].hidden = Boolean(item);
  ui["format-form"].hidden = !item;
  if (!item) return;
  ui["field-label"].value = item.label;
  ui["field-x"].value = Math.round(item.x);
  ui["field-y"].value = Math.round(item.y);
  ui["field-width"].value = Math.round(item.width);
  ui["field-height"].value = Math.round(item.height);
  ui["field-rotation"].value = Math.round(item.rotation);
  ui["field-note"].value = primaryNoteForItem(item)?.text || "";
  ui["field-selector"].value = item.selector;
  ui["hide-selected"].textContent = item.hidden ? "Show component" : "Hide component";
}

function onObjectPointerDown(event) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const id = event.currentTarget.dataset.id;
  const additive = isAdditiveSelection(event);
  const point = slidePoint(event);
  const item = state.items.get(id);
  const targetKind = event.target.dataset.handle ? "resize" : event.target.dataset.rotate ? "rotate" : "object";
  const policyIntent = LayoutLensInteractionPolicy.pointerIntent(state.toolMode, targetKind, state.selection.has(id));
  const intent = event.altKey && state.toolMode !== "move" && targetKind === "object" ? "select" : policyIntent;

  if (intent === "select") {
    state.interaction = {
      type: "pending-select",
      fallbackId: id,
      point,
      startClient: { x: event.clientX, y: event.clientY },
      pointerType: event.pointerType,
      additive,
      cycle: event.altKey,
      dragged: false,
      changed: false
    };
    return;
  }

  if (!state.selection.has(id)) selectItem(id, additive);
  else if (additive && intent === "move") {
    selectItem(id, true);
    return;
  } else {
    state.primaryId = id;
    render();
  }

  if (intent === "resize") {
    state.interaction = {
      type: "resize",
      id,
      handle: event.target.dataset.handle,
      start: point,
      sourceInitial: geometry(item),
      initial: [...state.selection]
        .map((selectedId) => [selectedId, geometry(state.items.get(selectedId))])
        .filter(([selectedId]) => !state.items.get(selectedId).hidden),
      changed: false
    };
  } else if (intent === "rotate") {
    const center = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
    state.interaction = {
      type: "rotate",
      id,
      center,
      startAngle: angle(center, point),
      initialRotation: item.rotation,
      changed: false
    };
  } else if (intent === "move") {
    state.interaction = {
      type: "move",
      id,
      start: point,
      startClient: { x: event.clientX, y: event.clientY },
      pointerType: event.pointerType,
      initial: [...state.selection].map((selectedId) => [selectedId, geometry(state.items.get(selectedId))]),
      bounds: selectionBounds([...state.selection].map((selectedId) => geometry(state.items.get(selectedId)))),
      active: false,
      changed: false
    };
  }
}

function onObjectDoubleClick(event) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const point = slidePoint(event);
  const currentId = state.primaryId || event.currentTarget.dataset.id;
  const id = LayoutLensSelectionGeometry.nextOverlappingId([...state.items.values()], point, currentId);
  if (!id) return;
  state.lastCycle = null;
  selectItem(id, false);
  const item = state.items.get(id);
  showToast(`Selected ${item.label} · double-click to cycle layers`);
}

function onPointerMove(event) {
  updateEdgeOverlays(event);
  const action = state.interaction;
  if (!action) return;
  event.preventDefault();
  const point = slidePoint(event);
  if (action.type === "marquee") {
    if (!action.active) {
      action.active = LayoutLensInteractionPolicy.hasCrossedDragThreshold(
        action.startClient,
        { x: event.clientX, y: event.clientY },
        action.pointerType
      );
      if (!action.active) return;
    }
    updateMarquee(action, point);
  } else if (action.type === "pending-select") {
    action.dragged = action.dragged || LayoutLensInteractionPolicy.hasCrossedDragThreshold(
      action.startClient,
      { x: event.clientX, y: event.clientY },
      action.pointerType
    );
  } else if (action.type === "note-move") {
    const note = findNote(action.noteId)?.note;
    if (!note) return;
    const dx = point.x - action.start.x;
    const dy = point.y - action.start.y;
    note.x = Math.max(0, Math.min(state.session.viewport.width - NOTE_WIDTH, action.initial.x + dx));
    note.y = Math.max(0, Math.min(state.session.viewport.height - NOTE_HEIGHT, action.initial.y + dy));
    action.changed = Math.abs(dx) > .2 || Math.abs(dy) > .2;
  } else if (action.type === "note-target-move") {
    const note = findNote(action.noteId)?.note;
    const notePointer = note?.pointers.find((candidate) => candidate.id === action.pointerId);
    if (!notePointer) return;
    notePointer.x = Math.max(0, Math.min(state.session.viewport.width, point.x));
    notePointer.y = Math.max(0, Math.min(state.session.viewport.height, point.y));
    notePointer.targetId = smallestItemAtPoint(point)?.id || null;
    action.changed = action.created || Math.abs(notePointer.x - action.initial.x) > .2 || Math.abs(notePointer.y - action.initial.y) > .2;
  } else if (action.type === "move") {
    if (!action.active) {
      action.active = LayoutLensInteractionPolicy.hasCrossedDragThreshold(
        action.startClient,
        { x: event.clientX, y: event.clientY },
        action.pointerType
      );
      if (!action.active) return;
      document.body.classList.add("dragging");
    }
    let dx = point.x - action.start.x;
    let dy = point.y - action.start.y;
    const snapped = smartSnap({ ...action.bounds, x: action.bounds.x + dx, y: action.bounds.y + dy });
    dx = snapped.x - action.bounds.x;
    dy = snapped.y - action.bounds.y;
    for (const [id, start] of action.initial) {
      const item = state.items.get(id);
      item.x = start.x + dx;
      item.y = start.y + dy;
      restorePointerPositions(item, start.notePointers, dx, dy);
    }
    action.changed = Math.abs(dx) > .2 || Math.abs(dy) > .2;
  } else if (action.type === "resize") {
    resizeSelection(action, point, event.shiftKey);
    action.changed = true;
  } else if (action.type === "rotate") {
    const item = state.items.get(action.id);
    let rotation = action.initialRotation + angle(action.center, point) - action.startAngle;
    if (event.shiftKey) rotation = Math.round(rotation / 15) * 15;
    item.rotation = normalizeAngle(rotation);
    action.changed = true;
  }
  renderObjects();
  renderMasks();
  renderAnnotations();
  renderSelectionToolbar();
  renderFormatPanel();
}

function onPointerUp() {
  if (!state.interaction) return;
  if (state.interaction.type === "pending-select") {
    const action = state.interaction;
    let id = action.fallbackId;
    if (!action.dragged && action.cycle && !action.additive && state.selection.size <= 1) id = cycleItemAtPoint(action.point, id);
    else state.lastCycle = null;
    state.interaction = null;
    selectItem(id, action.additive);
    return;
  }
  if (state.interaction.type === "marquee") {
    const action = state.interaction;
    action.marquee.remove();
    if (!action.active) {
      state.selection = action.clearOnClick ? new Set() : new Set(action.originalSelection);
      state.primaryId = [...state.selection].at(-1) || null;
    }
    state.interaction = null;
    render();
    return;
  }
  removeGuides();
  document.body.classList.remove("dragging");
  if (state.interaction.type === "move" && state.interaction.changed) state.lastCycle = null;
  if (state.interaction.changed) commitHistory();
  state.interaction = null;
  render();
}

function cancelInteraction() {
  const action = state.interaction;
  if (!action) return;
  action.marquee?.remove();
  if (action.type === "marquee") {
    state.selection = new Set(action.originalSelection);
    state.primaryId = [...state.selection].at(-1) || null;
  } else if (action.type === "move" && action.active) {
    for (const [id, start] of action.initial) Object.assign(state.items.get(id), start);
  } else if (action.type === "resize") {
    for (const [id, start] of action.initial) {
      Object.assign(state.items.get(id), { x: start.x, y: start.y, width: start.width, height: start.height });
    }
  } else if (action.type === "rotate") {
    state.items.get(action.id).rotation = action.initialRotation;
  } else if (action.type === "note-move") {
    const note = findNote(action.noteId)?.note;
    if (note) Object.assign(note, { x: action.initial.x, y: action.initial.y });
  } else if (action.type === "note-target-move") {
    const note = findNote(action.noteId)?.note;
    if (action.created && note) {
      const pointerIndex = note.pointers.findIndex((pointer) => pointer.id === action.pointerId);
      if (pointerIndex >= 0) note.pointers.splice(pointerIndex, 1);
    }
    else {
      const notePointer = note?.pointers.find((pointer) => pointer.id === action.pointerId);
      if (notePointer) Object.assign(notePointer, { x: action.initial.x, y: action.initial.y, targetId: action.initial.targetId });
    }
  }
  state.interaction = null;
  document.body.classList.remove("dragging");
  removeGuides();
  if (state.session) render();
}

function resizeSelection(action, point, keepRatio) {
  const dx = point.x - action.start.x;
  const dy = point.y - action.start.y;
  const sourceAfter = LayoutLensSelectionGeometry.resizeRect(action.sourceInitial, action.handle, dx, dy, keepRatio);
  const scaleX = sourceAfter.width / action.sourceInitial.width;
  const scaleY = sourceAfter.height / action.sourceInitial.height;
  for (const [id, start] of action.initial) {
    const width = Math.max(8, start.width * scaleX);
    const height = Math.max(8, start.height * scaleY);
    const x = action.handle.includes("w") ? start.x + start.width - width : start.x;
    const y = action.handle.includes("n") ? start.y + start.height - height : start.y;
    Object.assign(state.items.get(id), { x, y, width, height });
  }
}

function smartSnap(rect) {
  removeGuides();
  const threshold = 6 / state.scale;
  const slide = state.session.viewport;
  const movingItems = selectedItems();
  const stationary = [...state.items.values()].filter((item) => !item.hidden && !state.selection.has(item.id) &&
    !movingItems.some((moving) => containsRect(moving, item) || containsRect(item, moving)));
  const targetsX = [0, slide.width / 2, slide.width];
  const targetsY = [0, slide.height / 2, slide.height];
  for (const item of stationary) {
    targetsX.push(item.x, item.x + item.width / 2, item.x + item.width);
    targetsY.push(item.y, item.y + item.height / 2, item.y + item.height);
  }
  const pointsX = [rect.x, rect.x + rect.width / 2, rect.x + rect.width];
  const pointsY = [rect.y, rect.y + rect.height / 2, rect.y + rect.height];
  const snapX = closestSnap(pointsX, targetsX, threshold);
  const snapY = closestSnap(pointsY, targetsY, threshold);
  if (snapX) { rect.x += snapX.delta; addGuide("vertical", snapX.target); }
  if (snapY) { rect.y += snapY.delta; addGuide("horizontal", snapY.target); }
  if (!snapX) equalizeHorizontalGap(rect, stationary, threshold);
  if (!snapY) equalizeVerticalGap(rect, stationary, threshold);
  return rect;
}

function closestSnap(points, targets, threshold) {
  let best = null;
  for (const point of points) {
    for (const target of targets) {
      const delta = target - point;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, target };
    }
  }
  return best;
}

function equalizeHorizontalGap(rect, stationary, threshold) {
  const verticallyRelevant = stationary.filter((item) => item.y < rect.y + rect.height && item.y + item.height > rect.y);
  const left = verticallyRelevant.filter((item) => item.x + item.width <= rect.x + threshold).sort((a, b) => (b.x + b.width) - (a.x + a.width))[0];
  const right = verticallyRelevant.filter((item) => item.x >= rect.x + rect.width - threshold).sort((a, b) => a.x - b.x)[0];
  if (!left || !right) return;
  const leftGap = rect.x - (left.x + left.width);
  const rightGap = right.x - (rect.x + rect.width);
  if (leftGap < 0 || rightGap < 0 || Math.abs(leftGap - rightGap) > threshold * 2) return;
  rect.x += (rightGap - leftGap) / 2;
  addGuide("vertical", left.x + left.width);
  addGuide("vertical", right.x);
}

function equalizeVerticalGap(rect, stationary, threshold) {
  const horizontallyRelevant = stationary.filter((item) => item.x < rect.x + rect.width && item.x + item.width > rect.x);
  const above = horizontallyRelevant.filter((item) => item.y + item.height <= rect.y + threshold).sort((a, b) => (b.y + b.height) - (a.y + a.height))[0];
  const below = horizontallyRelevant.filter((item) => item.y >= rect.y + rect.height - threshold).sort((a, b) => a.y - b.y)[0];
  if (!above || !below) return;
  const topGap = rect.y - (above.y + above.height);
  const bottomGap = below.y - (rect.y + rect.height);
  if (topGap < 0 || bottomGap < 0 || Math.abs(topGap - bottomGap) > threshold * 2) return;
  rect.y += (bottomGap - topGap) / 2;
  addGuide("horizontal", above.y + above.height);
  addGuide("horizontal", below.y);
}

function addGuide(type, position) {
  const guide = document.createElement("span");
  guide.className = `smart-guide ${type}`;
  guide.style[type === "vertical" ? "left" : "top"] = `${position}px`;
  ui.slide.append(guide);
}

function removeGuides() {
  ui.slide.querySelectorAll(".smart-guide").forEach((guide) => guide.remove());
}

function onKeyDown(event) {
  const editingText = ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
  if (event.key === "Control") state.controlPressed = true;
  if (!editingText && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (state.toolMode !== "box") state.previousToolMode = state.toolMode;
    setToolMode("box", !event.repeat);
    return;
  }
  if (!editingText && !event.ctrlKey && !event.metaKey && !event.altKey && ["a", "v", "m"].includes(event.key.toLowerCase())) {
    event.preventDefault();
    const shortcuts = { a: "smart", v: "select", m: "move" };
    setToolMode(shortcuts[event.key.toLowerCase()]);
    return;
  }
  if (event.key === "Escape" && !ui["workspace-dialog"].hidden) {
    event.preventDefault(); closeWorkspaceDialog(); return;
  }
  if (event.key === "Escape" && !ui["export-dialog"].hidden) {
    event.preventDefault(); closeDialog(); return;
  }
  if (!editingText && event.key === "Escape") {
    event.preventDefault();
    closeQuickGuide();
    cancelInteraction();
    setToolMode("smart", false);
    return;
  }
  if (!editingText && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "b") {
    event.preventDefault();
    renderBaseCanvas(true);
    document.body.classList.add("show-before");
    return;
  }
  if (!editingText && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    runCommand(event.shiftKey ? "redo" : "undo");
    return;
  }
  if (!editingText && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
    event.preventDefault(); runCommand("redo"); return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && !editingText) {
    event.preventDefault(); runCommand("duplicate"); return;
  }
  if (editingText || !state.selection.size) return;
  if (["Delete", "Backspace"].includes(event.key)) {
    event.preventDefault(); runCommand("hide"); return;
  }
  const deltas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (deltas[event.key]) {
    event.preventDefault();
    const multiplier = event.shiftKey ? 10 : 1;
    for (const id of state.selection) {
      const item = state.items.get(id);
      setItemPosition(
        item,
        item.x + deltas[event.key][0] * multiplier,
        item.y + deltas[event.key][1] * multiplier
      );
    }
    commitHistory();
    render();
  }
}

function toggleQuickGuide() {
  const open = ui["quick-guide"].hidden;
  ui["quick-guide"].hidden = !open;
  ui["guide-toggle"].setAttribute("aria-expanded", String(open));
  ui["guide-toggle"].setAttribute("aria-label", `${open ? "Hide" : "Show"} quick guide and keyboard shortcuts`);
}

function closeQuickGuide() {
  ui["quick-guide"].hidden = true;
  ui["guide-toggle"].setAttribute("aria-expanded", "false");
  ui["guide-toggle"].setAttribute("aria-label", "Show quick guide and keyboard shortcuts");
}

function runCommand(command) {
  if (command === "undo" || command === "redo") return restoreHistory(command === "undo" ? -1 : 1);
  if (!state.selection.size) return showToast("Select a component first");
  if (command === "duplicate") return duplicateSelection();
  if (command === "hide") {
    for (const id of [...state.selection]) {
      const item = state.items.get(id);
      if (item.isClone) {
        state.items.delete(id);
        state.selection.delete(id);
      } else item.hidden = !item.hidden;
    }
    state.primaryId = [...state.selection].at(-1) || null;
  } else if (command === "reset") {
    for (const id of [...state.selection]) {
      const item = state.items.get(id);
      if (item.isClone) {
        state.items.delete(id);
        state.selection.delete(id);
      } else Object.assign(item, { ...item.original, rotation: 0, hidden: false, note: "", noteOpen: false, noteX: null, noteY: null, noteTargetX: null, noteTargetY: null, noteTargetId: null, notes: [] });
    }
    state.primaryId = [...state.selection].at(-1) || null;
  } else if (command.startsWith("align-")) {
    alignSelection(command.slice(6));
  } else if (command === "distribute-h" || command === "distribute-v") {
    distributeSelection(command.endsWith("h") ? "horizontal" : "vertical");
  }
  commitHistory();
  render();
}

function duplicateSelection() {
  const clones = [];
  for (const id of state.selection) {
    const source = state.items.get(id);
    if (!source) continue;
    const cloneId = `clone-${crypto.randomUUID()}`;
    const clonedNotes = notesForItem(source).map((note) => ({
      ...note,
      id: `note-${crypto.randomUUID()}`,
      x: note.x + 16,
      y: note.y + 16,
      pointers: note.pointers.map((pointer) => ({
        ...pointer,
        id: `pointer-${crypto.randomUUID()}`,
        x: pointer.x + 16,
        y: pointer.y + 16,
        targetId: pointer.targetId === source.id ? cloneId : pointer.targetId
      }))
    }));
    const clone = {
      ...source,
      id: cloneId,
      label: `${source.label} copy`,
      x: source.x + 16,
      y: source.y + 16,
      hidden: false,
      isClone: true,
      sourceId: source.sourceId || source.id,
      notes: clonedNotes,
      noteX: Number.isFinite(source.noteX) ? source.noteX + 16 : null,
      noteY: Number.isFinite(source.noteY) ? source.noteY + 16 : null,
      noteTargetX: Number.isFinite(source.noteTargetX) ? source.noteTargetX + 16 : null,
      noteTargetY: Number.isFinite(source.noteTargetY) ? source.noteTargetY + 16 : null,
      noteTargetId: source.noteTargetId === source.id ? cloneId : source.noteTargetId
    };
    state.items.set(cloneId, clone);
    clones.push(cloneId);
  }
  state.selection = new Set(clones);
  state.primaryId = clones.at(-1) || null;
  commitHistory();
  render();
  showToast(`${clones.length} ${clones.length === 1 ? "component" : "components"} duplicated`);
}

function alignSelection(kind) {
  const items = selectedItems();
  if (items.length < 2) return showToast("Select at least two components");
  const anchor = primaryItem() || items[0];
  for (const item of items) {
    let x = item.x;
    let y = item.y;
    if (kind === "left") x = anchor.x;
    if (kind === "center") x = anchor.x + anchor.width / 2 - item.width / 2;
    if (kind === "right") x = anchor.x + anchor.width - item.width;
    if (kind === "top") y = anchor.y;
    if (kind === "middle") y = anchor.y + anchor.height / 2 - item.height / 2;
    if (kind === "bottom") y = anchor.y + anchor.height - item.height;
    setItemPosition(item, x, y);
  }
}

function distributeSelection(direction) {
  const items = selectedItems();
  if (items.length < 3) return showToast("Select at least three components");
  const horizontal = direction === "horizontal";
  items.sort((a, b) => horizontal ? a.x - b.x : a.y - b.y);
  const first = items[0];
  const last = items.at(-1);
  const occupied = items.reduce((sum, item) => sum + (horizontal ? item.width : item.height), 0);
  const span = horizontal ? (last.x + last.width - first.x) : (last.y + last.height - first.y);
  const gap = (span - occupied) / (items.length - 1);
  let cursor = horizontal ? first.x : first.y;
  for (const item of items) {
    if (horizontal) { setItemPosition(item, cursor, item.y); cursor += item.width + gap; }
    else { setItemPosition(item, item.x, cursor); cursor += item.height + gap; }
  }
}

function selectItem(id, additive) {
  state.activeNoteId = null;
  if (!additive) state.selection.clear();
  if (additive && state.selection.has(id)) state.selection.delete(id);
  else state.selection.add(id);
  state.primaryId = state.selection.has(id) ? id : [...state.selection].at(-1) || null;
  render();
}

function cycleItemAtPoint(point, fallbackId) {
  const candidates = [...state.items.values()]
    .filter((item) => !item.hidden && point.x >= item.x && point.x <= item.x + item.width && point.y >= item.y && point.y <= item.y + item.height)
    .sort((a, b) => (a.width * a.height) - (b.width * b.height));
  if (candidates.length < 2) return fallbackId;
  const signature = candidates.map((item) => item.id).join("|");
  const previous = state.lastCycle;
  const repeated = previous && performance.now() - previous.time < 1000 && previous.signature === signature &&
    Math.abs(previous.x - point.x) <= 7 && Math.abs(previous.y - point.y) <= 7;
  let index = candidates.findIndex((item) => item.id === fallbackId);
  if (index < 0) index = 0;
  if (repeated) index = (previous.index + 1) % candidates.length;
  state.lastCycle = { x: point.x, y: point.y, time: performance.now(), signature, index };
  return candidates[index].id;
}

function smallestItemAtPoint(point) {
  return [...state.items.values()]
    .filter((item) => !item.hidden && point.x >= item.x && point.x <= item.x + item.width && point.y >= item.y && point.y <= item.y + item.height)
    .sort((a, b) => (a.width * a.height) - (b.width * b.height))[0] || null;
}

function selectParent() {
  const item = primaryItem();
  if (!item) return;
  const candidates = [...state.items.values()]
    .filter((candidate) => candidate.id !== item.id && !candidate.hidden && containsRect(candidate, item))
    .sort((a, b) => (a.width * a.height) - (b.width * b.height));
  if (!candidates.length) return showToast("No containing component found");
  selectItem(candidates[0].id, false);
}

function containsRect(outer, inner) {
  return outer.x <= inner.x && outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width &&
    outer.y + outer.height >= inner.y + inner.height;
}

function clearSelection() {
  state.activeNoteId = null;
  state.selection.clear();
  state.primaryId = null;
  render();
}

function startMarquee(event) {
  if (event.button !== 0) return;
  event.preventDefault();
  const additive = isAdditiveSelection(event);
  const originalSelection = new Set(state.selection);
  const baseSelection = additive ? new Set(state.selection) : new Set();
  const marquee = document.createElement("div");
  marquee.className = "selection-marquee enclosed";
  ui.slide.append(marquee);
  const start = slidePoint(event);
  state.interaction = {
    type: "marquee",
    start,
    startClient: { x: event.clientX, y: event.clientY },
    pointerType: event.pointerType,
    baseSelection,
    originalSelection,
    clearOnClick: ["smart", "select"].includes(state.toolMode) &&
      (event.target === ui.slide || event.target === ui["base-canvas"] || event.target === ui.objects),
    marquee,
    active: false,
    changed: false
  };
}

function updateMarquee(action, point) {
  const leftToRight = point.x >= action.start.x;
  const rect = {
    x: Math.min(action.start.x, point.x),
    y: Math.min(action.start.y, point.y),
    width: Math.abs(point.x - action.start.x),
    height: Math.abs(point.y - action.start.y)
  };
  Object.assign(action.marquee.style, {
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`
  });
  action.marquee.classList.toggle("enclosed", leftToRight);
  action.marquee.classList.toggle("crossing", !leftToRight);

  const selected = new Set(action.baseSelection);
  for (const item of state.items.values()) {
    if (item.hidden) continue;
    const matches = leftToRight
      ? LayoutLensSelectionGeometry.fullyEncloses(rect, item)
      : LayoutLensSelectionGeometry.rectanglesTouch(rect, item);
    if (matches) selected.add(item.id);
  }
  state.selection = selected;
  state.primaryId = [...selected].at(-1) || null;
  action.changed = rect.width > 2 || rect.height > 2;
  renderObjects();
}

function isAdditiveSelection(event) {
  return event.ctrlKey || event.metaKey || event.shiftKey || state.controlPressed;
}

function setToolMode(mode, showFeedback = true) {
  const nextMode = LayoutLensInteractionPolicy.normalizeToolMode(mode);
  const changed = state.toolMode !== nextMode;
  if (nextMode !== "box") state.previousToolMode = nextMode;
  state.toolMode = nextMode;
  const boxMode = state.toolMode === "box";
  const smartMode = state.toolMode === "smart";
  const selectMode = state.toolMode === "select";
  const moveMode = state.toolMode === "move";
  ui.slide.classList.toggle("box-select-mode", boxMode);
  ui.slide.classList.toggle("smart-tool-mode", smartMode);
  ui.slide.classList.toggle("select-tool-mode", selectMode);
  ui.slide.classList.toggle("move-tool-mode", moveMode);
  document.body.classList.toggle("box-mode", boxMode);
  document.body.classList.toggle("smart-mode", smartMode);
  document.body.classList.toggle("select-mode", selectMode);
  document.body.classList.toggle("move-mode", moveMode);
  for (const button of ui["mode-hud"].querySelectorAll("[data-tool-mode]")) {
    button.setAttribute("aria-pressed", String(!boxMode && button.dataset.toolMode === state.toolMode));
  }
  const label = boxMode ? "Box select" : smartMode ? "Smart" : selectMode ? "Select" : "Move";
  ui["mode-help"].textContent = boxMode
    ? "Drag right to enclose · drag left to touch"
    : smartMode
      ? "Click to select · drag selected components · drag empty space to box-select"
      : selectMode
        ? "Click to select · drag empty space for a selection box"
        : "Drag components to move · starts after 5 px";
  ui["mode-status"].textContent = `${label} tool active`;
  if (changed && showFeedback) {
    ui["mode-hud"].classList.remove("mode-changed");
    requestAnimationFrame(() => ui["mode-hud"].classList.add("mode-changed"));
  }
}

function updateEdgeOverlays(event) {
  if (!event) return;
  const body = document.body;
  const edge = event.target.closest?.(".edge-handle")?.dataset.edge;
  const topOpen = edge === "top" || event.clientY <= 9 || (body.classList.contains("show-top") && event.clientY <= 66);
  const leftOpen = edge === "left" || event.clientX <= 9 || (body.classList.contains("show-left") && event.clientX <= 276);
  const rightOpen = edge === "right" || event.clientX >= window.innerWidth - 9 || (body.classList.contains("show-right") && event.clientX >= window.innerWidth - 300);
  body.classList.toggle("show-top", topOpen);
  body.classList.toggle("show-left", leftOpen);
  body.classList.toggle("show-right", rightOpen);
}

function showEdgeOverlay(edge) {
  document.body.classList.toggle("show-top", edge === "top");
  document.body.classList.toggle("show-left", edge === "left");
  document.body.classList.toggle("show-right", edge === "right");
}

function hideEdgeOverlays() {
  document.body.classList.remove("show-top", "show-left", "show-right");
}

function setScale(scale) {
  state.scale = Math.max(.25, Math.min(1.5, scale));
  const { width, height } = state.session.viewport;
  ui.slide.style.transform = `scale(${state.scale})`;
  ui["slide-shell"].style.width = `${width * state.scale}px`;
  ui["slide-shell"].style.height = `${height * state.scale}px`;
  ui.zoom.value = String(Math.round(state.scale * 100));
  ui["zoom-label"].textContent = `${Math.round(state.scale * 100)}%`;
}

function fitSlide() {
  if (!state.session) return;
  const padding = 70;
  const availableWidth = ui["canvas-area"].clientWidth - padding;
  const availableHeight = ui["canvas-area"].clientHeight - 76;
  setScale(Math.min(1, availableWidth / state.session.viewport.width, availableHeight / state.session.viewport.height));
}

function commitHistory(initial = false) {
  const snapshot = JSON.stringify([...state.items.values()]);
  if (!initial && state.history[state.historyIndex] === snapshot) return;
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snapshot);
  if (state.history.length > 60) state.history.shift();
  state.historyIndex = state.history.length - 1;
}

function restoreHistory(direction) {
  const next = state.historyIndex + direction;
  if (next < 0 || next >= state.history.length) return;
  state.historyIndex = next;
  state.items = new Map(JSON.parse(state.history[next]).map((item) => [item.id, item]));
  if (state.activeNoteId && !findNote(state.activeNoteId)) state.activeNoteId = null;
  state.selection = new Set([...state.selection].filter((id) => state.items.has(id)));
  state.primaryId = state.items.has(state.primaryId) ? state.primaryId : [...state.selection].at(-1) || null;
  render();
}

function openWorkspaceDialog() {
  ui["workspace-dialog"].hidden = false;
  requestAnimationFrame(() => ui["choose-workspace"].focus());
}

function closeWorkspaceDialog() {
  ui["workspace-dialog"].hidden = true;
  ui["export-codex"].focus();
}

async function exportToCodex(mode = "folder") {
  ui["export-codex"].disabled = true;
  ui["export-codex"].setAttribute("aria-busy", "true");
  ui["export-codex-label"].textContent = "Preparing…";
  try {
    const requestName = makeRequestName();
    if (mode === "zip") {
      const artifacts = await buildArtifacts(null);
      await downloadArtifactsZip(requestName, artifacts);
      await navigator.clipboard.writeText(artifacts.prompt);
      showExportDialog("The ZIP was downloaded and the prompt was copied. Attach the ZIP to Codex, paste the prompt, and press Enter.", artifacts.prompt);
      return;
    }

    let folderError = null;
    try {
      const requestLibrary = await getRequestLibraryDirectory();
      if (requestLibrary) {
        const location = LayoutLensWorkspaceExport.requestLocation(requestLibrary, requestName);
        const artifacts = await buildArtifacts(location);
        const saved = await LayoutLensWorkspaceExport.writeArtifacts(requestLibrary, requestName, artifacts);
        await navigator.clipboard.writeText(artifacts.prompt);
        showExportDialog(`Saved and verified ${saved.fileCount} files in Documents > ${saved.documentsRelativePath}. The prompt was copied; paste it into the Codex project you want to edit.`, artifacts.prompt);
        return;
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        showToast("Folder selection canceled — nothing was saved");
        return;
      }
      if (error?.code === "INVALID_REQUEST_LIBRARY") {
        showToast(error.message);
        openWorkspaceDialog();
        return;
      }
      folderError = error;
      console.warn("Workspace export unavailable", error);
    }
    const artifacts = await buildArtifacts(null);
    await downloadArtifactsZip(requestName, artifacts);
    await navigator.clipboard.writeText(artifacts.prompt);
    showExportDialog(`Chrome could not write directly to LayoutLens Requests${folderError ? ` (${folderError.message})` : ""}. The ZIP was downloaded and the prompt was copied. Attach the ZIP to Codex, then paste the prompt.`, artifacts.prompt);
  } catch (error) {
    showToast(error.message || "Export failed");
  } finally {
    ui["export-codex"].disabled = false;
    ui["export-codex"].removeAttribute("aria-busy");
    ui["export-codex-label"].textContent = "Export to Codex";
  }
}

async function buildArtifacts(location = null) {
  const targetBlob = await renderTargetBlob();
  const hasNotes = [...state.items.values()].some((item) => !item.hidden && hasWrittenNotes(item));
  const annotatedBlob = hasNotes ? await renderTargetBlob(true) : null;
  const beforeBlob = await dataUrlToBlob(state.session.screenshot);
  const changes = changeManifest();
  const prompt = buildPrompt(location);
  const encoder = new TextEncoder();
  const files = [
      { name: "before.png", data: new Uint8Array(await beforeBlob.arrayBuffer()) },
      { name: "target.png", data: new Uint8Array(await targetBlob.arrayBuffer()) },
      { name: "changes.json", data: encoder.encode(JSON.stringify(changes, null, 2)) },
      { name: "prompt.md", data: encoder.encode(prompt) }
  ];
  if (annotatedBlob) files.splice(2, 0, { name: "annotated.png", data: new Uint8Array(await annotatedBlob.arrayBuffer()) });
  return { prompt, files };
}

function changeManifest() {
  return LayoutLensRequestManifest.build([...state.items.values()], state.session);
}

function buildPrompt(selectedLocation = null) {
  const location = LayoutLensWorkspaceExport.promptLocation(selectedLocation);
  const annotationGuidance = [...state.items.values()].some((item) => hasWrittenNotes(item))
    ? " Use `annotated.png` for note targets."
    : "";
  return `Implement the UI changes in this visual request in the project currently open in Codex.\n\n${location}\n\nRead \`changes.json\` first; it is authoritative for requested changes, element identity, selectors, geometry, and notes.${annotationGuidance} Use \`target.png\` as the visual preview and \`before.png\` as the original.\n\nImplement responsively with the app's existing components, preserve unrelated behavior, then run the app and compare the result with the request.\n\nSource: ${state.session.url}`;
}

async function renderTargetBlob(withAnnotations = false) {
  const canvas = document.createElement("canvas");
  canvas.width = state.image.naturalWidth;
  canvas.height = state.image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(state.image, 0, 0);
  const ratioX = canvas.width / state.session.viewport.width;
  const ratioY = canvas.height / state.session.viewport.height;

  for (const item of state.items.values()) {
    if (!item.isClone && needsOriginMask(item)) {
      const paddingX = Math.max(1, ratioX * 2);
      const paddingY = Math.max(1, ratioY * 2);
      const patch = createRemovalPatch(item.original);
      context.drawImage(
        patch,
        item.original.x * ratioX - paddingX,
        item.original.y * ratioY - paddingY,
        item.original.width * ratioX + paddingX * 2,
        item.original.height * ratioY + paddingY * 2
      );
    }
  }
  for (const item of state.items.values()) {
    if (!isModified(item) || item.hidden) continue;
    const source = sourceItem(item);
    const centerX = (item.x + item.width / 2) * ratioX;
    const centerY = (item.y + item.height / 2) * ratioY;
    context.save();
    context.translate(centerX, centerY);
    context.rotate(item.rotation * Math.PI / 180);
    context.drawImage(
      state.image,
      source.original.x * ratioX,
      source.original.y * ratioY,
      source.original.width * ratioX,
      source.original.height * ratioY,
      -item.width * ratioX / 2,
      -item.height * ratioY / 2,
      item.width * ratioX,
      item.height * ratioY
    );
    context.restore();
  }
  if (withAnnotations) drawCanvasAnnotations(context, ratioX, ratioY);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not render target image.")), "image/png"));
}

function drawCanvasAnnotations(context, ratioX, ratioY) {
  context.save();
  context.scale(ratioX, ratioY);
  for (const item of state.items.values()) {
    if (item.hidden) continue;
    for (const note of notesForItem(item).filter((candidate) => candidate.text?.trim())) {
      ensureNotePosition(item, note);
      ensureNotePointers(item, note);
      const noteRect = { x: note.x, y: note.y, width: NOTE_WIDTH, height: NOTE_HEIGHT };
      for (const pointer of note.pointers) {
        const target = { x: pointer.x, y: pointer.y };
        drawArrow(context, pointOnRectToward(noteRect, target), target);
      }

      context.fillStyle = "rgba(255,248,214,.97)";
      context.strokeStyle = "#a92e79";
      context.lineWidth = 1;
      roundedRectPath(context, noteRect.x, noteRect.y, noteRect.width, noteRect.height, 7);
      context.fill();
      context.stroke();
      context.beginPath();
      context.moveTo(noteRect.x, noteRect.y + 25);
      context.lineTo(noteRect.x + noteRect.width, noteRect.y + 25);
      context.strokeStyle = "rgba(169,46,121,.35)";
      context.stroke();
      context.fillStyle = "#8e2768";
      context.font = "bold 10px Arial, sans-serif";
      context.fillText("NOTE", noteRect.x + 9, noteRect.y + 17);
      context.fillStyle = "#3d3020";
      context.font = "12px Arial, sans-serif";
      drawWrappedText(context, note.text.trim(), noteRect.x + 9, noteRect.y + 43, noteRect.width - 18, 15, 3);
    }
  }
  context.restore();
}

function drawArrow(context, start, end) {
  context.save();
  context.strokeStyle = "#b33d86";
  context.fillStyle = "#b33d86";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(end.x, end.y);
  context.stroke();
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  context.beginPath();
  context.moveTo(end.x, end.y);
  context.lineTo(end.x - 10 * Math.cos(angle - Math.PI / 6), end.y - 10 * Math.sin(angle - Math.PI / 6));
  context.lineTo(end.x - 10 * Math.cos(angle + Math.PI / 6), end.y - 10 * Math.sin(angle + Math.PI / 6));
  context.closePath();
  context.fill();
  context.restore();
}

function roundedRectPath(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function drawWrappedText(context, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (context.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else line = test;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) lines[maxLines - 1] = `${lines[maxLines - 1].replace(/…?$/, "").slice(0, -1)}…`;
  lines.slice(0, maxLines).forEach((value, index) => context.fillText(value, x, y + index * lineHeight));
}

async function getRequestLibraryDirectory() {
  if (!("showDirectoryPicker" in window)) return null;
  const stored = await requestLibraryStore.get();
  const permitted = await requestLibraryWithPermission(stored);
  if (permitted) return permitted;

  const handle = await window.showDirectoryPicker({
    id: "layoutlens-request-library",
    mode: "readwrite",
    startIn: "documents"
  });
  if (handle.name !== LayoutLensWorkspaceExport.REQUEST_LIBRARY_NAME) {
    const error = new Error(`Select or create the folder “${LayoutLensWorkspaceExport.REQUEST_LIBRARY_NAME}” inside Documents.`);
    error.code = "INVALID_REQUEST_LIBRARY";
    throw error;
  }
  await requestLibraryStore.set(handle);
  return handle;
}

async function requestLibraryWithPermission(handle) {
  if (!handle || handle.kind !== "directory" || handle.name !== LayoutLensWorkspaceExport.REQUEST_LIBRARY_NAME) return null;
  const options = { mode: "readwrite" };
  try {
    if (await handle.queryPermission(options) === "granted") return handle;
    if (await handle.requestPermission(options) === "granted") return handle;
  } catch (error) {
    console.warn("Stored request-library permission is unavailable", error);
  }
  return null;
}

async function downloadArtifactsZip(name, artifacts) {
  const blob = LayoutLensZip.create(artifacts.files);
  const url = URL.createObjectURL(blob);
  try {
    if (globalThis.chrome?.downloads?.download) {
      await chrome.downloads.download({ url, filename: `${name}.zip`, saveAs: true });
    } else {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${name}.zip`;
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

const requestLibraryStore = {
  async db() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("layoutlens", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("settings");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },
  async get() {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const request = db.transaction("settings").objectStore("settings").get("request-library");
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  },
  async set(handle) {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const request = db.transaction("settings", "readwrite").objectStore("settings").put(handle, "request-library");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
};

function showExportDialog(message, prompt) {
  ui["export-message"].textContent = message;
  ui["export-prompt"].value = prompt;
  ui["export-dialog"].hidden = false;
  requestAnimationFrame(() => ui["done-dialog"].focus());
}

function closeDialog() {
  ui["export-dialog"].hidden = true;
  ui["export-codex"].focus();
}

function createRemovalPatch(rect) {
  const width = 40;
  const height = 40;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const colors = removalCornerColors(rect);
  const imageData = context.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    const ty = height === 1 ? 0 : y / (height - 1);
    for (let x = 0; x < width; x++) {
      const tx = width === 1 ? 0 : x / (width - 1);
      const top = mixColor(colors.topLeft, colors.topRight, tx);
      const bottom = mixColor(colors.bottomLeft, colors.bottomRight, tx);
      const color = mixColor(top, bottom, ty);
      const index = (y * width + x) * 4;
      imageData.data[index] = color[0];
      imageData.data[index + 1] = color[1];
      imageData.data[index + 2] = color[2];
      imageData.data[index + 3] = 255;
    }
  }
  context.putImageData(imageData, 0, 0);
  return canvas;
}

function removalCornerColors(rect) {
  const inset = 3;
  return {
    topLeft: samplePixel(rect.x - inset, rect.y - inset),
    topRight: samplePixel(rect.x + rect.width + inset, rect.y - inset),
    bottomLeft: samplePixel(rect.x - inset, rect.y + rect.height + inset),
    bottomRight: samplePixel(rect.x + rect.width + inset, rect.y + rect.height + inset)
  };
}

function samplePixel(x, y) {
  const ratioX = state.image.naturalWidth / state.session.viewport.width;
  const ratioY = state.image.naturalHeight / state.session.viewport.height;
  return [...state.pixelContext.getImageData(
    Math.max(0, Math.min(state.image.naturalWidth - 1, Math.round(x * ratioX))),
    Math.max(0, Math.min(state.image.naturalHeight - 1, Math.round(y * ratioY))), 1, 1
  ).data.slice(0, 3)];
}

function mixColor(a, b, amount) {
  return [0, 1, 2].map((channel) => Math.round(a[channel] + (b[channel] - a[channel]) * amount));
}

function sampledBackground(rect) {
  const cacheKey = `${rect.x}:${rect.y}:${rect.width}:${rect.height}`;
  if (state.backgroundCache.has(cacheKey)) return state.backgroundCache.get(cacheKey);
  const ratioX = state.image.naturalWidth / state.session.viewport.width;
  const ratioY = state.image.naturalHeight / state.session.viewport.height;
  const points = [
    [rect.x - 2, rect.y - 2], [rect.x + rect.width + 2, rect.y - 2],
    [rect.x - 2, rect.y + rect.height + 2], [rect.x + rect.width + 2, rect.y + rect.height + 2],
    [rect.x + rect.width / 2, rect.y - 2], [rect.x + rect.width / 2, rect.y + rect.height + 2]
  ];
  const colors = points.map(([x, y]) => state.pixelContext.getImageData(
    Math.max(0, Math.min(state.image.naturalWidth - 1, Math.round(x * ratioX))),
    Math.max(0, Math.min(state.image.naturalHeight - 1, Math.round(y * ratioY))), 1, 1
  ).data);
  const average = [0, 1, 2].map((channel) => Math.round(colors.reduce((sum, color) => sum + color[channel], 0) / colors.length));
  const result = `rgb(${average.join(",")})`;
  state.backgroundCache.set(cacheKey, result);
  return result;
}

function sourceItem(item) { return state.items.get(item.sourceId) || item; }
function selectedItems() { return [...state.selection].map((id) => state.items.get(id)).filter(Boolean); }
function primaryItem() { return state.items.get(state.primaryId) || null; }
function notesForItem(item) {
  item.notes ||= [];
  if (!item.notes.length && (item.noteOpen || item.note)) {
    const pointers = Number.isFinite(item.noteTargetX) && Number.isFinite(item.noteTargetY)
      ? [{ id: `pointer-${crypto.randomUUID()}`, x: item.noteTargetX, y: item.noteTargetY, targetId: item.noteTargetId || item.id }]
      : [];
    item.notes.push({
      id: `note-${crypto.randomUUID()}`,
      text: item.note || "",
      open: Boolean(item.noteOpen || item.note),
      x: item.noteX,
      y: item.noteY,
      pointers
    });
    Object.assign(item, { note: "", noteOpen: false, noteX: null, noteY: null, noteTargetX: null, noteTargetY: null, noteTargetId: null });
  }
  return item.notes;
}
function findNote(noteId) {
  for (const item of state.items.values()) {
    const note = notesForItem(item).find((candidate) => candidate.id === noteId);
    if (note) return { item, note };
  }
  return null;
}
function primaryNoteForItem(item) {
  const notes = notesForItem(item);
  return notes.find((note) => note.id === state.activeNoteId) || notes[0] || null;
}
function removeNote(item, noteId) {
  const index = notesForItem(item).findIndex((note) => note.id === noteId);
  if (index >= 0) item.notes.splice(index, 1);
  if (state.activeNoteId === noteId) state.activeNoteId = null;
}
function hasWrittenNotes(item) { return notesForItem(item).some((note) => note.text?.trim()); }
function onCopyNote(event) {
  if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName) || !state.activeNoteId) return;
  event.preventDefault();
  copyActiveNote(event.clipboardData);
}
function onPasteNote(event) {
  if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
  const serialized = event.clipboardData?.getData("application/x-layoutlens-note");
  if (serialized) {
    try {
      const clipboard = JSON.parse(serialized);
      if (typeof clipboard.text === "string" && Array.isArray(clipboard.pointers)) state.noteClipboard = clipboard;
    } catch (error) {
      console.warn("Ignored an invalid LayoutLens note on the clipboard", error);
    }
  }
  if (!state.noteClipboard) return;
  event.preventDefault();
  pasteCopiedNote();
}
function copyActiveNote(clipboardData = null) {
  const found = findNote(state.activeNoteId);
  if (!found) return;
  ensureNotePosition(found.item, found.note);
  ensureNotePointers(found.item, found.note);
  state.noteClipboard = {
    ownerId: found.item.id,
    text: found.note.text,
    pointers: found.note.pointers.map((pointer) => ({
      dx: pointer.x - found.note.x,
      dy: pointer.y - found.note.y
    }))
  };
  clipboardData?.setData("application/x-layoutlens-note", JSON.stringify(state.noteClipboard));
  clipboardData?.setData("text/plain", found.note.text);
  showToast("Note copied — click where you want it, then paste");
}
function pasteCopiedNote() {
  const clipboard = state.noteClipboard;
  if (!clipboard) return;
  const point = state.pastePoint || { x: 24, y: 24 };
  const owner = smallestItemAtPoint(point) || state.items.get(clipboard.ownerId);
  if (!owner) return showToast("Click the canvas before pasting the note");
  const x = Math.max(0, Math.min(state.session.viewport.width - NOTE_WIDTH, point.x));
  const y = Math.max(0, Math.min(state.session.viewport.height - NOTE_HEIGHT, point.y));
  const pointers = clipboard.pointers.map(({ dx, dy }) => {
    const pointerPoint = {
      x: Math.max(0, Math.min(state.session.viewport.width, x + dx)),
      y: Math.max(0, Math.min(state.session.viewport.height, y + dy))
    };
    return {
      id: `pointer-${crypto.randomUUID()}`,
      ...pointerPoint,
      targetId: smallestItemAtPoint(pointerPoint)?.id || null
    };
  });
  const note = createNote(owner, { text: clipboard.text, x, y, pointers, open: true });
  state.selection = new Set([owner.id]);
  state.primaryId = owner.id;
  state.activeNoteId = note.id;
  state.pastePoint = { x: Math.min(state.session.viewport.width - NOTE_WIDTH, x + 16), y: Math.min(state.session.viewport.height - NOTE_HEIGHT, y + 16) };
  commitHistory();
  render();
  showToast("Note pasted with the same arrow direction");
}
function setItemPosition(item, x, y) {
  const dx = x - item.x;
  const dy = y - item.y;
  item.x = x;
  item.y = y;
  for (const note of notesForItem(item)) {
    for (const pointer of note.pointers || []) {
      pointer.x += dx;
      pointer.y += dy;
    }
  }
}
function geometry(item) {
  return {
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
    notePointers: notesForItem(item).flatMap((note) => (note.pointers || []).map((pointer) => ({
      noteId: note.id,
      pointerId: pointer.id,
      x: pointer.x,
      y: pointer.y
    })))
  };
}
function restorePointerPositions(item, positions = [], dx = 0, dy = 0) {
  for (const position of positions) {
    const note = notesForItem(item).find((candidate) => candidate.id === position.noteId);
    const pointer = note?.pointers.find((candidate) => candidate.id === position.pointerId);
    if (pointer) Object.assign(pointer, { x: position.x + dx, y: position.y + dy });
  }
}
function selectionBounds(rects) {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
function roundedRect(rect) { return Object.fromEntries(["x", "y", "width", "height"].map((key) => [key, Math.round(rect[key] * 10) / 10])); }
function needsOriginMask(item) { return item.hidden || Math.abs(item.x - item.original.x) > .5 || Math.abs(item.y - item.original.y) > .5 || Math.abs(item.width - item.original.width) > .5 || Math.abs(item.height - item.original.height) > .5 || Math.abs(item.rotation) > .5; }
function isModified(item) { return item.isClone || needsOriginMask(item) || hasWrittenNotes(item); }
function angle(center, point) { return Math.atan2(point.y - center.y, point.x - center.x) * 180 / Math.PI + 90; }
function normalizeAngle(value) { return ((value + 180) % 360 + 360) % 360 - 180; }
function slidePoint(event) { const rect = ui.slide.getBoundingClientRect(); return { x: (event.clientX - rect.left) / state.scale, y: (event.clientY - rect.top) / state.scale }; }
function makeRequestName() { const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19); return `ui-request-${stamp}`; }
function loadImage(src) { return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error("The captured image could not be loaded.")); image.src = src; }); }
async function dataUrlToBlob(url) { return fetch(url).then((response) => response.blob()); }
function escapeHtml(value) { const div = document.createElement("div"); div.textContent = value || ""; return div.innerHTML; }
function showToast(message) { ui.toast.textContent = message; ui.toast.classList.add("show"); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => ui.toast.classList.remove("show"), 2400); }

function makeDemoSession() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="760">
    <rect width="1280" height="760" fill="#f5f5f2"/>
    <rect width="1280" height="68" fill="#17231f"/>
    <text x="36" y="43" fill="#fff" font-family="Arial" font-size="24" font-weight="700">Northstar</text>
    <text x="930" y="41" fill="#c8d4cf" font-family="Arial" font-size="14">Dashboard   Projects   Settings</text>
    <rect x="30" y="96" width="1220" height="102" rx="14" fill="#dbe9df"/>
    <text x="58" y="138" fill="#17231f" font-family="Arial" font-size="13" font-weight="700">OVERVIEW</text>
    <text x="58" y="174" fill="#17231f" font-family="Arial" font-size="30" font-weight="700">Welcome back, Alex</text>
    <rect x="1036" y="123" width="178" height="48" rx="9" fill="#d4552d"/>
    <text x="1071" y="153" fill="#fff" font-family="Arial" font-size="15" font-weight="700">New project</text>
    <rect x="30" y="224" width="286" height="148" rx="12" fill="#fff" stroke="#deded8"/>
    <rect x="336" y="224" width="286" height="148" rx="12" fill="#fff" stroke="#deded8"/>
    <rect x="642" y="224" width="286" height="148" rx="12" fill="#fff" stroke="#deded8"/>
    <rect x="948" y="224" width="302" height="148" rx="12" fill="#17231f"/>
    <text x="54" y="260" fill="#777" font-family="Arial" font-size="13">ACTIVE PROJECTS</text><text x="54" y="326" fill="#222" font-family="Arial" font-size="44" font-weight="700">12</text>
    <text x="360" y="260" fill="#777" font-family="Arial" font-size="13">TASKS COMPLETE</text><text x="360" y="326" fill="#222" font-family="Arial" font-size="44" font-weight="700">84%</text>
    <text x="666" y="260" fill="#777" font-family="Arial" font-size="13">TEAM MEMBERS</text><text x="666" y="326" fill="#222" font-family="Arial" font-size="44" font-weight="700">28</text>
    <text x="974" y="260" fill="#a9bbb4" font-family="Arial" font-size="13">NEXT MILESTONE</text><text x="974" y="303" fill="#fff" font-family="Arial" font-size="23" font-weight="700">Product launch</text><text x="974" y="338" fill="#d4dfda" font-family="Arial" font-size="14">In 16 days</text>
    <rect x="30" y="396" width="790" height="326" rx="12" fill="#fff" stroke="#deded8"/>
    <text x="56" y="438" fill="#222" font-family="Arial" font-size="19" font-weight="700">Recent projects</text>
    <line x1="56" y1="472" x2="792" y2="472" stroke="#e6e6e1"/><line x1="56" y1="540" x2="792" y2="540" stroke="#e6e6e1"/><line x1="56" y1="608" x2="792" y2="608" stroke="#e6e6e1"/>
    <text x="58" y="514" fill="#222" font-family="Arial" font-size="15">Atlas redesign</text><text x="690" y="514" fill="#3d795c" font-family="Arial" font-size="13">On track</text>
    <text x="58" y="582" fill="#222" font-family="Arial" font-size="15">Mobile checkout</text><text x="690" y="582" fill="#9b6a1b" font-family="Arial" font-size="13">At risk</text>
    <text x="58" y="650" fill="#222" font-family="Arial" font-size="15">Research portal</text><text x="690" y="650" fill="#3d795c" font-family="Arial" font-size="13">On track</text>
    <rect x="844" y="396" width="406" height="326" rx="12" fill="#fff" stroke="#deded8"/>
    <text x="870" y="438" fill="#222" font-family="Arial" font-size="19" font-weight="700">Activity</text>
    <circle cx="884" cy="490" r="6" fill="#d4552d"/><text x="904" y="495" fill="#333" font-family="Arial" font-size="14">Maya completed a review</text>
    <circle cx="884" cy="550" r="6" fill="#4b8067"/><text x="904" y="555" fill="#333" font-family="Arial" font-size="14">Jon created a milestone</text>
    <circle cx="884" cy="610" r="6" fill="#d2a03e"/><text x="904" y="615" fill="#333" font-family="Arial" font-size="14">Deadline moved to Friday</text>
  </svg>`;
  const screenshot = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const raw = [
    ["header", "navigation", "Top navigation", "header", 0, 0, 1280, 68],
    ["section", "region", "Welcome overview", ".overview", 30, 96, 1220, 102],
    ["button", "button", "New project", "button.new-project", 1036, 123, 178, 48],
    ["article", "component", "Active projects", ".stat-card:nth-of-type(1)", 30, 224, 286, 148],
    ["article", "component", "Tasks complete", ".stat-card:nth-of-type(2)", 336, 224, 286, 148],
    ["article", "component", "Team members", ".stat-card:nth-of-type(3)", 642, 224, 286, 148],
    ["article", "component", "Next milestone", ".milestone-card", 948, 224, 302, 148],
    ["section", "region", "Recent projects", ".recent-projects", 30, 396, 790, 326],
    ["aside", "complementary", "Activity", ".activity", 844, 396, 406, 326]
  ];
  return {
    id: "demo",
    capturedAt: new Date().toISOString(),
    screenshot,
    title: "Northstar dashboard — LayoutLens demo",
    url: "http://localhost/demo",
    viewport: { width: 1280, height: 760, devicePixelRatio: 1, scrollX: 0, scrollY: 0 },
    elements: raw.map(([tag, role, label, selector, x, y, width, height], index) => ({ id: `el-${index + 1}`, tag, role, label, selector, rect: { x, y, width, height }, style: {} }))
  };
}
