# 3D campus viewer integration (v32)

## Mobile zoom and routes — 6 December 2026

The viewer now supports two-finger pinch zoom and pan, wheel zoom, and accessible
44 px zoom buttons in the host page. Cancelling a gesture or lifting a second
finger cannot select a room accidentally. The host waits for the viewer catalog
handshake before sending commands.

Both Navigator (2D map and directions) and Campus Tour (3D view and room visits)
have a route planner. Room-to-room and entrance-to-building schematic routes
render in 3D; the camera fits all route waypoints into the viewport. Switching
between 2D and 3D keeps the current route. The source geometry, unverified paths,
and limitations on measured doors, stairs and distances remain unchanged.

Embedded staff names and legacy directory metadata have been removed from the
public 3D asset. Verified members obtain teacher/office details through protected
campus APIs; see [directory access](shared-university-domain.md).


The original React map is retained. Switch between **2D map** and **3D campus** in the authenticated campus map screen. The 3D model is bundled as a standalone WebGL page at `frontend/public/campus/3d/index.html` and displayed by a same-origin iframe.

This is a reconstruction, not a verified measured floor plan. Changes in the standalone viewer are not automatically reflected in Django room data. Existing facility photographs remain a **read-only** gallery sourced from database records. Adding uploads is a separate backend feature requiring authenticated upload endpoints, storage, permissions, file size/type validation, and moderation.

Run `npm --prefix frontend ci` and `npm --prefix frontend run build` to build. For a working full application, Django and PostgreSQL are still required; GitHub Pages alone cannot host the Django backend.

Leaving a room, using either Exit room or Escape, clears block isolation and fits
the camera to the full floor overview. The selected floor is preserved. The host
keeps its room destination so entering the room again remains available. This
changes the exit camera behavior only; room geometry and map coordinates are
unchanged.

The tour places its model directly below a compact search row and shared floor /
room-entry toolbar. Floor selectors have 52px targets and explicit Floor 1,
Floor 2, 3A/3B, Floor 4 and basement labels. Reset 3D view restores the overview;
changing floors requires a room on the new floor before Enter room is enabled.
Search results collapse after an exact room/place is selected, while ambiguous
results remain available to choose from.

Show route returns focus and scroll position to the 2D map, including when
directions arrive from chat, staff or service links. Once a route exists,
Directions returns to that map; Edit route opens the planner. Scroll requests
run once per explicit action or linked destination, so editing a route does not
repeatedly move the page. These controls reuse the current route data and viewer
API without adding room positions or changing geometry.
