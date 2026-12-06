# SDU Campus Assistant

SDU Platform OAuth, My SDU (profile/schedule/transcript), database-backed private
photos and Vercel/Neon deployment are implemented. The site is live at
[sdu-campus-assistant-jade.vercel.app](https://sdu-campus-assistant-jade.vercel.app).
Live student consent, SMTP and Google production origins still need verification. See
[SDU connection](docs/sdu-platform.md), [deployment](docs/deploy-vercel.md),
[recording walkthrough](docs/demo-workflow-ru.md) and
[the current verification report](docs/release-check-2026-12-06.md).

The missing user-story functions are implemented: saved brief/detailed directions,
role-specific Home shortcuts, chat-to-route handoff, source-backed room inventory,
3D building fallback, published staff contacts and moderated entrance photographs.
See [the acceptance and data-boundary report](docs/user-story-completion-2026-12-05.md).

The staff directory, listed offices and laboratories now use the owner-selected
PM DB.xlsx snapshot. See [the import, reconciliation and backup notes](docs/pm-db-import.md).
Use `python backend/manage.py import_pm_db` after migrations; the earlier photo
import is retained only for historical installations and tests.

Ready: email/session accounts and profiles, room/block/barrel/facility/staff search, university services, a multilingual FAQ chatbot, and a schematic 2D campus map. Home highlights search, the chatbot, the map and Services, with shared authenticated navigation. See [staff directory](docs/staff-directory.md), [service data, photos and schedules](docs/university-services.md), and [chatbot setup](docs/rag.md).

For Windows local startup and the session-error fix, use the [PowerShell setup and verification guide](docs/windows-startup.md) and [technical report](docs/startup-fix-report.md). Deployment and mobile packaging are tracked as [separate follow-up PR scopes](docs/release-followups.md).

This integration branch combines complete campus v46 (`a234ba5`) with the verified PR #18 fixes. See the [integration report and test results](docs/v46-integration.md), [remaining story work](docs/remaining-work.md), and [mobile/PWA guide](docs/mobile-readiness.md).

Ready for review: accounts and profiles, campus/staff/service search, the interactive 2D room atlas and schematic route planner, a separate real 3D Campus Tour, and Django photo/room-description moderation. Search selection and route endpoints stay synchronized across Navigator and Tour. Model coordinates remain the supplied provisional reconstruction; routes are not surveyed pedestrian directions.

Django and PostgreSQL remain backend services. For v46 setup, install the pinned backend requirements, back up the intended database, apply migrations through `0013`, and use the opt-in `seed_3d_rooms` command after `seed_campus` when atlas search records are needed. Existing IDs and manual descriptions are preserved. These commands were tested only against an isolated audit database; no existing campus database was migrated by this work.

Uploaded files must stay in persistent **private** storage under `CAMPUS_MEDIA_ROOT`. Images are delivered through authenticated `/api/campus/photos/<id>/image/` authorization checks; never expose the raw media directory through a public `/media/` alias. Pending images are limited to their owner or a permitted reviewer, and descriptions publish only after approval in Django admin. See [moderation and deployment details](docs/v46-integration.md#moderation-and-deployment).

Planned: surveyed geometry, validated indoor/accessibility routes, stronger abuse limits, physical-device acceptance and a complete offline/install PWA policy. The [original audit](docs/technical-audit.md) and [PR #18 re-verification](docs/pr-18-reverification.md) are historical records of the older main branch before v46 was published.

## Structure

```text
backend/                 Django + Django REST Framework
  accounts/              Email-based User model, registration/session/profile APIs, and tests
  config/settings/       Shared, development, and production settings
  core/                  Public database-aware health endpoint
  requirements.txt       Pinned Python dependencies, including transitive packages
frontend/                React + Vite, JavaScript
  src/                   Registration, login, profile selection, and live backend status
  src/campus/            The persistent campus photograph and its per-view framing
  public/brand/          Official SDU University logo and favicon
  public/campus/         Optimised campus photograph (WebP, with a JPEG fallback)
  package-lock.json      Reproducible frontend dependency tree
docs/                    Architecture, security, and visual asset decisions
.env.example             Development environment template
.venv/                   Local Python environment (ignored)
.local/                  Local database and optional Python installation (ignored)
```

## Prerequisites

- Python 3.12 (recommended; validated with 3.12.13).
- Node.js 24 LTS and npm (Node 22.12+ is also supported).
- PostgreSQL 16 or later, including `initdb`, `pg_ctl`, `psql`, `createuser`, and
  `createdb`. Install PostgreSQL separately; SQLite is not supported.
- Git. Optional: `uv` if your system Python is unavailable or broken.

On this macOS installation, PostgreSQL tools are in `/Library/PostgreSQL/16/bin`:

```sh
export PATH="/Library/PostgreSQL/16/bin:$PATH"
```

On other installations, add the actual PostgreSQL `bin` directory to `PATH`.
All commands below start at the repository root unless stated otherwise.

## 1. Python environment and configuration

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
cp .env.example .env
python -c 'import secrets; print(secrets.token_urlsafe(64))'
python -c 'import secrets; print(secrets.token_urlsafe(32))'
```

Put the first generated value in `DJANGO_SECRET_KEY` and the second in
`POSTGRES_PASSWORD` in `.env`. Keep this file private. Never commit its contents.
Development loads this file; exported variables take precedence.

If your system Python cannot create a working environment, use `uv` instead of
the first three commands above:

```sh
UV_PYTHON_INSTALL_DIR="$PWD/.local/python" uv venv --python 3.12 --managed-python --seed .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
```

Use a fresh `.venv` path for this alternative; do not overwrite an environment
containing work you need to keep.

## 2. PostgreSQL setup

These commands create a **new project-owned cluster**, using the installed
PostgreSQL binaries. They do not connect to, alter, or delete other clusters.
Run as your normal operating-system user, not root. Port 55432 must be free.

```sh
initdb -D "$PWD/.local/postgres" --auth-local=peer --auth-host=scram-sha-256 --encoding=UTF8 --locale=C
pg_ctl -D "$PWD/.local/postgres" -l "$PWD/.local/postgres.log" -o '-h 127.0.0.1 -p 55432 -k /tmp' start
createuser -h /tmp -p 55432 --no-superuser --no-createdb --no-createrole --pwprompt sdu_campus_app
createdb -h /tmp -p 55432 --owner=sdu_campus_app sdu_campus_assistant
```

At the password prompt, enter the same `POSTGRES_PASSWORD` as in `.env`.
The cluster administrator is the operating-system user who ran `initdb`; local
socket administration uses peer authentication. Django connects over loopback
with the separate, password-authenticated `sdu_campus_app` role. That role owns
only the project databases and cannot create roles or databases.

Run `initdb`, `createuser`, and `createdb` **only once**. Check cluster status with:

```sh
pg_ctl -D "$PWD/.local/postgres" status
```

If a dedicated project database already exists elsewhere, skip cluster creation
and set the `POSTGRES_*` values in `.env` for that database. Never point migrations
at an unrelated database. Local-only development uses `POSTGRES_SSLMODE=disable`;
remote connections should use certificate verification.

## 3. Migrations and frontend installation

```sh
source .venv/bin/activate
python backend/manage.py check
python backend/manage.py migrate
python backend/manage.py makemigrations --check --dry-run
npm --prefix frontend ci
```

`AUTH_USER_MODEL=accounts.User` is configured before the first migration. Use the
committed migration; do not create Django's default user tables first.

## 4. Start development

Start PostgreSQL if stopped (from the repository root):

```sh
export PATH="/Library/PostgreSQL/16/bin:$PATH" # Adapt for your installation.
pg_ctl -D "$PWD/.local/postgres" -l "$PWD/.local/postgres.log" -o '-h 127.0.0.1 -p 55432 -k /tmp' start
```

Terminal 1, from the repository root:

```sh
source .venv/bin/activate
python backend/manage.py runserver 127.0.0.1:8000
```

Terminal 2, from the repository root:

```sh
npm --prefix frontend run dev
```

Open **http://127.0.0.1:5173** to create an account. See the
[US-02 API and manual verification guide](docs/registration.md) for registration
behavior, pgAdmin checks, changed files, and validation results.
Use **Sign in** to log in with an existing account. The page restores your session
after refresh. See the
[US-03 login/logout guide](docs/authentication.md) for API details and manual checks.

Signing in opens your campus profile: it shows your email and lets you choose
**Student**, **Staff**, or **Visitor**. The choice is saved to your account
through a CSRF-protected `PATCH /api/profile/` and is restored after a refresh and
at your next sign-in. Affiliation is descriptive only and never grants
administrative access. See the
[US-04 profile guide](docs/profile.md) for the API, rejection rules, verification
results, and manual checks.

**Continue with Google** appears under the password form when
`GOOGLE_OAUTH_CLIENT_ID` is set. The profile's **Sign-in and security** section
connects Google to an existing account and turns optional two-step verification
(since US-09, email codes plus recovery codes) on or off. See the
[US-05 guide](docs/google-and-two-factor.md) for setup, API, and security decisions.

**University status** in the profile confirms Student or Staff with a one-time code
sent to an SDU address, separately from the affiliation you choose yourself. It
appears when `UNIVERSITY_STUDENT_DOMAINS` / `UNIVERSITY_STAFF_DOMAINS` are set; in
development the code is printed in the Django terminal. See the
[US-06 guide](docs/university-verification.md) for email setup (Gmail for demos),
API, limits, and logging.

Since US-07, choosing **Student** or **Staff** opens **Verify your role**, and the
role changes only after a correct code from a matching SDU domain; **Visitor** is
always available. Existing unverified Student/Staff accounts were reset to Visitor.
See the [US-07 guide](docs/verified-roles.md).
SDU uses one domain, `sdu.edu.kz`, for students and staff: list it as both the
student and the staff domain, and the chosen role is granted after the code (see
[US-10](docs/shared-university-domain.md)).

Since US-08, **Two-step verification** sends a 6-digit code to the account email
at every sign-in (password or Google), with recovery codes as the fallback. The
authenticator app was removed in US-09. See the [US-08 guide](docs/email-two-factor.md)
and [US-09 notes](docs/remove-authenticator.md).

Behind the account screens is a single photograph of the SDU main entrance,
loaded once and never reloaded. Login, registration, and the profile are three
crops of that one picture, and the crop moves smoothly between them. These are
photographic moves — a push and a pan across a still image — not 3D camera
rotations. `prefers-reduced-motion` holds one composed framing instead. Asset
sources, licensing, and motion details are in the
[campus experience guide](docs/campus-experience.md).

The **Service status** link leads to the health panel in the footer. It requests
`/api/health/` through Vite's
development proxy to Django at `127.0.0.1:8000`. It displays loading, healthy,
and error states and provides a retry button. The healthy state requires a
successful PostgreSQL query. Requests time out after eight seconds.

Stop Django/Vite with Ctrl+C. Stop only this project's PostgreSQL cluster with:

```sh
pg_ctl -D "$PWD/.local/postgres" stop -m fast
```

This retains the database files. Never commit `.local/` or delete it unless you
intend to discard this project's local data.

## Validation

Create a dedicated test database once as the cluster administrator, so the app
role does not need `CREATEDB`. Django tests write to this test database only:

```sh
createdb -h /tmp -p 55432 --owner=sdu_campus_app test_sdu_campus_assistant
source .venv/bin/activate
python backend/manage.py check
python backend/manage.py migrate --check
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py test accounts core campus --keepdb
npm --prefix frontend run build
curl --fail http://127.0.0.1:8000/api/health/
curl --fail http://127.0.0.1:5173/api/health/
```

Both HTTP checks should return `{"status":"ok"}`. With Django stopped, retrying
on the page must show an error. With PostgreSQL stopped and Django running, the
endpoint returns HTTP 503 and `{"status":"unavailable"}`. Restart the stopped
service and click **Check again** to recover. The health endpoint returns no
credentials, database names, server versions, or exception details. Registration returns only the normalized account email; its
GET request supplies a CSRF token and password instructions. The profile endpoint
returns only the email, the saved affiliation, and the available options.

The earlier 175-test result is historical; see the [current audit validation](docs/technical-audit.md#validation-results) for this branch. Quick manual pass:
register → sign in → choose an affiliation → **Save profile** → refresh →
**Sign out** → sign in again and confirm the selection survived.

## Production settings

Deployment is outside US-01 through US-04. See [architecture and security](docs/architecture.md).
Production must explicitly set `DJANGO_SETTINGS_MODULE=config.settings.production`
and supply `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` (comma-separated, no wildcard),
`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT`,
and a trusted CA via `POSTGRES_SSLROOTCERT` or libpq's standard root certificate
location. Production always uses `verify-full`; the development
`POSTGRES_SSLMODE` value cannot weaken it.

Production does not load `.env`. Once the environment is supplied, run:

```sh
python backend/manage.py check --deploy --settings=config.settings.production
```

The deployment check reports `security.W005` and `security.W021`: HSTS is enabled
for the application host, but subdomain coverage and browser preload are left
off intentionally. Enable those only after the team controls the deployment
domain and confirms its HTTPS policy; see the architecture document.

Production requires HTTPS, a WSGI/ASGI application server, static hosting for
`frontend/dist`, and routing `/api/` to Django on the same origin. Vite's proxy is
development-only; `vite preview` is not a production server. No production
application server or deployment infrastructure is provisioned by this story.

## Story 6: Room and Building Search

Signed-in users can search from Home for a room, block, barrel alias or room name.
Results show the block, room floor and recommended entrance, including provisional
data and recommendation status. The query persists in the hash URL after refresh.
No map or routing is implemented by this story.

The prepared `campus` data app uses the existing PostgreSQL database. After
starting the project database, run `python backend/manage.py migrate` and
`python backend/manage.py seed_campus`. Repeating seed preserves manual edits.
See [search setup, API and validation](docs/room-building-search.md) and
[prepared inventory](docs/campus-data.md).

## Story 7: 2D campus map

Search results now offer **Show on map**. The approved schematic SVG highlights
selected buildings, entrances and barrel halls, using the existing campus inventory
and effective room entrance. Selection persists in a session-protected hash URL.
Keyboard selection, zoom/reset, mobile layout and retry states are included.
See [map setup, API, SVG binding and limitations](docs/campus-map.md).

## Updating barrel descriptions and faculty details

For an existing project database, run `python backend/manage.py migrate` followed
by `python backend/manage.py update_campus_details`. The updater translates only
legacy/empty seed text and reports conflicts while preserving manual corrections.
New installations receive the same approved English descriptions through seed.
Search and map cards show faculty metadata and full descriptions from the backend.
See [update policy, API and validation](docs/campus-details.md).

## Library and auditoriums

Library, Red Hall and Mini Red Hall are available in search and the interactive map, with shared photo cards and approximate area explanations. Run `python backend/manage.py migrate` then `python backend/manage.py seed_campus_places`. See [facility data, photos and remaining unknowns](docs/campus-facilities.md).

## Conversational Campus Search

Signed-in users can open **Ask the campus assistant** on Home or navigate to
`#chat`. Ask common room and service questions in Russian or English, then ask
follow-ups such as “What floor?” or “А какой вход?”. Ambiguous matches offer a
choice; unknown places and missing service details are reported explicitly.

Run `python backend/manage.py migrate`, `python backend/manage.py seed_campus`
and `python backend/manage.py seed_services` before trying the chat. The service
seed adds four unverified demonstration categories without invented locations,
hours or contacts. Confirm and complete these records before using them as
official university information. Room lookup does not require an external AI key.

See [setup, API, data requirements and acceptance checks](docs/conversational-campus-search.md).

## Official SDU FAQ RAG

The chat now supports an official KZ/RU/EN FAQ/contact index with PostgreSQL
pgvector, hybrid retrieval, server-side OpenAI generation and validated sources.
Install the updated Python requirements and pgvector, apply migrations, then run
`python backend/manage.py import_sdu_faq --parse-only` to inspect an inactive
draft without API calls. Add `OPENAI_API_KEY` to the server `.env`, run the normal
`import_sdu_faq` command and restart Django to activate generated FAQ answers.
The model defaults are `text-embedding-3-small` and `gpt-6-luna`.

See [RAG setup, source rules, API and 60-question evaluation](docs/rag.md).
The prepared local instance has an active index of 578 records and has been
checked with real embeddings and generated answers. The API key stays in the
ignored server `.env` and is excluded from the source archive. Evaluate retrieval
with the commands in the RAG guide before claiming the 90% recall target.
Existing inventory search remains available without OpenAI.

### v33: Campus photos and route preview

See [docs/photos-and-routing-v33.md](docs/photos-and-routing-v33.md) for photo upload / moderation, setup, and schematic navigation limitations. Apply migration `0011_campusphoto` and install Pillow before starting Django.


### v35 — unified search and minimal 3D controls
- Existing authenticated search remains the single source of room selection.
- Search for an exact room number (e.g. F301); the 2D map highlights its block or barrel (exact door coordinates are not surveyed).
- Switching to the 3D view sends the selected room code through the existing same-origin iframe message API; where the room has 3D geometry it is focused/selected.
- The embedded 3D controls show only the floor switcher and Enter/Exit room. Internal renderer toolbars stay hidden.
- Photo upload workflow and schematic routes remain unchanged.
- Tested by source verification; real 3D room entry still needs a browser/manual integration test.

## v36 · Classroom overlays and room-to-room route preview

The 2D map now shows 238 provisional room outlines derived from the existing 3D room polygons, with floor switching and synchronized 3D highlighting. Routes can be requested between classroom identifiers (for example `F107` to `I201`) and previewed on both maps. See [docs/room-navigation-v36.md](docs/room-navigation-v36.md) for operation and limitations. This is a **schematic prototype, not surveyed indoor navigation**.


## v37 — единый каталог помещений, фото и подсветка 3D

После миграций и стандартного `seed_campus` **один раз** запусти:

```cmd
.venv\Scripts\python.exe backend\manage.py seed_3d_rooms
```

Команда добавляет реальные идентификаторы из *предварительного 3D-атласа* в поиск Django (не подтверждает существование помещений) и не перезаписывает проверенные вручную описания. Затем перезапусти Django и Vite. При поиске `E204` 2D и 3D выделят кабинет, а под картой откроется карточка с фото и формой «Добавить фото». Изображения проходят модерацию в Django Admin. Фото сохраняются в `backend/media/`; не удаляй эту папку, в облаке понадобится постоянное файловое хранилище.

Особые названия помещений и зоны без стандартного четырёхсимвольного кода остаются только в предварительном 3D-атласе, без автоматической записи в PostgreSQL. Верифицируй их перед включением в публичную базу. Маршруты всё ещё схематические, а не по подтверждённым коридорам.

Также теперь можно загружать снимки блока A–I непосредственно из карточки блока. Для этого добавлена миграция `campus.0012_campusphoto_block` — запусти `migrate` перед проверкой функции.


### v42 — precise visual alignment to existing 2D wing geometry

The room overlay is drawn as trapezoids along the sloped native wing boundaries, and rectangles along the straight corridor-side boundaries. This removes double partition grids and misaligned rectangles. The existing schematic wing SVG remains unchanged, as do labels, room IDs, 3D geometry, backend, photographs and room route logic. The master shapes are the source of truth for the *illustration*, not verified architectural measurements. The order of IDs from v41 is retained. `roomAtlas.json` and `CampusMap.jsx`/`map.css` must be updated together.

## University roles, privacy and verification email

Student-ID and named SDU addresses automatically map to Student and Staff after
email confirmation. Visitors retain campus exploration and navigation without
teacher details. See [roles and privacy](docs/shared-university-domain.md) and
[Brevo email setup](docs/email-delivery.md). Mobile 3D supports pinch zoom and
zoom buttons; both 2D and 3D views include route planning.
