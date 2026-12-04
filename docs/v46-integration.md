# Complete v46 integration with PR #18

Integration verification completed 2026-12-04 (Asia/Qyzylorda).
Branch: `codex/integrate-complete-v46`; PR targets `main`. No existing PR is merged
or closed by this work. All implementation and documentation changes are isolated
on the integration branch. The source release checkouts are untouched.

## Source commits

| Source | Exact commit |
| --- | --- |
| Fetched main, containing PR #16 | `585a1b0fb2a36bf816037951b1104f1da9f6d72b` |
| Complete v46, feature/complete-campus-v46 | `a234ba5c3af1b861a0ea12dd6a9283ea73285658` |
| PR #18 head used as integration parent | `030e2666067f94a7adb1d73d1e42ab70f8599916` |
| PR #18 tested implementation commit | `5b23c0e8971aa7b874e028a497866f56b21c532b` |

The branch starts at PR #18 and merges complete v46, preserving both histories.
The merge has exactly one conflicted file, `frontend/src/MapPanel.jsx`, with three
conflict regions. Search selection combines PR #18's unique-exact matching and
stale-request cancellation with v46's atlas-code lookup and named landmarks.
Selection cleanup retains both cancellation and atlas clearing. The heading uses
Navigator/Campus Tour while retaining v46's approximate-geometry explanation.
No ours/theirs whole-file replacement was used. README, faculty metadata,
requirements and map CSS merged automatically and were then reviewed together.

## Preserved v46 implementation

The following have identical staged Git blobs to complete v46 after integration. Windows checkout CRLF line endings are normalized by Git; no geometry, data, schema or renderer content was edited:

- `frontend/public/campus/3d/index.html` (53,936,373-byte source Git blob; 53,936,727-byte Windows asset; original standalone renderer, embedded interface, geometry and room entry/exit).
- `frontend/src/map/roomAtlas.json` (242 entries, including original technical IDs and four explicitly provisional D201-D204 placeholders).
- `backend/campus/data/3d_room_atlas.json` (218 seedable records).
- `frontend/src/map/CampusMap.jsx` (room outlines, clipping paths, floor filtering and route overlay).
- `backend/campus/models.py` and every campus migration, including `0011`, `0012` and `0013`.
- The v46 upload and description React components.

No file is deleted or renamed relative to main. Known world coordinates, room
identifiers and supplied geometry are unchanged. D201-D204 remain provisional,
with null world geometry; no surveyed shapes were fabricated. The route graph,
photo API, description API, moderation admin and seed command remain present;
targeted corrections below make them work with the verified improvements.

## Integration corrections

- **Real Tour routing:** `#tour` and `#/tour` now open the real viewer, replacing PR #18's planned screen. Existing `#map` / `#/map` links work. Tool switching preserves selection and route endpoints; searching while in Tour remains in Tour.
- **Search:** backend exact-match metadata and deterministic selection remain. Atlas-only rooms can still be located by code before seeding; the UI explains when a database record is needed for uploads/descriptions. Supplied named-landmark fallback remains when the database has no result.
- **Routes:** after Show route, changing either room input recalculates immediately. Unknown endpoints clear the old line rather than silently reusing a previous room. Reloading the selected record during a Tour switch does not overwrite an explicitly entered destination. Route photo records are cleared while replacement data loads.
- **Identity:** room lookup tries the exact technical ID first, then tolerates formatting separators for ordinary codes. This preserves IDs such as `I0-robotics`. Django numbering accepts existing basement IDs `D011` and `F001`, allowing all 218 seed records to synchronize without renumbering or deleting existing rooms.
- **Seed provenance:** generated 3D descriptions are English and explicitly provisional. Empty/allowlisted generated text can be updated; manually entered descriptions and all existing primary keys survive repeat seeding. API provisional status recognizes 3D-atlas sources.
- **Moderation:** image delivery checks owner/approval/reviewer authorization and uses a no-store API URL. The development raw media route was removed. Moderation actions explicitly require model change permission. The admin retains an authorized image preview. Caption/body validation and the JPEG/PNG/WebP format allowlist return controlled errors.
- **Forms and mobile:** room-target changes reset forms through stable target keys. The responsive PR #18 navigation, fetch cancellation, manifest and safe-area changes coexist with v46 floor, route, upload and viewer controls. Inputs keep usable phone sizes.
- **Dependencies:** PR #18 security pins are retained. Pillow is pinned to 13.0.0: the v46 `<13` range selected 12.3.0 with advisory findings. The [Pillow 13 release notes](https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html) document upstream security fixes; the upload pipeline and all backend tests pass on this version.

