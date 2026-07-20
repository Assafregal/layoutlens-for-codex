(() => {
  if (globalThis.__layoutLensCollectorInstalled) return;
  globalThis.__layoutLensCollectorInstalled = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "LAYOUTLENS_COLLECT") return;
    try {
      sendResponse(collectPage());
    } catch (error) {
      sendResponse({ error: error.message, elements: [] });
    }
  });

  function collectPage() {
    const viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
      scrollX: window.scrollX,
      scrollY: window.scrollY
    };

    const explicitSelector = [
      "button", "a[href]", "input", "textarea", "select", "img", "video",
      "header", "nav", "main", "aside", "footer", "section", "article",
      "dialog", "form", "table", "[role]", "[data-testid]", "[data-test]"
    ].join(",");

    const explicit = [...document.querySelectorAll(explicitSelector)];
    const structural = [...document.querySelectorAll("div, li")].filter(isVisualContainer);
    const candidates = [...new Set([...explicit, ...structural])];
    const byBounds = new Map();
    for (const item of candidates.map(analyzeCandidate).filter(Boolean)) {
      const key = [item.rect.x, item.rect.y, item.rect.width, item.rect.height]
        .map(Math.round)
        .join(":");
      const existing = byBounds.get(key);
      if (!existing || item.selectionPriority > existing.selectionPriority) byBounds.set(key, item);
    }
    const unique = [...byBounds.values()];

    const elements = unique
      .sort((a, b) => b.selectionPriority - a.selectionPriority || (b.rect.width * b.rect.height) - (a.rect.width * a.rect.height))
      .slice(0, 180)
      .sort((a, b) => (b.rect.width * b.rect.height) - (a.rect.width * a.rect.height))
      .map((item, index) => toDescriptor(item, index));

    return { viewport, elements };
  }

  function isVisualContainer(element) {
    const rect = element.getBoundingClientRect();
    if (!isUsableRect(rect) || rect.width < 120 || rect.height < 56) return false;
    const style = getComputedStyle(element);
    const hasSurface = style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
      style.backgroundImage !== "none" ||
      parseFloat(style.borderTopWidth) > 0 ||
      parseFloat(style.borderRadius) >= 4 ||
      style.boxShadow !== "none";
    const hasLayoutIdentity = ["flex", "grid"].includes(style.display) && element.children.length >= 2;
    return hasSurface || hasLayoutIdentity;
  }

  function analyzeCandidate(element) {
    const rect = element.getBoundingClientRect();
    if (!isUsableRect(rect)) return null;
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return null;

    return {
      element,
      style,
      selectionPriority: selectionPriority(element, style),
      rect: {
        x: round(rect.x),
        y: round(rect.y),
        width: round(rect.width),
        height: round(rect.height)
      }
    };
  }

  function toDescriptor(candidate, index) {
    const { element, style, rect, selectionPriority } = candidate;
    return {
      id: `el-${index + 1}`,
      tag: element.tagName.toLowerCase(),
      role: element.getAttribute("role") || implicitRole(element),
      selectionPriority,
      label: labelFor(element),
      selector: selectorFor(element),
      rect,
      style: {
        display: style.display,
        position: style.position,
        backgroundColor: style.backgroundColor,
        borderRadius: style.borderRadius,
        color: style.color,
        fontSize: style.fontSize,
        zIndex: style.zIndex
      }
    };
  }

  function selectionPriority(element, style) {
    if (element.matches('button, a[href], input, textarea, select, [role="button"], [role="link"]')) return 3;
    if (element.matches("img, video, [data-testid], [data-test]") || style.cursor === "pointer" || element.onclick) return 2;
    if (element.matches("header, nav, main, aside, footer, section, article, dialog, form, table, [role]")) return 1;
    return 0;
  }

  function isUsableRect(rect) {
    return rect.width >= 24 && rect.height >= 18 &&
      rect.right > 0 && rect.bottom > 0 &&
      rect.left < window.innerWidth && rect.top < window.innerHeight &&
      rect.width <= window.innerWidth * 1.05 && rect.height <= window.innerHeight * 1.05;
  }

  function labelFor(element) {
    const direct = element.getAttribute("aria-label") ||
      element.getAttribute("title") ||
      element.getAttribute("alt") ||
      element.getAttribute("placeholder") ||
      element.getAttribute("name");
    const text = direct || element.innerText || element.textContent || element.tagName;
    return text.replace(/\s+/g, " ").trim().slice(0, 80) || element.tagName.toLowerCase();
  }

  function selectorFor(element) {
    if (element.id) return `#${CSS.escape(element.id)}`;
    for (const attr of ["data-testid", "data-test", "aria-label", "name"]) {
      const value = element.getAttribute(attr);
      if (value) {
        const candidate = `${element.tagName.toLowerCase()}[${attr}="${CSS.escape(value)}"]`;
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      }
    }

    const parts = [];
    let current = element;
    while (current && current !== document.body && parts.length < 5) {
      let part = current.tagName.toLowerCase();
      const usefulClass = [...current.classList]
        .find((name) => !/^(active|selected|hover|focus|css-|sc-)/i.test(name) && name.length < 48);
      if (usefulClass) part += `.${CSS.escape(usefulClass)}`;
      const siblings = current.parentElement
        ? [...current.parentElement.children].filter((child) => child.tagName === current.tagName)
        : [];
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      parts.unshift(part);
      const candidate = parts.join(" > ");
      if (document.querySelectorAll(candidate).length === 1) return candidate;
      current = current.parentElement;
    }
    return parts.join(" > ");
  }

  function implicitRole(element) {
    const roles = { BUTTON: "button", A: "link", INPUT: "input", IMG: "image", NAV: "navigation", MAIN: "main" };
    return roles[element.tagName] || "component";
  }

  function round(value) {
    return Math.round(value * 10) / 10;
  }
})();
