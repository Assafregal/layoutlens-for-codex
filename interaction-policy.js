(function exposeInteractionPolicy(root) {
  const POINTER_THRESHOLDS = Object.freeze({ mouse: 5, pen: 5, touch: 8 });

  function dragThreshold(pointerType = "mouse") {
    return POINTER_THRESHOLDS[pointerType] || POINTER_THRESHOLDS.mouse;
  }

  function hasCrossedDragThreshold(start, current, pointerType = "mouse") {
    if (!start || !current) return false;
    const dx = current.x - start.x;
    const dy = current.y - start.y;
    const threshold = dragThreshold(pointerType);
    return dx * dx + dy * dy >= threshold * threshold;
  }

  function normalizeToolMode(mode) {
    return ["select", "move", "box"].includes(mode) ? mode : "select";
  }

  function pointerIntent(toolMode, targetKind) {
    const mode = normalizeToolMode(toolMode);
    if (targetKind === "resize") return "resize";
    if (targetKind === "rotate") return "rotate";
    if (mode === "box") return "box-select";
    if (targetKind === "background") return mode === "select" ? "box-select" : "clear";
    return mode === "move" ? "move" : "select";
  }

  const api = { dragThreshold, hasCrossedDragThreshold, normalizeToolMode, pointerIntent };
  root.LayoutLensInteractionPolicy = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
