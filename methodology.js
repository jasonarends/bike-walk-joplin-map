function formatDay(isoDate) {
  return new Date(isoDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
}

function shareOf(count, total) {
  return `${count.toLocaleString()} of ${total.toLocaleString()}`;
}

async function showFacts() {
  const city = await City.load();
  City.show(city);
  const { features, metadata } = await City.loadData(city, 'crashes');
  const { city: crashes } = CrashStats.scopes(features, city);
  const dates = crashes.map(f => f.properties.date).sort();
  const counties = CrashStats.countBy(crashes, 'county').map(([county, count]) => `${count.toLocaleString()} ${county}`);
  const unknown = crashes.filter(f => f.properties.driverAlcohol === 'unknown').length;
  const lastDamage = crashes.filter(f => !CrashStats.isInjuryOrFatal(f)).map(f => f.properties.date).sort().at(-1);

  const facts = {
    'fact-crashes': crashes.length.toLocaleString(),
    'fact-dates': `${formatDay(`${dates[0]}T12:00:00Z`)} to ${formatDay(`${dates.at(-1)}T12:00:00Z`)}`,
    'fact-counties': counties.join(', '),
    'fact-unplaced': shareOf(CrashStats.unplacedCount(crashes), crashes.length),
    'fact-fetched': formatDay(metadata.fetched),
    'fact-last-damage': formatDay(`${lastDamage}T12:00:00Z`),
    'fact-unknown': shareOf(unknown, crashes.length),
  };
  Object.entries(facts).forEach(([id, text]) => { document.getElementById(id).textContent = text; });
}

showFacts().catch(error => {
  console.error('Could not load the crash data:', error);
  document.querySelectorAll('[id^="fact-"]').forEach(el => { el.textContent = 'unavailable right now'; });
  document.getElementById('facts-error').textContent = 'The current numbers couldn’t load. Reload the page to try again.';
});
