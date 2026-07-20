const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

test("manifest references files that exist", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const referenced = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    "collector.js",
    "editor.html"
  ];
  for (const file of referenced) {
    assert.equal(fs.existsSync(path.join(root, file)), true, `${file} should exist`);
  }
});

test("HTML entry points reference local assets that exist", () => {
  for (const htmlFile of ["popup.html", "editor.html"]) {
    const html = fs.readFileSync(path.join(root, htmlFile), "utf8");
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map((match) => match[1].split("?")[0])
      .filter((asset) => !asset.startsWith("#"));
    for (const asset of assets) {
      assert.equal(fs.existsSync(path.join(root, asset)), true, `${htmlFile} references missing ${asset}`);
    }
  }
});

test("extension has no remotely hosted runtime assets", () => {
  const files = ["manifest.json", "popup.html", "editor.html"];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /https?:\/\//, `${file} should remain self-contained`);
  }
});

test("move gestures cannot duplicate and origin covers sit above the screenshot", () => {
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const styles = fs.readFileSync(path.join(root, "editor.css"), "utf8");
  assert.doesNotMatch(editor, /event\.altKey[\s\S]{0,180}duplicateSelection/);
  assert.match(styles, /#base-canvas\s*\{[^}]*z-index:\s*0/);
  assert.match(styles, /#masks\s*\{[^}]*z-index:\s*1/);
  assert.match(styles, /#objects\s*\{[^}]*z-index:\s*2/);
});

test("editor chrome overlays the full canvas and contains no captured-page heading", () => {
  const html = fs.readFileSync(path.join(root, "editor.html"), "utf8");
  const styles = fs.readFileSync(path.join(root, "editor.css"), "utf8");
  assert.doesNotMatch(html, /id="page-(?:title|url)"/);
  assert.match(styles, /\.workspace\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0/);
  assert.match(styles, /\.ribbon\s*\{[^}]*position:\s*fixed/);
  assert.match(styles, /\.layers-panel, \.format-panel\s*\{[^}]*position:\s*fixed/);
});

test("smart minimal editor features are wired into the visual workspace", () => {
  const html = fs.readFileSync(path.join(root, "editor.html"), "utf8");
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const styles = fs.readFileSync(path.join(root, "editor.css"), "utf8");
  assert.match(html, /id="selection-toolbar"/);
  assert.match(html, /id="annotation-arrows"/);
  assert.match(editor, /function cycleItemAtPoint/);
  assert.match(editor, /classList\.add\("show-before"\)/);
  assert.match(editor, /name: "annotated\.png"/);
  assert.match(editor, /function createRemovalPatch/);
  assert.doesNotMatch(editor, /addEventListener\("keyup",\s*onKeyUp\)/);
  assert.match(editor, /addEventListener\("keyup",\s*\(event\)\s*=>/);
  assert.match(editor, /function setToolMode/);
  assert.match(editor, /state\.controlPressed/);
  assert.match(html, /id="base-canvas"/);
  assert.match(editor, /event\.key\.toLowerCase\(\) === "s"\) setToolMode\("move", false\)/);
  assert.match(editor, /function renderBaseCanvas/);
  assert.match(html, /class="mode-hud"/);
  assert.match(html, /data-edge="top"/);
  assert.match(html, /data-edge="left"/);
  assert.match(html, /data-edge="right"/);
  assert.match(editor, /function renderCommandStates/);
  assert.match(editor, /!editingText && \(event\.ctrlKey \|\| event\.metaKey\) && event\.key\.toLowerCase\(\) === "z"/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(styles, /\.edge-handle\s*\{[^}]*pointer-events/);
});

test("collector preserves interactive controls before applying its candidate limit", () => {
  const collector = fs.readFileSync(path.join(root, "collector.js"), "utf8");
  assert.match(collector, /function selectionPriority/);
  assert.match(collector, /selectionPriority - a\.selectionPriority/);
  assert.match(collector, /button, a\[href\], input, textarea, select/);
  assert.match(collector, /item\.selectionPriority > existing\.selectionPriority/);
  assert.match(collector, /candidates\.map\(analyzeCandidate\)/);
  assert.match(collector, /\.slice\(0, 180\)[\s\S]{0,180}toDescriptor/);
  assert.doesNotMatch(collector, /candidates\.map\(toDescriptor\)/);
});

test("Send to Codex explains project-folder access before opening Explorer", () => {
  const html = fs.readFileSync(path.join(root, "editor.html"), "utf8");
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const styles = fs.readFileSync(path.join(root, "editor.css"), "utf8");
  assert.match(html, /id="workspace-dialog"/);
  assert.match(html, /Choose the project Codex should edit/);
  assert.match(html, /\.codex\/ui-requests\/ui-request-\[date\]\//);
  assert.match(html, /Nothing is uploaded by LayoutLens/);
  assert.match(editor, /addEventListener\("click", openWorkspaceDialog\)/);
  assert.match(editor, /error\?\.name === "AbortError"/);
  assert.match(html, /will ask every time/i);
  assert.match(editor, /startIn: previous \|\| "documents"/);
  assert.doesNotMatch(editor, /queryPermission\(options\)/);
  const workspaceExport = fs.readFileSync(path.join(root, "workspace-export.js"), "utf8");
  assert.match(workspaceExport, /writtenFile\.size !== expected\.data\.byteLength/);
  assert.match(editor, /Saved and verified/);
  assert.match(editor, /inside the selected project folder/);
  assert.ok(html.indexOf('id="export-codex"') > html.indexOf("</nav>"), "Export to Codex should sit outside the top ribbon");
  assert.match(styles, /\.codex-actions\s*\{[^}]*position:\s*fixed/);
  assert.match(styles, /\.codex-export\s*\{[^}]*background:\s*#0b0b0b;[^}]*color:\s*#fff/);
  assert.match(html, /id="guide-toggle"[^>]*aria-controls="quick-guide"/);
  assert.match(html, /id="quick-guide"[^>]*hidden/);
  assert.match(editor, /function toggleQuickGuide/);
  assert.match(editor, /function closeQuickGuide/);
});
