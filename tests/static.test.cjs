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
    "editor.html",
    "interaction-policy.js",
    "request-manifest.js"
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
  assert.match(editor, /type: "pending-select"/);
  assert.match(editor, /hasCrossedDragThreshold/);
  assert.match(editor, /pointerIntent\(state\.toolMode/);
  assert.match(editor, /const threshold = 6 \/ state\.scale/);
  assert.match(html, /data-tool-mode="smart"/);
  assert.match(html, /data-tool-mode="select"/);
  assert.match(html, /data-tool-mode="move"/);
  assert.match(html, /interaction-policy\.js/);
  assert.match(html, /request-manifest\.js/);
  assert.match(styles, /\.slide\.smart-tool-mode/);
  assert.match(styles, /\.slide\.select-tool-mode/);
  assert.match(styles, /\.slide\.move-tool-mode/);
  assert.match(editor, /state\.controlPressed/);
  assert.match(html, /id="base-canvas"/);
  assert.match(editor, /event\.key\.toLowerCase\(\) === "s" && state\.toolMode === "box"\) setToolMode\(state\.previousToolMode, false\)/);
  assert.match(editor, /function renderBaseCanvas/);
  assert.match(html, /class="mode-hud"/);
  assert.match(editor, /addEventListener\("dblclick", onObjectDoubleClick\)/);
  assert.match(editor, /function onObjectDoubleClick/);
  assert.match(editor, /nextOverlappingId/);
  assert.match(editor, /state\.selection\.has\(item\.id\).*addHandles/s);
  assert.match(editor, /function resizeSelection/);
  assert.match(editor, /sourceAfter\.width \/ action\.sourceInitial\.width/);
  assert.match(editor, /cycle: event\.altKey/);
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
  assert.match(collector, /strategy: "role-and-accessible-name"/);
  assert.match(collector, /selectorMatchCount/);
  assert.match(collector, /xpathMatchCount/);
  assert.match(collector, /function xpathFor/);
  assert.match(collector, /function xpathLiteral/);
  assert.match(collector, /document\.evaluate\(xpath/);
  assert.match(collector, /fallbackSelectors/);
  assert.match(collector, /containerContext/);
  assert.match(collector, /function accessibleNameFor/);
  assert.match(collector, /querySelectorAll\("span, svg"\).*filter\(isCompactVisualControl\)/);
  assert.match(collector, /function isCompactVisualControl/);
  assert.match(collector, /const minimumWidth = compact \? 8 : 24/);
  assert.match(collector, /if \(isInteractiveControl\(element, style\)\) return 4/);
});

