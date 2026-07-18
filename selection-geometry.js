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

  return { fullyEncloses, rectanglesTouch };
})();
