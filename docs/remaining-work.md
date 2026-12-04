# Remaining work mapped to existing User Stories

The [v46 integration](v46-integration.md) now supplies the 3D viewer, room atlas, conceptual routing and moderated photo/description APIs. The original table below records pre-integration gaps; the current release priorities are summarized here.

| Priority | Existing story | Current remaining work |
| --- | --- | --- |
| P0 | US-02/03 and architecture | Shared login/registration/upload abuse limits, production HTTPS/private media setup, backups and CI |
| P0 | Story 7 map | Survey room/door/stair geometry and validate pedestrian/accessibility routes; retain provisional D201-D204 labels |
| P1 | Story 7 / mobile | Optimize and measure the 54 MB viewer on real phones; complete Safari, accessibility and PWA install/update/offline checks |
| P1 | Story 8 / moderation | Add concurrency-safe quotas and duplicate limits, storage failure handling, and moderation audit history |
| P1 | Story 6 / directory/services | Validate named landmarks, office data and schedules against approved campus sources |
| P2 | Campus Tour | Translate legacy viewer labels and build an approved guided itinerary over the existing real viewer |

## Historical pre-v46 backlog

The repository's existing story definitions are its `docs/` guides. The GitHub
issues API returned no issues on 2026-12-03. Story 6/7/8 are campus features;
US-06/07/08 are distinct account stories with overlapping numbers. Proposed
extensions below do not invent existing issue IDs. Priorities are release order.

| Priority | Existing story / source | Remaining work | Acceptance criteria |
| --- | --- | --- | --- |
| P0 | [US-02 registration](registration.md), [US-03 authentication](authentication.md) | Shared password/registration abuse limits | Repeated failures/registrations get bounded 429 responses across workers; success, recovery and legitimate shared-campus-IP usage tested |
| P0 | [Story 7 2D map](campus-map.md), [campus inventory](campus-data.md) | Survey room polygons, corridor connectivity, floor transitions and entrances; prioritize D201-D204 | Survey source/confidence attached; existing IDs/codes retained; room polygons are inside their building/floor boundary; no unverified geometry presented as exact |
| P0 | [Architecture](architecture.md) / US-01 foundation | Production deployment, backups and CI | HTTPS, proxy scheme/origin rules, application server, static hosting, secrets, DB TLS, restore drill, health monitoring; build/tests/advisory scans required on PRs |
| P1 | [Story 6 search](room-building-search.md) | Campus data approval, including SDU Food Point and SDU Market | Owner-supplied names/aliases/locations imported conservatively; exact and partial searches, no matches and automatic map selection tested; unknown geometry remains explicitly unavailable |
| P1 | [Story 7 2D map](campus-map.md) extension | Shared 2D/3D room binding and floor selection | Obtain actual model first. Bind model nodes and surveyed shapes to existing room IDs, record coordinate system/units/source; selection and floor changes stay consistent in both views |
| P1 | Story 7 extension; no routing story implemented in checkout | Route graph and immediate recalculation | Validated accessible graph, same-floor and multi-floor routes; start/destination changes cancel old calculations; empty/identical/unreachable endpoints handled; stale routes never shown |
| P1 | [US-05 Google/security](google-and-two-factor.md), [US-08 email 2FA](email-two-factor.md), [US-09](remove-authenticator.md), [US-10 shared domain](shared-university-domain.md) | Live mail/Google acceptance and rate-limit review | Real delivery, OAuth configuration, failure/retry behavior, second-factor/recovery flow and role semantics verified without logging secrets; same shared email domain proves membership, not an independently verified staff job |
| P1 | [Story 8 services](university-services.md), [facility data](campus-facilities.md) extension | Room photo uploads and moderation | Authenticated upload API, size/type/pixel limits, safe decoding/re-encoding, metadata stripping, private pending storage, explicit moderator permission, audit trail; pending/rejected images never public; abuse and authorization tests |
| P1 | [Story 7 map](campus-map.md), [mobile readiness](mobile-readiness.md) | Complete PWA and real-device validation | Owned 192/512 PNG icons and Apple touch icon; HTTPS install tests; offline-shell policy with API/private data excluded; update/recovery/logout tests on iOS Safari and Android Chrome |
| P1 | Architecture / proposed native-client extension | Native API contract | Select auth lifecycle and protected credential storage; version/document API, CORS only if needed by actual WebView architecture; retain Django/PostgreSQL services |
| P2 | Story 7 / new guided-tour extension | Implement Campus Tour independently of Navigator | Approved tour stops/content, separate state and route; no misleading route guidance from unverified positions; current explicit planned screen replaced only when complete |
| P2 | [Staff directory](staff-directory.md), Story 8 | Data, schedules and language maintenance | Verify office assignments, service hours/contacts and approved English copy; preserve original source names/aliases and manual corrections |
| P2 | [Campus experience](campus-experience.md) / mobile performance | Asset budgets and 3D loading | Optimize largest PNG photos with approved assets; obtain model, measure on low-memory phones, lazy-load viewer, compress/split model, cancel downloads, dispose GPU resources and retain 2D fallback |

Critical fixes delivered in this branch: exact search selection and stale-response
protection (Story 6/7), MDE metadata and conservative provenance updates (campus
details), portable imports (directory/facilities), dependency patches, separate
Tour navigation and mobile/PWA preparation. No route engine, 3D geometry or upload
moderation is claimed as delivered.
