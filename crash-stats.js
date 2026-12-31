const CrashStats = (() => {
  const SEVERITY_LABELS = { fatal: 'Fatal', injury: 'Injury', property_damage: 'Property Damage' };
  const MODE_LABELS = { pedestrian: 'Pedestrian', bicycle: 'Bicycle' };

  const LIGHT_LABELS = {
    daylight: 'Daylight',
    dawn_or_dusk: 'Dawn or dusk',
    dark_with_street_lights: 'Dark, street lights on',
    dark_without_street_lights: 'Dark, no street lights',
    dark: 'Dark, street lights unknown',
    other: 'Other',
    unknown: 'Unknown',
  };

  /** Returns the text to show for a light value. */
  function lightLabel(light) {
    return LIGHT_LABELS[light];
  }

  /** Returns the text to show for a crash's severity. */
  function severityLabel(f) {
    return SEVERITY_LABELS[f.properties.severity];
  }

  /** Returns the text to show for who was hit: 'Pedestrian' or 'Bicycle'. */
  function modeLabel(f) {
    return MODE_LABELS[f.properties.mode];
  }

  /** Returns the text to show for where a crash happened. */
  function placeLabel(f) {
    const { street, crossStreet } = f.properties;
    return [street, crossStreet].filter(Boolean).join(' @ ') || 'Unknown location';
  }

  /** Returns true if the feature has a usable [lon, lat] point. */
  function hasPoint(f) {
    const c = f.geometry?.coordinates;
    return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]);
  }

  /** Returns true if the crash was recorded as injury or fatal. */
  function isInjuryOrFatal(f) {
    return f.properties.severity !== 'property_damage';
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
      injuryOrFatal: 0, pedestrian: 0, bicycle: 0,
    };
    features.forEach(f => {
      const p = f.properties;
      if (p.severity === 'fatal') s.fatalCrashes++;
      if (isInjuryOrFatal(f)) s.injuryOrFatal++;
      s.killed += p.killed;
      s.injured += p.injured;
      s[p.mode]++;
    });
    return s;
  }

  /** Returns the first and last four-digit year of the crashes, or nulls when none. */
  function yearRange(features) {
    const dates = features.map(f => f.properties.date).sort();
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
      const i = years.indexOf(f.properties.date.slice(0, 4));
      if (f.properties.severity === 'fatal') fatal[i]++;
      if (f.properties.severity === 'injury') injury[i]++;
    });
    return { years, fatal, injury };
  }

  /** Returns per-month [Jan..Dec] fatal and injury counts; property-damage crashes are excluded. */
  function injuryFatalByMonth(features) {
    const fatal = new Array(12).fill(0);
    const injury = new Array(12).fill(0);
    features.forEach(f => {
      const m = Number(f.properties.date.slice(5, 7)) - 1;
      if (f.properties.severity === 'fatal') fatal[m]++;
      if (f.properties.severity === 'injury') injury[m]++;
    });
    return { fatal, injury };
  }

  /** Returns per-year pedestrian and bicycle counts for injury and fatal crashes only. */
  function modeByYear(features) {
    const { years } = injuryFatalByYear(features);
    const counts = { pedestrian: years.map(() => 0), bicycle: years.map(() => 0) };
    features.filter(isInjuryOrFatal).forEach(f => {
      counts[f.properties.mode][years.indexOf(f.properties.date.slice(0, 4))]++;
    });
    return { years, ...counts };
  }

  /** Returns, per mode, the percent of injury and fatal crashes that were fatal. */
  function fatalShareByMode(features) {
    const share = mode => {
      const rows = features.filter(f => f.properties.mode === mode && isInjuryOrFatal(f));
      const fatal = rows.filter(f => f.properties.severity === 'fatal').length;
      return { total: rows.length, fatal, pct: rows.length ? (fatal / rows.length) * 100 : 0 };
    };
    return { pedestrian: share('pedestrian'), bicycle: share('bicycle') };
  }

  /**
   * Returns how many bicycle crashes in the city with GPS lie farther than the
   * facility threshold from any mapped facility. hasFacilityNear(lat, lon) answers the proximity test.
   */
  function facilityGap(features, hasFacilityNear) {
    const measuredRows = features.filter(f => f.properties.inCity && hasPoint(f) && f.properties.mode === 'bicycle');
    const noFacility = measuredRows.filter(f => {
      const [lon, lat] = f.geometry.coordinates;
      return !hasFacilityNear(lat, lon);
    }).length;
    const measured = measuredRows.length;
    return { measured, noFacility, pct: measured ? Math.round((noFacility / measured) * 100) : null };
  }

  /** Returns the crashes inside the city, in any county, and every crash in the comparison county. */
  function scopes(features, city) {
    return {
      city: features.filter(f => f.properties.inCity),
      county: features.filter(f => f.properties.county === city.comparisonCounty),
    };
  }

  /** Returns [name, count] pairs for one crash property, most common first; empty values are skipped. */
  function countBy(features, property) {
    const counts = {};
    features.forEach(f => {
      const value = f.properties[property];
      if (value) counts[value] = (counts[value] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  /** Returns the percent of crashes with a known answer for this factor that say yes. */
  function factorPercent(features, factor) {
    const known = features.filter(f => f.properties[factor] !== 'unknown');
    const yes = known.filter(f => f.properties[factor] === 'yes');
    return known.length ? Number(((yes.length / known.length) * 100).toFixed(1)) : 0;
  }

  return {
    severityLabel, modeLabel, lightLabel, placeLabel, hasPoint, isInjuryOrFatal, placed, unplacedCount,
    summarize, yearRange, injuryFatalByYear, injuryFatalByMonth, modeByYear,
    fatalShareByMode, facilityGap, scopes, countBy, factorPercent,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CrashStats;
