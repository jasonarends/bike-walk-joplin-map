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

  /** Returns the approximate distance in meters between two points, good to about 1% within a city. */
  function metersBetween(lat1, lon1, lat2, lon2) {
    const dLat = (lat2 - lat1) * 111320;
    const dLon = (lon2 - lon1) * 111320 * Math.cos(lat1 * Math.PI / 180);
    return Math.hypot(dLat, dLon);
  }

  /**
   * Groups placed crashes that lie within radiusM of one central crash, largest group first.
   * Each crash is in at most one group, and groups smaller than minimum are left out.
   */
  function groupNearby(features, { radiusM, minimum }) {
    const groups = [];
    let left = placed(features);
    while (left.length >= minimum) {
      const candidates = left.map(center => {
        const [lon, lat] = center.geometry.coordinates;
        const others = left.filter(f => f !== center
          && metersBetween(lat, lon, f.geometry.coordinates[1], f.geometry.coordinates[0]) <= radiusM);
        return [center, ...others];
      });
      const largest = candidates.reduce((best, group) => (group.length > best.length ? group : best));
      if (largest.length < minimum) break;
      groups.push(largest);
      left = left.filter(f => !largest.includes(f));
    }
    return groups;
  }

  /** Returns groups of bicycle crashes where most aren't near a lane. hasLaneNear(lat, lon) answers that for one point. */
  function placesToLook(features, hasLaneNear, options) {
    const isFar = f => !hasLaneNear(f.geometry.coordinates[1], f.geometry.coordinates[0]);
    return groupNearby(features.filter(f => f.properties.mode === 'bicycle'), options)
      .filter(group => group.filter(isFar).length > group.length / 2);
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
    fatalShareByMode, metersBetween, groupNearby, placesToLook, scopes, countBy, factorPercent,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CrashStats;
