Current integration behavior and acceptance results: [v46 integration](v46-integration.md).

# SDU v33 — photo uploads and schematic directions

This branch extends the existing Django/React project and retains the 2D and 3D campus views.

## Photos

- Logged-in students and staff can submit a photo to an existing **room** or **campus place** from its card on the 2D Map screen.
- Photos are validated, re-encoded to WebP (strips EXIF), limited to 5 MB input / 24 MP, and stored under `CAMPUS_MEDIA_ROOT` (defaults to `backend/media`).
- Unapproved photos are visible only to their submitter and authenticated staff reviewing the image file in Django admin. Other users see only approved photos.
- An admin can approve submissions in `/admin/` → Campus photos. The original catalog photos remain unchanged.
- Uploaded media is delivered through authenticated `/api/campus/photos/<id>/image/`; never publish the underlying media directory. **Production requires persistent private storage**. Do not deploy uploaded media in a read-only ephemeral container or GitHub Pages.
- For university safety, moderate personally identifying photos, location-sensitive areas and copyright concerns.

API: `GET /api/campus/photos/?type=room&id=...` or `?type=place&id=...`; `POST /api/campus/photos/` as multipart FormData with `type`, `id`, `image`, optional `caption`. Both require existing session, POST also requires CSRF header.

## Routes

On **Campus map**, select a location via search, 2D map, or a barrel selector. In **Build a route**, choose a starting point and press **Show route**. The map draws a colored polyline and shows a brief step list. The model uses Dijkstra on a fixed conceptual graph of the main schematic corridor and connecting landmarks.

**Limitations:** No confirmed floor plans, doorway coordinates, stair/lift edges, access restrictions or scale. The rendered line is only a schematic illustration of plausible campus circulation, not validated turn-by-turn pedestrian directions. No distance, time, accessibility routing, live GPS/indoor position or 3D route has been implemented. Rooms map to their block or barrel, with the floor supplied in text. Collect on-site corridor graph per floor (and stair/elevator nodes) before claiming 2GIS-grade indoor navigation.

## Install and run

From repo root, install backend dependencies (new dependency `Pillow`), run `python backend/manage.py migrate`, and start Django and Vite using the existing README. `npm --prefix frontend ci`, followed by `npm --prefix frontend run build`. If test DB is configured run `python backend/manage.py test campus --keepdb`.

## Deployment

GitHub Pages alone cannot host the Django/Postgres backend or persistent uploads. Deploy React static frontend and backend/database/media with stable HTTPS `/api/` routing and private persistent media storage. Do not upload `.env` or secrets to GitHub.
