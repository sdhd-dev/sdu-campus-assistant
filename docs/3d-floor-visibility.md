# 3D floor visibility and recovery

Base: `origin/main` at `4a6fa773ec3e7db43e7f3aee553bbcd1601d9ac1` (includes PR #21 and the integrated v46 model). Branch: `codex/fix-3d-floor-visibility`. No merge is performed by this work.

## Confirmed cause and changes

The supplied model already contains the campus parts. Independent wing, entrance and Block H floor filters could disagree, and the old reset changed only the camera. Barrel A–D parts carry floor 1 metadata, so choosing another floor excluded them. Floor changes also discarded the selected room, while the SVG selection outline could remain on a hidden floor.

- One validated floor setting now drives all three internal controls, room overlays and geometry filtering. Shared, untagged structure remains visible. Generic third-floor metadata matches both existing 3A and 3B choices; basement zero is preserved in messages.
- **Show All Floors**, available in Campus Tour and the standalone viewer, restores the campus overview including Barrel A–D. It clears block isolation and restores the usual visible detail layers. **Reset View** also exits room walk mode and restores the overview camera.
- A floor change retains the selected room ID and route endpoints. Its highlight and Enter Room action are available when its floor is visible again. Entering a room temporarily uses that room's floor; exiting restores the preceding floor setting.
- The React floor selector follows viewer changes. Navigator keeps its own floor, so the 3D all-floors choice does not empty the 2D atlas. A model-room selection now drives the detail/photo target and Enter Room action instead of an earlier API search result.
- Floor changes recompute visibility from the original metadata on every draw. They do not remove parts or alter vertex buffers. Invalid floor commands are ignored.

## Model preservation and limits

All 8,709 supplied parts remain in the model. SHA-256 regression checks in `frontend/src/map/viewerGeometry.test.js` compare the complete `DATA`, `SURFACE_FILES` and `ROOM_FLOORS` declarations against the base commit. These protect embedded meshes, room identifiers/coordinates and textures. The room atlas, route graph and backend have no changes.

All Floors means the campus overview using existing display defaults: ceilings remain off and wall cutaway remains on for readability. Detached room interiors whose campus placement is unknown remain available through room selection rather than being displayed as fabricated campus geometry. The supplied floors share some demonstration elevations; this change does not reposition or stack them. No geometry is recreated, surveyed or newly verified, including provisional Block D rooms.

The new `floor-visibility.js` must be served beside `index.html`; Vite copies both from `public/campus/3d` during the normal build.

## Validation

From the repository root in PowerShell:

```powershell
npm --prefix frontend test
npm --prefix frontend run build
$env:PLAYWRIGHT_CHANNEL = 'chrome' # or omit for installed Playwright Chromium
npm --prefix frontend run test:e2e
```

Final results on 2026-12-04: **30 unit tests passed; production build passed; 18 browser tests passed** (1.8 minutes) at 360, 390 and 1280 pixel widths. New coverage cycles basement, 1, 2, 3A, 3B and 4 repeatedly, checks synchronized controls and shared corridors, restores the identical visible-part set with all four barrels, and checks highlight recovery, room entry/exit, route retention and Reset View. WebGL pixel readback checks actual rendering after reset. Screenshots are written to ignored `frontend/.local/playwright/floors-restored-<width>.png`; the phone and desktop captures were visually inspected.

The final run has no failed checks. During development, initial test import paths were corrected; one overlapping browser-suite launch could not acquire preview port 4173 and was rerun serially. `git diff --check` passes. The latest main still matches the base above, so integration required no merge and produced no conflicts.

Browser tests use the real bundled model with API fixtures. They do not establish real-database upload/moderation behavior. Backend code is unchanged and backend tests are not rerun for this frontend-only fix. Phone widths are tested in desktop Chrome with software WebGL; physical Android/iPhone devices, touch gestures and Safari remain manual acceptance checks.

For device acceptance, open Campus Tour, cycle every floor, select a room, change away and back, enter/exit, then use Show All Floors and Reset View. Confirm Barrel A–D return, the route endpoints persist and the controls remain usable in portrait and landscape.
