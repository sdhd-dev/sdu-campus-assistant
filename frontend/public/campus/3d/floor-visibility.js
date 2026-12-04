// Shared visibility rules only. Never mutate or rebuild the supplied geometry.
(function () {
  const floors = ['all', '0', '1', '2', '3A', '3B', '4'];
  function normalize(value) {
    const floor = String(value ?? '').toUpperCase();
    if (floor === '3') return '3A';
    return floor === 'ALL' ? 'all' : floors.includes(floor) ? floor : null;
  }
  function matches(info, selected) {
    const floor = normalize(selected);
    if (!floor) return false;
    if (floor === 'all') return true;
    const supplied = info.wing_level ?? info.entry_level ?? info.floor;
    if (supplied == null || String(supplied).toLowerCase() === 'all') return true;
    const level = String(supplied).toUpperCase();
    // The entrance and some shared third-floor parts use 3, while wings use 3A/B.
    return level === floor || (level === '3' && ['3A', '3B'].includes(floor));
  }
  globalThis.SduFloorVisibility = Object.freeze({ floors: Object.freeze(floors), normalize, matches });
})();
