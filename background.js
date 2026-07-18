const SESSION_KEY = "layoutlensCurrentSession";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "LAYOUTLENS_CAPTURE") return;

  captureCurrentPage()
    .then((session) => sendResponse({ ok: true, elementCount: session.elements.length }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));

  return true;
});

async function captureCurrentPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.windowId) throw new Error("No active browser tab was found.");
  if (!/^https?:\/\//.test(tab.url || "")) {
    throw new Error("Open a normal web page first. Chrome internal pages cannot be captured.");
  }

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["collector.js"]
  });

  const page = await chrome.tabs.sendMessage(tab.id, { type: "LAYOUTLENS_COLLECT" });
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  const session = {
    id: crypto.randomUUID(),
    capturedAt: new Date().toISOString(),
    screenshot,
    title: tab.title || "Untitled page",
    url: tab.url,
    ...page
  };

  await chrome.storage.local.set({ [SESSION_KEY]: session });
  await chrome.tabs.create({ url: chrome.runtime.getURL("editor.html") });
  return session;
}
