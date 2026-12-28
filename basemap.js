const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const BASEMAP_MAX_ZOOM = 20;

function canRenderBasemap() {
  const canvas = document.createElement('canvas');
  const hasWebGL = Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  const hasLibraries = typeof maplibregl === 'object' && typeof L.maplibreGL === 'function';
  return hasWebGL && hasLibraries;
}

function showBasemapUnavailable(map) {
  const notice = L.control({ position: 'topleft' });
  notice.onAdd = () => {
    const el = L.DomUtil.create('div', 'basemap-unavailable');
    el.setAttribute('role', 'status');
    el.textContent = 'Street map couldn’t load. The map layers still work.';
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
  const onStyleError = () => showBasemapUnavailable(map);
  glMap.once('error', onStyleError);
  glMap.once('style.load', () => glMap.off('error', onStyleError));
  glMap.once('idle', () => {
    if (glMap.queryRenderedFeatures().length === 0) showBasemapUnavailable(map);
  });
}
