# Authentication and Windows startup fix

Date: 2026-12-04. Base: main `667a17c2a7e0fc251a88b8234ad144272eaf24ea`
(merged PR #20). Branch: `codex/fix-windows-session-startup`.

## Confirmed cause

The running frontend at 127.0.0.1:5173 returned **502 with an empty body** for
`/api/auth/me/`. No process listened on backend port 8000, and direct session and
health probes had no HTTP response. PostgreSQL was listening on 5432, while the
example expected 55432. The inspected project directories had no `.env` file.
The application therefore could not start Django with its required configuration.

This was an unavailable backend, not evidence of bad cookies or a CORS/CSRF
rejection. The existing real 401 handling already routed signed-out users correctly;
a Vite 502 failed JSON parsing and became the generic permanent-looking session
error. No successful session was fabricated to hide that failure.

## Implemented fix

- Add an opt-in PowerShell/Python setup and preflight procedure: private generated environment, owned loopback PostgreSQL, nonprivileged app role, explicit migration/seed steps and clear status output. Existing service 5432 is untouched. Reinitialization refuses existing state.
- Add a configurable development proxy target restricted to a valid HTTP origin. Only SDU_DEV-prefixed configuration is read for that purpose; backend secrets are never exposed as Vite client variables.
- Distinguish service/network failure, request timeout and unexpected protocol responses. Preserve 401 JSON as genuinely unauthenticated; keep no-store, cookies, cancellation, loading and Retry.
- Return a sanitized 503 for DRF database/session exceptions, distinct from a normal anonymous 401. Do not weaken authentication, CSRF or CORS.
- Remove the development-only preview hash that displayed a synthetic home session. Protected content requires a real server session.
- Add loopback-only real-stack browser verification and regression tests.

## Verified local recovery

A new project-owned development cluster was initialized on 55432, with generated
secrets only in an ignored owner/SYSTEM-readable `.env`. The existing PostgreSQL
service and previously existing databases were not changed. Migrations through
0013 and campus/service/atlas/staff import commands completed against the new DB.
The first setup attempt caught an ACL implementation issue; it was corrected
using DACL-only icacls operations, preserving the generated environment and DB.
Setup then resumed without initialization or reset.

After starting Django: `/api/health/` returned **200 {status: ok}**;
`/api/auth/me/` returned **401** directly and through the running Vite proxy.
The live browser test then registered a new generated synthetic account, signed
in through the real form with cookies/CSRF, accessed profile and campus APIs,
updated Visitor profile and signed out through the UI. It passed. It leaves its
new synthetic account in the development database; no existing account was used.

## Backend checks

PASS: Django check and migration drift check. PASS: **209 backend tests** in
63.885 seconds, using the separate retained audit test database; audit cluster
stopped afterward. New cases distinguish database 503 from anonymous 401 and
verify no database exception text is exposed.

## Frontend checks

PASS: **24 regression tests**, including loading, retry recovery, proxy errors,
401, timeout, protocol failure and preview-bypass removal. Production build passes.

## Browser checks

Real-stack startup smoke: **1 passed** against the running local services, with no
API interception. PASS: **12 campus browser checks**, zero skips/failures, including real 3D rendering/room entry/exit at 360/390/1280px, route updates and moderation forms. The real-stack smoke uses the existing running Vite frontend and the newly started backend; the production-build fixture suite separately tests this branch's frontend.

## Scope and follow-up PRs

This is the requested first, independently reviewable authentication/startup PR.
The user selected **one HTTPS origin for React and API** for production. Production
hosting and native/PWA changes must follow as separate PRs; they do not replace
this diagnosis with speculative cross-origin cookie changes.

The existing real 3D model, atlases, route graph, floor/entry controls, descriptions,
photo moderation, staff directory and services are preserved. No geometry or room
identifier is edited. English startup/error text is added; translation of legacy
viewer labels remains separate renderer work.

Render accounts, an owned HTTPS hostname, private storage and SMTP/OAuth secrets
have not been provisioned. Production HSTS policy has not been changed in this
startup PR. Android JDK/SDK/Studio were not detected, no Capacitor project or APK
is claimed, and no Android build was run. See the [follow-up scope](release-followups.md).


## Preservation and safety checks

Eight critical merged-v46 paths were compared to origin/main with no changes:
the 3D HTML, room atlas, route graph, MapPanel, photo/description APIs, room models
and final moderation migration. A build scan found zero generated backend secret
values in frontend JS/HTML. Repeated initialization was exercised and safely
refused the existing private environment; its checksum stayed unchanged.

Django was left running locally on 8000 for the user; its PID is recorded under
`.local/windows-backend.pid` and logs under `.local/backend.stdout.log` and
`.local/backend.stderr.log`. The development cluster remains on 55432. The
pre-existing Vite process and PostgreSQL service on 5432 were not stopped or
reconfigured. Stop only the recorded task-owned server if needed, after verifying
its process identity; normal future startup uses the foreground PowerShell guide.

The corrected private-environment creation/owner-SYSTEM ACL step was also exercised independently on a new temporary ignored file and passed; that generated probe file was removed without touching database files.
