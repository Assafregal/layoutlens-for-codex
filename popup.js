const button = document.querySelector("#capture");
const status = document.querySelector("#status");

button.addEventListener("click", async () => {
  button.disabled = true;
  button.textContent = "Capturing…";
  status.textContent = "";
  try {
    const response = await chrome.runtime.sendMessage({ type: "LAYOUTLENS_CAPTURE" });
    if (!response?.ok) throw new Error(response?.error || "Capture failed.");
    button.textContent = `Found ${response.elementCount} components`;
    setTimeout(() => window.close(), 350);
  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
    button.textContent = "Try again";
  }
});
