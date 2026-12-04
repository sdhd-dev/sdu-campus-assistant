# Technical audit and critical fixes

Historical pre-v46 audit. The [complete v46 integration report](v46-integration.md) supersedes capability and current-test statements below on the integration branch.

Audit date: 2026-12-03. Repository: `sdhd-dev/sdu-campus-assistant`.
Inspected base: `main` at `585a1b0`; working branch: `codex/audit-navigation-mobile`.
This report describes the inspected checkout and local verification, not a deployed campus service.

Follow-up: [PR #18 re-verification](pr-18-reverification.md) confirms PR #16 is already included and identifies the complete v46 implementation as staged, uncommitted files in the local release checkout. The absence findings below apply to the Git tree, not that ZIP source. Keep PR #18 unmerged pending publication and integration of v46.

## Actual architecture

- `frontend/`: React 19 + Vite, hash-based authenticated navigation in `AuthPanel.jsx`, shared fetch client in `auth.js`. No router package, 3D renderer, route graph or native application project.
- `frontend/src/map/CampusMap.jsx`: approved schematic SVG; bindings select whole blocks, entrances, barrel halls and approximate facility areas. Partition strokes are schematic decoration, not room polygons.
- `backend/accounts/`: email/password and Google sessions, profiles, SDU membership verification, email second factor and recovery codes.
- `backend/campus/`: PostgreSQL inventory, normalized room search, JSON aliases, faculty/staff directory, facilities, services, schedules, descriptions, conservative seed/import commands and Django admin.
- `backend/core/`: database-aware public health endpoint. `config/settings/`: development and production configurations; WSGI/ASGI entry points.
- PostgreSQL is required: search uses PostgreSQL JSONB and SQL normalization. SQLite is not a compatible substitute.
- Frontend requests `/api/` with session cookies and no-store. Vite proxies it in development. Production requires a same-origin reverse proxy and a separate Django application server.

## Capability evidence and limits

| Capability | Inspected evidence | Verification / limitation |
| --- | --- | --- |
| Accounts and profile | accounts views, serializers, tests | Local PostgreSQL automated suite; live Google credentials, SMTP delivery and a deployed session are unverified |
| Room/building search | campus/views.py; Story 6 tests | Exact/partial room codes, normalized names, aliases, bounds, auth, database errors and pagination tested |
| 2D map | MapPanel, CampusMap, location/catalog APIs; Story 7 tests | Selection identity and cancellation tested; browser rendering uses deterministic API fixtures |
| Staff directory and services | directory.py, service_views.py, curated JSON, import/admin | Backend tests; published office allocations and schedules still need real-world confirmation |
| Room descriptions | Room.description, admin, search/location responses | Existing manually entered descriptions retained; no authenticated user description-edit API |
| Photos | Static project assets, CampusPlace.photo / extra_photos, PhotoGallery | Gallery source exists with lazy loading and error handling; no user upload or moderation workflow exists |
| 3D, routes, Campus Tour | No model assets, 3D library, navigation graph, route endpoint or guided tour implementation in tracked files | Absent, rather than verified working. Tour now has its own explicitly planned section |
| SDU Food Point / SDU Market | No matching records in tracked seed data | Cannot promise matches or assign coordinates. Add only from an approved campus dataset |

Library, Red Hall and Mini Red Hall have explicit seeded records. A search for
Red Hall also returns Mini Red Hall as a partial match. The API now explicitly
marks exact matches, allowing a unique exact location to be selected automatically.
Other named locations are searchable when present in the connected database;
source code alone does not establish their deployment or seed status.

## Confirmed fixes

1. **Exact search selection:** add `exact_match` to search results, including exact room names. Home/campus search and Navigator select the unique exact result even among partial results; ambiguous results, people and unmapped facilities remain choices. Existing pagination and identifiers are retained.
2. **Stale map state:** submitting a search cancels the old location request and clears its highlight. Manual selection and hash navigation cancel old searches. Late responses cannot override the newer location. Selecting the same hash reloads its record.
3. **Block H:** seed and conservative updater now provide MDE Faculty, with provenance identifying the project requirement rather than claiming an independent survey. Manual faculty names and sources remain protected; conflicts are reported.
4. **Windows imports:** explicitly read/write campus JSON and source text as UTF-8, preserving international aliases and names. The JSON import test closes its file before the command opens it, using a TemporaryDirectory for Windows compatibility. Added a non-ASCII import regression.
5. **Mobile fetch:** use AbortController with a cleaned-up timer/listener instead of requiring AbortSignal.any/timeout. Keep cancellation, same-origin credentials and no-store for API responses. These newer static APIs are unavailable in some older mobile browsers; see [MDN compatibility](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static).
6. **Navigation and phone layout:** separate Navigator and Campus Tour; Tour remains explicitly planned. Navigation wraps into touch targets, inputs avoid iPhone focus zoom, safe-area padding is respected, and ordinary room details follow the map on phones. Existing links using `#map` or `#/map` remain valid. Home cards use their own section descriptions.
7. **PWA preparation:** add manifest metadata and a standalone launch configuration. No service worker or private-response cache was added. Full installability and offline behavior are outstanding; see [mobile readiness](mobile-readiness.md).
8. **Dependency security:** Vite 8.3.0 -> 8.4.1; source-map-js 1.2.1 -> 1.3.0; DRF 3.16.1 -> 3.18.3; pyasn1 0.6.4 -> 0.6.5; certifi 2026.7.22 -> 2026.10.18. Added pinned Vitest/jsdom/Playwright test tooling. [Vite advisory](https://github.com/advisories/GHSA-587h-7wmj-h5pm) and [DRF release notes](https://www.django-rest-framework.org/community/release-notes/#3182) describe relevant upstream fixes. Advisory presence does not prove every upstream exploit is reachable in this application.

## Campus geometry and numbering

D201, D202, D203 and D204 exist in the provisional generated inventory. Tests now
resolve each through search and location APIs and check that its database ID,
code, floor 2 and Block D mapping agree. None has a surveyed polygon or 3D
coordinate in this checkout. Highlighting the containing Block D is intentional;
no exact outline was invented. Existing barrel IDs and aliases, including D2 as
E221, are preserved. There were no known 3D coordinates in this checkout to modify.

The requested numbering convention is a **semantic ordering requirement**, not
survey evidence: near the main corridor, 101 -> 105 proceeds outward, then
106 -> 109 returns on the opposite side. Apply the same suffix order on floors
2-4 (201 -> 205 / 206 -> 209, etc.). Current seed creates only 01-05; neither
renumber existing rooms nor generate 06-09 as verified rooms. A future surveyed
layout must bind existing IDs to polygons clipped inside their building/floor
boundary. Block D's first four rooms require that survey before exact outlines.

## Security, API and deployment findings

| Priority | Finding | Evidence / action |
| --- | --- | --- |
| Fixed | Known frontend/backend dependency advisories | npm/pip advisory scans and upgrades above; keep recurring scans |
| P0 before public rollout | Password login and registration have no general abuse throttling | accounts/views.py and DRF settings; existing email-code cooldowns do not limit password guessing or registration. Add a shared account/IP limiter with concurrency tests and edge limits |
| P0 before public rollout | Production runtime infrastructure is absent | No container/proxy/application-server setup or CI workflow in checkout. Provide HTTPS, same-origin API routing, static hosting, health monitoring and backup/restore verification |
| P1 | TLS termination contract undefined | Production redirects to HTTPS but does not configure SECURE_PROXY_SSL_HEADER. Configure it only behind a proxy that overwrites forwarded headers; otherwise redirect loops or forged scheme headers are possible depending on deployment |
| P1 | SMTP readiness not enforced for every email 2FA use case | Production validates SMTP when university domains are configured, while email 2FA is available separately. Validate mail delivery and settings for all enabled flows |
| P1 | Native API authentication contract absent | Session-only same-origin frontend. Choose a separately documented native auth/refresh/revocation flow before cross-origin clients; do not disable CSRF to make a wrapper work |
| P1 | No OpenAPI/contract versioning or frontend integration CI | Add API contract generation and CI running real PostgreSQL tests plus UI tests |
| P2 | HSTS subdomains/preload intentionally disabled | check --deploy reports W005/W021. Enable only after domain ownership and HTTPS coverage are established |

Positive controls confirmed by inspection and local tests: CSRF is enforced for
anonymous login/registration as well as authenticated writes; sessions rotate
CSRF tokens on login; permissions default to authenticated; university affiliation
does not grant Django admin privileges; SQL search values are parameterized;
API responses use no-store; production rejects missing/weak secrets and wildcard
hosts, sets secure cookies and requires PostgreSQL verify-full TLS. Only the
example environment template is tracked. No credential or .env contents were
added or printed by the audit.

CORS middleware is absent intentionally for the existing same-origin architecture.
Development trusts only its listed localhost Vite origins. Wildcard credentialed
CORS would weaken this setup. A device test or a native client needs an explicit
origin/deployment plan, not a global exemption. HTTPS and database certificate
behavior were not exercised against a live production service.

## Validation results

### Frontend build

`npm --prefix frontend run build`: PASS with Vite 8.4.1. Final JS 310.73kB
(91.51kB gzip), CSS 33.12kB (7.85kB gzip). Node 24.21.0 / npm 11.19.0.

### Frontend regression tests

`npm --prefix frontend test`: PASS, 14 tests in 4 files. Includes Home/campus
search redirects, directory/pagination exclusions, exact-match ambiguity, stale
responses, external hash navigation, timeouts and caller cancellation.

### Browser checks

`PLAYWRIGHT_CHANNEL=chrome npm --prefix frontend run test:e2e`: PASS, 3 checks
at 360/390/1280px widths against a production build. Home -> search -> Navigator
selects Red Hall, highlights A, and retains a separate Tour section. No page
JavaScript errors in the checked flow. Phone navigation stays within the viewport
and meets 44px target height. Screenshots reviewed; fixtures replace the API.
Physical iPhone/Android, Safari, installability and live full-stack browser checks
remain unverified.

### Backend checks

`python backend/manage.py check`: PASS, no issues.
`python backend/manage.py makemigrations --check --dry-run`: PASS, no changes.
`python backend/manage.py check --deploy --settings=config.settings.production`:
exit 0 with W005/W021 (HSTS subdomains/preload), using an explicit synthetic host
and generated ephemeral audit configuration. The first attempt correctly refused
a missing DJANGO_ALLOWED_HOSTS. Production TLS, proxy and mail were not deployed.

### Backend tests

`python backend/manage.py test accounts core campus --keepdb --noinput`: PASS,
201 tests in 116.613 seconds on Python 3.12.10, PostgreSQL 16 and DRF 3.18.3.
Expected conflict messages confirm that manually edited seed data is preserved.
The audit-only PostgreSQL cluster was stopped successfully afterward.

### Dependency scans

`npm --prefix frontend audit --json`: PASS, zero reported vulnerabilities.
`uvx pip-audit -r backend/requirements.txt`: PASS, no known vulnerabilities.
`git diff --check`: PASS. Scans are point-in-time package checks, not a penetration
test or a guarantee about the deployed application.

Initial npm audit found two high-severity package entries; the first Python scan
reported 11 advisory rows across three packages (including a duplicate certifi row).
The first backend run exposed Windows default-encoding and temporary-file locking
errors; both were reproduced and fixed. Visual review also caught edit-time text
encoding corruption; corrected UTF-8 files and affected tests were rerun.

Tests use an audit-only PostgreSQL 16 cluster bound to loopback, with a unique
project-local directory and retained test database (`--keepdb`). It is stopped
after each run; no pre-existing database is used, reset or deleted. The isolated
audit cluster uses local trust only for synthetic tests; that is not a production
configuration or a change to application database settings.

See [remaining work mapped to stories](remaining-work.md) for acceptance criteria
and [mobile readiness](mobile-readiness.md) for setup and device validation.
