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
      "dialog", "form", "table", "[role]", "[data-testid]", "[data-test]",
      "[tabindex]:not([tabindex='-1'])", "[contenteditable='true']"
    ].join(",");

    const explicit = [...document.querySelectorAll(explicitSelector)];
    const structural = [...document.querySelectorAll("div, li")].filter(isVisualContainer);
    const compactVisuals = [...document.querySelectorAll("span, svg")].filter(isCompactVisualControl);
    const candidates = [...new Set([...explicit, ...compactVisuals, ...structural])];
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
    const style = getComputedStyle(element);
    const compact = isInteractiveControl(element, style) || isCompactVisualControl(element, style, rect);
    if (!isUsableRect(rect, compact)) return null;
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
    const identity = selectorMetadata(element);
    return {
      id: `el-${index + 1}`,
      tag: element.tagName.toLowerCase(),
      role: element.getAttribute("role") || implicitRole(element),
      selectionPriority,
      label: labelFor(element),
      accessibleName: identity.accessibleName,
      selector: identity.selector,
      selectorMatchCount: identity.selectorMatchCount,
      xpath: identity.xpath,
      xpathMatchCount: identity.xpathMatchCount,
      fallbackSelectors: identity.fallbackSelectors,
      containerContext: identity.containerContext,
      selectorHints: identity.selectorHints,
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
    if (isInteractiveControl(element, style)) return 4;
    if (isCompactVisualControl(element, style)) return 3;
    if (element.matches("img, video, [data-testid], [data-test]") || style.cursor === "pointer" || element.onclick) return 2;
    if (element.matches("header, nav, main, aside, footer, section, article, dialog, form, table, [role]")) return 1;
    return 0;
  }

  function isInteractiveControl(element, style = getComputedStyle(element)) {
    return element.matches('button, a[href], input, textarea, select, summary, [role="button"], [role="link"], [role="menuitem"], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]') ||
      style.cursor === "pointer" || Boolean(element.onclick);
  }

  function isCompactVisualControl(element, style = getComputedStyle(element), rect = element.getBoundingClientRect()) {
    if (!isUsableRect(rect, true) || style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
    const text = normalizedText(element.textContent);
    const hasShortLabel = text.length > 0 && text.length <= 48;
    const hasSurface = style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
      style.backgroundImage !== "none" || parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderRadius) >= 4;
    const isControlIcon = element.matches("svg") && Boolean(element.closest('button, a[href], [role="button"], [role="link"], [tabindex]'));
    const isLeaf = element.childElementCount === 0 || element.matches("svg");
    return isLeaf && ((hasShortLabel && hasSurface) || isControlIcon || style.cursor === "pointer");
  }

  function isUsableRect(rect, compact = false) {
    const minimumWidth = compact ? 8 : 24;
    const minimumHeight = compact ? 8 : 18;
    return rect.width >= minimumWidth && rect.height >= minimumHeight &&
      rect.right > 0 && rect.bottom > 0 &&
      rect.left < window.innerWidth && rect.top < window.innerHeight &&
      rect.width <= window.innerWidth * 1.05 && rect.height <= window.innerHeight * 1.05;
  }

  function labelFor(element) {
    return accessibleNameFor(element) || normalizedText(element.innerText || element.textContent || element.tagName) || element.tagName.toLowerCase();
  }

  function selectorMetadata(element) {
    const role = element.getAttribute("role") || implicitRole(element);
    const accessibleName = accessibleNameFor(element);
    const containerContext = containerFor(element);
    const candidates = cssSelectorCandidates(element);
    const preferredCss = candidates.find((candidate) => candidate.matchCount === 1) || candidates[0] || { value: element.tagName.toLowerCase(), matchCount: 0 };
    const xpath = xpathFor(element);
    const xpathMatchCount = xpathCount(xpath);
    const fallbackSelectors = candidates
      .filter((candidate) => candidate.value !== preferredCss.value)
      .slice(0, 5)
      .map((candidate) => ({ selector: candidate.value, matchCount: candidate.matchCount }));
    return {
      accessibleName: accessibleName || null,
      selector: preferredCss.value,
      selectorMatchCount: preferredCss.matchCount,
      xpath,
      xpathMatchCount,
      fallbackSelectors,
      containerContext,
      selectorHints: {
        preferred: accessibleName
          ? { strategy: "role-and-accessible-name", role, accessibleName, container: containerContext }
          : { strategy: "css", selector: preferredCss.value },
        css: { selector: preferredCss.value, matchCount: preferredCss.matchCount },
        xpath: { selector: xpath, matchCount: xpathMatchCount },
        fallbacks: fallbackSelectors
      }
    };
  }

  function cssSelectorCandidates(element) {
    const candidates = [];
    const add = (value) => {
      if (!value || candidates.some((candidate) => candidate.value === value)) return;
      candidates.push({ value, matchCount: selectorCount(value) });
    };
    const tag = element.tagName.toLowerCase();
    if (element.id) add(`#${CSS.escape(element.id)}`);
    for (const attr of ["data-testid", "data-test", "aria-label", "name", "title"]) {
      const value = element.getAttribute(attr);
      if (value) add(`${tag}[${attr}="${cssAttributeValue(value)}"]`);
    }
    for (const name of usefulClasses(element).slice(0, 2)) add(`${tag}.${CSS.escape(name)}`);

    const container = closestMeaningfulContainer(element);
    const containerSelector = container ? stableSelectorFor(container) : null;
    if (containerSelector) {
      for (const candidate of [...candidates]) add(`${containerSelector} ${candidate.value}`);
    }

    const parts = [];
    let current = element;
    while (current && current !== document.body && parts.length < 5) {
      let part = current.tagName.toLowerCase();
      const usefulClass = usefulClasses(current)[0];
      if (usefulClass) part += `.${CSS.escape(usefulClass)}`;
      const siblings = current.parentElement
        ? [...current.parentElement.children].filter((child) => child.tagName === current.tagName)
        : [];
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      parts.unshift(part);
      add(parts.join(" > "));
      current = current.parentElement;
    }
    return candidates;
  }

  function containerFor(element) {
    const container = closestMeaningfulContainer(element);
    if (!container) return null;
    const selector = stableSelectorFor(container);
    const xpath = xpathFor(container);
    const accessibleName = accessibleNameFor(container) || null;
    const heading = container.querySelector("h1, h2, h3, h4, h5, h6");
    return {
      tag: container.tagName.toLowerCase(),
      role: container.getAttribute("role") || implicitRole(container),
      accessibleName,
      label: accessibleName || normalizedText(heading?.textContent).slice(0, 120) || null,
      selector,
      selectorMatchCount: selector ? selectorCount(selector) : 0,
      xpath,
      xpathMatchCount: xpathCount(xpath)
    };
  }

  function closestMeaningfulContainer(element) {
    let current = element.parentElement;
    while (current && current !== document.body) {
      if (current.matches("section, article, main, nav, aside, form, dialog, [role], [aria-label], [aria-labelledby], [data-testid], [data-test]")) return current;
      current = current.parentElement;
    }
    return null;
  }

  function stableSelectorFor(element) {
    if (element.id) return `#${CSS.escape(element.id)}`;
    const tag = element.tagName.toLowerCase();
    for (const attr of ["data-testid", "data-test", "aria-label", "name"]) {
      const value = element.getAttribute(attr);
      if (value) return `${tag}[${attr}="${cssAttributeValue(value)}"]`;
    }
    const usefulClass = usefulClasses(element)[0];
    return usefulClass ? `${tag}.${CSS.escape(usefulClass)}` : tag;
  }

  function usefulClasses(element) {
    return [...element.classList].filter((name) => !/^(active|selected|hover|focus|css-|sc-)/i.test(name) && name.length < 48);
  }

  function accessibleNameFor(element) {
    const labelledBy = (element.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .map((node) => normalizedText(node.textContent))
      .filter(Boolean)
      .join(" ");
    const associatedLabel = element.labels ? [...element.labels].map((label) => normalizedText(label.textContent)).filter(Boolean).join(" ") : "";
    const direct = element.getAttribute("aria-label") || labelledBy || associatedLabel ||
      element.getAttribute("alt") || element.getAttribute("title") || element.getAttribute("placeholder") || element.getAttribute("name");
    const text = direct || (element.matches("button, a[href], [role='button'], [role='link'], summary") ? element.innerText || element.textContent : "");
    return normalizedText(text).slice(0, 120);
  }

  function normalizedText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function cssAttributeValue(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
  }

  function xpathFor(element) {
    if (!(element instanceof Element)) return null;
    if (element.id) {
      const byId = `//*[@id=${xpathLiteral(element.id)}]`;
      if (xpathCount(byId) === 1) return byId;
    }
    const tag = element.tagName.toLowerCase();
    for (const attr of ["data-testid", "data-test", "aria-label", "name", "title"]) {
      const value = element.getAttribute(attr);
      if (!value) continue;
      const byAttribute = `//${tag}[@${attr}=${xpathLiteral(value)}]`;
      if (xpathCount(byAttribute) === 1) return byAttribute;
    }
    const parts = [];
    let current = element;
    while (current instanceof Element) {
      const currentTag = current.tagName.toLowerCase();
      const siblings = current.parentElement
        ? [...current.parentElement.children].filter((sibling) => sibling.tagName === current.tagName)
        : [];
      const position = siblings.length > 1 ? `[${siblings.indexOf(current) + 1}]` : "";
      parts.unshift(`${currentTag}${position}`);
      current = current.parentElement;
    }
    return `/${parts.join("/")}`;
  }

  function xpathLiteral(value) {
    const text = String(value);
    if (!text.includes("'")) return `'${text}'`;
    if (!text.includes('"')) return `"${text}"`;
    return `concat(${text.split("'").map((part) => `'${part}'`).join(', "\'", ')})`;
  }

  function xpathCount(xpath) {
    if (!xpath) return 0;
    try {
      return document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength;
    } catch {
      return 0;
    }
  }

  function selectorCount(selector) {
    try { return document.querySelectorAll(selector).length; }
    catch { return 0; }
  }

  function implicitRole(element) {
    const roles = {
      BUTTON: "button", A: "link", INPUT: "input", IMG: "image", NAV: "navigation", MAIN: "main",
      SECTION: "section", ARTICLE: "article", ASIDE: "complementary", FORM: "form", HEADER: "banner", FOOTER: "contentinfo"
    };
    return roles[element.tagName] || "component";
  }

  function round(value) {
    return Math.round(value * 10) / 10;
  }
})();
