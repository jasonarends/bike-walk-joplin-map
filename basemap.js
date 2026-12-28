const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const BASEMAP_MAX_ZOOM = 20;

function canRenderBasemap() {
  const canvas = document.createElement('canvas');
  const hasWebGL = Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  const hasLibraries = typeof maplibregl === 'object' && typeof L.maplibreGL === 'function';
  return hasWebGL && hasLibraries;
}

function showBasemapUnavailable(map) {
  const notice = L.control({ position: 'bottomleft' });
  notice.onAdd = () => {
    const el = L.DomUtil.create('div', 'basemap-unavailable');
    el.setAttribute('role', 'status');
    el.textContent = 'Street map unavailable. Data layers still work.';
    el.style.cssText = 'background:#fff;color:#1a2430;padding:8px 12px;border-radius:6px;font-size:13px;box-shadow:0 1px 4px rgba(0,0,0,.3)';
    return el;
  };
  notice.addTo(map);
}

/**
 * Adds the shared street basemap to a Leaflet map.
 * Shows a notice on the map if the basemap can't load.
 * @param {L.Map} map
 */
function addBasemap(map) {
  map.setMaxZoom(BASEMAP_MAX_ZOOM);

  if (!canRenderBasemap()) {
    showBasemapUnavailable(map);
    return;
  }

  const glMap = L.maplibreGL({ style: BASEMAP_STYLE_URL }).addTo(map).getMaplibreMap();
  const onLoadError = () => {
    if (glMap.isStyleLoaded()) return;
    glMap.off('error', onLoadError);
    showBasemapUnavailable(map);
  };
  glMap.on('error', onLoadError);
  glMap.once('load', () => glMap.off('error', onLoadError));
}
