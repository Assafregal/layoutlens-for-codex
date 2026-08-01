# LayoutLens for Codex

LayoutLens is a dependency-free Chrome extension that turns visual UI edits into an implementation-ready request for Codex.

## Watch the demo

[LayoutLens — Turn Any App Screen into an Editable UI for Codex](https://www.youtube.com/watch?v=UQ_lXqltdDI)

It captures the current browser viewport, discovers meaningful components from the live DOM, lets you rearrange them with PowerPoint-style controls, and exports:

- `before.png` — the original viewport
- `target.png` — the visually edited result
- `changes.json` — CSS selectors, XPath locators, before/after geometry, notes, and actions
- `prompt.md` — a ready-made Codex implementation prompt

## Install in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Choose the cloned `layoutlens-for-codex` repository folder.
5. Pin **LayoutLens for Codex** to the Chrome toolbar.

No build or package installation is required.

## Use it

1. Open your app at the exact viewport you want to redesign.
2. Click the LayoutLens extension, then **Edit this page**.
3. Select components on the canvas or in the left Components panel.
4. Move, resize, rotate, duplicate, hide, align, distribute, or annotate them.
5. Click the always-visible black **Export to Codex** button in the bottom-right corner.
   The nearby **i** button opens a short guide with the editor’s mouse controls and keyboard shortcuts.
6. The first time you export, create or select `LayoutLens Requests` inside your Documents folder. Chrome remembers that folder handle for later exports when permission remains available.
7. LayoutLens saves each request under `Documents/LayoutLens Requests/ui-request-[date]/` and copies a prompt that tells Codex how to resolve the operating system's Documents location directly.
8. Open the project you want to edit in Codex, press **Ctrl+V**, and press **Enter**.

If Chrome cannot write to `LayoutLens Requests`, LayoutLens downloads the same request as a ZIP and copies a prompt asking Codex to inspect the attached ZIP.

## Familiar editing controls

| Action | Control |
| --- | --- |
| Smart select or move | A (default); click to select, drag an already-selected component to move |
| Select-only override | V |
| Move-only override | M |
| Add/remove from selection | Ctrl+click or Shift+click |
| Temporarily use Box Select cursor | Hold S |
| Return to the previous tool | Release S |
| Select fully enclosed components | Drag empty space left-to-right (blue) |
| Select every touched component | Drag empty space right-to-left (green) |
| Cycle overlapping components | Double-click the same point repeatedly |
| Cycle nested components | Alt+click the same point repeatedly |
| Move | Drag |
| Resize | Drag a white selection handle |
| Resize multiple selected items | Ctrl/Shift-select them, then drag any selected item’s handle |
| Keep aspect ratio | Shift+resize |
| Rotate | Drag the circular handle above the selection |
| Snap rotation | Shift+rotate |
| Nudge | Arrow keys |
| Nudge by 10 px | Shift+Arrow |
| Duplicate | Ctrl+D |
| Copy and paste a note | Click its header, Ctrl+C, click the canvas, Ctrl+V |
| Add another arrow to a note | Ctrl-drag an existing arrow tip |
| Hide/delete | Delete or Backspace |
| Undo | Ctrl+Z |
| Redo | Ctrl+Y or Ctrl+Shift+Z |
| Temporarily show the original | Hold B |

The ribbon also provides PowerPoint-like alignment and distribution commands.

While S is held, the cursor becomes a crosshair and marquee selection can start directly over components—not only over empty screenshot space. Releasing S immediately restores the tool that was active before the shortcut.

Selected components receive a compact floating toolbar for Hide, Duplicate, Reset, Add note, and Parent selection. Notes are movable text boxes with one or more arrow pointers. Copied notes keep every arrow's direction when pasted at the last clicked canvas location. They are exported separately in `annotated.png`, so Codex can distinguish design instructions from UI that should actually be implemented.

Move operations snap to the viewport, nearby component edges and centers, and equal gaps between neighboring components. Original locations are filled with an interpolated four-corner background patch instead of a single flat color.

## Current scope

The DOM-aware collector works best with ordinary HTML, React, Vue, and similar web applications. It prioritizes the 180 strongest visible components—including compact styled controls—so useful child elements remain movable without overwhelming the editor.

The first version does not inspect elements inside cross-origin iframes, canvas drawings, video pixels, browser-internal pages, or WebGL scenes. Those views still appear in the screenshot, but their internal pieces are not independently movable.

The target image is a visual communication artifact, not a production layout specification. Old component regions are filled using a nearby-color approximation, so `changes.json` explicitly tells Codex to ignore compositing artifacts and implement the intent with the application’s real responsive layout primitives.

## Project structure

- `manifest.json` — Manifest V3 configuration
- `background.js` — active-tab capture and editor launch
- `collector.js` — DOM component discovery and selector generation
- `popup.*` — toolbar entry point
- `editor.*` — slide-style editor and Codex handoff
- `selection-geometry.js` — SolidWorks-style directional box-selection rules
- `zip.js` — small dependency-free ZIP writer
