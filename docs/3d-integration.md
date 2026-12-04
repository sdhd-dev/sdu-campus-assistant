# 3D campus viewer integration (v32)

The original React map is retained. Switch between **2D map** and **3D campus** in the authenticated campus map screen. The 3D model is bundled as a standalone WebGL page at `frontend/public/campus/3d/index.html` and displayed by a same-origin iframe.

This is a reconstruction, not a verified measured floor plan. Changes in the standalone viewer are not automatically reflected in Django room data. Existing facility photographs remain a **read-only** gallery sourced from database records. Adding uploads is a separate backend feature requiring authenticated upload endpoints, storage, permissions, file size/type validation, and moderation.

Run `npm --prefix frontend ci` and `npm --prefix frontend run build` to build. For a working full application, Django and PostgreSQL are still required; GitHub Pages alone cannot host the Django backend.