test("annotations have draggable free-form pointer targets", () => {
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const styles = fs.readFileSync(path.join(root, "editor.css"), "utf8");
  const manifest = fs.readFileSync(path.join(root, "request-manifest.js"), "utf8");
  assert.match(editor, /className = "annotation-pointer-handle"/);
  assert.match(editor, /function startNoteTargetMove/);
  assert.match(editor, /type: "note-target-move"/);
  assert.match(editor, /ensureNotePointers\(item, note\)/);
  assert.match(editor, /event\.ctrlKey \|\| event\.metaKey/);
  assert.match(editor, /note\.pointers\.push\(movingPointer\)/);
  assert.match(editor, /function copyActiveNote/);
  assert.match(editor, /function pasteCopiedNote/);
  assert.match(editor, /addEventListener\("copy", onCopyNote\)/);
  assert.match(editor, /addEventListener\("paste", onPasteNote\)/);
  assert.match(editor, /application\/x-layoutlens-note/);
  assert.match(styles, /\.annotation-pointer-handle\s*\{/);
  assert.match(manifest, /mode: "freeform"/);
  assert.match(editor, /header\.innerHTML = `<span>NOTE<\/span>/);
  assert.doesNotMatch(editor, /NOTE → \$\{escapeHtml\(item\.label\)\}/);
});

test("export prompt concisely declares artifact authority", () => {
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const manifest = fs.readFileSync(path.join(root, "request-manifest.js"), "utf8");
  assert.match(editor, /changes\.json.*authoritative/);
  assert.match(editor, /annotated\.png.*note targets/);
  assert.match(editor, /target\.png.*visual preview/);
  assert.match(manifest, /primary: "changes\.json"/);
  assert.match(manifest, /schemaVersion: 3/);
});

test("Export to Codex uses a reusable Documents request library", () => {
  const html = fs.readFileSync(path.join(root, "editor.html"), "utf8");
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const styles = fs.readFileSync(path.join(root, "editor.css"), "utf8");
  assert.match(html, /id="workspace-dialog"/);
  assert.match(html, /Connect your LayoutLens Requests folder/);
  assert.match(html, /<code>Documents\/LayoutLens Requests\/ui-request-\[date\]\/<\/code>/);
  assert.match(html, /Nothing is uploaded by LayoutLens/);
  assert.match(html, /project must already be open in Codex/i);
  assert.match(editor, /addEventListener\("click", openWorkspaceDialog\)/);
  assert.match(editor, /error\?\.name === "AbortError"/);
  assert.match(html, /may ask again if Chrome loses permission/i);
  assert.match(editor, /startIn: "documents"/);
  assert.match(editor, /id: "layoutlens-request-library"/);
  assert.match(editor, /requestLibraryStore/);
  assert.match(editor, /queryPermission\(options\)/);
  assert.match(editor, /requestPermission\(options\)/);
  assert.match(editor, /INVALID_REQUEST_LIBRARY/);
  assert.match(html, /id="export-codex-label">Export to Codex/);
  assert.match(editor, /ui\["export-codex-label"\]\.textContent = "Preparing…"/);
  assert.match(editor, /ui\["export-codex-label"\]\.textContent = "Export to Codex"/);
  assert.doesNotMatch(editor, /ui\["export-codex"\]\.textContent/);
  const workspaceExport = fs.readFileSync(path.join(root, "workspace-export.js"), "utf8");
  assert.doesNotMatch(workspaceExport, /displayPath/);
  assert.match(workspaceExport, /writtenFile\.size !== expected\.data\.byteLength/);
  assert.match(workspaceExport, /REQUEST_LIBRARY_NAME = "LayoutLens Requests"/);
  assert.match(workspaceExport, /requestLibrary\.getDirectoryHandle\(requestName/);
  assert.match(editor, /Saved and verified/);
  assert.match(editor, /Documents > \$\{saved\.documentsRelativePath\}/);
  assert.match(editor, /promptLocation\(selectedLocation\)/);
  assert.match(workspaceExport, /current user's Documents folder/);
  assert.match(workspaceExport, /do not search the entire drive/);
  assert.doesNotMatch(workspaceExport, /Project root:|selected folder/);
  assert.ok(html.indexOf('id="export-codex"') > html.indexOf("</nav>"), "Export to Codex should sit outside the top ribbon");
  assert.match(styles, /\.codex-actions\s*\{[^}]*position:\s*fixed/);
  assert.match(styles, /\.codex-export\s*\{[^}]*background:\s*#0b0b0b;[^}]*color:\s*#fff/);
  assert.match(html, /id="guide-toggle"[^>]*aria-controls="quick-guide"/);
  assert.match(html, /id="quick-guide"[^>]*hidden/);
  assert.match(editor, /function toggleQuickGuide/);
  assert.match(editor, /function closeQuickGuide/);
});

test("every visible editing button is connected to a supported command or action", () => {
  const html = fs.readFileSync(path.join(root, "editor.html"), "utf8");
  const editor = fs.readFileSync(path.join(root, "editor.js"), "utf8");
  const commands = [...html.matchAll(/data-command="([^"]+)"/g)].map((match) => match[1]);
  const selectionCommands = [...html.matchAll(/data-selection-command="([^"]+)"/g)].map((match) => match[1]);

  assert.deepEqual(commands, [
    "undo", "redo", "duplicate", "hide", "reset",
    "align-left", "align-center", "align-right", "align-top", "align-middle", "align-bottom",
    "distribute-h", "distribute-v"
  ]);
  assert.deepEqual(selectionCommands, ["hide", "duplicate", "reset", "note", "parent"]);
  assert.match(editor, /if \(command === "undo" \|\| command === "redo"\)/);
  assert.match(editor, /if \(command === "duplicate"\) return duplicateSelection\(\)/);
  assert.match(editor, /if \(command === "hide"\)/);
  assert.match(editor, /else if \(command === "reset"\)/);
  assert.match(editor, /else if \(command\.startsWith\("align-"\)\)/);
  assert.match(editor, /command === "distribute-h" \|\| command === "distribute-v"/);
  assert.match(editor, /if \(command === "note"\) addNoteToSelection\(\)/);
  assert.match(editor, /else if \(command === "parent"\) selectParent\(\)/);
});
