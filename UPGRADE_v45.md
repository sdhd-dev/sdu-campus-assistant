# SDU Campus Assistant — v45 navigation and tour update

## Interface
- Separate **Navigator** and **Campus Tour** tabs. Navigator holds search, floor selection, room/entrance route planner and 2D map. Campus Tour holds 3D viewer, floor selection and enter/exit room actions.
- Common search accepts room numbers and place aliases (Red Hall, Mini Red Hall, SDU Food Point/Canteen, SDU Market, Library, Medical Center). Place aliases select the closest mapped block when a specific database place is not found. This fallback is a landmark, **not** the exact place footprint.
- Navigation selection is retained while changing tabs. Routes are conceptual and not verified accessible walking paths.
- Room polygons are clipped to original 2D wing outlines, so rectangles cannot spill outside the buildings. Drawn sizes remain **approximate**, not actual measured square meters.
- D201, D202, D203 and D204 are displayed on floor 2 in the 2D map as **unverified illustrations**. The original 3D atlas has no geometry for these IDs; they cannot truthfully be highlighted in 3D or entered.
- User-facing labels in the map interface are English.

## Install on Windows
Replace source files from this archive while preserving your local `.env`, `.venv`, `frontend/node_modules`, and existing PostgreSQL database. Then from `C:\Projects\sdu-campus-assistant`:

```cmd
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev
```

Run Django in another terminal:

```cmd
.venv\Scripts\python.exe backend\manage.py migrate
.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
```

GitHub Pages alone will not host the Django + PostgreSQL backend or persistent uploaded images.
