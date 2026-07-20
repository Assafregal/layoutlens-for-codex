const button = document.querySelector("#capture");
const status = document.querySelector("#status");

button.addEventListener("click", async () => {
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Scanning visible UI…";
  status.textContent = "The editor will open automatically when the capture is ready.";
  try {
    const response = await chrome.runtime.sendMessage({ type: "LAYOUTLENS_CAPTURE" });
    if (!response?.ok) throw new Error(response?.error || "Capture failed.");
    button.textContent = `Found ${response.elementCount} components`;
    setTimeout(() => window.close(), 350);
  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
    button.textContent = "Try again";
  } finally {
    button.removeAttribute("aria-busy");
  }
});
