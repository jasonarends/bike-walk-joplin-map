function formatDay(isoDate) {
  return new Date(isoDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
}

function shareOf(count, total) {
  return `${count.toLocaleString()} of ${total.toLocaleString()}`;
}

async function showFacts() {
  const response = await fetch('data/crashes.geojson');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { features, metadata } = await response.json();
  const { city } = CrashStats.scopes(features);
  const dates = city.map(f => f.properties.ACC_DATE).filter(Boolean).sort();
  const inJasper = city.filter(CrashStats.isJasper).length;
  const unknown = city.filter(f => f.properties.DR_DRINK?.trim() === 'U').length;

  const lastDamage = city.filter(f => !CrashStats.isInjuryOrFatal(f)).map(f => f.properties.ACC_DATE).sort().at(-1);

  const facts = {
    'fact-crashes': city.length.toLocaleString(),
    'fact-dates': `${formatDay(`${dates[0]}T12:00:00Z`)} to ${formatDay(`${dates.at(-1)}T12:00:00Z`)}`,
    'fact-counties': `${inJasper} Jasper, ${city.length - inJasper} Newton`,
    'fact-unplaced': shareOf(CrashStats.unplacedCount(city), city.length),
    'fact-fetched': formatDay(metadata.fetched),
    'fact-last-damage': formatDay(`${lastDamage}T12:00:00Z`),
    'fact-unknown': shareOf(unknown, city.length),
  };
  Object.entries(facts).forEach(([id, text]) => { document.getElementById(id).textContent = text; });
}

showFacts().catch(error => {
  console.error('Could not load the crash data:', error);
  document.querySelectorAll('[id^="fact-"]').forEach(el => { el.textContent = 'unavailable right now'; });
  document.getElementById('facts-error').textContent = 'The current numbers couldn’t load. Reload the page to try again.';
});
