const CrashStats = (() => {
  const CITY_NAME = 'JOPLIN';
  const COUNTY_NAME = 'JASPER';

  /** Returns 'fatal', 'injury' or 'pdo' for a STARS SEVERITY string. */
  function sevClass(sev) {
    if (!sev) return 'pdo';
    const s = sev.toLowerCase();
    if (s.includes('fatal')) return 'fatal';
    if (s.includes('injury') || s.includes('personal')) return 'injury';
    return 'pdo';
  }

  /** Returns true if the feature is a crash inside the city of Joplin, in any county. */
  function isCity(f) {
    return f.properties?.CITY === CITY_NAME;
  }

  /** Returns true if the feature is a crash recorded in Jasper County. */
  function isJasper(f) {
    return f.properties?.COUNTY === COUNTY_NAME;
  }

  /** Returns true if the feature has a usable [lon, lat] point. */
  function hasPoint(f) {
    const c = f.geometry?.coordinates;
    return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]);
  }

  /** Returns true if the crash was recorded as injury or fatal. */
  function isInjuryOrFatal(f) {
    return sevClass(f.properties?.SEVERITY) !== 'pdo';
  }

  /** Returns only the features that have a usable point. */
  function placed(features) {
    return features.filter(hasPoint);
  }

  /** Returns how many features have no usable point. */
  function unplacedCount(features) {
    return features.length - placed(features).length;
  }

  /** Returns the crash totals shown on the overview. */
  function summarize(features) {
    const s = {
      crashes: features.length, fatalCrashes: 0, killed: 0, injured: 0,
      injuryOrFatal: 0, pedestrian: 0, bicycle: 0, unplaced: unplacedCount(features),
    };
    features.forEach(f => {
      const p = f.properties || {};
      if (sevClass(p.SEVERITY) === 'fatal') s.fatalCrashes++;
      if (isInjuryOrFatal(f)) s.injuryOrFatal++;
      s.killed += p.KILLED || 0;
      s.injured += p.INJURED || 0;
      if (p.ACC_TYPE === 'Pedestrian') s.pedestrian++;
      if (p.ACC_TYPE === 'Pedalcycle') s.bicycle++;
    });
    return s;
  }

  /** Returns the first and last four-digit year found in ACC_DATE, or nulls when none. */
  function yearRange(features) {
    const dates = features.map(f => f.properties?.ACC_DATE).filter(Boolean).sort();
    if (!dates.length) return { first: null, last: null };
    return { first: dates[0].slice(0, 4), last: dates[dates.length - 1].slice(0, 4) };
  }

  /** Returns per-year fatal and injury counts; property-damage crashes are excluded. */
  function injuryFatalByYear(features) {
    const { first, last } = yearRange(features);
    const years = [];
    if (first) for (let y = Number(first); y <= Number(last); y++) years.push(String(y));
    const fatal = years.map(() => 0);
    const injury = years.map(() => 0);
    features.forEach(f => {
      const i = years.indexOf(f.properties?.ACC_DATE?.slice(0, 4));
      if (i < 0) return;
      const sc = sevClass(f.properties.SEVERITY);
      if (sc === 'fatal') fatal[i]++;
      else if (sc === 'injury') injury[i]++;
    });
    return { years, fatal, injury };
  }

  /** Returns per-month [Jan..Dec] fatal and injury counts; property-damage crashes are excluded. */
  function injuryFatalByMonth(features) {
    const fatal = new Array(12).fill(0);
    const injury = new Array(12).fill(0);
    features.forEach(f => {
      const m = parseInt((f.properties?.ACC_DATE || '').slice(5, 7), 10) - 1;
      if (!(m >= 0 && m <= 11)) return;
      const sc = sevClass(f.properties.SEVERITY);
      if (sc === 'fatal') fatal[m]++;
      else if (sc === 'injury') injury[m]++;
    });
    return { fatal, injury };
  }

  /** Returns per-year pedestrian and bicycle counts for injury and fatal crashes only. */
  function modeByYear(features) {
    const { years } = injuryFatalByYear(features);
    const pedestrian = years.map(() => 0);
    const bicycle = years.map(() => 0);
    features.forEach(f => {
      if (!isInjuryOrFatal(f)) return;
      const i = years.indexOf(f.properties?.ACC_DATE?.slice(0, 4));
      if (i < 0) return;
      if (f.properties.ACC_TYPE === 'Pedestrian') pedestrian[i]++;
      if (f.properties.ACC_TYPE === 'Pedalcycle') bicycle[i]++;
    });
    return { years, pedestrian, bicycle };
  }

  /** Returns, per mode, the percent of injury and fatal crashes that were fatal. */
  function fatalShareByMode(features) {
    const share = type => {
      const rows = features.filter(f => f.properties?.ACC_TYPE === type && isInjuryOrFatal(f));
      const fatal = rows.filter(f => sevClass(f.properties.SEVERITY) === 'fatal').length;
      return { total: rows.length, fatal, pct: rows.length ? (fatal / rows.length) * 100 : 0 };
    };
    return { pedestrian: share('Pedestrian'), bicycle: share('Pedalcycle') };
  }

  /**
   * Returns how many Joplin crashes with GPS of the given types lie farther than the
   * facility threshold from any mapped facility. hasFacilityNear(lat, lon) answers the proximity test.
   */
  function facilityGap(features, hasFacilityNear, types) {
    const measuredRows = features.filter(f => isCity(f) && hasPoint(f) && types.includes(f.properties.ACC_TYPE));
    const noFacility = measuredRows.filter(f => {
      const [lon, lat] = f.geometry.coordinates;
      return !hasFacilityNear(lat, lon);
    }).length;
    const measured = measuredRows.length;
    return { measured, noFacility, pct: measured ? Math.round((noFacility / measured) * 100) : null };
  }

  /** Returns the crashes for the city of Joplin (both counties) and for Jasper County. */
  function scopes(features) {
    return { city: features.filter(isCity), jasper: features.filter(isJasper) };
  }

  /** Counts crashes by ON_STREET using the supplied street normalizer; empty names are skipped. */
  function corridorCounts(features, normalize) {
    const counts = {};
    features.forEach(f => {
      const s = normalize(f.properties?.ON_STREET);
      if (s) counts[s] = (counts[s] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  return {
    sevClass, isCity, isJasper, hasPoint, isInjuryOrFatal, placed, unplacedCount,
    summarize, yearRange, injuryFatalByYear, injuryFatalByMonth, modeByYear,
    fatalShareByMode, facilityGap, scopes, corridorCounts,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CrashStats;
