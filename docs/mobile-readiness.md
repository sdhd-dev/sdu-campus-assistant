# Mobile and PWA readiness

For the combined v46 branch, see the [integration report](v46-integration.md).

The existing React/Vite app remains the client. Django/DRF and PostgreSQL remain
backend services. This branch prepares the web client; it is not a native Android
or iOS package and is not a fully offline PWA.

## Delivered behavior

- Navigator retains the existing `#map` and `#/map` links and uses the backend's room/place identifiers. Campus Tour has a separate protected `#tour` section connected to the real v46 viewer.
- Home/campus searches and Navigator automatically select the unique exact mapped result even when partial results also exist. People, unknown geometry and ambiguous exact matches require a choice. Red Hall and Mini Red Hall remain distinct records.
- Pending searches/locations are aborted when replaced, so old requests cannot restore the previous highlight. API fetches retain same-origin cookies and no-store.
- Phone navigation wraps into a three-column grid with at least 44px targets. Search inputs use 16px text, the shell respects the bottom safe area, and map/details remain reachable without horizontal document scrolling.
- The web manifest sets name, scope, stable app ID, theme, English language and standalone launch. It references the existing project SVG favicon. No external/proprietary assets were copied.

## PWA work still required

Provide owned PNG icons at 192 and 512 pixels and an Apple touch icon. Validate
maskable artwork before declaring it maskable. Check manifest delivery with the
correct content type and ensure SPA fallback never intercepts API errors.

There is no service worker in this branch. Before adding one, define an offline
shell policy and a version/update flow. Cache only approved public static assets;
exclude `/api/`, authentication, profiles, user photos, pending uploads and
personal directory responses. Do not imply that offline authentication or offline
route calculation is available. Test logout, account switching, expired sessions,
failed updates and storage quota behavior. Require HTTPS outside localhost.

## Backend connection and deployment

Keep production web traffic on one HTTPS origin, proxy `/api/` to Django, and
serve Vite's built `dist/` from static hosting. Vite preview is for verification,
not production. Configure the trusted HTTPS proxy contract before setting
SECURE_PROXY_SSL_HEADER. Do not add wildcard CORS or remove CSRF checks.

For physical phone tests, use an approved HTTPS test deployment or a controlled
same-origin tunnel. The default local Vite server binds to 127.0.0.1, which a
phone cannot reach directly. A native implementation or WebView wrapper needs a
separate authentication, deep-link, origin and release-signing decision; changing
fetch to a remote host alone is insufficient.

For an existing project database, back up and review its configuration before
running `python backend/manage.py update_campus_details`. This adds MDE Faculty
only to empty/approved Block H metadata and reports manual conflicts. No schema
migration, room renumbering or database reset is needed for this branch. The
updater was tested against synthetic data, not run against an existing campus DB.

## Geometry contract for future clients

Use the stored room primary key as identity, preserving its code and floor. Obtain
surveyed polygons and actual 3D model/node mappings with source/confidence,
coordinate origin, axes and units. Missing geometry must yield a building-level
highlight or an explicit unavailable state. Never derive a verified polygon from
a room number. Clip surveyed room outlines inside their building/floor boundary.

Numbering proceeds from the main corridor through 101-105, then returns on the
opposite side through 106-109, with the corresponding floor prefix. This is a
logical order, not permission to generate verified coordinates or create rooms
without evidence. D201-D204 need a survey before exact placement.

## Loading and performance

The supplied v46 standalone viewer is preserved as the identical source Git blob (approximately 54 MB).
It loads on demand when Tour mounts. Real rendering/focus/entry/exit tests pass in
Chrome software WebGL at widths 360/390/1280; these do not measure physical-device
GPU memory or slow-network behavior. Optimize this large asset in a later measured
change, preserving geometry and providing progress, cancellation and a 2D fallback.

The baseline JS bundle was 310.65kB (91.33kB gzip). Existing static service PNGs
are larger than that bundle: student-service-center.png is 2,212,715 bytes;
international-relations.png is 1,733,124 bytes. PhotoGallery uses lazy images, but
these assets still merit responsive compression and explicit image dimensions.
Do not cache all campus imagery during install or preload a future 3D model on
account screens. Asset conversion and a model performance budget remain work.

## Repeatable frontend checks

From `frontend/`:

```sh
npm ci
npm test
npm run build
npm audit
npx playwright install chromium
npm run test:e2e
```

For an installed Chrome on Windows PowerShell, browser installation can be skipped:

```powershell
$env:PLAYWRIGHT_CHANNEL = 'chrome'
npm run test:e2e
```

Playwright builds the production frontend and starts a loopback preview server.
Tests use synthetic session/search/location API fixtures, exercise exact Red Hall
selection and highlight, separate Tour navigation, navigation target dimensions,
and document overflow at widths 360, 390 and 1280. Additional v46 checks cover the real viewer, changing routes and moderation forms. Screenshots are written under
`frontend/.local/playwright/` and ignored. Vitest separately exercises stale search
and location responses, ambiguity, unmapped results and fetch cancellation.
Django tests validate real PostgreSQL API behavior. These checks do not substitute
for a combined deployed frontend/backend, real SMTP/OAuth or physical devices.

Before a mobile release, test iOS Safari and Android Chrome with the on-screen
keyboard, orientation changes, notches, text zoom, VoiceOver/TalkBack, slow/offline
networks, session expiry and PWA install/update behavior.
