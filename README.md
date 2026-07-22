# LayoutLens for Codex

LayoutLens is a dependency-free Chrome extension that turns visual UI edits into an implementation-ready request for Codex.

## Watch the demo

[LayoutLens — Turn Any App Screen into an Editable UI for Codex](https://www.youtube.com/watch?v=UQ_lXqltdDI)

It captures the current browser viewport, discovers meaningful components from the live DOM, lets you rearrange them with PowerPoint-style controls, and exports:

- `before.png` — the original viewport
- `target.png` — the visually edited result
- `changes.json` — selectors, before/after geometry, notes, and actions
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
6. LayoutLens explains why it needs a project folder and what it will save. Choose **Choose project folder** or **Download ZIP instead**.
7. In Explorer, choose the root folder of the repository you want Codex to edit—the folder containing source files such as `package.json`, `src`, or `.git`.
8. LayoutLens saves the request under `.codex/ui-requests/…` and copies its prompt.
9. Return to Codex, press **Ctrl+V**, and press **Enter**.

If Chrome cannot write to the chosen repository, LayoutLens downloads the same request as a ZIP and copies a prompt asking Codex to inspect the attached ZIP.

## Familiar editing controls

| Action | Control |
| --- | --- |
| Add/remove from selection | Ctrl+click or Shift+click |
| Temporarily use Box Select cursor | Hold S |
| Return to Move cursor | Release S |
| Select fully enclosed components | Drag empty space left-to-right (blue) |
| Select every touched component | Drag empty space right-to-left (green) |
| Cycle nested components | Click the same point repeatedly |
| Move | Drag |
| Resize | Drag a white selection handle |
| Keep aspect ratio | Shift+resize |
| Rotate | Drag the circular handle above the selection |
| Snap rotation | Shift+rotate |
| Nudge | Arrow keys |
| Nudge by 10 px | Shift+Arrow |
| Duplicate | Ctrl+D |
| Hide/delete | Delete or Backspace |
| Undo | Ctrl+Z |
| Redo | Ctrl+Y or Ctrl+Shift+Z |
| Temporarily show the original | Hold B |

The ribbon also provides PowerPoint-like alignment and distribution commands.

While S is held, the cursor becomes a crosshair and marquee selection can start directly over components—not only over empty screenshot space. Releasing S immediately restores the Move cursor so you can drag the selected group.

Selected components receive a compact floating toolbar for Hide, Duplicate, Reset, Add note, and Parent selection. Notes are movable text boxes with arrow pointers. They are exported separately in `annotated.png`, so Codex can distinguish design instructions from UI that should actually be implemented.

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
