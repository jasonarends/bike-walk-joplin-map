const City = (() => {
  const DEFAULT_ID = 'joplin';
  const IDS = [DEFAULT_ID, 'springfield'];
  const LOAD_TIMEOUT_MS = 15000;

  /** Fetches a file from this site as JSON, or rejects when it's missing or slow. */
  async function fetchOwnJSON(path) {
    const response = await fetch(path, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${path}`);
    return response.json();
  }

  /** Returns the city named in a page address such as '?city=springfield', or Joplin when it names none we have. */
  function requestedId(search) {
    const id = new URLSearchParams(search).get('city');
    return IDS.includes(id) ? id : DEFAULT_ID;
  }

  /** Loads the settings of the city in the page address. */
  function load() {
    return fetchOwnJSON(`cities/${requestedId(location.search)}.json`);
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

  /** Returns the text for each data-city name used in the pages. */
  function words(city) {
    const { asOf, in2023, in2024 } = city.propertyDamageDrop;
    const county = `${city.comparisonCounty} County`;
    return {
      name: city.name,
      state: city.state,
      county,
      counties: countiesLabel(city),
      anyCounty: new Intl.ListFormat('en-US', { type: 'disjunction' }).format(city.counties.map(name => `${name} County`)),
      laneSource: city.laneSource.name,
      laneEdition: city.laneSource.edition,
      laneNote: city.laneSource.note,
      placesChecked: city.placesChecked,
      damageDrop: `As of ${asOf}, state records for ${county} drop from ${in2023.toLocaleString('en-US')} property-damage crashes `
        + `of all types in 2023 to ${in2024.toLocaleString('en-US')} in 2024 and none in 2025.`,
    };
  }

  /** Puts the city's words and links in the page, and removes the parts that need something the city doesn't have. */
  function show(city) {
    const text = words(city);
    document.querySelectorAll('[data-needs]').forEach(el => { if (!city[el.dataset.needs]) el.remove(); });
    document.querySelectorAll('[data-city]').forEach(el => { el.textContent = text[el.dataset.city]; });
    document.querySelectorAll('[data-lane-link]').forEach(el => { el.href = city.laneSource.url; });
    document.querySelectorAll('[data-crash-file]').forEach(el => { el.href = `data/${city.id}/crashes.geojson`; });
    if (city.id === DEFAULT_ID) return;
    document.querySelectorAll('[data-keep-city]').forEach(el => { el.search = `?city=${city.id}`; });
    document.querySelector('.brand-tagline').append(` · ${city.name}`);
    document.title = document.title.replace(' · ', ` · ${city.name} · `);
  }

  return { IDS, requestedId, load, loadData, countiesLabel, words, show };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = City;
