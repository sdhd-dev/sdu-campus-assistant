# v36 — Classroom outlines and room-to-room route preview

## Changes
- The 2D SVG displays *238 reconstructed room footprints* across floors 0, 1, 2, 3A, 3B and 4. These shapes were converted from the existing 3D viewer's room bounds (not a surveyed plan). Select a classroom to search for its backend record.
- Room search synchronizes a selected classroom with the 3D viewer. When selected, a bright polygon and label are drawn on the 3D viewport. The camera zooms to the relevant room.
- The routing panel now accepts a **starting classroom** and **destination classroom** directly (example: F107 → I201). Existing entrance/zonal start points remain available.
- Both 2D and 3D show a provisional blue corridor-zone route. A cross-floor instruction is shown, but no actual staircase/lift is identified.
- The 3D viewer can still enter a room via the single **Войти в кабинет** button. Existing backend login, photo upload and moderation were not changed.

## Caveats
- This is NOT GPS, indoor 2GIS, a certified evacuation guide, or a physically verified accessible path. The existing 3D scene provides room polygons, but verified doors, stairs, hall connections and navigation-level floor plans are absent. The preview therefore connects *approximate room zones*, and its line can visually cross other modeled geometry. It has no meters, ETA, accessible route or actual live position.
- Floor switching is a per-model demonstration, not a physically surveyed building section. In 2D, the floor selector controls which classroom outlines are visible; origin and destination can be on separate floors.
- Some 3D rooms lack exact backend identity; selecting their visual rectangles may not resolve a backend room record. Search by ID if so.

## Local upgrade instructions (Windows)
1. Stop Vite with Ctrl+C; stop Django with Ctrl+C.
2. Back up `C:\Projects\sdu-campus-assistant`.
3. Replace project files from this ZIP; retain the existing `.env`, `.venv` and any local databases.
4. Run `npm.cmd --prefix frontend ci` and `npm.cmd --prefix frontend run dev` from the project root.
5. Run `.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000` in a separate terminal.
6. Open http://127.0.0.1:5173/ and sign in. Open Map, choose 2D or 3D, enter F107 and I201 in the route panel and click Show route.

No new backend migrations are required for v36, relative to v35. Production integration and live browser validation still need testing.
