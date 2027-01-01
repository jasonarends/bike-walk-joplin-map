const City = (() => {
  const DEFAULT_ID = 'joplin';
  const NAMES = { joplin: 'Joplin', springfield: 'Springfield' };
  const LOAD_TIMEOUT_MS = 15000;

  /** Fetches a file from this site as JSON, or rejects when it's missing or slow. */
  async function fetchOwnJSON(path) {
    const response = await fetch(path, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${path}`);
    return response.json();
  }

  /** Returns the city named in a page address such as '?city=springfield', or Joplin when it names none we have. */
  function requestedId(search) {
    const id = new URLSearchParams(search).get('city')?.toLowerCase();
    return Object.hasOwn(NAMES, id) ? id : DEFAULT_ID;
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

  /**
   * Makes a page name and link to the requested city before its settings load. Until show runs, hides the
   * parts that depend on the settings, so a page that can't load them doesn't describe Joplin instead.
   */
  function prepare() {
    const id = requestedId(location.search);
    if (id === DEFAULT_ID) return;
    const name = NAMES[id];
    document.documentElement.classList.add('is-city-pending');
    document.querySelectorAll('[data-city]').forEach(el => { el.textContent = el.dataset.city === 'name' ? name : '…'; });
    document.querySelectorAll('[data-keep-city]').forEach(el => { el.search = `?city=${id}`; });
    document.querySelectorAll('[data-crash-file]').forEach(el => { el.href = `data/${id}/crashes.geojson`; });
    document.querySelectorAll('[data-lane-link]').forEach(el => el.removeAttribute('href'));
    const label = document.createElement('span');
    label.className = 'brand-city';
    label.textContent = name;
    document.querySelector('.brand-tagline').after(label);
    document.title = document.title.replace(' · ', ` · ${name} · `);
  }

  /** Puts the city's words in the page, and removes the parts that need something the city doesn't have. */
  function show(city) {
    const text = words(city);
    document.querySelectorAll('[data-needs]').forEach(el => { if (!city[el.dataset.needs]) el.remove(); });
    document.querySelectorAll('[data-city]').forEach(el => { el.textContent = text[el.dataset.city]; });
    document.querySelectorAll('[data-lane-link]').forEach(el => { el.href = city.laneSource.url; });
    document.documentElement.classList.remove('is-city-pending');
  }

  return { DEFAULT_ID, NAMES, requestedId, load, loadData, countiesLabel, words, prepare, show };
})();

if (typeof document !== 'undefined') City.prepare();
if (typeof module !== 'undefined' && module.exports) module.exports = City;
