const City = (() => {
  const DEFAULT_ID = 'joplin';
  const LOAD_TIMEOUT_MS = 15000;

  /** Fetches a file from this site as JSON, or rejects when it's missing or slow. */
  async function fetchOwnJSON(path) {
    const response = await fetch(path, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${path}`);
    return response.json();
  }

  /** Loads the city's settings from cities/. */
  function load(id = DEFAULT_ID) {
    return fetchOwnJSON(`cities/${id}.json`);
  }

  /** Loads one of the city's data files: 'crashes', 'bike_lanes' or 'schools'. Rejects when it's empty. */
  async function loadData(city, kind) {
    const path = `data/${city.id}/${kind}.geojson`;
    const collection = await fetchOwnJSON(path);
    if (!collection.features?.length) throw new Error(`${path} has no features`);
    return collection;
  }

  /** Returns text such as 'Boone County' or 'Jasper and Newton counties'. */
  function countiesLabel(city) {
    const { counties } = city;
    if (counties.length === 1) return `${counties[0]} County`;
    return `${new Intl.ListFormat('en-US').format(counties)} counties`;
  }

  return { load, loadData, countiesLabel };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = City;
