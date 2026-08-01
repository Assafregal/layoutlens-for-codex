globalThis.LayoutLensSelectionGeometry = (() => {
  function fullyEncloses(selection, item) {
    return item.x >= selection.x && item.y >= selection.y &&
      item.x + item.width <= selection.x + selection.width &&
      item.y + item.height <= selection.y + selection.height;
  }

  function rectanglesTouch(selection, item) {
    return item.x <= selection.x + selection.width && item.x + item.width >= selection.x &&
      item.y <= selection.y + selection.height && item.y + item.height >= selection.y;
  }

  function resizeRect(start, handle, dx, dy, keepRatio = false) {
    const ratio = start.width / start.height;
    let x = start.x;
    let y = start.y;
    let width = start.width;
    let height = start.height;
    if (handle.includes("e")) width = start.width + dx;
    if (handle.includes("s")) height = start.height + dy;
    if (handle.includes("w")) { width = start.width - dx; x = start.x + dx; }
    if (handle.includes("n")) { height = start.height - dy; y = start.y + dy; }

    if (keepRatio) {
      if (["e", "w"].includes(handle)) height = width / ratio;
      else if (["n", "s"].includes(handle)) width = height * ratio;
      else if (Math.abs(width / start.width - 1) > Math.abs(height / start.height - 1)) height = width / ratio;
      else width = height * ratio;
      if (handle.includes("w")) x = start.x + start.width - width;
      if (handle.includes("n")) y = start.y + start.height - height;
    }
    if (width < 8) { if (handle.includes("w")) x -= 8 - width; width = 8; }
    if (height < 8) { if (handle.includes("n")) y -= 8 - height; height = 8; }
    return { x, y, width, height };
  }

  function overlappingItems(items, point) {
    return items
      .filter((item) => !item.hidden && point.x >= item.x && point.x <= item.x + item.width && point.y >= item.y && point.y <= item.y + item.height)
      .sort((a, b) => (a.width * a.height) - (b.width * b.height));
  }

  function nextOverlappingId(items, point, currentId) {
    const candidates = overlappingItems(items, point);
    if (!candidates.length) return null;
    const currentIndex = candidates.findIndex((item) => item.id === currentId);
    return candidates[(currentIndex + 1 + candidates.length) % candidates.length].id;
  }

  return { fullyEncloses, rectanglesTouch, resizeRect, overlappingItems, nextOverlappingId };
})();
