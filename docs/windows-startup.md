# Windows PowerShell startup

Run commands from the repository checkout containing these scripts. The startup
fix is based on merged PR #20, main `667a17c2a7e0fc251a88b8234ad144272eaf24ea`.
Do not copy the application over a different checkout with uncommitted work.

## First setup: a new project-owned database

Install Node 24 LTS (or the supported version in frontend/package.json), Python
3.12 with `py`, or `uv`, and PostgreSQL 16 including its command-line tools.
The script uses a Python environment under `.local/windows-venv`.

```powershell
# Only for a NEW isolated local database and when this checkout has no .env:
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev.ps1 Setup -InitializeDatabase -SeedCampus
```

`-ExecutionPolicy Bypass` applies to this process only; it does not change your
machine policy. If PostgreSQL is installed elsewhere, add:

```powershell
-PostgresBin 'C:\Program Files\PostgreSQL\16\bin'
```

The opt-in initializer generates secrets into the ignored root `.env`, restricts
that file to its Windows owner and SYSTEM, initializes `.local/windows-postgres`
on loopback port 55432, and creates an application role with **no superuser,
role-creation or database-creation privileges**. A separate generated local admin
password is stored only in `.env`. A dedicated test database is created too.
The installed PostgreSQL service on 5432 and all existing databases remain untouched.

It refuses to overwrite an existing `.env`, cluster directory or occupied port.
Do not delete anything to force initialization. If a previous run already created
its cluster and environment, resume with Setup **without** InitializeDatabase.

Setup runs checks and migrations only against the explicitly configured database.
`-SeedCampus` runs seed_campus, seed_campus_places, seed_campus_services,
seed_3d_rooms and import_teachers. Seeding remains opt-in and preserves manual
corrections and identifiers. The data is still provisional where the dataset says so.

## Existing development database

Keep the existing private `.env` or supply environment variables. Use the safe
`.env.example` as a list of settings, and replace its placeholders privately.
Match the actual database port: the installed service may use 5432; the isolated
project cluster uses 55432. Do not point it at a production or unrelated database.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev.ps1 Setup
```

This uses the configured existing database; it does not initialize or reset one.
It checks connectivity before running migrations. Add `-SeedCampus` only if the
prepared campus data should be imported into that database.

Exported variables take precedence over `.env`. The helper refuses production
Django settings; use a fresh terminal or remove an unintended settings override.
Database authentication failures are reported without printing credentials.

## Start the services

PowerShell terminal 1 (Django and its owned PostgreSQL cluster):

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev.ps1 Backend
```

PowerShell terminal 2 (React/Vite):

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev.ps1 Frontend
```

Open [SDU Campus Assistant](http://127.0.0.1:5173). Keep both terminals running.
The Backend action restarts only a cluster whose ownership marker matches this
checkout; external PostgreSQL services must be started normally by their owner.
It checks connectivity, Django configuration and applied migrations before serving.

Check status in another terminal:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev.ps1 Status
```

Expected: health at port 8000 returns 200, and a fresh browser's session endpoint
returns **401**, directly and through Vite. A 401 is the normal signed-out state;
it must show registration or login, not authenticated content. A signed-in cookie
returns 200. Never replace an unavailable response with a fake session.

Vite proxies `/api/` to `http://127.0.0.1:8000` by default. To use a different
backend port, set `SDU_DEV_API_TARGET` to that HTTP origin in the private root
`.env` or the terminal environment and restart Vite. It must contain no credentials,
path or query. This setting is for the development proxy, not a production API URL.
Django trusts the two existing localhost Vite origins for CSRF; no CORS wildcard
or authentication exemption is required for this same-origin browser setup.

If 5173 or 8000 is already occupied, inspect it; do not terminate an unrelated
process. Stop an old development frontend with Ctrl+C in its own terminal before
starting a new copy. Use one hostname consistently, preferably 127.0.0.1, to avoid
separate localhost cookie jars.

## Stop and restart

Ctrl+C stops the frontend/backend terminals. To stop only this helper's owned
PostgreSQL cluster while retaining all files and data:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev.ps1 StopDatabase
```

Backend or Setup starts that owned cluster again when needed. No drop/reset or
recursive deletion command is part of these procedures. `.env`, `.local/`, upload
storage and synthetic test data must never be committed.

## Verification

```powershell
npm --prefix frontend test
npm --prefix frontend run build
$env:PLAYWRIGHT_CHANNEL = 'chrome'
npm --prefix frontend run test:e2e
# Requires the real local backend/database and Vite above; creates a NEW synthetic user:
npm --prefix frontend run test:live
# Uses only the dedicated TEST database; --keepdb retains that database:
.\.local\windows-venv\Scripts\python.exe backend/manage.py test accounts core campus --keepdb --noinput
```

The ordinary browser suite uses API fixtures for deterministic campus tests and
the real 3D asset. The separate loopback-only live test performs actual browser
registration, cookie login, Visitor profile update, campus API requests and UI
logout against Django/PostgreSQL. It does not authenticate an existing account,
reset a database or use a fabricated successful session.

Email verification and Google sign-in require their optional environment settings.
For a local SDU email verification demo, configure both university domain lists as
`sdu.edu.kz`; the development email backend prints codes in the backend terminal.
SMTP/Google production credentials and delivery were not configured by this fix.