## Moderation and deployment

Back up the intended project database and install `backend/requirements.txt` before
applying the preserved migrations `0011` through `0013`. Never reset a database.
Run `seed_campus` and then `seed_3d_rooms` only when populating the provisional
atlas inventory is intended; repeat seeding preserves IDs and manual descriptions.
Keep Django and PostgreSQL as services behind the existing same-origin HTTPS API.

Set `CAMPUS_MEDIA_ROOT` to persistent private storage. Do not serve its contents
through Nginx/static hosting/object-bucket public URLs, including `/media/`.
Photo list responses use `/api/campus/photos/<id>/image/`. Approved images are
visible to signed-in campus users; pending images only to their uploader or a
user with `campus.change_campusphoto`. Django streams authorized WebP bytes with
no-store. Images stay unavailable to anonymous users. If storage/CDN offload is
added later, authorization must precede any signed or internal file redirect.

Upload limits remain 5 MiB, 24 megapixels, 64px minimum dimensions and 15 pending
images per user. Inputs are decoded and re-encoded to WebP; original metadata is
removed. Description submissions remain 15-1200 characters, with duplicate and
pending limits, and publish through administrator approval. Upload and suggestion
count limits are not a substitute for shared abuse/rate limits or concurrency
constraints; these remain backlog work.

## Frontend build

PASS: `npm --prefix frontend run build`, Vite 8.4.1, 50 modules.
Final JS 388.98kB (110.29kB gzip), CSS 38.29kB (8.95kB gzip). The large model is a
separate public HTML asset; it is requested only when Tour mounts its iframe.

## Frontend regression tests

PASS: 17 tests in five files. All 14 PR #18 regressions remain passing, plus
atlas-ID preservation, provisional geometry and route-engine checks.

## Browser checks

PASS: 12 tests, zero failures/skips, Chrome with software WebGL at widths 360,
390 and 1280. Tests exercise:

- Home search -> exact Red Hall selection, 2D highlighting and real Tour navigation.
- Immediate changes to both route endpoints, invalid endpoint clearing, destination highlighting, and route preservation/forwarding across Tour switches.
- The actual unmodified 54 MB viewer: catalog handshake, visible rendering, F107 focus, entering and exiting its room at all three sizes.
- Photo and description form submissions with the correct database room ID and CSRF header; pending-review UI feedback.

API fixtures are used in browser tests. Real PostgreSQL API behavior is covered
separately by backend tests. These checks do not establish a deployed full-stack
service, physical phone GPU behavior or Safari/iOS support. Screenshots were
reviewed and are stored under ignored `frontend/.local/playwright/`.

## Backend checks and tests

PASS: Django system check; migration drift check reports no changes.
Production check exits 0 with the existing HSTS W005/W021 warnings.
PASS: 207 tests in 62.611 seconds on PostgreSQL 16 / Python 3.12.10 / Pillow 13.
The six additional integration tests cover actual multipart re-encoding,
owner/other/reviewer image authorization, raw media rejection, approval and
rejection, CSRF/auth/input/target/pending-limit handling, and all atlas seed IDs.
All seeding/migrations ran only in the retained audit test database. The isolated
cluster was stopped successfully afterward. No existing campus DB was accessed.

## Dependency and diff checks

PASS: npm audit reports zero vulnerabilities; pip-audit reports no known
vulnerabilities. `git diff --check` passes and `git ls-files -u` is empty.
Critical v46 asset/model/migration equality was checked directly against its
source commit, not inferred from a successful build.

## Failures encountered and resolved

The original merge conflict is resolved. Early regression runs found technical
IDs being over-normalized, the basement seed incompatibility, and missing explicit
admin action permissions; all are fixed. New browser tests initially queried
inputs with datalists as textboxes instead of comboboxes; selectors were corrected.
Streaming-response test cleanup initially closed the test transaction; consuming
the test response correctly resolved it. The first Pillow scan failed on 12.3.0;
the final scan passes on 13.0.0. There are no unresolved failed final checks.

## Remaining limits

The 54 MB model has not been compressed or rebuilt, preserving source geometry.
Measure transfer, parse time and memory on real low-memory devices before release.
Some legacy standalone-viewer labels are Russian/garbled in the supplied asset;
translation needs a separate renderer-preserving pass. Provisional locations,
illustrative D201-D204 placements and conceptual routes remain explicitly
unverified. Stair/elevator placement, accessibility, real travel distances, live
SMTP/OAuth, production TLS/storage, public abuse limits and PWA offline/update
policy still need release acceptance. No source PR is merged automatically.
